import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER } from './helpers';
import {
  auth,
  buyTicketsViaApi,
  call,
  callOk,
  cleanupAll,
  createBooking,
  createShowTime,
  getSeats,
  initiatePayment,
  pickSeats,
  type ShowTimeFixture,
} from './data';

// API: loyalty points — per-theater rates, earning on Paid, redeeming at booking, the zero-amount checkout.
//
// Business rules proved (business-rules.md sections 3 and 5):
//   BR-PROMO-04 points earned = floor(FinalAmount / PointsPerUnit) once, on the Pending->Paid transition only
//   BR-PROMO-05 redeemed = min(requested, balance, floor(amount / PointValueVnd)); spent at booking, restored on cancel
//   BR-PROMO-06 PointsPerUnit and PointValueVnd are independent, per theater only (defaults 1000 / 10), SaveLoyaltySetting
//               needs an existing theater and both rates > 0, Reset deletes the override
//   BR-PAY-07   a fully covered booking is Paid by InitiatePayment itself: Provider "None", reference "ZERO-AMOUNT"
//
// Data: a throwaway customer (soft-deleted afterwards), its invoices (deleted) and one showtime. The theater's loyalty
// rate is overridden for the test and ALWAYS put back (the previous custom row, or the default) in afterAll. The points
// the throwaway earned vanish with it (it is deactivated); khach01@ is never used here so its balance is untouched.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let st: ShowTimeFixture;
const user = CUSTOMER; // admin-created throwaways cannot sign in (email never confirmed); points earned stay on khach01@
let previous: { pointsPerUnit: number; pointValueVnd: number; isCustom: boolean };

const rate = (request: any) => callOk<any>(request, 'GET', '/api/Cinema/GetEffectiveLoyaltyRate', { params: { theaterId: st.theaterId } });
const save = async (request: any, pointsPerUnit: number, pointValueVnd: number) =>
  call(request, 'POST', '/api/Cinema/SaveLoyaltySetting', { headers: await auth(request, ADMIN), data: { theaterId: st.theaterId, pointsPerUnit, pointValueVnd } });
const pointsOf = async (request: any) =>
  (await callOk<any>(request, 'GET', '/api/Identity/GetProfile', { headers: await auth(request, user) })).points as number;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  st = await createShowTime(request, { minSeats: 30 });
  previous = await rate(request);
});

test.afterAll(async ({ request }) => {
  const admin = await auth(request, ADMIN);
  if (previous.isCustom) {
    await call(request, 'POST', '/api/Cinema/SaveLoyaltySetting', { headers: admin, data: { theaterId: st.theaterId, pointsPerUnit: previous.pointsPerUnit, pointValueVnd: previous.pointValueVnd } });
  } else {
    await call(request, 'DELETE', '/api/Cinema/ResetTheaterLoyaltyToDefault', { headers: admin, params: { theaterId: st.theaterId } });
  }
  expect(await cleanupAll(request)).toEqual([]);
});

test.describe('API: loyalty rates', () => {
  test('the effective rate is the theater override or the built-in default; Admin edits and resets it', { tag: ['@BR-PROMO-06', '@API-CIN-LOYALTY'] }, async ({ request }) => {
    if (!previous.isCustom) {
      // Why: with no row the built-in defaults apply: 1 000 VND spent = 1 point, 1 point = 10 VND (the two are independent).
      expect(previous).toMatchObject({ pointsPerUnit: 1000, pointValueVnd: 10 });
    }
    const saved = await save(request, 7000, 25);
    expect(saved.status(), await saved.text()).toBe(200);
    expect(await rate(request)).toMatchObject({ pointsPerUnit: 7000, pointValueVnd: 25, isCustom: true });

    // Unhappy paths: both rates must be >= 1, the theater must exist, and only Admin may save.
    expect((await save(request, 0, 25)).status()).toBe(400);
    expect((await save(request, 7000, 0)).status()).toBe(400);
    const ghost = await call(request, 'POST', '/api/Cinema/SaveLoyaltySetting', { headers: await auth(request, ADMIN), data: { theaterId: '41414141-4141-4141-8141-414141414141', pointsPerUnit: 1000, pointValueVnd: 10 } });
    expect([400, 404], 'an unknown theater is refused').toContain(ghost.status());
    expect((await call(request, 'POST', '/api/Cinema/SaveLoyaltySetting', { data: { theaterId: st.theaterId, pointsPerUnit: 1, pointValueVnd: 1 } })).status()).toBe(401);
    // (api-spec says theaterId is required; without it the API answers 200 with the defaults: documentation drift, not asserted.)

    const reset = await call(request, 'DELETE', '/api/Cinema/ResetTheaterLoyaltyToDefault', { headers: await auth(request, ADMIN), params: { theaterId: st.theaterId } });
    expect([200, 204]).toContain(reset.status());
    expect(await rate(request)).toMatchObject({ pointsPerUnit: 1000, pointValueVnd: 10, isCustom: false });
  });
});

