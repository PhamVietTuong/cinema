import { test, expect } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia, uniqueName } from './helpers';
import {
  IncidentCategory, IncidentSeverity, IncidentStatus, STAFF_THEATER_SESSION, adminAuth, filterDate, filterSelect, customerAuth, ensureStaffTheaterSession, forceEnglish,
  listIncidents, post, presetTheater, resolveIncidentsByPrefix, roomsOf, seatsOf, staffAuth, staffUser, theatersOf, type Room, type RoomSeat,
} from './staff-helpers';

// CinemaStaff: incidents (features.md "Incidents (report/list/detail, seat/room block)", US-19, routes /incidents and /incidents/:id).
//
// Business rules proven here (business-rules.md s8, roles-permissions s2/s3):
//  · Any staff member can REPORT an incident: it is created Open and blocks nothing (AC-19.1).
//  · A seat must belong to the given room (AC-19.2).
//  · BlockSeat / BlockRoom and resolve-with-unblock need the Approvers role = Admin only; theater staff get 403 and the
//    block controls are not even rendered for them (AC-19.3, BR-STAFF-01/02).
//  · A blocked seat is out of sale (isActive=false on the seat map) until an Admin resolves the incident with "unblock".
//  · A resolved incident is final: resolving again is a 400 (AC-19.4). Another theater's incidents are 403 for staff.
//
// Data: every incident title starts with the `e2e-incident` marker. Incidents have no delete endpoint, so they stay as
// RESOLVED rows (history); `afterAll` resolves anything left open and unblocks any seat/room this file blocked, so the
// seat map and room status are exactly as before. Works on the theater of the staff account (rooms/seats picked from it).

test.use({ baseURL: STAFF_URL });

const PREFIX = 'e2e-incident';
const STAFF_ONLY = { storageState: STAFF_THEATER_SESSION };

let theaterId: string;
let otherTheaterId: string;
let rooms: Room[];
/** A seat nobody else is likely to use: the last seat of the last room. */
let room: Room;
let seat: RoomSeat;

test.beforeAll(async ({ request }) => {
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  rooms = await roomsOf(request, adminAuth(), theaterId);
  expect(rooms.length, 'the staff theater needs at least one room').toBeGreaterThan(0);
  room = rooms[rooms.length - 1];
  const seats = await seatsOf(request, adminAuth(), room.id);
  seat = seats[seats.length - 1];
  const theaters = await theatersOf(request, adminAuth());
  otherTheaterId = theaters.find((t) => t.id !== theaterId)?.id as string;
});

test.afterAll(async ({ request }) => {
  // Open incidents left by a failed run would keep a seat/room blocked: resolve them with unblock.
  await resolveIncidentsByPrefix(request, theaterId, PREFIX);
});

/** Opens the "Report incident" dialog from the list page and fills it like a person does. */
async function fillReportDialog(page: import('@playwright/test').Page, title: string, opts: { withSeat: boolean }) {
  await page.getByRole('button', { name: /report incident/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/report an incident/i)).toBeVisible();
  await dialog.locator('mat-select[formcontrolname="category"]').click();
  await page.getByRole('option', { name: /^Seat$/ }).click();
  await dialog.locator('mat-select[formcontrolname="severity"]').click();
  await page.getByRole('option', { name: /^High$/ }).click();
  await dialog.locator('input[formcontrolname="title"]').fill(title);
  await dialog.locator('textarea[formcontrolname="description"]').fill('Created by the e2e suite');
  await dialog.locator('mat-select[formcontrolname="roomId"]').click();
  await page.getByRole('option', { name: room.name, exact: true }).click();
  if (opts.withSeat) {
    await dialog.locator('mat-select[formcontrolname="seatId"]').click();
    await page.getByRole('option', { name: `${seat.rowName}${seat.colIndex}`, exact: true }).click();
  }
  return dialog;
}

/** Picks an option of a filter-bar select and waits until its panel has closed, so the next pick never races the animation. */
async function pickFilter(page: import('@playwright/test').Page, label: RegExp, option: RegExp): Promise<void> {
  await filterSelect(page, label).click();
  await page.getByRole('option', { name: option }).click();
  await expect(page.getByRole('option').first()).toBeHidden();
}

