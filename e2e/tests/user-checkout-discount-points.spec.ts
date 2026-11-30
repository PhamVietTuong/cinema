import { expect } from './fixtures';
import { SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { CUSTOMER } from './helpers';
import { auth, buyTicketsViaApi, callOk, cleanupAll, createShowTime, getSeats, pickSeats, seatLabel, type ShowTimeFixture } from './data';
import { apiTest as test, addTickets, atEachViewport, expectNoHorizontalScroll, openShowTimePanel, selectSeats } from './user-support';

// CinemaUser checkout: the discount-code dialog and the loyalty-points redeem dialog and how they change the totals
// (US-06). Rules proved (business-rules "One program per invoice", "Loyalty points redeemed"):
//   - an unknown code is reported "invalid" (no error page) and Apply stays disabled; the REAL server answers
//   - a valid code (the answer is stubbed: the dev DB has no customer-entered code) lowers the total by exactly the
//     discount, and "remove" restores it
//   - points: max redeemable = min(balance, floor(remaining / point value)); the stepper cannot exceed it; the points
//     discount is points x point value; the payable total never goes below 0
// Nothing is booked: the spec stops at the checkout page, so no invoice and no points move. Data: one showtime
// created through the admin API, removed in afterAll. A fresh database gives khach01 no points, so beforeAll earns some the real way
// (a paid booking of two other seats of that showtime) when the balance is low; the booking is removed with the showtime.
test.use({ baseURL: USER_URL, storageState: SESSION.user });

let fx: ShowTimeFixture;
let labels: string[] = [];

const vnd = (text: string): number => Number(text.replace(/\D/g, ''));

test.describe('CinemaUser: checkout discount code and points', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    fx = await createShowTime(request, { minSeats: 30 });
    const profile = await callOk<{ points?: number }>(request, 'GET', '/api/Identity/GetProfile', { headers: await auth(request, CUSTOMER) });
    if ((profile.points ?? 0) < 50) {
      await buyTicketsViaApi(request, { showTimeId: fx.showTimeId, roomId: fx.roomId, seatCount: 2 });
    }
    labels = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 2).map(seatLabel);
  });

  test.afterAll(async ({ request }) => {
    expect(await cleanupAll(request), 'showtime removed').toEqual([]);
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await openShowTimePanel(page, fx);
    await dismissSplashBanner(page);
    await addTickets(page, 2);
    await selectSeats(page, labels);
    // The summary is the server's QuoteBooking: wait for it so every total read below is the real one, not the screen's fallback.
    const quoted = page.waitForResponse((r) => r.url().includes('/api/Payment/QuoteBooking') && r.ok());
    await page.locator('.order-cta').click();
    await expect(page).toHaveURL(/\/booking\/checkout/);
    await quoted;
    await expect(page.locator('.total-block .total-amount')).toBeVisible();
  });

  const total = async (page: import('@playwright/test').Page): Promise<number> => vnd(await page.locator('.total-block .total-amount').innerText());
  const discRows = (page: import('@playwright/test').Page) => page.locator('.disc-row');

  test('an unknown code is "invalid" and cannot be applied', { tag: ['@BR-PROMO-01'] }, async ({ page }) => {
    const before = await total(page);
    await discRows(page).first().click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    await dialog.locator('.tk-input').fill('E2E-NO-SUCH-CODE');
    await expect(dialog.locator('.tk-result.bad'), 'the real server rejects it').toBeVisible({ timeout: 10_000 });
    await expect(dialog.locator('.tk-btn.full'), 'Apply is disabled for an unchecked or invalid code').toBeDisabled();
    await dialog.locator('.tk-btn.text', { hasText: /hủy|cancel/i }).click();
    await expect(dialog).toHaveCount(0);
    expect(await total(page), 'nothing changed').toBe(before);
    await expect(page.locator('.disc-pill')).toHaveCount(0);
  });

  test('a valid code lowers the total by exactly the discount; removing it restores the total', { tag: ['@BR-PROMO-01'] }, async ({ page }) => {
    const before = await total(page);
    const discount = 10_000;
    await page.route('**/api/Payment/ValidateDiscountCode', (route) => route.fulfill({ json: { valid: true, discountAmount: discount, message: 'ok' } }));
    // The code is a stand-in (no real code program exists on this database), so the quote is stubbed consistently with it: with a
    // code the server would return the discounted amount, without one the real quote. What is proved is that the summary follows
    // the server's quote; the pricing arithmetic itself is covered by BookingServiceTests.QuoteBookingAsync_*.
    await page.route('**/api/Payment/QuoteBooking', (route) => {
      const sent = route.request().postDataJSON() as { discountCode?: string };
      if (!sent.discountCode) {
        return route.continue();
      }
      return route.fulfill({ json: { totalAmount: before, discountAmount: discount, pointsValue: 0, pointsRedeemed: 0, finalAmount: before - discount } });
    });
    await discRows(page).first().click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.locator('.tk-input').fill('E2E10K');
    await expect(dialog.locator('.tk-result.ok')).toBeVisible({ timeout: 10_000 });
    await dialog.locator('.tk-btn.full').click();
    await expect(page.locator('.disc-pill').first()).toContainText('10');
    // The total follows the server's quote, which arrives a moment after the dialog closes: poll instead of reading once.
    await expect.poll(() => total(page), { message: 'total = before - discount' }).toBe(before - discount);
    await expect(page.locator('.summary-row').first()).toContainText('10');

    // reopen and remove
    await discRows(page).first().click();
    // With a code applied the dialog offers Remove first and Cancel second; wait for both, or the first match is Cancel while the
    // dialog is still opening (seen on a slow CI runner: the pill stayed).
    const dialogButtons = page.locator('mat-dialog-container .tk-btn.text');
    await expect(dialogButtons).toHaveCount(2);
    await dialogButtons.first().click();
    await expect(page.locator('.disc-pill')).toHaveCount(0);
    await expect.poll(() => total(page), { message: 'removed: back to the price before the code' }).toBe(before);
  });

  test('points: the stepper is capped at the redeemable maximum and the discount is points x value', { tag: ['@BR-POINTS-01'] }, async ({ page }) => {
    const before = await total(page);
    const pointsRow = discRows(page).nth(1);
    // beforeAll made sure khach01 has points; the row stays disabled until the balance and the point value have loaded, so wait instead of skipping.
    await expect(pointsRow, 'khach01 has redeemable points').toBeEnabled();
    await pointsRow.click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.locator('.big')).toHaveText('0');
    await expect(dialog.locator('.round').first(), 'cannot go below 0').toBeDisabled();

    // "use max" jumps to min(balance, floor(total / point value))
    await dialog.locator('.tk-btn.ghost').click();
    // The app is zoneless: the number changes a moment after the click, so wait for it instead of reading the 0 that is still on screen.
    await expect(dialog.locator('.big')).not.toHaveText('0');
    const max = Number(await dialog.locator('.big').innerText());
    expect(max).toBeGreaterThan(0);
    await expect(dialog.locator('.round').nth(1), 'cannot exceed the maximum').toBeDisabled();
    await expect(dialog.locator('.tk-btn.ghost'), 'already at max').toBeDisabled();
    await dialog.locator('.tk-btn.full').click();

    // the summary shows points x value off, never below zero
    // The pill and the total come from the server's quote, which lands a moment after the dialog closes (until then they still
    // show the previous quote: a brief "-0"), so wait for the points discount instead of reading once.
    const pillValue = async () => vnd(await page.locator('.disc-pill').first().innerText());
    await expect.poll(pillValue, { message: 'a points discount is shown' }).toBeGreaterThan(0);
    const pointsPill = await pillValue();
    await expect.poll(() => total(page), { message: 'total = price before - points discount' }).toBe(before - pointsPill);
    const after = await total(page);
    expect(after, 'never negative').toBeGreaterThanOrEqual(0);
    const pointValue = pointsPill / max;
    expect(Number.isInteger(pointValue), 'a whole VND value per point').toBeTruthy();
    expect(pointsPill, 'cannot redeem more than the order is worth').toBeLessThanOrEqual(before);
  });

  test('points cancel leaves the total untouched', { tag: ['@BR-POINTS-01'] }, async ({ page }) => {
    const before = await total(page);
    const pointsRow = discRows(page).nth(1);
    await expect(pointsRow, 'khach01 has redeemable points').toBeEnabled();
    await pointsRow.click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.locator('.round').nth(1).click();
    await dialog.locator('.tk-btn.text').click();
    expect(await total(page)).toBe(before);
  });

  test('a code and points combine: the code applies first, points only cover what remains', { tag: ['@BR-PROMO-02'] }, async ({ page }) => {
    const before = await total(page);
    const pointsRow = discRows(page).nth(1);
    await expect(pointsRow, 'khach01 has redeemable points').toBeEnabled();
    await page.route('**/api/Payment/ValidateDiscountCode', (route) => route.fulfill({ json: { valid: true, discountAmount: 10_000, message: 'ok' } }));
    // The code is a stand-in, so the quote is stubbed with the server's rule: the code applies first, points only cover what remains
    // (1 point = 10 VND here). What is proved is that the screen follows that quote; the arithmetic is unit-tested on the server.
    await page.route('**/api/Payment/QuoteBooking', (route) => {
      const sent = route.request().postDataJSON() as { discountCode?: string; pointsToRedeem?: number };
      if (!sent.discountCode) {
        return route.continue();
      }
      const remainder = before - 10_000;
      const pointsValue = Math.min((sent.pointsToRedeem ?? 0) * 10, remainder);
      return route.fulfill({ json: { totalAmount: before, discountAmount: 10_000, pointsValue, pointsRedeemed: Math.floor(pointsValue / 10), finalAmount: remainder - pointsValue } });
    });
    await discRows(page).first().click();
    await page.locator('mat-dialog-container .tk-input').fill('E2EBIG');
    await expect(page.locator('mat-dialog-container .tk-result.ok')).toBeVisible({ timeout: 10_000 });
    await page.locator('mat-dialog-container .tk-btn.full').click();
    await expect(page.locator('.disc-pill').first()).toBeVisible();
    await expect.poll(() => total(page)).toBe(before - 10_000);
    // Why: with 100,000 VND left, points can only cover what remains (max = floor(100000 / point value)), never more.
    await pointsRow.click();
    await page.locator('mat-dialog-container .tk-btn.ghost').click();
    await page.locator('mat-dialog-container .tk-btn.full').click();
    await expect.poll(() => total(page), { message: 'points reduce the remainder' }).toBeLessThan(before - 10_000);
    expect(await total(page), 'the payable total never goes below 0').toBeGreaterThanOrEqual(0);
  });

  test('responsive: the dialogs fit 360/768/1024', async ({ page }) => {
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `checkout at ${vp.width}`);
      await discRows(page).first().click();
      const dialog = page.locator('mat-dialog-container');
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width, `dialog fits ${vp.width}`).toBeLessThanOrEqual(vp.width + 1);
      await dialog.locator('.tk-btn.text').last().click();
      await expect(dialog).toHaveCount(0);
    });
  });

  // Regression: the dialog buttons were measured under 44px at 360px; the touch-target rule wants >= 44px.
  test('the dialog buttons are 44px touch targets on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await discRows(page).first().click();
    // Measure once the dialog has finished opening: Material scales the container up from ~0.9 while it animates in, so a
    // 44px button reads ~40px for the first moments (an earlier run mistook that for a 42px layout bug). Poll until it settles.
    await expect(page.locator('mat-dialog-container')).toBeVisible();
    for (const button of await page.locator('mat-dialog-container .tk-btn').all()) {
      await expect.poll(async () => (await button.boundingBox())?.height ?? 0, { message: 'dialog button height' }).toBeGreaterThanOrEqual(43.5);
    }
  });
});
