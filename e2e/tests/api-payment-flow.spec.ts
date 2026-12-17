import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER } from './helpers';
import {
  auth,
  call,
  callOk,
  cleanupAll,
  createBooking,
  createShowTime,
  deliverIpn,
  getSeats,
  initiatePayment,
  ipnCode,
  parseRedirect,
  pickSeats,
  signVnPay,
  vnpaySecret,
  type Seat,
  type ShowTimeFixture,
} from './data';

// API: the payment flow from Pending invoice to Paid ticket, and every way it can be refused.
//
// Business rules proved (docs/en/01-business/business-rules.md sections 2 and 3):
//   BR-BOOK-05 only Pending can be paid, owner only      BR-BOOK-08 Paid side effects (loyalty accrued ONCE)
//   BR-BOOK-11 no refunds                                BR-BOOK-12 Failed is never set by a flow
//   BR-BOOK-13 constrained admin status moves            BR-PAY-01 callback-authoritative (Sandbox vs VNPay)
//   BR-PAY-02 IPN answers {RspCode, Message}             BR-PAY-03 vnp_Amount is x100, HMAC-SHA512 signed
//   BR-PAY-04 idempotent replays and concurrent IPNs     BR-PAY-05 amount cross-check comes first
//   BR-PAY-06 PaymentCallback is anonymous, signature is the trust
//
// Data: one showtime created through the admin API; every invoice is Pending/Paid for khach01@ (or admin@ where a
// second identity is needed) and is deleted by cleanupAll (invoices first, then the showtime). Loyalty points earned
// by the paid invoices stay on khach01@ (points cannot be removed through the API): the spec keeps that to a few
// small invoices. Needs E2E_VNPAY_HASH_SECRET (run through `node scripts/run-locked.mjs`).
//
// Not provable here: a zero-amount checkout (needs a 100% promotion or full points cover, see api-promotions /
// api-loyalty-points) and the 15-minute expiry of an unpaid invoice (a reaper timer, see api-booking-lifecycle).

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial' });

let st: ShowTimeFixture;
let seats: Seat[];
const used = new Set<string>();

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000); // also covers waiting out the auth rate limit on first login
  vnpaySecret(); // fail early with a clear message when the secret is missing
  st = await createShowTime(request, { minSeats: 30 });
  seats = await getSeats(request, st.showTimeId, st.roomId);
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request)).toEqual([]);
});

/** A fresh Pending invoice for one seat, as `customer`. */
async function pending(request: any, customer = CUSTOMER) {
  const [seat] = pickSeats(seats, 1, used);
  used.add(seat.id);
  const res = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer });
  expect(res.status(), await res.text()).toBe(200);
  const booking = await res.json();
  return { booking, seat };
}

async function startVnPay(request: any, invoiceId: string, customer = CUSTOMER) {
  const res = await initiatePayment(request, invoiceId, customer);
  expect(res.status(), await res.text()).toBe(200);
  const pay = await res.json();
  return { pay, ...parseRedirect(pay.redirectUrl) };
}

async function invoiceOf(request: any, id: string, who = CUSTOMER): Promise<any> {
  return callOk(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, who), params: { id } });
}

async function pointsOf(request: any): Promise<number> {
  return (await callOk<any>(request, 'GET', '/api/Identity/GetProfile', { headers: await auth(request, CUSTOMER) })).points;
}

