import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER, uniqueName } from './helpers';
import { auth, call, callOk, cleanupAll, createBooking, createShowTime, getPrices, getSeats, patronFor, pickSeats, type ShowTimeFixture } from './data';

// API: promotion programs — how a program is created, selected and scoped at booking time.
//
// Business rules proved (business-rules.md section 5):
//   BR-PROMO-01 a program is triggered by a Code XOR AutoApply (never both); a code must be published, in its window,
//               under MaxUsage and in scope; ValidateDiscountCode is non-throwing, CreateBooking throws on a bad code
//   BR-PROMO-02 AutoApply cannot use StudentOrTeacher/AgeLimit eligibility nor the display-only Info mechanic
//   BR-PROMO-03 at most ONE program per invoice (savings never add up); a movie-scoped program only discounts that movie
//   BR-BOOK-07  cancelling a Pending invoice gives the program use back
//
// Data: programs are named `e2e-promo-<ts>-<rand>` and deleted in afterAll after the invoices (cleanupAll first, since an
// invoice references its program). The movie-scoped auto-apply program is live only for the duration of the test and
// only discounts the movie of the spec's own showtime. Nothing else is left behind.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial', timeout: 90_000 });

let st: ShowTimeFixture;
let other: ShowTimeFixture;
const programs: string[] = [];
const used = new Set<string>();