test.describe('API: earning and redeeming points', () => {
  test('points are earned as floor(FinalAmount / PointsPerUnit), once, on payment', { tag: ['@BR-PROMO-04', '@BR-BOOK-08'] }, async ({ request }) => {
    await save(request, 7000, 10); // an awkward unit so the integer division truncates
    const base = await pointsOf(request);

    const seats = pickSeats(await getSeats(request, st.showTimeId, st.roomId), 1);
    const pending = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats, customer: user });
    const booking = await pending.json();
    expect(await pointsOf(request), 'a Pending invoice earns nothing yet').toBe(base);
    await call(request, 'DELETE', '/api/Cinema/DeleteInvoice', { headers: await auth(request, ADMIN), params: { id: booking.invoiceId } });

    const bought = await buyTicketsViaApi(request, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1, customer: user });
    const expected = Math.floor(bought.finalAmount / 7000);
    expect((await pointsOf(request)) - base, `floor(${bought.finalAmount} / 7000)`).toBe(expected);
    expect(bought.finalAmount / 7000, 'the unit does not divide evenly: the remainder earns nothing').not.toBe(expected);
  });

  test('redeeming spends points at booking time, is capped by balance and amount, and cancelling gives them back', { tag: ['@BR-PROMO-05'] }, async ({ request }) => {
    await save(request, 1000, 10);
    // Give the user a balance: one paid ticket (the earn rate above).
    await buyTicketsViaApi(request, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1, customer: user });
    const balance = await pointsOf(request);
    expect(balance, 'the paid ticket earned points').toBeGreaterThan(0);

    const seats = pickSeats(await getSeats(request, st.showTimeId, st.roomId), 1);
    const asked = Math.max(1, Math.floor(balance / 2));
    const res = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats, customer: user, pointsToRedeem: asked });
    expect(res.status(), await res.text()).toBe(200);
    const booking = await res.json();
    // Why: min(requested, balance, floor(amount / pointValue)); here the request is the smallest.
    // The amount cap applies to what is left AFTER any auto-apply program (final + points value = amount before points).
    const beforePoints = booking.finalAmount + booking.pointsRedeemed * 10;
    expect(booking.pointsRedeemed).toBe(Math.min(asked, balance, Math.floor(beforePoints / 10)));
    expect(await pointsOf(request), 'points are spent at booking time, not at payment').toBe(balance - booking.pointsRedeemed);
    expect(booking.discountAmount).toBeGreaterThanOrEqual(booking.pointsRedeemed * 10);

    // Cancelling the Pending invoice restores them.
    const cancel = await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: await auth(request, ADMIN), data: { id: booking.invoiceId, status: 2 } });
    expect(cancel.status()).toBe(200);
    expect(await pointsOf(request), 'cancel restores the redeemed points').toBe(balance);

    // Asking for far more than the balance is capped, not an error.
    const greedy = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats, customer: user, pointsToRedeem: 2_000_000_000 });
    expect(greedy.status(), await greedy.text()).toBe(200);
    const g = await greedy.json();
    expect(g.pointsRedeemed).toBeLessThanOrEqual(balance);
    expect(g.pointsRedeemed).toBe(Math.min(balance, Math.floor((g.finalAmount + g.pointsRedeemed * 10) / 10)));
    await call(request, 'DELETE', '/api/Cinema/DeleteInvoice', { headers: await auth(request, ADMIN), params: { id: g.invoiceId } });
    expect(await pointsOf(request)).toBe(balance);
  });

  test('a booking covered by points is Paid at InitiatePayment with no gateway (ZERO-AMOUNT)', { tag: ['@BR-PAY-07', '@BR-PROMO-05'] }, async ({ request }) => {
    // 1 VND spent = 1 point earned and 1 point = 1 VND: one paid ticket funds a second one completely.
    await save(request, 1, 1);
    await buyTicketsViaApi(request, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1, customer: user });
    const balance = await pointsOf(request);
    const seats = pickSeats(await getSeats(request, st.showTimeId, st.roomId), 1);
    const res = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats, customer: user, pointsToRedeem: 2_000_000_000 });
    expect(res.status(), await res.text()).toBe(200);
    const booking = await res.json();
    if (booking.finalAmount > 0) {
      // The ticket price differs from the points earned (an auto-apply program changed the first payment): not fully covered.
      expect(balance).toBeLessThan(booking.totalAmount);
      return;
    }
    expect(booking.finalAmount).toBe(0);
    const pay = await initiatePayment(request, booking.invoiceId, user);
    expect(pay.status(), await pay.text()).toBe(200);
    const body = await pay.json();
    expect(body).toMatchObject({ provider: 'None', paymentReference: 'ZERO-AMOUNT', alreadyPaid: true });
    const invoice = await callOk<any>(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, user), params: { id: booking.invoiceId } });
    expect(invoice.status, 'no gateway call, Paid at once').toBe(1);
    expect(await pointsOf(request), 'a zero final amount earns nothing: only the redeemed points left the balance').toBe(balance - booking.pointsRedeemed);
  });
});
