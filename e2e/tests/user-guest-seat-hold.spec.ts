import { expect } from './fixtures';
import { ANONYMOUS, CUSTOMER, SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { auth, cleanupAll, createShowTime, getSeats, pickSeats, seatLabel, type ShowTimeFixture } from './data';
import { HubClient, rawToken } from './signalr-client';
import { apiTest as test, addTickets, expectNoHorizontalScroll, openShowTimePanel, seatByLabel, selectSeats, smallTouchTargets } from './user-support';

// CinemaUser: seat holds for guests (not signed in) versus signed-in customers.
//
// Business rule proved (docs/en/01-business/business-rules.md section 1, BR-SEAT-10):
//   - a guest WATCHES the live seat map (the booking hub lets anyone join a room and receive lock events) but cannot
//     HOLD a seat: picking one shows a sign-in invitation that returns to the same showtime, because every hold needs
//     an owner. Without that, two guests could pick the same seat and only learn at payment.
//   - a signed-in customer still holds seats, with the 8-minute hold clock.
// Data: createShowTime() makes its own showtime through the admin API; the "other customer" is a plain hub connection
// authenticated as khach01 that locks one seat. Locks live in API memory only; the hub connection is closed in
// afterAll, which releases them, and cleanupAll removes the showtime.
// Left behind: nothing.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

let fx: ShowTimeFixture;
let labels: { held: string; free: string; heldId: string; freeId: string };
let other: HubClient | undefined;

test.describe('CinemaUser: guest seat holds', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000); // also covers waiting out the auth rate limit on the first login
    fx = await createShowTime(request, { minSeats: 30 });
    const [held, free] = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 2);
    labels = { held: seatLabel(held), free: seatLabel(free), heldId: held.id, freeId: free.id };
    // Another customer connects to the hub like the browser does and holds one seat.
    other = await HubClient.connect('/hubs/booking', rawToken(await auth(request, CUSTOMER)));
    await other.invoke('JoinRoom', fx.showTimeId, fx.roomId);
    await other.invoke('LockSeat', fx.showTimeId, fx.roomId, held.id);
  });

  test.afterAll(async ({ request }) => {
    await other?.close();
    expect(await cleanupAll(request), 'the e2e showtime is removed').toEqual([]);
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a guest sees the other customer\'s hold, but picking a seat asks them to sign in instead of holding it', { tag: ['@BR-SEAT-10'] }, async ({ page, request }) => {
    // ── Step 1 · The guest opens the showtime ───────────────────────────────
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);

    // Why: the guest's page is built from GetSeats, and the hub (open to guests) keeps it live afterwards.
    await expect(seatByLabel(page, labels.held), 'the seat another customer holds shows as held to a guest').toHaveClass(/locked/);

    // ── Step 2 · Live update reaches the guest without a reload ─────────────
    await other!.invoke('LockSeat', fx.showTimeId, fx.roomId, labels.freeId);
    await expect(seatByLabel(page, labels.free), 'a hold taken after the page opened reaches the guest through the hub').toHaveClass(/locked/);
    await other!.invoke('UnlockSeat', fx.showTimeId, fx.roomId, labels.freeId);
    await expect(seatByLabel(page, labels.free), 'a release reaches the guest too').not.toHaveClass(/locked/);

    // ── Step 3 · Picking a seat is an invitation to sign in, not a local pick ─
    await addTickets(page, 1);
    await expect(page.getByTestId('guest-login-prompt')).toBeHidden();
    await seatByLabel(page, labels.free).click();
    await expect(page.getByTestId('guest-login-prompt')).toBeVisible();
    await expect(seatByLabel(page, labels.free), 'the seat is NOT selected for a guest').not.toHaveClass(/selected/);
    await expect(page.locator('.order-hold'), 'no hold clock starts for a guest').toHaveCount(0);

    // Why: a local-only pick would let two guests choose the same seat; the server must see no hold from the guest.
    const view = (await getSeats(request, fx.showTimeId, fx.roomId)).find((s) => s.id === labels.freeId)!;
    expect(view.isLocked, 'the guest took no hold on the server').toBe(false);

    // ── Step 4 · Sign in brings the guest back to this showtime ─────────────
    await page.getByTestId('guest-login-prompt').getByRole('button').first().click();
    await expect(page).toHaveURL(/\/auth\/login\?returnUrl=/);
    expect(decodeURIComponent(new URL(page.url()).searchParams.get('returnUrl') ?? '')).toContain(`/movies/${fx.movieSlug}`);
  });

  test('the sign-in invitation fits a 360px phone: no sideways scroll, touch targets of 44px', { tag: ['@BR-SEAT-10'] }, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 1);
    await seatByLabel(page, labels.free).click();

    const prompt = page.getByTestId('guest-login-prompt');
    await expect(prompt).toBeVisible();
    await expectNoHorizontalScroll(page, 'seat panel with the guest sign-in invitation');
    expect(await smallTouchTargets(page, '[data-testid="guest-login-prompt"]'), 'buttons are at least 44px tall on a phone').toEqual([]);
  });

  test('a signed-in customer still holds the seat they pick, with the 8-minute clock', { tag: ['@BR-SEAT-10', '@BR-SEAT-09'] }, async ({ browser, request }) => {
    const context = await browser.newContext({ baseURL: USER_URL, storageState: SESSION.user });
    const page = await context.newPage();
    try {
      await blockExternalMedia(page);
      await openShowTimePanel(page, fx);
      await dismissSplashBanner(page);
      await addTickets(page, 1);
      await selectSeats(page, [labels.free]);

      await expect(page.getByTestId('guest-login-prompt'), 'a signed-in customer is never asked to sign in').toHaveCount(0);
      // Why: the hold clock mirrors SeatLockRegistry's 8-minute lifetime; it ticks down from just under 8:00.
      await expect(page.locator('.order-hold-time')).toHaveText(/^(8:00|7:5\d)$/);
      const view = (await getSeats(request, fx.showTimeId, fx.roomId)).find((s) => s.id === labels.freeId)!;
      expect(view.isLocked, 'the customer\'s hold is recorded on the server').toBe(true);
    } finally {
      await context.close(); // closing the page drops its hub connection, which releases the hold
    }
  });
});
