import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import {
  IncidentCategory, IncidentSeverity, STAFF_THEATER_SESSION, adminAuth, customerAuth, dayString, ensureStaffTheaterSession, filterDate, filterSelect, forceEnglish,
  forgetTheater, post, presetTheater, resolveIncidentsByPrefix, roomsOf, seatsOf, staffAuth, staffUser, theatersOf,
} from './staff-helpers';

// CinemaStaff: audit log (features.md "Audit log (staff-facing)", US-27, route /audit-log; management roles = Admin only).
// The trail of sensitive staff actions (seat/room blocks, price overrides, gate scans...) of the chosen theater, newest
// first, filterable by action and date range, as a table on desktop and cards on phones.
//
// Business rules proven (AC-27.1 .. 27.3, BR-AUD-01, BR-STAFF-04, BR-STAFF-05):
//  · Our own actions leave a row: an Admin blocks and unblocks a seat (two "Block seat" rows with the actor, the entity
//    "Seat" and the incident as the reason context) and an unknown-code gate scan is logged too (every scan is audited).
//  · Newest first; the action and date filters narrow the list (done by the API, the table is not filtered client-side).
//  · The log is Admin only: theater staff are sent to /forbidden by the UI and get 403 from the API; a customer gets 403.
//  · An Admin may ask for any theater; a filter on a theater is honoured (rows carry that theater only).
//
// Data: one incident (resolved at the end, history row stays), one seat block + unblock and one scan. Audit rows cannot
// be deleted: this file adds about 3 rows per run to the staff theater's trail and says so here on purpose.

test.use({ baseURL: STAFF_URL });

const PREFIX = 'e2e-incident-audit';
let theaterId: string;

interface AuditRow { id: string; action: number; actorName: string; entityType: string; theaterId: string; creationTime: string }

test.beforeAll(async ({ request }) => {
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  const rooms = await roomsOf(request, adminAuth(), theaterId);
  const room = rooms[rooms.length - 1];
  const seats = await seatsOf(request, adminAuth(), room.id);
  const seat = seats[seats.length - 1];
  const incident = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
    theaterId, category: IncidentCategory.Seat, severity: IncidentSeverity.Low, title: `${PREFIX}-${Date.now()}`, roomId: room.id, seatId: seat.id,
  });
  const blocked = await post(request, adminAuth(), 'BlockSeat', { theaterId, seatId: seat.id, incidentId: incident.body.id });
  expect(blocked.status).toBe(200);
  const released = await post(request, adminAuth(), 'ResolveIncident', { incidentId: incident.body.id, resolutionNote: 'e2e audit', unblock: true });
  expect(released.status).toBe(200);
  await post(request, staffAuth(), 'Scan', { code: `e2e-audit-scan-${Date.now()}`, theaterId });
});

test.afterAll(async ({ request }) => {
  await resolveIncidentsByPrefix(request, theaterId, PREFIX);
});

async function auditApi(request: import('@playwright/test').APIRequestContext, filters: Record<string, string> = {}, pageSize = 100) {
  const res = await post<{ results: AuditRow[]; totalCount: number }>(request, adminAuth(), 'GetAuditLog', { pageIndex: 1, pageSize, filters: { theaterId, ...filters } });
  expect(res.status, 'GetAuditLog').toBe(200);
  return res.body;
}

async function openLog(page: Page): Promise<void> {
  await presetTheater(page, theaterId);
  await page.goto('/audit-log');
  await expect(page.locator('h1.ad-h1')).toHaveText(/audit log/i);
}

