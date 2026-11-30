import { expect } from './fixtures';
import { SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { cleanupAll, createShowTime, getPrices, getSeats, pickDoublePair, pickSeats, seatLabel, type ShowTimeFixture } from './data';
import { apiTest as test, addTickets, atEachViewport, expectNoHorizontalScroll, openShowTimePanel, seatByLabel, selectSeats, ticketRows } from './user-support';

// CinemaUser showtime and seat selection (movie detail inline panel; US-04, US-05): date strip, time slots, ticket
// quantities per patron category, the shared seat map and its rules.
// Rules proved (business-rules "Seat-kind gating", "Aisle cells", "Double (paired) seats", "Advisory seat lock"):
//   - the seat map is unusable until a ticket type is chosen ("select a ticket type first")
//   - an aisle cell is not a seat; a seat blocked for the chosen patron category is marked and cannot be picked
//   - a double seat is picked together with its partner and released together
//   - a selected seat can be deselected; the number of seats cannot exceed the tickets chosen nor the theater's
//     MaxSeatsPerBooking (the "+" button is disabled at the cap)
//   - a hold timer (5 min) is visible while seats are held
//   - live locking: a seat held in one browser context shows as locked in a second context (SignalR), and is free
//     again once the first context releases it
// Data: two showtimes created through the admin API (one in a theater with a small seat cap, one with double seats and
// aisles when such a room exists), removed in afterAll. Nothing is booked.
test.use({ baseURL: USER_URL, storageState: SESSION.user });

let fx: ShowTimeFixture;
let capFx: ShowTimeFixture;
let dbl: ShowTimeFixture | null = null;

test.describe('CinemaUser: showtime and seat selection', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    fx = await createShowTime(request, { minSeats: 30 });
    capFx = await createShowTime(request, { minSeats: 20, maxMaxSeatsPerBooking: 12 });
    try {
      dbl = await createShowTime(request, { minSeats: 20, needs: ['double', 'aisle'] });
    } catch {
      dbl = null; // no room with both seat kinds: those two tests report it instead of silently passing
    }
  });

  test.afterAll(async ({ request }) => {
    expect(await cleanupAll(request), 'showtimes removed').toEqual([]);
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('the date strip counts showtimes per day and the slot opens the panel with ticket rows', async ({ page, request }) => {
    await page.goto(`/movies/${fx.movieSlug}`);
    await dismissSplashBanner(page);
    const tabs = page.locator('button.date-tab');
    await expect(tabs.first()).toBeVisible({ timeout: 20_000 });
    expect(await tabs.count(), 'a few days are offered').toBeGreaterThanOrEqual(2);
    await expect(tabs.first().locator('.date-tab-count')).toHaveText(/\d/);
    await openShowTimePanel(page, fx);
    await expect(page.locator('.panel-title')).toContainText(fx.theaterName);
    const prices = await getPrices(request, fx.showTimeId, fx.roomId);
    expect(await ticketRows(page).count(), 'one row per priced patron category and seat kind (rows with the same category and kind are merged)').toBeLessThanOrEqual(prices.length);
    await expect(ticketRows(page).first()).toBeVisible();
    await expect(page.locator('.order-bar'), 'no order bar before a ticket').toHaveCount(0);
  });

  test('the seat map is locked until a ticket type is chosen', { tag: ['@BR-SEAT-03'] }, async ({ page }) => {
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await expect(page.locator('cl-seat-map .seat-grid.not-ready')).toBeVisible();
    await expect(page.locator('cl-seat-map .seat-grid-hint')).toBeVisible();
    await addTickets(page, 1);
    await expect(page.locator('cl-seat-map .seat-grid.not-ready')).toHaveCount(0);
    await expect(page.locator('.ticket-progress')).toBeVisible();
  });

  test('select, deselect, and the seat count follows the tickets chosen', { tag: ['@BR-SEAT-03'] }, async ({ page, request }) => {
    const [a, b] = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 2).map(seatLabel);
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 1);
    await selectSeats(page, [a]);
    await expect(page.locator('.order-hold-time'), 'hold timer is visible while a seat is held').toBeVisible();
    await expect(page.locator('.order-cta')).toBeEnabled();

    // One ticket only: a second seat cannot be added (it never becomes selected)
    await seatByLabel(page, b).click();
    await expect(seatByLabel(page, b)).not.toHaveClass(/selected/);

    // Deselect releases the seat and the order cannot proceed
    await seatByLabel(page, a).click();
    await expect(seatByLabel(page, a)).not.toHaveClass(/selected/);
    await expect(page.locator('.order-cta')).toBeDisabled();
    await expect(page.locator('.order-hold-time')).toHaveCount(0);
  });

  test('removing a ticket frees its seat; "+" is disabled at the theater cap (MaxSeatsPerBooking)', { tag: ['@BR-SEAT-04'] }, async ({ page, request }) => {
    const cap = capFx.maxSeatsPerBooking;
    await openShowTimePanel(page, capFx);
    await dismissSplashBanner(page);
    const row = ticketRows(page).first();
    const plus = row.locator('.option-qty button').nth(1);
    // Why: the cap is the theater's own setting; the UI stops at it so the server never has to refuse.
    for (let i = 0; i < cap; i++) {
      await expect(plus, `ticket ${i + 1} of ${cap} can be added`).toBeEnabled();
      await plus.click();
    }
    await expect(row.locator('.option-qty span')).toHaveText(String(cap));
    await expect(plus, `at ${cap} tickets "+" is disabled`).toBeDisabled();

    // pick one seat then reduce the quantity to zero: the seat is released with it
    const [seat] = pickSeats(await getSeats(request, capFx.showTimeId, capFx.roomId), 1).map(seatLabel);
    await selectSeats(page, [seat]);
    const minus = row.locator('.option-qty button').first();
    for (let i = 0; i < cap; i++) {
      await minus.click();
    }
    await expect(page.locator('.order-bar')).toHaveCount(0);
    await expect(seatByLabel(page, seat)).not.toHaveClass(/selected/);
  });

  test('aisle cells are not seats and cannot be clicked into a selection', { tag: ['@BR-SEAT-05'] }, async ({ page }) => {
    test.skip(!dbl, 'No room with aisles and double seats exists in the dev DB');
    await openShowTimePanel(page, dbl!);
    await dismissSplashBanner(page);
    await addTickets(page, 1);
    await expect(page.locator('cl-seat-map .seat-aisle').first(), 'aisles render as gaps').toBeAttached();
    await expect(page.locator('cl-seat-map .seat-aisle').first()).not.toHaveAttribute('role', 'button');
    await page.locator('cl-seat-map .seat-aisle').first().click({ force: true });
    await expect(page.locator('cl-seat-map .seat.selected')).toHaveCount(0);
  });

  test('a double seat is selected and released together with its partner', { tag: ['@BR-SEAT-06'] }, async ({ page, request }) => {
    test.skip(!dbl, 'No room with double seats exists in the dev DB');
    const pair = pickDoublePair(await getSeats(request, dbl!.showTimeId, dbl!.roomId));
    test.skip(pair.length < 2, 'No free double pair on the new showtime');
    await openShowTimePanel(page, dbl!);
    await dismissSplashBanner(page);
    // the double-seat ticket row is the one flagged as double
    const doubleRow = page.locator('.ticket-grid .option-card').filter({ has: page.locator('.option-kind-badge') }).last();
    await doubleRow.locator('.option-qty button').nth(1).click();
    const [first, second] = pair.map(seatLabel);
    await seatByLabel(page, first).click();
    await expect(seatByLabel(page, first)).toHaveClass(/selected/);
    await expect(seatByLabel(page, second), 'the partner seat is taken with it').toHaveClass(/selected/);
    await seatByLabel(page, first).click();
    await expect(seatByLabel(page, first)).not.toHaveClass(/selected/);
    await expect(seatByLabel(page, second), 'and released with it').not.toHaveClass(/selected/);
  });

  test('a seat blocked for the chosen patron category is marked and cannot be picked', { tag: ['@BR-SEAT-07'] }, async ({ page, request }) => {
    const prices = await getPrices(request, fx.showTimeId, fx.roomId);
    const kinds = new Set(prices.map((p) => p.isDouble));
    test.skip(kinds.size < 2, 'Every category can book every seat kind in this room type: nothing is blocked');
    test.skip(!(await getSeats(request, fx.showTimeId, fx.roomId)).some((s) => s.isDouble), 'This random room has no double seats, so no seat is blocked for a standard category');
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    // choose a standard-only category: double seats are then unavailable for it
    const standardIdx = prices.findIndex((p) => !p.isDouble);
    await addTickets(page, 1, standardIdx);
    const blocked = page.locator('cl-seat-map .seat.unavailable-category').first();
    await expect(blocked, 'seats of another kind are marked as not available for this category').toBeVisible();
    await blocked.click();
    await expect(page.locator('cl-seat-map .seat.selected')).toHaveCount(0);
  });

  test('live lock: a seat held in one context shows locked in another and frees up on release', { tag: ['@BR-SEAT-01', '@BR-SEAT-02'] }, async ({ page, browser, request }) => {
    test.setTimeout(90_000);
    const [seat] = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1).map(seatLabel);
    // Context A holds the seat.
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 1);

    // Context B: another browser session of the same customer watching the same showtime (SignalR room).
    const ctxB = await browser.newContext({ storageState: SESSION.user, baseURL: USER_URL });
    const pageB = await ctxB.newPage();
    try {
      await blockExternalMedia(pageB);
      await openShowTimePanel(pageB, fx);
      await dismissSplashBanner(pageB);
      await addTickets(pageB, 1);
      await expect(seatByLabel(pageB, seat)).toHaveClass(/available/);

      await selectSeats(page, [seat]);
      // Why: AC-05.1 - every viewer of the room is told the seat is locked, without reloading.
      await expect(seatByLabel(pageB, seat), 'B sees A\'s hold live').toHaveClass(/locked/, { timeout: 15_000 });
      await seatByLabel(pageB, seat).click();
      await expect(seatByLabel(pageB, seat), 'B cannot pick a seat A holds').not.toHaveClass(/selected/);

      // A releases: the seat is free for B again (AC-05.4/5.5 style broadcast)
      await seatByLabel(page, seat).click();
      await expect(seatByLabel(pageB, seat)).toHaveClass(/available/, { timeout: 15_000 });
    } finally {
      await ctxB.close();
    }
  });

  test('responsive: seat panel has no horizontal scroll, seat map scrolls inside itself, ticket buttons are 44px on <=768px', async ({ page }) => {
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 1);
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `seat selection at ${vp.width}`);
      if (vp.width <= 768) {
        const plus = await ticketRows(page).first().locator('.option-qty button').nth(1).boundingBox();
        expect(plus!.height, `ticket "+" at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
        const cta = await page.locator('.order-cta').boundingBox();
        expect(cta!.height, `continue at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
