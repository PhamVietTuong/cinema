import { test, expect } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import {
  IncidentCategory, IncidentSeverity, STAFF_THEATER_SESSION, adminAuth, authFromSession, customerAuth, dayString, ensureStaffTheaterSession, forceEnglish, forgetTheater,
  listIncidents, pickTheater, post, presetTheater, resolveIncidentsByPrefix, roomsOf, staffAuth, staffUser, theaterOptions, theaterPicker, theatersOf, userFromSession,
} from './staff-helpers';

// CinemaStaff: roles and theater scoping (roles-permissions.md s2-s4, features.md CinemaStaff, BR-STAFF-04/05/06).
//
//   Admin         : everything, every theater (topbar theater picker), reports, audit log, block/unblock, price override.
//   TheaterStaff  : gate, counter, schedule, incidents (report/resolve) of ONE theater (JWT theaterId claim); no reports,
//                   no audit log, no block/unblock; another theater is 403, never a leak.
//   Customer      : signs in nowhere in the staff app; every staff endpoint is 403.
//   Anonymous     : 401 (the frontend logs out on 401 only, so a role mismatch must stay 403).
//
// Data: one incident in another theater (resolved in afterAll; history row stays). Nothing else is created.

test.use({ baseURL: STAFF_URL });

const PREFIX = 'e2e-incident-scope';
let theaterId: string;
let otherTheaterId: string;
let foreignIncidentId: string;

test.beforeAll(async ({ request }) => {
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  const theaters = await theatersOf(request, adminAuth());
  const other = theaters.find((t) => t.id !== theaterId);
  expect(other, 'a second theater is required').toBeTruthy();
  otherTheaterId = (other as { id: string }).id;
  const foreign = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
    theaterId: otherTheaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: `${PREFIX}-${Date.now()}`,
  });
  foreignIncidentId = foreign.body.id;
});

test.afterAll(async ({ request }) => {
  await resolveIncidentsByPrefix(request, otherTheaterId, PREFIX);
});

const today = (): string => `${dayString(new Date())}T00:00:00.000Z`;

/** Every staff endpoint with a body valid for `theater` (so a non-403 answer means "the role was let in"). */
function matrix(theater: string, validIncident = false): { action: string; adminOnly: boolean; theaterScoped: boolean; body: Record<string, unknown> }[] {
  const range = { from: today(), to: today(), groupBy: 0, theaterIds: [theater] };
  return [
    { action: 'GetScheduleBoard', adminOnly: false, theaterScoped: true, body: { theaterId: theater, date: today() } },
    { action: 'GetIncidents', adminOnly: false, theaterScoped: true, body: { pageIndex: 1, pageSize: 5, filters: { theaterId: theater } } },
    { action: 'ReportIncident', adminOnly: false, theaterScoped: true, body: { theaterId: theater, category: 0, severity: 0, title: validIncident ? `${PREFIX}-matrix` : '' } }, // invalid title on purpose when allowed: 400 means "let in"; a valid one is needed to reach the scope check
    { action: 'Quote', adminOnly: false, theaterScoped: true, body: { theaterId: theater, seats: [], foods: [], tenders: [] } },
    { action: 'GetShowtimesToday', adminOnly: false, theaterScoped: true, body: { theaterId: theater } },
    { action: 'Lookup', adminOnly: false, theaterScoped: true, body: { theaterId: theater, invoiceCode: 'e2e-none' } },
    { action: 'Scan', adminOnly: false, theaterScoped: true, body: { theaterId: theater, code: 'e2e-none' } },
    { action: 'FindCustomer', adminOnly: false, theaterScoped: false, body: { phone: '0999999999' } },
    { action: 'BlockSeat', adminOnly: true, theaterScoped: true, body: { theaterId: theater, seatId: '00000000-0000-0000-0000-000000000001' } },
    { action: 'BlockRoom', adminOnly: true, theaterScoped: true, body: { theaterId: theater, roomId: '00000000-0000-0000-0000-000000000001' } },
    { action: 'GetAuditLog', adminOnly: true, theaterScoped: true, body: { pageIndex: 1, pageSize: 5, filters: { theaterId: theater } } },
    { action: 'GetSales', adminOnly: true, theaterScoped: true, body: range },
    { action: 'GetOccupancy', adminOnly: true, theaterScoped: true, body: range },
    { action: 'GetKpis', adminOnly: true, theaterScoped: true, body: range },
  ];
}