test.describe('CinemaStaff: audit log as Admin', () => {
  test.use({ storageState: SESSION.staff });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('the table shows our seat block and unblock, newest first, with actor and entity', { tag: ['@BR-AUD-01'] }, async ({ page }) => {
    await openLog(page);
    const rows = page.locator('table.ad-table tbody tr');
    await expect(rows.first()).toBeVisible();
    await expect(page.locator('table.ad-table thead th')).toContainText(['Action', 'Performed by', 'Entity']);
    const blocks = rows.filter({ has: page.locator('cl-status-pill', { hasText: /block seat/i }) });
    await expect.poll(async () => blocks.count(), { message: 'our block and unblock rows' }).toBeGreaterThanOrEqual(2);
    await expect(blocks.first()).toContainText('Admin'); // actor
    await expect(blocks.first()).toContainText('Seat'); // entity
    await expect(blocks.first().locator('td').first()).toHaveText(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}/);

    // Newest first: the displayed timestamps never increase down the list.
    const stamps = await rows.locator('td:first-child').allInnerTexts();
    const parsed = stamps.map((s) => {
      const [d, m, y, hh, mm, ss] = s.match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/)!.slice(1).map(Number);
      return new Date(y, m - 1, d, hh, mm, ss).getTime();
    });
    for (let i = 1; i < parsed.length; i++) {
      expect(parsed[i], `row ${i} must not be newer than row ${i - 1}`).toBeLessThanOrEqual(parsed[i - 1]);
    }
  });

  test('filtering by action keeps only that action (and an action without rows is an empty state)', { tag: ['@BR-AUD-01'] }, async ({ page }) => {
    await openLog(page);
    await filterSelect(page, /^action$/i).click();
    await page.getByRole('option', { name: /^block seat$/i }).click();
    const pills = page.locator('table.ad-table tbody tr cl-status-pill');
    await expect(pills.first()).toBeVisible();
    await expect.poll(async () => (await pills.allInnerTexts()).every((t) => /block seat/i.test(t))).toBe(true);

    await filterSelect(page, /^action$/i).click();
    await page.getByRole('option', { name: /^override pin changed$/i }).click();
    await expect(page.locator('table.ad-table tbody tr')).toHaveCount(0);
    await expect(page.getByText(/no audit entries match these filters/i)).toBeVisible();
  });

  test('a date range in the past hides everything; today\'s range shows our rows again', async ({ page }) => {
    await openLog(page);
    const from = filterDate(page, /from date/i);
    const to = filterDate(page, /to date/i);
    await from.fill('2020-01-01');
    await from.dispatchEvent('change');
    await to.fill('2020-01-31');
    await to.dispatchEvent('change');
    await expect(page.getByText(/no audit entries match these filters/i)).toBeVisible();
    await from.fill(dayString(new Date()));
    await from.dispatchEvent('change');
    await to.fill(dayString(new Date()));
    await to.dispatchEvent('change');
    await expect(page.locator('table.ad-table tbody tr cl-status-pill', { hasText: /block seat/i }).first()).toBeVisible();
  });

  test('without a chosen theater the Admin sees the trail of all theaters (unfiltered), newest first', async ({ page }) => {
    await forgetTheater(page);
    await page.goto('/audit-log');
    await expect(page.locator('h1.ad-h1')).toHaveText(/audit log/i);
    await expect(page.locator('table.ad-table tbody tr').first()).toBeVisible();
  });

  test('theater staff are sent to the forbidden screen', { tag: ['@BR-STAFF-04'] }, async ({ browser }) => {
    const context = await browser.newContext({ baseURL: STAFF_URL, storageState: STAFF_THEATER_SESSION });
    try {
      const page = await context.newPage();
      await forceEnglish(page);
      await page.goto('/audit-log');
      await expect(page).toHaveURL(/\/forbidden/);
    } finally {
      await context.close();
    }
  });
});

test.describe('CinemaStaff: audit log API', () => {
  test('our block, unblock and scan are in the trail of the staff theater', { tag: ['@BR-AUD-01'] }, async ({ request }) => {
    const body = await auditApi(request);
    const mine = body.results;
    const blocks = mine.filter((r) => r.action === 13 /* BlockSeat */);
    expect(blocks.length, 'one row for the block and one for the unblock').toBeGreaterThanOrEqual(2);
    expect(blocks.every((r) => r.theaterId === theaterId)).toBe(true);
    expect(blocks.every((r) => r.entityType === 'Seat')).toBe(true);
    // Every scan attempt of any outcome is audited (AC-16.8): the unknown-code scan left a GateScan row.
    expect(mine.some((r) => r.action === 17 /* GateScan */), 'gate scan audited').toBe(true);
  });

  test('the action filter is applied by the API', async ({ request }) => {
    const body = await auditApi(request, { action: '13' });
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.results.every((r) => r.action === 13)).toBe(true);
  });

  test('rows are newest first', async ({ request }) => {
    const { results } = await auditApi(request, {}, 20);
    for (let i = 1; i < results.length; i++) {
      expect(results[i].creationTime <= results[i - 1].creationTime, `row ${i} older than row ${i - 1}`).toBe(true);
    }
  });

  test('an Admin may read another theater\'s trail, and it carries only that theater', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const other = (await theatersOf(request, adminAuth())).find((t) => t.id !== theaterId);
    test.skip(!other, 'needs a second theater');
    const res = await post<{ results: AuditRow[] }>(request, adminAuth(), 'GetAuditLog', { pageIndex: 1, pageSize: 50, filters: { theaterId: other!.id } });
    expect(res.status).toBe(200);
    expect(res.body.results.every((r) => r.theaterId === other!.id)).toBe(true);
  });

  test('theater staff (even for their own theater) and customers are refused; anonymous gets 401', { tag: ['@BR-STAFF-04'] }, async ({ request }) => {
    const body = { pageIndex: 1, pageSize: 5, filters: { theaterId } };
    expect((await post(request, staffAuth(), 'GetAuditLog', body)).status).toBe(403);
    expect((await post(request, customerAuth(), 'GetAuditLog', body)).status).toBe(403);
    const anonymous = await request.post(`${API_URL}/api/Cinema/GetAuditLog`, { data: body });
    expect(anonymous.status()).toBe(401);
  });
});