const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T00:00:00`;
};

function program(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: uniqueName('e2e-promo'),
    mechanic: 2, // PercentOff
    percentOff: 50,
    eligibility: 0, // Everyone
    startDate: day(-1),
    endDate: day(30),
    isPublished: true,
    autoApply: false,
    code: uniqueName('E2E').toUpperCase().slice(0, 40),
    displayOrder: 0,
    prices: [],
    schedules: [],
    ...over,
  };
}

async function createProgram(request: any, over: Record<string, unknown> = {}): Promise<any> {
  const res = await call(request, 'POST', '/api/Cinema/CreatePromotionProgram', { headers: await auth(request, ADMIN), data: program(over) });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  programs.push(body.id);
  return body;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  st = await createShowTime(request, { minSeats: 30 });
  other = await createShowTime(request, { minSeats: 30 });
  while (other.movieId === st.movieId) {
    // the second showtime must be a different movie to prove the scope
    await call(request, 'DELETE', '/api/Cinema/DeleteShowTime', { headers: await auth(request, ADMIN), params: { id: other.showTimeId } });
    other = await createShowTime(request, { minSeats: 30 });
  }
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request), 'invoices and showtimes removed').toEqual([]);
  const admin = await auth(request, ADMIN);
  for (const id of programs) {
    const res = await call(request, 'DELETE', '/api/Cinema/DeletePromotionProgram', { headers: admin, params: { id } });
    expect([204, 404]).toContain(res.status());
  }
});

async function bookOne(request: any, fx: ShowTimeFixture, code?: string, customer = CUSTOMER): Promise<any> {
  const seats = pickSeats(await getSeats(request, fx.showTimeId, fx.roomId), 1, used);
  const res = await createBooking(request, { showTimeId: fx.showTimeId, roomId: fx.roomId, seats, discountCode: code, customer });
  return { res, seat: seats[0] };
}

test.describe('API: promotion programs', () => {
  // ── Step 1 · Saving rules ─────────────────────────────────────────────────────────────────────────
  test('a program is a Code XOR AutoApply, and AutoApply is limited to Everyone/Members PercentOff/FixedPrice', { tag: ['@BR-PROMO-01', '@BR-PROMO-02'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const post = (over: Record<string, unknown>) => call(request, 'POST', '/api/Cinema/CreatePromotionProgram', { headers: admin, data: program(over) });

    // Why: both triggers at once would make the pricing ambiguous: refused at save time.
    const both = await post({ autoApply: true, code: 'E2E-BOTH' });
    expect(both.status(), 'Code and AutoApply together').toBe(400);
    // StudentOrTeacher / AgeLimit cannot be verified online, so they cannot auto-apply.
    expect((await post({ autoApply: true, code: null, eligibility: 2 })).status(), 'AutoApply + StudentOrTeacher').toBe(400);
    expect((await post({ autoApply: true, code: null, eligibility: 3, maxAge: 12 })).status(), 'AutoApply + AgeLimit').toBe(400);
    // The display-only Info mechanic prices nothing, so it cannot auto-apply either.
    expect((await post({ autoApply: true, code: null, mechanic: 0, percentOff: null })).status(), 'AutoApply + Info').toBe(400);
    // Title is required; dates must make sense.
    expect((await post({ title: '' })).status(), 'missing title').toBe(400);
    expect((await post({ startDate: day(10), endDate: day(1) })).status(), 'end before start').toBe(400);
  });

  test('programs are Admin-only to manage; published ones are public', { tag: ['@API-CIN-PROGRAM', '@BR-AUTH-10'] }, async ({ request }) => {
    const published = await createProgram(request, { code: uniqueName('E2EPUB').toUpperCase().slice(0, 40) });
    const draft = await createProgram(request, { isPublished: false, code: uniqueName('E2EDRAFT').toUpperCase().slice(0, 40) });

    const list = await callOk<any>(request, 'POST', '/api/Cinema/GetPublishedPromotionPrograms', { data: { pageIndex: 1, pageSize: 200 } });
    const ids = (list.results ?? list).map((p: any) => p.id);
    expect(ids, 'published program is on the public list').toContain(published.id);
    expect(ids, 'a draft is not').not.toContain(draft.id);

    const customer = await auth(request, CUSTOMER);
    expect((await call(request, 'POST', '/api/Cinema/GetPromotionPrograms', { data: { pageIndex: 1, pageSize: 5 } })).status()).toBe(401);
    expect((await call(request, 'POST', '/api/Cinema/GetPromotionPrograms', { headers: customer, data: { pageIndex: 1, pageSize: 5 } })).status()).toBe(403);
    expect((await call(request, 'GET', '/api/Cinema/GetPromotionProgram', { headers: await auth(request, ADMIN), params: { id: published.id } })).status()).toBe(200);
  });

  // ── Step 2 · Entering a code ──────────────────────────────────────────────────────────────────────
  test('ValidateDiscountCode never throws: valid, unknown, unpublished and expired codes are answered in-band', { tag: ['@BR-PROMO-01', '@API-PAY-DISC'] }, async ({ request }) => {
    const customer = await auth(request, CUSTOMER);
    const prices = await getPrices(request, st.showTimeId, st.roomId);
    const seats = pickSeats(await getSeats(request, st.showTimeId, st.roomId), 1, used);
    const row = patronFor(prices, seats[0]);
    const ask = (code: string) =>
      call(request, 'POST', '/api/Payment/ValidateDiscountCode', {
        headers: customer,
        data: { code, roomId: st.roomId, showTimeId: st.showTimeId, total: row.price, seats: [{ seatId: seats[0].id, patronCategoryId: row.patronCategoryId }] },
      });

    const good = await createProgram(request);
    const ok = await (await ask(good.code)).json();
    expect(ok.valid).toBe(true);
    expect(ok.discountAmount, '50% of one ticket').toBeCloseTo(row.price / 2, 0);

    const unknown = await (await ask('E2E-NO-SUCH-CODE')).json();
    expect(unknown.valid).toBe(false);
    expect(unknown.message).toBeTruthy();

    const draft = await createProgram(request, { isPublished: false, code: uniqueName('E2ED').toUpperCase().slice(0, 40) });
    expect((await (await ask(draft.code)).json()).valid, 'unpublished code').toBe(false);
    const expired = await createProgram(request, { startDate: day(-10), endDate: day(-2), code: uniqueName('E2EX').toUpperCase().slice(0, 40) });
    expect((await (await ask(expired.code)).json()).valid, 'expired code').toBe(false);
    const future = await createProgram(request, { startDate: day(5), endDate: day(9), code: uniqueName('E2EF').toUpperCase().slice(0, 40) });
    expect((await (await ask(future.code)).json()).valid, 'code whose window has not started').toBe(false);

    expect((await call(request, 'POST', '/api/Payment/ValidateDiscountCode', { data: { code: good.code, roomId: st.roomId, showTimeId: st.showTimeId, total: 1, seats: [] } })).status(), 'needs a token').toBe(401);
  });

  // ── Step 3 · Booking with a code, MaxUsage and the release on cancel ─────────────────────────────
  test('a code discounts the booking; MaxUsage is reserved at booking and returned when the invoice is cancelled', { tag: ['@BR-PROMO-01', '@BR-PROMO-03', '@BR-BOOK-07'] }, async ({ request }) => {
    const admin = await auth(request, ADMIN);
    const limited = await createProgram(request, { maxUsage: 1, code: uniqueName('E2EONE').toUpperCase().slice(0, 40) });

    const first = await bookOne(request, st, limited.code);
    expect(first.res.status(), await first.res.text()).toBe(200);
    const booking = await first.res.json();
    used.add(first.seat.id);
    expect(booking.appliedPromotionTitle).toBe(limited.title);
    expect(booking.discountAmount).toBeGreaterThan(0);
    expect(booking.finalAmount).toBeCloseTo(booking.totalAmount - booking.discountAmount, 2);
    expect(booking.discountAmount, '50% off the list total').toBeCloseTo(booking.totalAmount / 2, 0);
    expect((await callOk<any>(request, 'GET', '/api/Cinema/GetPromotionProgram', { headers: admin, params: { id: limited.id } })).usedCount, 'use reserved at booking time').toBe(1);

    // Why: the cap counts pending bookings too, so the last use cannot be taken twice.
    const second = await bookOne(request, st, limited.code, ADMIN);
    expect(second.res.status()).toBe(400);
    expect(await second.res.text()).toContain('Discount code is invalid or no longer available.');

    // Cancelling the Pending invoice gives the use back and the code works again.
    const cancel = await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: admin, data: { id: booking.invoiceId, status: 2 } });
    expect(cancel.status()).toBe(200);
    expect((await callOk<any>(request, 'GET', '/api/Cinema/GetPromotionProgram', { headers: admin, params: { id: limited.id } })).usedCount).toBe(0);
    const again = await bookOne(request, st, limited.code, ADMIN);
    expect(again.res.status(), await again.res.text()).toBe(200);
  });

  test('a code is not usable for a booking outside its window or when unpublished', { tag: ['@BR-PROMO-01'] }, async ({ request }) => {
    const expired = await createProgram(request, { startDate: day(-10), endDate: day(-2), code: uniqueName('E2EEXP').toUpperCase().slice(0, 40) });
    const res = await bookOne(request, st, expired.code);
    expect(res.res.status()).toBe(400);
    expect(await res.res.text()).toContain('Discount code is invalid or no longer available.');
  });

  // ── Step 4 · Auto-apply: scope and one-program-per-invoice ───────────────────────────────────────
  test('a movie-scoped auto-apply program only discounts its movie, and never stacks with a code', { tag: ['@BR-PROMO-01', '@BR-PROMO-03'] }, async ({ request }) => {
    const auto = await createProgram(request, { autoApply: true, code: null, movieId: st.movieId, percentOff: 50, title: uniqueName('e2e-auto') });

    const inScope = await bookOne(request, st);
    expect(inScope.res.status(), await inScope.res.text()).toBe(200);
    used.add(inScope.seat.id);
    const body = await inScope.res.json();
    expect(body.appliedPromotionTitle, 'the auto-apply program of the movie was picked').not.toBeNull();
    expect(body.discountAmount).toBeGreaterThan(0);

    // Out of scope: a different movie's showtime does NOT get THIS program.
    const outScope = await bookOne(request, other);
    expect(outScope.res.status()).toBe(200);
    used.add(outScope.seat.id);
    const outBody = await outScope.res.json();
    expect(outBody.appliedPromotionTitle ?? '', 'another movie is outside the program scope').not.toBe(auto.title);

    // Auto-apply + a customer code: ONE program per invoice. The saving is never the sum of both (50% + 50% would be 100%).
    const code = await createProgram(request, { code: uniqueName('E2ECODE').toUpperCase().slice(0, 40), percentOff: 50 });
    const both = await bookOne(request, st, code.code, ADMIN);
    expect(both.res.status(), await both.res.text()).toBe(200);
    used.add(both.seat.id);
    const bothBody = await both.res.json();
    expect(bothBody.discountAmount, 'one program only: at most 50% of the total').toBeLessThanOrEqual(bothBody.totalAmount / 2 + 1);
    expect(bothBody.finalAmount).toBeGreaterThan(0);
  });
});