test.describe('CinemaStaff: theater staff in the UI', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  for (const route of ['/home', '/profile', '/gate', '/pos', '/schedule', '/incidents']) {
    test(`${route} is open to theater staff`, async ({ page }) => {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(`${route}$`));
      await expect(page.locator('main, .content').first()).not.toBeEmpty();
    });
  }

  for (const route of ['/reports', '/audit-log']) {
    test(`${route} is refused: the forbidden screen, not an empty page`, { tag: ['@BR-STAFF-04'] }, async ({ page }) => {
      await page.goto(route);
      await expect(page).toHaveURL(/\/forbidden/);
      await expect(page.getByRole('heading', { name: /access denied/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /sign in with another account/i })).toBeVisible();
    });
  }

  test('the schedule board lists only the rooms of the staff member\'s own theater', { tag: ['@BR-STAFF-05'] }, async ({ page, request }) => {
    const ownRooms = await roomsOf(request, adminAuth(), theaterId);
    const otherRooms = await roomsOf(request, adminAuth(), otherTheaterId);
    await page.goto('/schedule');
    await expect(page.locator('.board-row .room-cell').first()).toBeVisible();
    await expect(page.locator('.board-row .room-cell strong')).toHaveCount(ownRooms.length);
    expect(otherRooms.length, 'the other theater has rooms of its own').toBeGreaterThan(0);
  });

  test('the incident list never shows another theater\'s incident', { tag: ['@BR-STAFF-05'] }, async ({ page }) => {
    await page.goto('/incidents');
    await expect(page.getByRole('button', { name: /report incident/i })).toBeVisible();
    await expect(page.locator('table.ad-table tbody tr', { hasText: PREFIX })).toHaveCount(0);
  });

  test('opening another theater\'s incident by URL does not show it', { tag: ['@BR-STAFF-05'] }, async ({ page }) => {
    await page.goto(`/incidents/${foreignIncidentId}`);
    await expect(page.locator('h1.ad-h1', { hasText: PREFIX })).toHaveCount(0);
    await expect(page.getByRole('main').getByText(/incident not found/i)).toBeVisible();
  });
});

test.describe('CinemaStaff: Admin sees every theater', () => {
  test.use({ storageState: SESSION.staff });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('the topbar picker lists all theaters and switching it switches the data', { tag: ['@BR-STAFF-05'] }, async ({ page, request }) => {
    const all = await theatersOf(request, adminAuth());
    await forgetTheater(page);
    await page.goto('/home');
    await theaterPicker(page).click();
    await expect(theaterOptions(page)).toHaveCount(all.length);
    await page.keyboard.press('Escape');
    await expect(theaterOptions(page)).toHaveCount(0);

    await pickTheater(page, otherTheaterId);
    await page.goto('/incidents'); // the choice is remembered across pages
    await expect(page.getByRole('button', { name: /report incident/i })).toBeVisible();
    await expect(page.locator('table.ad-table tbody tr', { hasText: PREFIX }).first()).toBeVisible();

    await pickTheater(page, theaterId);
    await expect(page.locator('table.ad-table tbody tr', { hasText: PREFIX })).toHaveCount(0);
  });

  test('every staff route opens for an Admin, reports and audit log included', async ({ page }) => {
    await presetTheater(page, theaterId);
    for (const route of ['/home', '/profile', '/gate', '/pos', '/schedule', '/incidents', '/reports', '/audit-log']) {
      await page.goto(route);
      await expect(page, route).toHaveURL(new RegExp(`${route}$`));
    }
  });
});

