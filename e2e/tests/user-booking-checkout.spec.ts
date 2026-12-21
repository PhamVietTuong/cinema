import { expect } from './fixtures';
import { CUSTOMER, SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import {
  auth, callOk, cleanupAll, createShowTime, deliverIpn, getSeats, ipnCode, parseRedirect, pickSeats, seatLabel, trackInvoice,
  type ShowTimeFixture,
} from './data';
import { apiTest as test, addTickets, atEachViewport, expectNoHorizontalScroll, openShowTimePanel, selectSeats } from './user-support';

// CinemaUser main booking flow, end to end through the real UI and the real API:
//   movie -> showtime -> ticket quantities -> seats -> (snack) -> checkout -> Pay -> redirect to VNPay sandbox ->
//   signed IPN -> payment-return success with one QR per ticket -> the profile lists the ticket.
// Business rules proved (docs/en/01-business/business-rules.md):
//   - callback-authoritative payment: the browser redirect/return NEVER marks an invoice Paid; only the signed IPN does
//   - vnp_Amount = VND x 100 and equals the total the checkout showed; vnp_TxnRef starts with the invoice id (N format)
//   - an online booking starts Pending and holds its seats; the 8-minute hold timer is visible and, once expired,
//     disables Pay (hold expiry); the age confirmation is required for a film with MinAge >= 13
//   - an out-of-stock combo cannot be added and a server stock error is shown as such
// Data: createShowTime() creates its own upcoming showtimes (the dev DB has none) through the admin API; customer is
// khach01. Every invoice the UI creates is tracked and removed in afterAll together with the showtimes (cleanupAll).
// Left behind: audit rows and the loyalty points the paid invoice earned (not removable).
test.use({ baseURL: USER_URL, storageState: SESSION.user });

const VNPAY_STUB = { status: 200, contentType: 'text/html', body: '<h1>VNPay sandbox (e2e stub)</h1>' };

let fx: ShowTimeFixture;
let gated: ShowTimeFixture;
let seatsA: string[] = []; // adjacent free seats used by the tests, taken from the live map

test.describe('CinemaUser: booking checkout and payment', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    fx = await createShowTime(request, { minSeats: 30 });
    gated = await createShowTime(request, { minMinAge: 13, maxMinAge: 18, minSeats: 30 });
    seatsA = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 2).map(seatLabel);
  });

  test.afterAll(async ({ request }) => {
    const problems = await cleanupAll(request);
    expect(problems, 'e2e invoices and showtimes are removed').toEqual([]);
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.route('https://sandbox.vnpayment.vn/**', (route) => route.fulfill(VNPAY_STUB));
  });

  /** Walks movie -> showtime -> tickets -> seats -> continue; returns the labels picked. */
  async function toCheckout(page: import('@playwright/test').Page, show: ShowTimeFixture, labels: string[]): Promise<void> {
    await openShowTimePanel(page, show);
    await dismissSplashBanner(page);
    await addTickets(page, labels.length);
    await selectSeats(page, labels);
    await page.locator('.order-cta').click();
    await expect(page).toHaveURL(/\/booking\/checkout/);
    await expect(page.locator('.confirm-btn')).toBeVisible();
  }

  /** Clicks Pay and captures the redirect to the VNPay sandbox (stubbed so the browser stays on a page we control). */
  async function pay(page: import('@playwright/test').Page): Promise<{ url: string; invoiceId: string; txnRef: string; amount: number }> {
    const redirected = page.waitForRequest((r) => new URL(r.url()).hostname === 'sandbox.vnpayment.vn' && r.isNavigationRequest());
    await page.locator('.confirm-btn').click();
    const url = (await redirected).url();
    const { txnRef, amount, params } = parseRedirect(url);
    const returnUrl = new URL(params.vnp_ReturnUrl);
    const invoiceId = returnUrl.searchParams.get('invoiceId')!;
    trackInvoice(invoiceId);
    return { url, invoiceId, txnRef, amount };
  }

  async function invoiceStatus(request: import('@playwright/test').APIRequestContext, invoiceId: string): Promise<number> {
    const inv = await callOk<{ status: number }>(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, CUSTOMER), params: { id: invoiceId } });
    return inv.status;
  }

  test('happy path: choose, pay, redirect to VNPay, signed IPN, success page with QR, ticket in profile', { tag: ['@BR-PAY-01', '@BR-PAY-03'] }, async ({ page, request }) => {
    test.setTimeout(120_000); // a full booking walk plus the polling return page

    // ── Step 1 · Showtime, tickets and seats ────────────────────────────────
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await expect(page.locator('.order-bar'), 'no order bar before any ticket is chosen').toHaveCount(0);
    await addTickets(page, 2);
    await expect(page.locator('.order-cta'), 'two tickets chosen but no seat yet: cannot continue').toBeDisabled();
    await selectSeats(page, seatsA);

    // Why: the seat hold timer must be visible while seats are held (8 min advisory lock).
    await expect(page.locator('.order-hold-time')).toBeVisible();
    await expect(page.locator('.order-hold-time')).toHaveText(/^\d{1,2}:\d{2}$/);
    await expect(page.locator('.order-cta')).toBeEnabled();

    // ── Step 2 · Optional snack ─────────────────────────────────────────────
    const food = page.locator('.food-card:not(.sold-out)').first();
    const hasFood = (await food.count()) > 0;
    if (hasFood) {
      await food.locator('.option-qty button').nth(1).click();
      await expect(food.locator('.option-qty span')).toHaveText('1');
    }

    // ── Step 3 · Checkout summary ───────────────────────────────────────────
    // The summary is the server's quote (QuoteBooking, the same composition CreateBooking commits): wait for it before reading.
    const quoted = page.waitForResponse((r) => r.url().includes('/api/Payment/QuoteBooking') && r.ok());
    await page.locator('.order-cta').click();
    await expect(page).toHaveURL(/\/booking\/checkout/);
    const quote = (await (await quoted).json()) as { finalAmount: number; totalAmount: number; discountAmount: number; appliedPromotionTitle?: string };
    await expect(page.locator('.seat-codes')).toContainText(seatsA[0]);
    await expect(page.locator('.seat-codes')).toContainText(seatsA[1]);
    await expect(page.locator('.summary-title')).toContainText(fx.movieTitle);
    await expect(page.locator('.hold-chip b')).toHaveText(/^\d{1,2}:\d{2}$/);
    const shownTotal = Number((await page.locator('.total-block .total-amount').innerText()).replace(/\D/g, ''));
    expect(shownTotal, 'the checkout shows a payable total').toBeGreaterThan(0);
    test.info().annotations.push({ type: 'shown-total', description: String(shownTotal) + ' food=' + hasFood });
    // Why: only VNPay is offered (features.md "Payment gateway"); it is the active method.
    await expect(page.locator('.method-row')).toHaveCount(1);
    await expect(page.locator('.method-row.active')).toBeVisible();

    // ── Step 4 · Pay: redirect to the VNPay sandbox with the right amount and reference ──
    const redirect = await pay(page);
    expect(new URL(redirect.url).hostname).toBe('sandbox.vnpayment.vn');
    const params = new URL(redirect.url).searchParams;
    const inv = await callOk<{ totalAmount: number; discountAmount: number; finalAmount: number; foods?: unknown[] }>(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, CUSTOMER), params: { id: redirect.invoiceId } });
    test.info().annotations.push({ type: 'invoice', description: JSON.stringify({ shownTotal, total: inv.totalAmount, discount: inv.discountAmount, final: inv.finalAmount, foods: inv.foods?.length, hasFood }) });
    expect(Number(params.get('vnp_Amount')), 'vnp_Amount is the invoice final amount x 100').toBe(inv.finalAmount * 100);
    // Why (AC-06.9): the summary IS the amount the gateway is asked for. It used to show the list price while VNPay charged the
    // invoice amount after an auto-apply promotion (seen: summary 249,400, VNPay 145,000). Now they are equal, and the quote
    // that produced the summary names the promotion when one applied.
    expect(shownTotal, `summary equals the charge (invoice: total ${inv.totalAmount}, discount ${inv.discountAmount}, final ${inv.finalAmount})`).toBe(inv.finalAmount);
    expect(quote.finalAmount, 'the quote equals the invoice the booking created').toBe(inv.finalAmount);
    if (quote.appliedPromotionTitle) {
      expect(quote.discountAmount, 'a named promotion has a discount').toBeGreaterThan(0);
    }
    expect(redirect.txnRef, 'vnp_TxnRef = invoice id (N format, 32 chars) + attempt suffix').toMatch(/^[0-9a-f]{32}.+/i);
    expect(redirect.txnRef.slice(0, 32)).toBe(redirect.invoiceId.replace(/-/g, '').toLowerCase());

    // ── Step 5 · The redirect alone does NOT pay (callback-authoritative) ───
    expect(await invoiceStatus(request, redirect.invoiceId), 'still Pending until the signed IPN').toBe(0);

    // ── Step 6 · Signed IPN marks it Paid ───────────────────────────────────
    const ipn = await deliverIpn(request, { txnRef: redirect.txnRef, amount: redirect.amount });
    expect(await ipnCode(ipn)).toBe('00');
    expect(await invoiceStatus(request, redirect.invoiceId)).toBe(1);

    // ── Step 7 · Return page: success, one QR per ticket ────────────────────
    await page.goto(`/booking/payment-return?invoiceId=${redirect.invoiceId}&vnp_ResponseCode=00`);
    await expect(page.locator('.ticket-code')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.success-icon')).toBeVisible();
    await expect(page.locator('cl-qr-code'), 'one QR code per ticket').toHaveCount(2);
    for (const label of seatsA) {
      await expect(page.locator('.ticket-seats-row, .qr-seat').first()).toBeVisible();
      await expect(page.locator('.return-page')).toContainText(label);
    }
    const code = (await page.locator('.ticket-code').innerText()).trim();

    // ── Step 8 · The ticket is in the customer's profile ────────────────────
    await page.locator('.return-actions button').first().click();
    await expect(page).toHaveURL(/\/profile/);
    // The history table lists movie, time and seats (not the invoice code): find the row by movie and both seats.
    expect(code).toMatch(/^CIN/);
    await page.locator('.pl-nav button').nth(1).click();
    const row = page.locator('.pl-table tbody tr:not(.pl-eticket-row)').filter({ hasText: fx.movieTitle }).filter({ hasText: seatsA[0] }).filter({ hasText: seatsA[1] }).first();
    await expect(row, 'the paid booking is in the history').toBeVisible({ timeout: 20_000 });
  });

  test('browser return WITHOUT an IPN shows pending, never paid; a late IPN then completes it', { tag: ['@BR-PAY-01'] }, async ({ page, request }) => {
    test.setTimeout(150_000); // the return page polls up to 15 x 2 s before it gives up
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 2, seatsA).map(seatLabel);
    await toCheckout(page, fx, labels);
    const redirect = await pay(page);

    // ── Step 1 · Visitor comes back from VNPay claiming success, no IPN yet ─
    await page.goto(`/booking/payment-return?invoiceId=${redirect.invoiceId}&vnp_ResponseCode=00`);
    await expect(page.locator('.return-title').first()).toBeVisible();
    // Why: AC-08.1/08.2: the server refuses the browser-driven confirm for a real gateway, so the page must not
    // celebrate. Give the first polls time to run and prove nothing turned into a success.
    await expect(page.locator('.success-icon')).toHaveCount(0);
    await expect.poll(() => invoiceStatus(request, redirect.invoiceId), { timeout: 6_000 }).toBe(0);
    await expect(page.locator('.ticket-code')).toHaveCount(0);

    // ── Step 2 · The IPN arrives while the page is still polling ────────────
    const ipn = await deliverIpn(request, { txnRef: redirect.txnRef, amount: redirect.amount });
    expect(await ipnCode(ipn)).toBe('00');
    await expect(page.locator('.ticket-code'), 'the polling page picks the Paid invoice up').toBeVisible({ timeout: 30_000 });
    await expect(page.locator('cl-qr-code')).toHaveCount(2);
  });

  test('return with a failed VNPay code shows "not completed" at once and leaves the invoice Pending', { tag: ['@BR-PAY-01'] }, async ({ page, request }) => {
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, seatsA).map(seatLabel);
    await toCheckout(page, fx, labels);
    const redirect = await pay(page);
    await page.goto(`/booking/payment-return?invoiceId=${redirect.invoiceId}&vnp_ResponseCode=24`);
    // Why: AC-08.0 - code 24 (customer cancelled) means no money moved: no 30 s polling, no success.
    await expect(page.locator('.return-title')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.success-icon, cl-qr-code')).toHaveCount(0);
    expect(await invoiceStatus(request, redirect.invoiceId)).toBe(0);
    // A failed IPN is acknowledged (RspCode 00) but the invoice must not become Paid.
    const failed = await deliverIpn(request, { txnRef: redirect.txnRef, amount: redirect.amount, responseCode: '24' });
    expect(await ipnCode(failed)).toBe('00');
    expect(await invoiceStatus(request, redirect.invoiceId)).not.toBe(1);
  });

  test('payment-return without an invoice id falls back to the pending message', async ({ page }) => {
    await page.goto('/booking/payment-return');
    await expect(page.locator('.return-title')).toBeVisible();
    await expect(page.locator('.success-icon, cl-qr-code')).toHaveCount(0);
  });

  // Pilot finding U1/U2: on a phone the seat map can be wider than the screen and the seats were 28px.
  test('phone: the swipe hint matches the overflow, and every seat has a 44px touch area', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 1);
    const overflows = await page.locator('.seat-grid').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    await expect(page.locator('.seat-scroll-hint'), 'the hint is shown exactly when part of the room is hidden').toHaveCount(overflows ? 1 : 0);
    const seat = page.locator('.seat.available').first();
    await seat.scrollIntoViewIfNeeded();
    const box = (await seat.boundingBox())!;
    expect(box.height + 6, 'seat height plus its touch margin reaches 44px').toBeGreaterThanOrEqual(44);
    // The extra touch margin is a pseudo-element, so probe it: a point 2px outside each side must still hit this seat.
    const probes = [
      { x: box.x + box.width / 2, y: box.y - 2 }, { x: box.x + box.width / 2, y: box.y + box.height + 2 },
      { x: box.x - 2, y: box.y + box.height / 2 }, { x: box.x + box.width + 2, y: box.y + box.height / 2 },
    ];
    for (const p of probes) {
      expect(await seat.evaluate((el, pt) => document.elementFromPoint(pt.x, pt.y) === el, p), `a tap at ${Math.round(p.x)},${Math.round(p.y)} lands on the seat`).toBe(true);
    }
    await expectNoHorizontalScroll(page, 'booking panel at 360');
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('.seat-scroll-hint'), 'no swipe hint when the whole room fits').toHaveCount(0);
  });

  test('hold expiry disables Pay and tells the customer to pick seats again', { tag: ['@BR-SEAT-02'] }, async ({ page, request }) => {
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, seatsA).map(seatLabel);
    await page.clock.install(); // time keeps flowing; we jump it past the 15-minute checkout hold below
    await toCheckout(page, fx, labels);
    await expect(page.locator('.confirm-btn')).toBeEnabled();
    await page.clock.runFor('15:01'); // the checkout hold is 15 minutes (the pending-invoice hold); tick it so the 1 s countdown reaches 0
    await expect(page.locator('.hold-chip.expired'), 'the hold chip turns to expired').toBeVisible();
    await expect(page.locator('.hold-expired-note')).toBeVisible();
    await expect(page.locator('.confirm-btn'), 'Pay is disabled once the hold is over').toBeDisabled();
    // Why: after a few seconds the customer is sent back to the movie page to restart (nothing left to pay for).
    await page.clock.runFor('00:05');
    await expect(page, 'sent back to the movie page after the hold expired').not.toHaveURL(/\/booking\/checkout/);
  });

  test('age confirmation is required for a film with an age restriction', { tag: ['@BR-AGE-01'] }, async ({ page, request }) => {
    const seats = pickSeats(await getSeats(request, gated.showTimeId, gated.roomId), 1).map(seatLabel);
    let bookings = 0;
    page.on('request', (r) => {
      if (r.url().includes('/api/Payment/CreateBooking')) {
        bookings++;
      }
    });
    await toCheckout(page, gated, seats);
    const box = page.locator('#age-confirm');
    await expect(box, `${gated.movieTitle} has MinAge ${gated.minAge}: the checkbox is shown`).toBeVisible();
    await expect(box).not.toBeChecked();

    // ── Step 1 · Pay without ticking: refused client-side, nothing is created ──
    await page.locator('.confirm-btn').click();
    await expect(page.locator('.error-banner')).toBeVisible();
    await expect(page.locator('.age-confirm--missing')).toBeVisible();
    expect(bookings, 'no booking request was sent').toBe(0);

    // ── Step 2 · Tick and pay: the booking goes through to the gateway ─────
    await box.check();
    const redirect = await pay(page);
    expect(bookings).toBe(1);
    // Why: the attestation is audited server-side in the same transaction as the invoice (business-rules "Age attestation record").
    expect(await invoiceStatus(request, redirect.invoiceId)).toBe(0);
  });

  test('a film without an age restriction shows no age checkbox', async ({ page, request }) => {
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, seatsA).map(seatLabel);
    await toCheckout(page, fx, labels);
    await expect(page.locator('#age-confirm')).toHaveCount(0);
  });

  test('an out-of-stock item or combo is not offered; a server stock refusal shows an error banner and keeps Pay usable', { tag: ['@BR-FOOD-01'] }, async ({ page, request }) => {
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, seatsA).map(seatLabel);
    // The stock level is dev data we must not mutate, so the food list is stubbed: the first entry is sold out.
    let soldOutName = '';
    let expectedCards = 0;
    await page.route('**/api/Cinema/GetFoodAndDrinks', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      const results = body.results?.length ? body.results : [{ id: '11111111-1111-1111-1111-111111111111', name: 'e2e combo', price: 50000, isAvailable: true }];
      results[0].isOutOfStock = true;
      results[0].isAvailable = true;
      soldOutName = results[0].name;
      expectedCards = results.filter((f: { isAvailable: boolean; isOutOfStock?: boolean }) => f.isAvailable && !f.isOutOfStock).length;
      await route.fulfill({ response: res, json: { ...body, results } });
    });
    await page.route('**/api/Payment/CreateBooking', (route) => route.fulfill({ status: 400, contentType: 'text/plain', body: 'Food e2e combo is out of stock.' }));
    const foodsLoaded = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetFoodAndDrinks'), { timeout: 15_000 });
    await openShowTimePanel(page, fx);
    await foodsLoaded;
    await dismissSplashBanner(page);
    // A sold-out item or combo (a combo is out when any component runs short) is not listed at all, so it cannot be added.
    // Waiting for the response first keeps this from passing vacuously before the list has rendered.
    await expect(page.locator('.food-card').filter({ hasText: soldOutName }), 'the sold-out entry is hidden').toHaveCount(0);
    await expect(page.locator('.food-card'), 'every in-stock entry is still offered').toHaveCount(expectedCards);

    // The server is the authority: when it still reports a stock problem at checkout, the banner says so.
    await addTickets(page, 1);
    await selectSeats(page, labels);
    await page.locator('.order-cta').click();
    await page.locator('.confirm-btn').click();
    await expect(page.locator('.error-banner').first()).toBeVisible();
    // NOT REPRODUCED: an earlier note claimed the server's stock text never reaches the banner, but no stock error can be produced on
    // this database (TrackInventory is off for every theater), so the out-of-stock variant (inventory_2 icon, stockProblem) is a
    // coverage gap here, not a confirmed bug. Revisit when a theater tracks inventory.
    test.info().annotations.push({ type: 'coverage-gap', description: 'stock error banner needs a theater with TrackInventory on' });
    await expect(page.locator('.confirm-btn'), 'the customer can retry after fixing the cart').toBeEnabled();
  });

  test('checkout without a cart (direct visit) does not crash and returns to seat selection', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/booking/checkout');
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
    expect(new URL(page.url()).pathname, 'no order in memory: not a blank checkout').not.toBe('/booking/checkout');
  });

  test('responsive: checkout has no horizontal scroll and 44px Pay at 360/768/1024', async ({ page, request }) => {
    const labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, seatsA).map(seatLabel);
    await toCheckout(page, fx, labels);
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `checkout at ${vp.width}`);
      const pay = await page.locator('.confirm-btn').boundingBox();
      expect(pay, 'Pay stays reachable').toBeTruthy();
      if (vp.width <= 768) {
        expect(pay!.height, `Pay touch target at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