/** Resolve is a two-step action: the button opens a dialog with an optional note, and its own "Resolve" button confirms. */
async function resolveViaUi(page: import('@playwright/test').Page, note: string): Promise<void> {
  await page.getByRole('button', { name: /^Resolve$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('textarea').fill(note);
  await dialog.getByRole('button', { name: /^Resolve$/ }).click();
  await expect(dialog).toBeHidden();
}

test.describe('CinemaStaff: incidents as theater staff (report, list, detail, resolve)', () => {
  test.use(STAFF_ONLY);
  test.describe.configure({ mode: 'serial' });

  const title = uniqueName(PREFIX);
  let incidentId = '';

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('Step 1 · the list opens with its filters and the report button', async ({ page }) => {
    await page.goto('/incidents');
    await expect(page.locator('h1.ad-h1')).toHaveText('Incidents');
    await expect(page.getByRole('button', { name: /report incident/i })).toBeVisible();
    // status, category, from, to
    await expect(filterSelect(page, /^status$/i)).toBeVisible();
    await expect(filterSelect(page, /^category$/i)).toBeVisible();
    await expect(filterDate(page, /^from$/i)).toBeVisible();
    await expect(filterDate(page, /^to$/i)).toBeVisible();
  });

  test('Step 2 · the report dialog refuses an empty title', async ({ page }) => {
    await page.goto('/incidents');
    await page.getByRole('button', { name: /report incident/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Report$/ }).click();
    await expect(dialog.getByText(/required/i).first()).toBeVisible();
    await expect(dialog, 'an invalid form keeps the dialog open').toBeVisible();
    await dialog.getByRole('button', { name: /cancel/i }).click();
    await expect(dialog).toBeHidden();
  });

  test('Step 3 · reporting an incident creates an OPEN incident that blocks nothing', { tag: ['@BR-INC-01'] }, async ({ page, request }) => {
    await page.goto('/incidents');
    await fillReportDialog(page, title, { withSeat: true });
    await page.getByRole('dialog').getByRole('button', { name: /^Report$/ }).click();

    // The app jumps to the detail page of the new incident.
    await expect(page).toHaveURL(/\/incidents\/[0-9a-f-]{36}$/);
    incidentId = page.url().split('/').pop() as string;
    await expect(page.locator('h1.ad-h1')).toContainText(title);
    await expect(page.locator('cl-status-pill').filter({ hasText: /open/i }).first()).toBeVisible();
    await expect(page.getByText(room.name, { exact: true }).first()).toBeVisible();
    // Why: reporting is not blocking. No "Seat blocked" pill and the seat is still on sale.
    await expect(page.getByText(/seat blocked/i)).toHaveCount(0);
    const seats = await seatsOf(request, adminAuth(), room.id);
    expect(seats.some((s) => s.id === seat.id), 'the reported seat must stay active').toBe(true);
  });

  test('Step 4 · a staff member sees Resolve but NOT the block-from-sale card', { tag: ['@BR-STAFF-01'] }, async ({ page }) => {
    await page.goto(`/incidents/${incidentId}`);
    await expect(page.getByRole('button', { name: /^Resolve$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /block seat/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /block room/i })).toHaveCount(0);
    await expect(page.getByText(/unblock the seat or room/i)).toHaveCount(0);
  });

  test('Step 5 · the incident shows in the list and the filters narrow it', async ({ page }) => {
    await page.goto('/incidents');
    const row = page.locator('table.ad-table tbody tr', { hasText: title });
    // The list is paged (10 per page, newest first) and earlier runs leave resolved e2e incidents: narrow to Open first.
    await pickFilter(page, /^status$/i, /^Open$/);
    await expect(row).toBeVisible();
    await expect(row.locator('cl-status-pill').first()).toBeVisible();
    await expect(row).toContainText(room.name);

    // status filter = Resolved must hide an Open incident (filtering is done by the API, not in the browser)
    await pickFilter(page, /^status$/i, /^Resolved$/);
    await expect(row).toBeHidden();
    await pickFilter(page, /^status$/i, /^Open$/);
    await expect(row).toBeVisible();

    // category filter = Customer hides it (it is a Seat incident)
    await pickFilter(page, /^category$/i, /^Customer$/);
    await expect(row).toBeHidden();
    await pickFilter(page, /^category$/i, /^Seat$/);
    await expect(row).toBeVisible();
  });

  test('Step 6 · a date range in the past hides today\'s incident (empty state)', async ({ page }) => {
    await page.goto('/incidents');
    await filterDate(page, /^from$/i).fill('2020-01-01');
    await filterDate(page, /^from$/i).dispatchEvent('change');
    await filterDate(page, /^to$/i).fill('2020-01-31');
    await filterDate(page, /^to$/i).dispatchEvent('change');
    await expect(page.locator('table.ad-table tbody tr', { hasText: title })).toBeHidden();
    await expect(page.getByText(/no incidents match the filters/i)).toBeVisible();
  });

  test('Step 7 · clicking a row opens the detail page', async ({ page }) => {
    await page.goto('/incidents');
    await page.locator('table.ad-table tbody tr', { hasText: title }).click();
    await expect(page).toHaveURL(new RegExp(`/incidents/${incidentId}$`));
  });

  test('Step 8 · theater staff may resolve (without unblock) and the status flips', { tag: ['@BR-INC-03'] }, async ({ page, request }) => {
    await page.goto(`/incidents/${incidentId}`);
    await resolveViaUi(page, 'Fixed by the e2e suite');
    await expect(page.locator('cl-status-pill').filter({ hasText: /resolved/i }).first()).toBeVisible();
    await expect(page.getByText('Fixed by the e2e suite')).toBeVisible(); // the resolution note is shown with who resolved it
    // Resolved is final: the resolve card is gone and the API refuses a second resolve with 400.
    await expect(page.getByRole('button', { name: /^Resolve$/ })).toHaveCount(0);
    const again = await post(request, staffAuth(), 'ResolveIncident', { incidentId, resolutionNote: 'again', unblock: false });
    expect(again.status, 'resolving a resolved incident is rejected').toBe(400);
  });

  test('Step 9 · an unknown incident id shows the not-found state, not a crash', async ({ page }) => {
    await page.goto('/incidents/00000000-0000-0000-0000-000000000000');
    await expect(page.getByRole('main').getByText(/incident not found/i)).toBeVisible();
  });
});

test.describe('CinemaStaff: seat and room block (Admin approver) and its enforcement', () => {
  test.use({ storageState: SESSION.staff });
  test.describe.configure({ mode: 'serial' });

  const title = uniqueName(PREFIX);
  let incidentId = '';

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
    await presetTheater(page, theaterId);
  });

  test('Step 1 · an Admin reports an incident and sees the block-from-sale card', { tag: ['@BR-STAFF-01'] }, async ({ page }) => {
    await page.goto('/incidents');
    await fillReportDialog(page, title, { withSeat: false });
    await page.getByRole('dialog').getByRole('button', { name: /^Report$/ }).click();
    await expect(page).toHaveURL(/\/incidents\/[0-9a-f-]{36}$/);
    incidentId = page.url().split('/').pop() as string;
    await expect(page.getByRole('heading', { name: /block from sale/i })).toBeVisible();
    // Nothing chosen yet: both block buttons are disabled (a seat/room must be picked first).
    await expect(page.getByRole('button', { name: /block seat/i })).toBeDisabled();
  });

  test('Step 2 · blocking the seat takes it out of sale and lists the affected tickets', { tag: ['@BR-STAFF-01'] }, async ({ page, request }) => {
    await page.goto(`/incidents/${incidentId}`);
    const picker = page.locator('staff-room-seat-picker');
    await picker.locator('mat-select[formcontrolname="roomId"]').click();
    await page.getByRole('option', { name: room.name, exact: true }).click();
    await picker.locator('mat-select[formcontrolname="seatId"]').click();
    await page.getByRole('option', { name: `${seat.rowName}${seat.colIndex}`, exact: true }).click();
    await page.getByRole('button', { name: /block seat/i }).click();

    await expect(page.getByText(/seat blocked/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /affected upcoming tickets/i })).toBeVisible();
    // Why this matters: a blocked seat is NOT sellable, on the seat map it is inactive.
    const seats = await seatsOf(request, adminAuth(), room.id);
    expect(seats.some((s) => s.id === seat.id), 'the blocked seat must disappear from the active seat map').toBe(false);
  });

  test('Step 3 · blocking the same seat again is rejected (400)', { tag: ['@BR-STAFF-01'] }, async ({ request }) => {
    const res = await post(request, adminAuth(), 'BlockSeat', { theaterId, seatId: seat.id, incidentId });
    expect(res.status).toBe(400);
  });

  test('Step 4 · resolving WITH unblock re-opens the seat for sale', { tag: ['@BR-STAFF-02'] }, async ({ page, request }) => {
    await page.goto(`/incidents/${incidentId}`);
    await page.getByRole('checkbox', { name: /unblock the seat or room/i }).check();
    await resolveViaUi(page, 'Seat repaired');
    await expect(page.locator('cl-status-pill').filter({ hasText: /resolved/i }).first()).toBeVisible();
    const seats = await seatsOf(request, adminAuth(), room.id);
    expect(seats.some((s) => s.id === seat.id), 'the seat is active again after unblock').toBe(true);
  });

  test('Step 5 · blocking a whole room through the UI sets the room status and unblock restores it', async ({ page, request }) => {
    const roomTitle = uniqueName(PREFIX);
    const created = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
      theaterId, category: IncidentCategory.Room, severity: IncidentSeverity.High, title: roomTitle, roomId: room.id,
    });
    expect(created.status).toBe(200);
    try {
      await page.goto(`/incidents/${created.body.id}`);
      const picker = page.locator('staff-room-seat-picker');
      await picker.locator('mat-select[formcontrolname="roomId"]').click();
      await page.getByRole('option', { name: room.name, exact: true }).click();
      await page.getByRole('button', { name: /block room/i }).click();
      await expect(page.getByText(/room blocked/i).first()).toBeVisible();
      const [blocked] = (await listIncidents(request, adminAuth(), theaterId)).filter((i) => i.id === created.body.id);
      expect(blocked.blocksRoom, 'the incident holds the room block').toBe(true);
    } finally {
      const resolved = await post(request, adminAuth(), 'ResolveIncident', { incidentId: created.body.id, resolutionNote: 'e2e', unblock: true });
      expect(resolved.status, 'the room must be released in all cases').toBe(200);
    }
    const [after] = (await listIncidents(request, adminAuth(), theaterId)).filter((i) => i.id === created.body.id);
    expect(after.status).toBe(IncidentStatus.Resolved);
    expect(after.blocksRoom).toBeFalsy();
  });
});

