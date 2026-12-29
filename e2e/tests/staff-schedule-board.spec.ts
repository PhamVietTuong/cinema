import { test, expect, type Page } from './fixtures';
import { API_URL, SESSION, STAFF_URL, blockExternalMedia } from './helpers';
import { buyTicketsViaApi, cleanupAll, createShowTime, type ShowTimeFixture } from './data';
import {
  IncidentCategory, IncidentSeverity, STAFF_THEATER_SESSION, adminAuth, customerAuth, dayString, ensureStaffTheaterSession, forceEnglish, forgetTheater,
  post, presetTheater, roomsOf, staffAuth, staffUser, theatersOf, type Room,
} from './staff-helpers';

// CinemaStaff: schedule board (features.md "Schedule board", US-18, route /schedule).
// One row per room of the staff member's theater, one block per showtime of the chosen day with the sold seats against
// the capacity, plus the turnover buffer after it and the room status.
//
// Business rules proven (AC-18.1, AC-18.2, theater scoping, BR-SCHED-01):
//  · Every room of the theater is listed (even without showtimes) with its seat capacity and status.
//  · A showtime shows its movie, start-end time and sold/capacity; buying tickets raises "sold" without reloading the data.
//  · The day navigation (previous / next / today / date input) loads that day's showtimes only.
//  · Theater staff are pinned to their theater (another theater's board is 403); a customer is 403; anonymous is 401.
//  · A blocked room is visible on the board (status pill changes) and is back to normal after the unblock.
//
// Data: one showtime tomorrow in the staff theater with 2 tickets bought by khach01@ (deleted in afterAll with the invoices);
// the room block test blocks and always unblocks one room (the incident stays as a resolved history row).

test.use({ baseURL: STAFF_URL });

let theaterId: string;
let rooms: Room[];
let show: ShowTimeFixture;
let tomorrow: string;

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  await ensureStaffTheaterSession();
  theaterId = staffUser().theaterId as string;
  rooms = await roomsOf(request, adminAuth(), theaterId);
  const t = new Date();
  tomorrow = dayString(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1));
  show = await createShowTime(request, { roomId: rooms.find((r) => r.seatCount >= 20)?.id, dayOffset: 1, maxMinAge: 12 });
  await buyTicketsViaApi(request, { showTimeId: show.showTimeId, roomId: show.roomId, seatCount: 2 });
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'invoices and the showtime are removed').toEqual([]);
});

async function openBoard(page: Page, day?: string): Promise<void> {
  await page.goto('/schedule');
  await expect(page.locator('h1.ad-h1')).toHaveText(/schedule board/i);
  if (day) {
    const date = page.locator('input[type="date"]');
    await date.fill(day);
    await date.dispatchEvent('change');
  }
}

const roomRow = (page: Page, name: string) => page.locator('.board-row', { has: page.locator('.room-cell', { hasText: name }) });