test.describe('CinemaStaff: a customer cannot use the staff app', () => {
  test('a customer JWT planted in the staff app is sent to the forbidden screen on every route', { tag: ['@BR-STAFF-06'] }, async ({ browser }) => {
    const token = authFromSession(SESSION.user).Authorization.replace('Bearer ', '');
    const user = JSON.stringify(userFromSession(SESSION.user));
    const context = await browser.newContext({ baseURL: STAFF_URL });
    try {
      await context.addInitScript(([t, u]) => {
        localStorage.setItem('cinema_token', t);
        localStorage.setItem('cinema_user', u);
        localStorage.setItem('cinema_lang', 'en');
      }, [token, user]);
      const page = await context.newPage();
      for (const route of ['/home', '/gate', '/pos', '/schedule', '/incidents', '/reports', '/audit-log']) {
        await page.goto(route);
        await expect(page, `${route} must refuse a customer`).toHaveURL(/\/(forbidden|auth\/login)/);
      }
      // The sidebar of the staff app is never rendered for a customer.
      await expect(page.locator('nav.nav')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe('CinemaStaff: API role and theater matrix', () => {
  test('anonymous is 401 everywhere', async ({ request }) => {
    for (const entry of matrix(theaterId)) {
      const res = await request.post(`${API_URL}/api/Cinema/${entry.action}`, { data: entry.body });
      expect(res.status(), `${entry.action} without a token`).toBe(401);
    }
  });

  test('a customer is 403 everywhere (never 401: a role mismatch must not log the app out)', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    for (const entry of matrix(theaterId)) {
      expect((await post(request, customerAuth(), entry.action, entry.body)).status, `${entry.action} for a customer`).toBe(403);
    }
  });

  test('theater staff: Admin-only endpoints are 403, the rest let them in for their own theater', { tag: ['@BR-STAFF-04', '@BR-STAFF-01'] }, async ({ request }) => {
    for (const entry of matrix(theaterId)) {
      const status = (await post(request, staffAuth(), entry.action, entry.body)).status;
      if (entry.adminOnly) {
        expect(status, `${entry.action} is Admin only`).toBe(403);
      } else {
        expect([200, 400, 404], `${entry.action} is open to theater staff (got ${status})`).toContain(status);
      }
    }
  });

  test('theater staff on ANOTHER theater: every theater-scoped endpoint is 403', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    for (const entry of matrix(otherTheaterId, true).filter((e) => e.theaterScoped)) {
      expect((await post(request, staffAuth(), entry.action, entry.body)).status, `${entry.action} for another theater`).toBe(403);
    }
  });

  test('a 403 does not burn the session: the same staff token keeps working', async ({ request }) => {
    expect((await post(request, staffAuth(), 'GetAuditLog', { pageIndex: 1, pageSize: 1, filters: { theaterId } })).status).toBe(403);
    expect((await post(request, staffAuth(), 'GetScheduleBoard', { theaterId, date: today() })).status).toBe(200);
  });

  test('Admin is let into every endpoint for any theater (no theater scoping)', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    for (const entry of matrix(otherTheaterId)) {
      const status = (await post(request, adminAuth(), entry.action, entry.body)).status;
      expect([200, 400, 404], `${entry.action} for an Admin on another theater (got ${status})`).toContain(status);
    }
  });

  test('theater staff cannot read the other theater\'s incident list or detail, the Admin can', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    expect((await post(request, staffAuth(), 'GetIncident', { incidentId: foreignIncidentId })).status).toBe(403);
    expect((await post(request, adminAuth(), 'GetIncident', { incidentId: foreignIncidentId })).status).toBe(200);
    const mine = await listIncidents(request, adminAuth(), otherTheaterId);
    expect(mine.some((i) => i.id === foreignIncidentId)).toBe(true);
  });

  test('the staff JWT carries the theater claim of the account (the scope is not client-chosen)', { tag: ['@BR-STAFF-05'] }, async () => {
    const token = staffAuth().Authorization.replace('Bearer ', '');
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    expect(claims.theaterId).toBe(theaterId);
    expect(claims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']).toBe('TheaterStaff');
  });
});