test.describe('CinemaStaff: incident API enforcement (role and theater scoping)', () => {
  test('theater staff cannot block a seat or a room: 403, and the seat stays on sale', { tag: ['@BR-STAFF-01'] }, async ({ request }) => {
    const seatRes = await post(request, staffAuth(), 'BlockSeat', { theaterId, seatId: seat.id, title: `${PREFIX}-should-not-exist` });
    expect(seatRes.status).toBe(403);
    const roomRes = await post(request, staffAuth(), 'BlockRoom', { theaterId, roomId: room.id, title: `${PREFIX}-should-not-exist` });
    expect(roomRes.status).toBe(403);
    expect((await seatsOf(request, adminAuth(), room.id)).some((s) => s.id === seat.id)).toBe(true);
    const leaked = (await listIncidents(request, adminAuth(), theaterId)).filter((i) => i.title === `${PREFIX}-should-not-exist`);
    expect(leaked, 'a refused block must not leave an incident behind').toHaveLength(0);
  });

  test('theater staff cannot resolve WITH unblock (403) but a plain resolve is allowed', { tag: ['@BR-STAFF-02'] }, async ({ request }) => {
    const reported = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
      theaterId, category: IncidentCategory.Seat, severity: IncidentSeverity.Low, title: uniqueName(PREFIX), roomId: room.id, seatId: seat.id,
    });
    const blocked = await post(request, adminAuth(), 'BlockSeat', { theaterId, seatId: seat.id, incidentId: reported.body.id });
    expect(blocked.status).toBe(200);
    try {
      const denied = await post(request, staffAuth(), 'ResolveIncident', { incidentId: reported.body.id, unblock: true });
      expect(denied.status, 'unblocking needs the Approvers role').toBe(403);
      // The block survives the refused attempt.
      expect((await seatsOf(request, adminAuth(), room.id)).some((s) => s.id === seat.id)).toBe(false);
    } finally {
      const released = await post(request, adminAuth(), 'ResolveIncident', { incidentId: reported.body.id, resolutionNote: 'e2e', unblock: true });
      expect(released.status).toBe(200);
    }
    expect((await seatsOf(request, adminAuth(), room.id)).some((s) => s.id === seat.id)).toBe(true);
  });

  test('a seat that does not belong to the given room is rejected (AC-19.2)', { tag: ['@BR-INC-02'] }, async ({ request }) => {
    test.skip(rooms.length < 2, 'needs two rooms in the theater');
    const otherRoom = rooms[0].id === room.id ? rooms[1] : rooms[0];
    const res = await post(request, staffAuth(), 'ReportIncident', {
      theaterId, category: IncidentCategory.Seat, severity: IncidentSeverity.Low, title: uniqueName(PREFIX), roomId: otherRoom.id, seatId: seat.id,
    });
    expect(res.status).toBe(400);
  });

  test('a blank title is a 400 and an over-long one is rejected', async ({ request }) => {
    const blank = await post(request, staffAuth(), 'ReportIncident', { theaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: '' });
    expect(blank.status).toBe(400);
    const long = await post(request, staffAuth(), 'ReportIncident', { theaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: 'x'.repeat(201) });
    expect(long.status).toBe(400);
  });

  test('theater staff are pinned to their theater: another theater is 403 for list and report', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    test.skip(!otherTheaterId, 'needs a second theater');
    const list = await post(request, staffAuth(), 'GetIncidents', { pageIndex: 1, pageSize: 5, filters: { theaterId: otherTheaterId } });
    expect(list.status).toBe(403);
    const report = await post(request, staffAuth(), 'ReportIncident', {
      theaterId: otherTheaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: uniqueName(PREFIX),
    });
    expect(report.status).toBe(403);
  });

  test('an incident of another theater cannot be read or resolved by theater staff (403)', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    test.skip(!otherTheaterId, 'needs a second theater');
    const foreign = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
      theaterId: otherTheaterId, category: IncidentCategory.Other, severity: IncidentSeverity.Low, title: uniqueName(PREFIX),
    });
    expect(foreign.status).toBe(200);
    try {
      const read = await post(request, staffAuth(), 'GetIncident', { incidentId: foreign.body.id });
      expect(read.status).toBe(403);
      const resolve = await post(request, staffAuth(), 'ResolveIncident', { incidentId: foreign.body.id });
      expect(resolve.status).toBe(403);
    } finally {
      await post(request, adminAuth(), 'ResolveIncident', { incidentId: foreign.body.id, resolutionNote: 'e2e cleanup' });
    }
  });

  test('a customer token is refused by every incident endpoint (403) and no token is 401', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    const customer = customerAuth();
    for (const action of ['GetIncidents', 'ReportIncident', 'BlockSeat', 'BlockRoom', 'ResolveIncident']) {
      const res = await post(request, customer, action, { theaterId, pageIndex: 1, pageSize: 5, title: 'x', seatId: seat.id, roomId: room.id, incidentId: seat.id });
      expect(res.status, `${action} must be forbidden for a customer`).toBe(403);
    }
    const anonymous = await request.post(`${API_URL}/api/Cinema/GetIncidents`, { data: { pageIndex: 1, pageSize: 5 } });
    expect(anonymous.status()).toBe(401);
  });
});