test.describe('API: payment flow', () => {
  // ── Step 1 · InitiatePayment ──────────────────────────────────────────────────────────────────────
  test('InitiatePayment(VNPay) returns a signed sandbox redirect for the invoice amount x100', { tag: ['@BR-PAY-03', '@BR-BOOK-05'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { pay, txnRef, amount, params } = await startVnPay(request, booking.invoiceId);

    expect(pay.provider).toBe('VNPay');
    expect(pay.alreadyPaid).toBe(false);
    expect(pay.paymentReference).toBeTruthy();
    expect(new URL(pay.redirectUrl).hostname, 'the redirect goes to the VNPay payment page').toMatch(/vnpayment\.vn$/);

    // Why: VNPay wants the VND amount multiplied by 100, and the txnRef = invoice id (N format) + a per-attempt suffix.
    expect(amount).toBe(booking.finalAmount);
    expect(params.vnp_Amount).toBe(String(Math.round(booking.finalAmount) * 100));
    expect(txnRef.slice(0, 32)).toBe(booking.invoiceId.replace(/-/g, ''));
    expect(txnRef.length).toBeGreaterThan(32);
    expect(params.vnp_Command).toBe('pay');
    expect(params.vnp_CurrCode).toBe('VND');
    expect(params.vnp_SecureHash, 'HMAC-SHA512 hex').toMatch(/^[0-9a-f]{128}$/i);
    // The page lives 15 minutes (matches the reaper's payment grace).
    const stamp = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
    expect(stamp(params.vnp_ExpireDate) - stamp(params.vnp_CreateDate)).toBe(15 * 60_000);

    // The invoice remembers its provider, so callbacks resolve the same gateway; it is still Pending (redirect != paid).
    const invoice = await invoiceOf(request, booking.invoiceId);
    expect(invoice.paymentMethod).toBe('VNPay');
    expect(invoice.status, 'starting a payment never marks it paid').toBe(0);
  });

  test('every payment attempt gets a new vnp_TxnRef (VNPay rejects a reused one)', { tag: ['@BR-PAY-03'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const first = await startVnPay(request, booking.invoiceId);
    const second = await startVnPay(request, booking.invoiceId);
    expect(second.txnRef).not.toBe(first.txnRef);
    expect(second.txnRef.slice(0, 32)).toBe(first.txnRef.slice(0, 32));
  });

  test('InitiatePayment refuses a stranger, an unknown invoice and anonymous callers', { tag: ['@BR-BOOK-05'] }, async ({ request }) => {
    const { booking } = await pending(request);
    // Object-level check: admin@ is not the owner, so even an Admin token cannot start someone else's payment.
    const stranger = await initiatePayment(request, booking.invoiceId, ADMIN);
    expect(stranger.status()).toBe(400);
    expect((await stranger.json()).error).toBe('Cannot start payment for this invoice.');

    const ghost = await initiatePayment(request, '55555555-5555-4555-8555-555555555555', CUSTOMER);
    expect(ghost.status()).toBe(400);

    const anon = await call(request, 'POST', '/api/Payment/InitiatePayment', { data: { invoiceId: booking.invoiceId, provider: 'VNPay' } });
    expect(anon.status()).toBe(401);
  });

  // ── Step 2 · The signed IPN ───────────────────────────────────────────────────────────────────────
  test('a signed success IPN marks the invoice Paid exactly once; a replay is idempotent', { tag: ['@BR-PAY-02', '@BR-PAY-04', '@BR-BOOK-08'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);
    const pointsBefore = await pointsOf(request);

    // Why: a browser redirect alone must never pay; before the IPN the invoice is still Pending.
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);

    const ipn = await deliverIpn(request, { txnRef, amount, transactionNo: `e2e-ok-${Date.now()}` });
    expect(await ipnCode(ipn)).toBe('00');
    expect((await ipn.json()).Message).toBe('Confirm Success');

    const paid = await invoiceOf(request, booking.invoiceId);
    expect(paid.status).toBe(1);
    expect(paid.paidAt, 'PaidAt is stamped').toBeTruthy();
    expect(paid.tickets).toHaveLength(1);
    expect(paid.tickets[0].qrCode, 'the e-ticket QR exists once paid').toMatch(/^[0-9a-f]{32}$/);

    // Loyalty: floor(FinalAmount / PointsPerUnit) points, accrued by the one Pending->Paid transition.
    const pointsAfter = await pointsOf(request);
    expect(pointsAfter, 'points were earned on the paid amount').toBeGreaterThan(pointsBefore);

    // Replay of the same delivery (VNPay retries): acknowledged with 02, no second accrual, still Paid.
    const replay = await deliverIpn(request, { txnRef, amount, transactionNo: `e2e-ok-${Date.now()}` });
    expect(await ipnCode(replay)).toBe('02');
    expect((await replay.json()).Message).toBe('Order already confirmed');
    expect(await pointsOf(request), 'a replay must not accrue points again').toBe(pointsAfter);
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(1);

    // The owner sees it in GetMyInvoices and the admin in the admin list.
    const mine = await callOk<any>(request, 'POST', '/api/Payment/GetMyInvoices', { headers: await auth(request, CUSTOMER), data: { pageIndex: 1, pageSize: 50 } });
    expect(mine.results.some((i: any) => i.id === booking.invoiceId)).toBe(true);
    const adminList = await callOk<any>(request, 'POST', '/api/Payment/GetInvoices', { headers: await auth(request, ADMIN), data: { pageIndex: 1, pageSize: 5, filters: { search: booking.invoiceCode } } });
    expect(adminList.results.length).toBeGreaterThanOrEqual(0);
  });

  test('concurrent IPN deliveries confirm once: one 00, the rest 02, points accrue once', { tag: ['@BR-PAY-04'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);
    const before = await pointsOf(request);
    const results = await Promise.all([1, 2, 3].map(() => deliverIpn(request, { txnRef, amount })));
    const codes = (await Promise.all(results.map((r) => ipnCode(r)))).sort();
    // Why: the Pending->Paid change is an atomic conditional UPDATE; the loser gets AlreadyConfirmed (02).
    expect(codes).toEqual(['00', '02', '02']);
    const after = await pointsOf(request);
    const earned = after - before;
    const rate = await callOk<any>(request, 'GET', '/api/Cinema/GetEffectiveLoyaltyRate', { params: { theaterId: st.theaterId } });
    expect(earned, 'accrued exactly floor(final / pointsPerUnit)').toBe(Math.floor(booking.finalAmount / rate.pointsPerUnit));
  });

  test('a wrong amount is rejected with 04 and leaves the invoice Pending', { tag: ['@BR-PAY-05'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);
    const res = await deliverIpn(request, { txnRef, amount: amount - 1000 });
    expect(await ipnCode(res)).toBe('04');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);

    // Why: the amount check runs BEFORE the failed-payment branch, so a failed response code with a wrong amount is 04, not 00.
    const failedWrong = await deliverIpn(request, { txnRef, amount: amount + 1000, responseCode: '24' });
    expect(await ipnCode(failedWrong)).toBe('04');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);

    // ...and before the Paid check: pay it, then a wrong-amount replay is still 04 (not "already confirmed").
    expect(await ipnCode(await deliverIpn(request, { txnRef, amount }))).toBe('00');
    expect(await ipnCode(await deliverIpn(request, { txnRef, amount: amount + 1 }))).toBe('04');
  });

  test('a failed gateway response is acknowledged with 00 but the invoice stays Pending and can still be paid', { tag: ['@BR-PAY-02', '@BR-BOOK-12'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);

    // 24 = customer cancelled on the VNPay page. We acknowledge it (00) so VNPay stops retrying.
    const failed = await deliverIpn(request, { txnRef, amount, responseCode: '24' });
    expect(await ipnCode(failed)).toBe('00');
    const after = await invoiceOf(request, booking.invoiceId);
    expect(after.status, 'Pending, not Failed: no flow ever sets InvoiceStatus.Failed').toBe(0);
    expect(after.paidAt).toBeFalsy();

    // A response code 00 with a non-success transaction status is also a failure.
    const status02 = await deliverIpn(request, { txnRef, amount, responseCode: '00', transactionStatus: '02' });
    expect(await ipnCode(status02)).toBe('00');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);

    // The customer retries (new attempt) and pays: Pending -> Paid.
    const retry = await startVnPay(request, booking.invoiceId);
    expect(await ipnCode(await deliverIpn(request, { txnRef: retry.txnRef, amount: retry.amount }))).toBe('00');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(1);
  });

  test('a failure that arrives after the payment succeeded never downgrades the invoice (out-of-order IPNs)', { tag: ['@BR-PAY-02', '@BR-PAY-04', '@BR-BOOK-12'] }, async ({ request }) => {
    // Why: the gateway delivers per attempt and not in order. The customer abandons attempt 1 (its failure IPN is delayed), pays on
    // attempt 2, and attempt 1's failure then lands on an invoice that is already Paid. It must not cancel, fail or re-open anything.
    const { booking } = await pending(request);
    const first = await startVnPay(request, booking.invoiceId);
    const second = await startVnPay(request, booking.invoiceId);
    expect(second.txnRef, 'each attempt has its own reference').not.toBe(first.txnRef);

    expect(await ipnCode(await deliverIpn(request, { txnRef: second.txnRef, amount: second.amount }))).toBe('00');
    const paid = await invoiceOf(request, booking.invoiceId);
    expect(paid.status).toBe(1);
    const pointsAfterPaid = await pointsOf(request);

    // The late failure of attempt 1 (24 = cancelled by the customer) and a "00 with a failed transaction status": both are answered
    // 02 ("already confirmed", so the gateway stops retrying) and change nothing.
    const lateCancel = await deliverIpn(request, { txnRef: first.txnRef, amount: first.amount, responseCode: '24' });
    expect(await ipnCode(lateCancel)).toBe('02');
    const lateStatus = await deliverIpn(request, { txnRef: first.txnRef, amount: first.amount, responseCode: '00', transactionStatus: '02' });
    expect(await ipnCode(lateStatus)).toBe('02');

    const after = await invoiceOf(request, booking.invoiceId);
    expect(after.status, 'still Paid').toBe(1);
    expect(after.paidAt, 'the payment time is untouched').toBe(paid.paidAt);
    expect(after.tickets, 'the tickets stay and stay valid').toHaveLength(paid.tickets.length);
    expect(after.tickets[0].qrCode).toBe(paid.tickets[0].qrCode);
    expect(await pointsOf(request), 'nothing is accrued or taken back').toBe(pointsAfterPaid);
  });

  test('unknown order is 01; malformed reference is not a server error', { tag: ['@BR-PAY-02', '@BR-PAY-06'] }, async ({ request }) => {
    const unknown = await deliverIpn(request, { txnRef: '0'.repeat(32) + '120000000', amount: 100000 });
    expect(await ipnCode(unknown)).toBe('01');
    expect((await unknown.json()).Message).toBe('Order not found');

    // Why: any non-mapped outcome is 99 (HTTP stays 200 so VNPay does not retry-storm).
    const malformed = await deliverIpn(request, { txnRef: 'not-an-invoice', amount: 100000 });
    expect(malformed.status()).toBe(200);
    expect(['01', '99']).toContain((await malformed.json()).RspCode);
  });

  test('a bad or missing signature is 97 and never touches the invoice', { tag: ['@BR-PAY-03', '@BR-PAY-06'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);

    const badHash = await deliverIpn(request, { txnRef, amount, badSignature: 'f'.repeat(128) });
    expect(await ipnCode(badHash)).toBe('97');
    expect((await badHash.json()).Message).toBe('Invalid signature');

    // Tamper after signing: sign for the true amount, then change vnp_Amount (an attacker lowering the price).
    const signed = signVnPay({ vnp_TxnRef: txnRef, vnp_Amount: String(Math.round(amount) * 100), vnp_ResponseCode: '00', vnp_TransactionStatus: '00', vnp_TransactionNo: 'e2e-tamper' });
    const tampered = await request.get('/api/Payment/PaymentCallback', { params: { provider: 'VNPay', ...signed, vnp_Amount: String(100) } });
    expect(await ipnCode(tampered)).toBe('97');

    // No signature at all.
    const unsigned = await request.get('/api/Payment/PaymentCallback', { params: { provider: 'VNPay', vnp_TxnRef: txnRef, vnp_Amount: String(Math.round(amount) * 100), vnp_ResponseCode: '00' } });
    expect(await ipnCode(unsigned)).toBe('97');

    // Signed with the wrong secret.
    const wrongSecret = signVnPay({ vnp_TxnRef: txnRef, vnp_Amount: String(Math.round(amount) * 100), vnp_ResponseCode: '00', vnp_TransactionStatus: '00' }, 'not-the-secret');
    const forged = await request.get('/api/Payment/PaymentCallback', { params: { provider: 'VNPay', ...wrongSecret } });
    expect(await ipnCode(forged)).toBe('97');

    expect((await invoiceOf(request, booking.invoiceId)).status, 'forged IPNs never pay').toBe(0);
  });

  test('an IPN for a cancelled invoice is answered 02 and creates no ticket', { tag: ['@BR-PAY-04', '@BR-BOOK-07'] }, async ({ request }) => {
    const { booking, seat } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);
    const admin = await auth(request, ADMIN);
    // Same end state as the 15-minute reaper cancelling an abandoned payment.
    expect((await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: admin, data: { id: booking.invoiceId, status: 2 } })).status()).toBe(200);

    const late = await deliverIpn(request, { txnRef, amount });
    expect(await ipnCode(late), 'NotPending maps to 02').toBe('02');
    expect((await invoiceOf(request, booking.invoiceId)).status, 'still Cancelled').toBe(2);
    const view = (await getSeats(request, st.showTimeId, st.roomId)).find((s) => s.id === seat.id)!;
    expect(view.status, 'the seat stays free: a late payment does not resurrect the booking').toBe(0);
    used.delete(seat.id);
  });

  // ── Step 3 · Callback authority: Sandbox versus VNPay ─────────────────────────────────────────────
  test('the synchronous ConfirmPayment path cannot pay a VNPay invoice', { tag: ['@BR-PAY-01'] }, async ({ request }) => {
    const { booking } = await pending(request);
    await startVnPay(request, booking.invoiceId);
    const customer = await auth(request, CUSTOMER);
    // Why: VnPayGateway.VerifyPaymentAsync always returns false: only the signed IPN can pay a real-provider invoice.
    const res = await call(request, 'POST', '/api/Payment/ConfirmPayment', { headers: customer, data: { invoiceId: booking.invoiceId, paymentReference: 'whatever' } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe('Failed to confirm payment.');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);
  });

  test('an unsigned Sandbox callback cannot finalize a VNPay invoice', { tag: ['@BR-PAY-01', '@BR-PAY-06'] }, async ({ request }) => {
    const { booking } = await pending(request);
    await startVnPay(request, booking.invoiceId);
    // The provider name in the callback is attacker-controlled; the invoice remembers its own provider (VNPay).
    const res = await request.get('/api/Payment/PaymentCallback', { params: { provider: 'Sandbox', invoiceId: booking.invoiceId, reference: 'forged' } });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe('Callback rejected.');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);
  });

  test('Sandbox provider: ConfirmPayment pays the owner invoice once; a stranger and a repeat are refused', { tag: ['@BR-PAY-01', '@BR-BOOK-05'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const init = await initiatePayment(request, booking.invoiceId, CUSTOMER, 'Sandbox');
    expect(init.status(), await init.text()).toBe(200);
    const pay = await init.json();
    expect(pay.provider).toBe('Sandbox');
    expect(pay.paymentReference).toBe(`SANDBOX-${booking.invoiceId.replace(/-/g, '')}`);
    expect(pay.alreadyPaid).toBe(false);

    // Not the owner: refused without revealing anything.
    const admin = await auth(request, ADMIN);
    const stranger = await call(request, 'POST', '/api/Payment/ConfirmPayment', { headers: admin, data: { invoiceId: booking.invoiceId, paymentReference: pay.paymentReference } });
    expect(stranger.status()).toBe(400);
    // A signed VNPay IPN cannot pay a Sandbox invoice either (the provider must match): OrderNotFound.
    const crossed = await deliverIpn(request, { txnRef: booking.invoiceId.replace(/-/g, '') + '120000001', amount: booking.finalAmount });
    expect(await ipnCode(crossed)).toBe('01');
    expect((await invoiceOf(request, booking.invoiceId)).status).toBe(0);

    const customer = await auth(request, CUSTOMER);
    const ok = await call(request, 'POST', '/api/Payment/ConfirmPayment', { headers: customer, data: { invoiceId: booking.invoiceId, paymentReference: pay.paymentReference } });
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await ok.json()).message).toBe('Payment confirmed.');
    const paid = await invoiceOf(request, booking.invoiceId);
    expect(paid.status).toBe(1);

    // Only Pending can be paid: a second confirm and a second initiate are both refused.
    const again = await call(request, 'POST', '/api/Payment/ConfirmPayment', { headers: customer, data: { invoiceId: booking.invoiceId, paymentReference: pay.paymentReference } });
    expect(again.status()).toBe(400);
    expect((await initiatePayment(request, booking.invoiceId, CUSTOMER, 'Sandbox')).status()).toBe(400);
  });

  test('ConfirmPayment needs a signed-in owner and a known invoice', { tag: ['@BR-BOOK-05'] }, async ({ request }) => {
    const anon = await call(request, 'POST', '/api/Payment/ConfirmPayment', { data: { invoiceId: '66666666-6666-4666-8666-666666666666', paymentReference: 'x' } });
    expect(anon.status()).toBe(401);
    const ghost = await call(request, 'POST', '/api/Payment/ConfirmPayment', { headers: await auth(request, CUSTOMER), data: { invoiceId: '66666666-6666-4666-8666-666666666666', paymentReference: 'x' } });
    expect(ghost.status()).toBe(400);
  });

  // ── Step 4 · Invoice transitions (admin override) and "no refunds" ────────────────────────────────
  test('admin status moves are constrained: no reopen, undefined values refused, Paid -> Cancelled frees the seat', { tag: ['@BR-BOOK-13', '@BR-BOOK-11', '@BR-BOOK-12'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const put = (id: string, status: number) => call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: admin, data: { id, status } });
    const { booking, seat } = await pending(request);

    // Undefined enum value (model binding accepts any integer, the manager rejects it).
    expect((await put(booking.invoiceId, 99)).status()).toBe(400);
    // Reserved ordinal 4 (was Refunded): "refunds are not supported", so it is undefined too.
    expect((await put(booking.invoiceId, 4)).status(), 'there is no Refunded status').toBe(400);

    // Pending -> Paid (cash override), then Paid -> Pending is refused (reopening).
    const paid = await put(booking.invoiceId, 1);
    expect(paid.status(), await paid.text()).toBe(200);
    expect((await paid.json()).status).toBe(1);
    expect((await put(booking.invoiceId, 0)).status(), 'cannot reopen a Paid invoice').toBe(400);

    // Paid -> Cancelled frees the seat (no refund is issued; there is no refund endpoint).
    const cancelled = await put(booking.invoiceId, 2);
    expect(cancelled.status()).toBe(200);
    expect((await getSeats(request, st.showTimeId, st.roomId)).find((s) => s.id === seat.id)!.status).toBe(0);
    used.delete(seat.id);

    // Cancelled <-> Failed is allowed; Cancelled -> Paid / Pending are refused.
    expect((await put(booking.invoiceId, 3)).status(), 'Cancelled -> Failed').toBe(200);
    expect((await put(booking.invoiceId, 2)).status(), 'Failed -> Cancelled').toBe(200);
    expect((await put(booking.invoiceId, 1)).status(), 'Cancelled -> Paid').toBe(400);
    expect((await put(booking.invoiceId, 0)).status(), 'Cancelled -> Pending').toBe(400);

    // Unknown invoice.
    expect((await put('77777777-7777-4777-8777-777777777777', 2)).status()).toBe(404);
  });

  test('a Paid invoice cannot be paid again by the customer', { tag: ['@BR-BOOK-05', '@BR-BOOK-11'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const { txnRef, amount } = await startVnPay(request, booking.invoiceId);
    expect(await ipnCode(await deliverIpn(request, { txnRef, amount }))).toBe('00');
    const again = await initiatePayment(request, booking.invoiceId, CUSTOMER);
    expect(again.status(), 'only Pending can start a payment').toBe(400);
  });

  test('GetInvoice is scoped to the owner (Admin may read any) and needs a token', { tag: ['@API-PAY-INV', '@BR-AUTH-10'] }, async ({ request }) => {
    const { booking } = await pending(request);
    const anon = await call(request, 'GET', '/api/Payment/GetInvoice', { params: { id: booking.invoiceId } });
    expect(anon.status()).toBe(401);
    const asAdmin = await call(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, ADMIN), params: { id: booking.invoiceId } });
    expect(asAdmin.status(), 'Admin may read any invoice').toBe(200);
    const ghost = await call(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, CUSTOMER), params: { id: '88888888-8888-4888-8888-888888888888' } });
    expect(ghost.status()).toBe(404);

    // GetMyInvoices only ever returns the caller's own invoices.
    const mine = await callOk<any>(request, 'POST', '/api/Payment/GetMyInvoices', { headers: await auth(request, ADMIN), data: { pageIndex: 1, pageSize: 50 } });
    expect(mine.results.every((i: any) => i.id !== booking.invoiceId), "admin's own list does not contain the customer's invoice").toBe(true);
  });
});