test.describe('CinemaStaff: schedule board as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('every room of the theater is a row with its type, capacity and status; the legend explains the colours', { tag: ['@BR-SCHED-01'] }, async ({ page }) => {
    await openBoard(page);
    await expect(page.locator('.legend')).toContainText(/showtime/i);
    await expect(page.locator('.legend')).toContainText(/turnover buffer/i);
    for (const room of rooms) {
      const row = roomRow(page, room.name);
      await expect(row, `${room.name} must be listed even without showtimes`).toBeVisible();
      await expect(row.locator('.room-cell')).toContainText(new RegExp(`${room.seatCount}\\s+seats`));
      await expect(row.locator('.room-cell cl-status-pill')).toBeVisible();
    }
    // A time axis is drawn above the tracks.
    await expect(page.locator('.tick-label').first()).toBeVisible();
  });

  test('tomorrow shows the created showtime with its movie, time range and sold/capacity', { tag: ['@BR-SCHED-01'] }, async ({ page }) => {
    await openBoard(page, tomorrow);
    const block = roomRow(page, show.roomName).locator('.show', { hasText: show.movieTitle });
    await expect(block).toBeVisible();
    const start = show.startTime.slice(11, 16);
    await expect(block.locator('.show-time')).toContainText(start);
    // Why: sold comes from ONE grouped query over paid tickets (AC-18.1); we bought exactly 2.
    await expect(block.locator('.show-sold')).toHaveText(new RegExp(`^2/${show.seatCount}$`));
    await expect(roomRow(page, show.roomName).locator('.buffer').first()).toBeAttached();
  });

  /**
   * Our own block, not any block of that film. The block renders `HH:mm - HH:mm`, and the seeded catalog can
   * be running the same title on the day we assert it is absent - matching by title alone then reads a
   * seeded showtime as ours and the "no block of ours" assertions fail on a data coincidence.
   */
  const ourBlock = (page: Page) =>
    page.locator('.show', { hasText: show.movieTitle }).filter({ hasText: show.startTime.slice(11, 16) });

  test('a day without showtimes still lists the rooms but no showtime blocks of ours', async ({ page }) => {
    await openBoard(page, dayString(new Date(2020, 0, 6)));
    await expect(roomRow(page, rooms[0].name)).toBeVisible();
    await expect(ourBlock(page)).toHaveCount(0);
  });

  test('previous / next / today navigate the days and the date input follows', async ({ page }) => {
    await openBoard(page);
    const date = page.locator('input[type="date"]');
    const today = await date.inputValue();
    expect(today).toBe(dayString(new Date()));
    await page.getByRole('button', { name: /next day/i }).click();
    await expect(date).toHaveValue(tomorrow);
    await expect(roomRow(page, show.roomName).locator('.show', { hasText: show.movieTitle }).filter({ hasText: show.startTime.slice(11, 16) })).toBeVisible();
    await page.getByRole('button', { name: /previous day/i }).click();
    await expect(date).toHaveValue(today);
    await expect(ourBlock(page)).toHaveCount(0);
    await page.getByRole('button', { name: /next day/i }).click();
    await page.getByRole('button', { name: /^today$/i }).click();
    await expect(date).toHaveValue(today);
  });

  test('refresh picks up a new sale without leaving the page', { tag: ['@BR-SCHED-01'] }, async ({ page, request }) => {
    await openBoard(page, tomorrow);
    const sold = roomRow(page, show.roomName).locator('.show', { hasText: show.movieTitle }).locator('.show-sold');
    await expect(sold).toHaveText(new RegExp(`^2/`));
    await buyTicketsViaApi(request, { showTimeId: show.showTimeId, roomId: show.roomId, seatCount: 1, seats: undefined });
    await page.getByRole('button', { name: /refresh/i }).click();
    await expect(sold).toHaveText(new RegExp(`^3/${show.seatCount}$`));
  });

  test('a blocked room is flagged on the board and restored after the unblock', async ({ page, request }) => {
    const target = rooms[rooms.length - 1];
    await openBoard(page);
    const pill = roomRow(page, target.name).locator('.room-cell cl-status-pill');
    const before = (await pill.innerText()).trim();
    const incident = await post<{ id: string }>(request, adminAuth(), 'ReportIncident', {
      theaterId, category: IncidentCategory.Room, severity: IncidentSeverity.High, title: 'e2e-incident-board-block', roomId: target.id,
    });
    expect((await post(request, adminAuth(), 'BlockRoom', { theaterId, roomId: target.id, incidentId: incident.body.id })).status).toBe(200);
    try {
      await page.getByRole('button', { name: /refresh/i }).click();
      await expect(pill).not.toHaveText(before);
    } finally {
      expect((await post(request, adminAuth(), 'ResolveIncident', { incidentId: incident.body.id, resolutionNote: 'e2e', unblock: true })).status).toBe(200);
    }
    await page.getByRole('button', { name: /refresh/i }).click();
    await expect(pill).toHaveText(before);
  });
});

test.describe('CinemaStaff: schedule board as Admin', () => {
  test.use({ storageState: SESSION.staff });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('without a chosen theater the board asks for one and shows no rooms', async ({ page }) => {
    await forgetTheater(page);
    await openBoard(page);
    await expect(page.getByText(/pick a theater to continue/i)).toBeVisible();
    await expect(page.locator('.board-row')).toHaveCount(0);
  });

  test('the Admin sees the board of whichever theater he picks', async ({ page, request }) => {
    const other = (await theatersOf(request, adminAuth())).find((t) => t.id !== theaterId);
    test.skip(!other, 'needs a second theater');
    const otherRooms = await roomsOf(request, adminAuth(), other!.id);
    test.skip(otherRooms.length === 0, 'the other theater has no rooms');
    await presetTheater(page, other!.id);
    await openBoard(page);
    await expect(roomRow(page, otherRooms[0].name).first()).toBeVisible();
  });
});

test.describe('CinemaStaff: schedule board API scoping', () => {
  test('theater staff get their own board and 403 for another theater', { tag: ['@BR-STAFF-05'] }, async ({ request }) => {
    const own = await post<{ rooms: { roomId: string; showTimes: { showTimeId: string; sold: number }[] }[] }>(request, staffAuth(), 'GetScheduleBoard', { theaterId, date: tomorrow });
    expect(own.status).toBe(200);
    expect(own.body.rooms.map((r) => r.roomId).sort()).toEqual(rooms.map((r) => r.id).sort());
    const mine = own.body.rooms.flatMap((r) => r.showTimes).find((s) => s.showTimeId === show.showTimeId);
    expect(mine?.sold, 'sold seats of the showtime').toBeGreaterThanOrEqual(2);

    const other = (await theatersOf(request, adminAuth())).find((t) => t.id !== theaterId);
    const foreign = await post(request, staffAuth(), 'GetScheduleBoard', { theaterId: other?.id, date: tomorrow });
    expect(foreign.status).toBe(403);
  });

  test('a customer token is 403 and no token is 401 (AC-18.2)', { tag: ['@BR-STAFF-06'] }, async ({ request }) => {
    expect((await post(request, customerAuth(), 'GetScheduleBoard', { theaterId, date: tomorrow })).status).toBe(403);
    const anonymous = await request.post(`${API_URL}/api/Cinema/GetScheduleBoard`, { data: { theaterId, date: tomorrow } });
    expect(anonymous.status()).toBe(401);
  });
});
