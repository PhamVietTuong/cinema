import { test, expect } from './fixtures';
import { ADMIN, API_URL, CUSTOMER } from './helpers';
import {
  auth,
  call,
  callOk,
  cleanupAll,
  createBooking,
  createShowTime,
  deleteShowTime,
  getPrices,
  getSeats,
  patronFor,
  pickDoublePair,
  pickSeats,
  type PriceRow,
  type Seat,
  type ShowTimeFixture,
} from './data';

// API: the online booking lifecycle (CreateBooking) — what the server accepts, what it refuses and why.
//
// Business rules proved (docs/01-business/business-rules.md):
//   BR-BOOK-02 online booking starts Pending           BR-BOOK-03 sale window / max seats / age gate / ID-check category
//   BR-BOOK-05 customers cannot cancel a Pending       BR-BOOK-13 admin status override frees the seats
//   BR-SEAT-04 DB unique index (two buyers, one seat)  BR-SEAT-05 all-or-nothing on overlapping seat sets
//   BR-SEAT-06 double seats whole                      BR-SEAT-07 aisle seats are not bookable
//   BR-PRICE-01/-02/-04/-06 price composition          BR-PROMO-03 no percentage tier discount, one program per invoice
//
// Data: creates its own showtimes through the admin API (tests/data.ts) and removes every invoice and showtime it
// made in afterAll (invoices first: tickets reference the showtime). Holidays it adds are deleted too. Seats are taken
// by khach01@ (Customer) and admin@ (the second buyer for the races), so no extra accounts are needed.
// Left behind: audit-log rows (AgeConfirmed) and nothing else.
//
// Not provable here (documented in coverage/api.md): the 15-min PendingBookingReaper (a timer, not an endpoint).

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial' });

const CREATED_HOLIDAYS: string[] = [];
let st: ShowTimeFixture; // a 2D, un-aged showtime in a room with doubles and a theater cap <= 12
let seatsAll: Seat[];
let prices: PriceRow[];
const used = new Set<string>(); // seat ids this spec already holds, so each test takes fresh seats

async function body(res: { text(): Promise<string> }): Promise<string> {
  return res.text();
}

function take(count: number): Seat[] {
  const picked = pickSeats(seatsAll, count, used);
  picked.forEach((s) => used.add(s.id));
  return picked;
}

async function seatStatus(request: any, seatId: string): Promise<number> {
  const seats = await getSeats(request, st.showTimeId, st.roomId);
  return seats.find((s) => s.id === seatId)!.status;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000); // also covers waiting out the auth rate limit on first login // creating a showtime scans movies, rooms and theaters and retries free slots
  st = await createShowTime(request, { needs: ['double'], maxMaxSeatsPerBooking: 12, minSeats: 40 });
  seatsAll = await getSeats(request, st.showTimeId, st.roomId);
  prices = await getPrices(request, st.showTimeId, st.roomId);
});

test.afterAll(async ({ request }) => {
  const admin = await auth(request, ADMIN);
  for (const id of CREATED_HOLIDAYS) {
    await call(request, 'DELETE', '/api/Cinema/DeleteHoliday', { headers: admin, params: { id } });
  }
  expect(await cleanupAll(request), 'invoices and showtimes created by this spec are removed').toEqual([]);
});

test.describe('API: booking lifecycle', () => {
  // ── Step 1 · A valid booking is Pending and priced from the category list ─────────────────────────
  test('a valid online booking is Pending, priced from the category list, with no tier discount', { tag: ['@BR-BOOK-02', '@BR-PRICE-01', '@BR-PROMO-03'] }, async ({ request }) => {
    const seats = take(2);
    const res = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats });
    expect(res.status(), await body(res)).toBe(200);
    const booking = await res.json();

    // Why: online sales always start Pending; only a signed IPN (see api-payment-flow) can make it Paid.
    expect(booking.status).toBe(0);
    expect(booking.tickets).toHaveLength(2);
    expect(booking.invoiceCode).toBeTruthy();

    // Why: price = patron-category price resolved by BuildSeatPricingContext; GetShowTimePrices shows the same number.
    const expected = patronFor(prices, seats[0]).price;
    for (const t of booking.tickets) {
      expect(t.price, 'ticket price equals the quoted category price').toBe(expected);
      expect(t.qrCode, 'each ticket carries an unguessable QR token').toMatch(/^[0-9a-f]{32}$/);
    }
    expect(booking.totalAmount).toBe(expected * 2);

    // Why (BR-PROMO-03): there is no membership-tier percentage discount. With no code and no points the ONLY way the
    // customer pays less than list price is one auto-apply PromotionProgram, which the response names. So either the
    // invoice is at list price with no discount, or the discount is explained by exactly one named program.
    expect(booking.pointsRedeemed).toBe(0);
    expect(booking.finalAmount).toBeCloseTo(booking.totalAmount - booking.discountAmount, 2);
    if (booking.appliedPromotionTitle) {
      expect(booking.discountAmount, 'a named program saves something').toBeGreaterThan(0);
    } else {
      expect(booking.discountAmount, 'no program applied => list price, no tier discount').toBe(0);
      expect(booking.finalAmount).toBe(booking.totalAmount);
    }

    // The seats are now Occupied for everybody (a Pending invoice holds them), including anonymous viewers.
    for (const s of seats) {
      expect(await seatStatus(request, s.id), 'Pending invoice marks the seat Occupied').toBe(2);
    }
  });

  test('every patron category is priced from its own row (category composition)', { tag: ['@BR-PRICE-01', '@BR-PRICE-02'] }, async ({ request }) => {
    const singles = prices.filter((p) => !p.isDouble && !p.requiresIdCheck);
    expect(singles.length, 'the room prices at least one non-ID-check Standard category').toBeGreaterThan(0);
    const seats = take(singles.length);
    const res = await createBooking(request, {
      showTimeId: st.showTimeId,
      roomId: st.roomId,
      seatItems: seats.map((s, i) => ({ seatId: s.id, patronCategoryId: singles[i].patronCategoryId })),
    });
    expect(res.status(), await body(res)).toBe(200);
    const booking = await res.json();
    // Why: each ticket is priced by ITS category row; a category with no row for the room type is not offered at all
    // (BR-PRICE-02), so every offered category has a price here and no fallback price is involved.
    const byName = new Map(booking.tickets.map((t: any) => [t.patronCategory, t.price]));
    for (const row of singles) {
      expect(byName.get(row.patronCategoryName), `ticket price for ${row.patronCategoryName}`).toBe(row.price);
    }
    expect(booking.totalAmount).toBe(singles.reduce((sum, r) => sum + r.price, 0));
  });

  test('a category outside the room price list is refused (no fallback price)', { tag: ['@BR-PRICE-02'] }, async ({ request }) => {
    const [seat] = take(1);
    // Why: a random category id has no RoomTypePatronCategoryPrice row for this room: it is not priced, not defaulted.
    const res = await createBooking(request, {
      showTimeId: st.showTimeId,
      roomId: st.roomId,
      seatItems: [{ seatId: seat.id, patronCategoryId: '11111111-1111-4111-8111-111111111111' }],
    });
    expect(res.status()).toBe(400);
    expect(await body(res)).toContain('Selected patron category is invalid or unavailable.');
    used.delete(seat.id); // nothing was booked
  });

  // ── Step 2 · The Pending hold ─────────────────────────────────────────────────────────────────────
  test('a Pending invoice holds its seats against every other buyer', { tag: ['@BR-BOOK-02', '@BR-SEAT-04'] }, async ({ request }) => {
    const [seat] = take(1);
    const first = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat] });
    expect(first.status()).toBe(200);

    // Why: the same customer AND another account both get a 400, not a duplicate ticket.
    for (const who of [CUSTOMER, ADMIN]) {
      const again = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: who });
      expect(again.status(), `${who.email} cannot take a held seat`).toBe(400);
      expect(await body(again)).toMatch(/already booked|just booked/);
    }
  });

  test('a customer cannot cancel a Pending invoice; the admin override frees the seats at once', { tag: ['@BR-BOOK-05', '@BR-BOOK-13', '@BR-BOOK-07'] }, async ({ request }) => {
    const [seat] = take(1);
    const booking = await (await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat] })).json();

    // Why: there is no customer cancel endpoint; the admin delete/status routes refuse a Customer token (403).
    const customer = await auth(request, CUSTOMER);
    const del = await call(request, 'DELETE', '/api/Cinema/DeleteInvoice', { headers: customer, params: { id: booking.invoiceId } });
    expect(del.status(), 'Customer cannot delete an invoice').toBe(403);
    const upd = await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: customer, data: { id: booking.invoiceId, status: 2 } });
    expect(upd.status(), 'Customer cannot change an invoice status').toBe(403);
    expect(await seatStatus(request, seat.id)).toBe(2);

    // Admin Pending -> Cancelled: the same effect the 15-minute reaper has on an abandoned cart.
    const admin = await auth(request, ADMIN);
    const cancelled = await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: admin, data: { id: booking.invoiceId, status: 2 } });
    expect(cancelled.status(), await body(cancelled)).toBe(200);
    expect((await cancelled.json()).status).toBe(2);
    expect(await seatStatus(request, seat.id), 'Cancelled invoice frees the seat').toBe(0);

    // The freed seat can be booked again (the unique index only counts ACTIVE tickets).
    const rebook = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat] });
    expect(rebook.status(), await body(rebook)).toBe(200);

    // Why: reopening a Cancelled invoice is refused, the seat may already be rebooked (rule row "Admin status override").
    const reopen = await call(request, 'PUT', '/api/Cinema/UpdateInvoiceStatus', { headers: admin, data: { id: booking.invoiceId, status: 0 } });
    expect(reopen.status()).toBe(400);
  });

  // ── Step 3 · Validation: every way a booking is refused ───────────────────────────────────────────
  test.describe('validation', () => {
    const post = async (request: any, data: unknown, who = CUSTOMER) =>
      call(request, 'POST', '/api/Payment/CreateBooking', { headers: await auth(request, who), data });
    const base = () => ({ showTimeId: st.showTimeId, roomId: st.roomId, foods: [], paymentMethod: 'VNPay', pointsToRedeem: 0, ageConfirmed: true });

    test('anonymous is refused with 401', { tag: ['@BR-AUTH-10'] }, async ({ request }) => {
      const res = await call(request, 'POST', '/api/Payment/CreateBooking', { data: { ...base(), seats: [] } });
      expect(res.status()).toBe(401);
    });

    test('model validation: no seats, empty ids, blank payment method', async ({ request }) => {
      const [seat] = pickSeats(seatsAll, 1, used);
      const cat = patronFor(prices, seat).patronCategoryId;
      const cases: Array<[string, unknown]> = [
        ['no seats', { ...base(), seats: [] }],
        ['empty showtime id', { ...base(), showTimeId: '00000000-0000-0000-0000-000000000000', seats: [{ seatId: seat.id, patronCategoryId: cat }] }],
        ['empty room id', { ...base(), roomId: '00000000-0000-0000-0000-000000000000', seats: [{ seatId: seat.id, patronCategoryId: cat }] }],
        ['empty seat id', { ...base(), seats: [{ seatId: '00000000-0000-0000-0000-000000000000', patronCategoryId: cat }] }],
        ['blank payment method', { ...base(), paymentMethod: '', seats: [{ seatId: seat.id, patronCategoryId: cat }] }],
        ['negative points', { ...base(), pointsToRedeem: -1, seats: [{ seatId: seat.id, patronCategoryId: cat }] }],
      ];
      for (const [name, data] of cases) {
        const res = await post(request, data);
        expect(res.status(), `${name} must be rejected by model validation`).toBe(400);
      }
    });

    test('unknown showtime/room combination', async ({ request }) => {
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, { ...base(), showTimeId: '22222222-2222-4222-8222-222222222222', seats: [{ seatId: seat.id, patronCategoryId: patronFor(prices, seat).patronCategoryId }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toContain('ShowTime/Room combination not found.');
    });

    test('a patron category is required for every seat', { tag: ['@BR-PRICE-02'] }, async ({ request }) => {
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, { ...base(), seats: [{ seatId: seat.id, patronCategoryId: null }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toContain('A patron category is required for every seat.');
    });

    test('a seat id that does not exist is a 404; a seat of another room is a 400', async ({ request }) => {
      const cat = patronFor(prices, seatsAll[0]).patronCategoryId;
      const ghost = await post(request, { ...base(), seats: [{ seatId: '33333333-3333-4333-8333-333333333333', patronCategoryId: cat }] });
      expect(ghost.status(), 'KeyNotFoundException maps to 404').toBe(404);

      const admin = await auth(request, ADMIN);
      const rooms = await callOk<any>(request, 'POST', '/api/Cinema/GetRooms', { headers: admin, data: { pageIndex: 1, pageSize: 50 } });
      const other = rooms.results.find((r: any) => r.id !== st.roomId && r.seatCount > 0);
      const mapRes = await callOk<any>(request, 'GET', '/api/Cinema/GetRoomSeatMap', { headers: admin, params: { roomId: other.id } }).catch(() => null);
      const foreignSeat = (mapRes?.seats ?? mapRes?.results ?? [])[0]?.id ?? (await getSeats(request, st.showTimeId, other.id))[0]?.id;
      expect(foreignSeat, 'found a seat that belongs to a different room').toBeTruthy();
      const res = await post(request, { ...base(), seats: [{ seatId: foreignSeat, patronCategoryId: cat }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toContain('does not belong to this room.');
    });

    test('an aisle cell cannot be booked', { tag: ['@BR-SEAT-07'] }, async ({ request }) => {
      test.skip(!seatsAll.some((s) => s.isAisle), 'the picked room has no aisle cells; the rule is proven in the aisle-room test below');
      const aisle = seatsAll.find((s) => s.isAisle)!;
      const res = await post(request, { ...base(), seats: [{ seatId: aisle.id, patronCategoryId: patronFor(prices, seatsAll[0]).patronCategoryId }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toMatch(/is an aisle and cannot be booked/);
    });

    test('a double seat must be booked together with its partner', { tag: ['@BR-SEAT-06'] }, async ({ request }) => {
      const pair = pickDoublePair(seatsAll, used);
      expect(pair.length, 'the room has a double-seat pair').toBeGreaterThanOrEqual(2);
      const doubleCat = patronFor(prices, pair[0]).patronCategoryId;

      // Why: half a couch seat would leave the partner unsellable; the server demands both ids in one request.
      const half = await post(request, { ...base(), seats: [{ seatId: pair[0].id, patronCategoryId: doubleCat }] });
      expect(half.status()).toBe(400);
      expect(await body(half)).toContain('A double seat must be booked together with its partner.');

      // Both halves together succeed, and the two ticket prices add up to the ONE price quoted for the double seat.
      const whole = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: pair });
      expect(whole.status(), await body(whole)).toBe(200);
      const booking = await whole.json();
      pair.forEach((s) => used.add(s.id));
      expect(booking.tickets).toHaveLength(pair.length);
      expect(booking.totalAmount).toBe(patronFor(prices, pair[0]).price);

      // A Standard category on a double seat is refused: category kind must match the seat kind.
      const free = pickDoublePair(seatsAll, [...used]);
      if (free.length >= 2) {
        const std = prices.find((p) => !p.isDouble && !p.requiresIdCheck)!;
        const wrong = await post(request, { ...base(), seats: free.map((s) => ({ seatId: s.id, patronCategoryId: std.patronCategoryId })) });
        expect(wrong.status()).toBe(400);
        expect(await body(wrong)).toMatch(/not available for the selected patron category/);
      }
    });

    test('seat count is capped by the theater (counted before de-duplication)', { tag: ['@BR-BOOK-03'] }, async ({ request }) => {
      const cap = st.maxSeatsPerBooking;
      const cat = patronFor(prices, seatsAll[0]).patronCategoryId;
      // Why: the cap counts the seats REQUESTED, so repeating one id cap+1 times cannot sneak under it.
      const [one] = pickSeats(seatsAll, 1, used);
      const repeated = await post(request, { ...base(), seats: Array.from({ length: cap + 1 }, () => ({ seatId: one.id, patronCategoryId: cat })) });
      expect(repeated.status()).toBe(400);
      expect(await body(repeated)).toContain(`at most ${cap} seats`);

      const tooMany = pickSeats(seatsAll, cap + 1, used);
      const over = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: tooMany });
      expect(over.status()).toBe(400);
      expect(await body(over)).toContain(`at most ${cap} seats`);

      // Boundary: exactly the cap is allowed (a double seat would count as two; these are singles).
      const exact = pickSeats(seatsAll, cap, used);
      const ok = await createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: exact });
      expect(ok.status(), await body(ok)).toBe(200);
      exact.forEach((s) => used.add(s.id));
      expect((await ok.json()).tickets).toHaveLength(cap);
    });

    test('an unknown discount code is refused', { tag: ['@BR-PROMO-01'] }, async ({ request }) => {
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, { ...base(), discountCode: 'E2E-NO-SUCH-CODE', seats: [{ seatId: seat.id, patronCategoryId: patronFor(prices, seat).patronCategoryId }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toContain('Discount code is invalid or no longer available.');
    });

    test('food: a quantity above the tracked stock is refused and nothing is booked', { tag: ['@BR-BOOK-03'] }, async ({ request }) => {
      const foods = await callOk<any>(request, 'POST', '/api/Cinema/GetFoodAndDrinks', { data: { pageIndex: 1, pageSize: 200, filters: { theaterId: st.theaterId } } });
      const tracked = foods.results.find((f: any) => f.isAvailable && f.trackInventory && typeof f.availableQuantity === 'number' && f.availableQuantity < 100);
      test.skip(!tracked, 'no inventory-tracked food item with stock below 100 at this theater; the stock rule is covered by BookingServiceTests');
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, {
        ...base(),
        seats: [{ seatId: seat.id, patronCategoryId: patronFor(prices, seat).patronCategoryId }],
        foods: [{ foodAndDrinkId: tracked.id, quantity: tracked.availableQuantity + 1 }],
      });
      expect(res.status()).toBe(400);
      expect(await body(res)).toMatch(/out of stock or has insufficient quantity/);
      // All-or-nothing: the refused food line must not leave the seat held.
      expect(await seatStatus(request, seat.id)).toBe(0);
    });

    test('an unknown food item is a 404', async ({ request }) => {
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, {
        ...base(),
        seats: [{ seatId: seat.id, patronCategoryId: patronFor(prices, seat).patronCategoryId }],
        foods: [{ foodAndDrinkId: '44444444-4444-4444-8444-444444444444', quantity: 1 }],
      });
      expect(res.status()).toBe(404);
    });

    test('an ID-check patron category cannot be bought online', { tag: ['@BR-BOOK-03'] }, async ({ request }) => {
      const idRow = prices.find((p) => p.requiresIdCheck && !p.isDouble);
      test.skip(!idRow, 'the picked room prices no RequiresIdCheck category; the rule is covered by BookingServiceTests and the counter sale in api-operations');
      const [seat] = pickSeats(seatsAll, 1, used);
      const res = await post(request, { ...base(), seats: [{ seatId: seat.id, patronCategoryId: idRow!.patronCategoryId }] });
      expect(res.status()).toBe(400);
      expect(await body(res)).toMatch(/requires an ID check and can only be bought at the counter/);
    });
  });

  // ── Step 4 · Sale window: inactive / already started ──────────────────────────────────────────────
  test('sales are closed once the showtime has started or is deactivated', { tag: ['@BR-BOOK-03'] }, async ({ request }) => {
    test.setTimeout(90_000);
    const admin = await auth(request, ADMIN);
    const closed = await createShowTime(request, { needs: [] });
    const seats = pickSeats(await getSeats(request, closed.showTimeId, closed.roomId), 1);
    const movie = await callOk<any>(request, 'GET', '/api/Cinema/GetMovie', { params: { id: closed.movieId } });

    // Why: booking is allowed only while now < StartTime (+ Booking:OnlineSalesCloseMinutesAfterStart, default 0).
    const open = await createBooking(request, { showTimeId: closed.showTimeId, roomId: closed.roomId, seats });
    expect(open.status(), 'control: the future showtime is open').toBe(200);
    await call(request, 'DELETE', '/api/Cinema/DeleteInvoice', { headers: admin, params: { id: (await open.json()).invoiceId } });

    const started = new Date(Date.now() - 10 * 60_000);
    const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
    const update = (extra: Record<string, unknown>) =>
      call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
        headers: admin,
        data: {
          id: closed.showTimeId,
          movieId: closed.movieId,
          roomId: closed.roomId,
          startTime: iso(started),
          endTime: iso(new Date(started.getTime() + (movie.duration + 5) * 60_000)),
          projectionForm: 1,
          showTimeType: 0,
          isActive: true,
          basePrice: 0,
          ...extra,
        },
      });

    const moved = await update({});
    expect(moved.status(), await body(moved)).toBe(200);
    const late = await createBooking(request, { showTimeId: closed.showTimeId, roomId: closed.roomId, seats });
    expect(late.status()).toBe(400);
    expect(await body(late)).toContain('This showtime is not open for sale.');

    // Deactivated: also closed (a started showtime that is inactive stays closed either way).
    const inactive = await update({ isActive: false });
    expect(inactive.status(), await body(inactive)).toBe(200);
    const off = await createBooking(request, { showTimeId: closed.showTimeId, roomId: closed.roomId, seats });
    expect(off.status()).toBe(400);
    expect(await body(off)).toContain('This showtime is not open for sale.');

    await deleteShowTime(request, closed.showTimeId);
  });

  // ── Step 5 · Age gate ─────────────────────────────────────────────────────────────────────────────
  test('a film rated T13 or above needs the age confirmation', { tag: ['@BR-BOOK-03', '@BR-OPS-05'] }, async ({ request }) => {
    test.setTimeout(90_000);
    const aged = await createShowTime(request, { minMinAge: 13, maxMinAge: 18 });
    const seats = pickSeats(await getSeats(request, aged.showTimeId, aged.roomId), 2);

    // Why: the threshold is fixed at 13 online (independent of Gate:AgePromptMinAge); without AgeConfirmed there is no invoice.
    const refused = await createBooking(request, { showTimeId: aged.showTimeId, roomId: aged.roomId, seats: [seats[0]], ageConfirmed: false });
    expect(refused.status()).toBe(400);
    expect(await body(refused)).toMatch(/Please confirm that every viewer meets this film's age rating \(\d+\+\) before booking\./);
    expect(
      (await getSeats(request, aged.showTimeId, aged.roomId)).find((s) => s.id === seats[0].id)!.status,
      'a refused booking leaves the seat free',
    ).toBe(0);

    const accepted = await createBooking(request, { showTimeId: aged.showTimeId, roomId: aged.roomId, seats: [seats[0]], ageConfirmed: true });
    expect(accepted.status(), await body(accepted)).toBe(200);
  });

  // ── Step 6 · Two buyers, one seat ─────────────────────────────────────────────────────────────────
  test('two customers racing for the same seat: exactly one wins', { tag: ['@BR-SEAT-04', '@BR-SEAT-05'] }, async ({ request }) => {
    test.setTimeout(60_000);
    for (let round = 0; round < 3; round++) {
      const [seat] = take(1);
      const [a, b] = await Promise.all([
        createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: CUSTOMER }),
        createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: [seat], customer: ADMIN }),
      ]);
      const statuses = [a.status(), b.status()].sort();
      // Why: the in-process gate serialises the check; the DB unique index on active tickets is the backstop. Never 200+200.
      expect(statuses, `round ${round}: one 200 and one 400`).toEqual([200, 400]);
      const loser = a.status() === 400 ? a : b;
      expect(await body(loser)).toMatch(/already booked|just booked|held by another user/);
      expect(await seatStatus(request, seat.id)).toBe(2);
    }
  });

  test('overlapping seat sets are all-or-nothing: the loser keeps none of its seats', { tag: ['@BR-SEAT-05'] }, async ({ request }) => {
    test.setTimeout(60_000);
    const six = take(5); // s0..s4: A takes s0,s1,s2 ; B takes s2,s3,s4 (s2 is the contested seat)
    const setA = six.slice(0, 3);
    const setB = six.slice(2, 5);
    const [a, b] = await Promise.all([
      createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: setA, customer: CUSTOMER }),
      createBooking(request, { showTimeId: st.showTimeId, roomId: st.roomId, seats: setB, customer: ADMIN }),
    ]);
    expect([a.status(), b.status()].sort(), 'exactly one request wins').toEqual([200, 400]);
    const winnerSet = a.status() === 200 ? setA : setB;
    const loserSet = a.status() === 200 ? setB : setA;
    const seats = await getSeats(request, st.showTimeId, st.roomId);
    for (const s of winnerSet) {
      expect(seats.find((x) => x.id === s.id)!.status, 'winner holds every seat').toBe(2);
    }
    for (const s of loserSet.filter((x) => !winnerSet.some((w) => w.id === x.id))) {
      // Why: the whole booking is one transaction; a loser that had passed the check on its free seats is rolled back.
      expect(seats.find((x) => x.id === s.id)!.status, 'loser seats outside the overlap stay Available').toBe(0);
    }
    loserSet.filter((x) => !winnerSet.some((w) => w.id === x.id)).forEach((s) => used.delete(s.id));
  });

  // ── Step 7 · Price composition on a holiday, and flat add-ons ─────────────────────────────────────
  test('a holiday multiplier replaces the weekday factor and a showtime BasePrice is a flat add', { tag: ['@BR-PRICE-04', '@BR-PRICE-05', '@BR-PRICE-06'] }, async ({ request }) => {
    test.setTimeout(120_000);
    const admin = await auth(request, ADMIN);
    // A far-away date nobody else uses; the holiday applies to it only.
    const offset = 400 + Math.floor(Math.random() * 300);
    const hol = await createShowTime(request, { dayOffset: offset, needs: [], startAt: '10:00' });
    const date = hol.startTime.slice(0, 10);
    const movie = await callOk<any>(request, 'GET', '/api/Cinema/GetMovie', { params: { id: hol.movieId } });
    const pick = (rows: PriceRow[]) => rows.filter((r) => !r.requiresIdCheck && !r.isDouble).map((r) => `${r.patronCategoryId}:${r.price}`).sort();

    const before = await getPrices(request, hol.showTimeId, hol.roomId);

    // Holiday x2.
    const createdHoliday = await callOk<any>(request, 'POST', '/api/Cinema/CreateHoliday', { headers: admin, data: { name: `e2e-holiday-${Date.now()}`, date, priceMultiplier: 2 } });
    CREATED_HOLIDAYS.push(createdHoliday.id);
    const x2 = await getPrices(request, hol.showTimeId, hol.roomId);
    // Raise it to x3: prices scale by exactly 3/2 when nothing flat is added (BasePrice 0, 2D).
    await callOk(request, 'PUT', '/api/Cinema/UpdateHoliday', { headers: admin, data: { id: createdHoliday.id, name: createdHoliday.name, date, priceMultiplier: 3 } });
    const x3 = await getPrices(request, hol.showTimeId, hol.roomId);
    for (const row of x2.filter((r) => !r.requiresIdCheck)) {
      const r3 = x3.find((r) => r.patronCategoryId === row.patronCategoryId && r.isDouble === row.isDouble)!;
      expect(r3.price / row.price, `${row.patronCategoryName}: holiday x3 / x2`).toBeCloseTo(1.5, 1);
    }

    // BasePrice is added AFTER the multiplier: raising it by 10 000 raises every price by exactly 10 000 even at x3.
    const putShowTime = (basePrice: number) =>
      call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
        headers: admin,
        data: { id: hol.showTimeId, movieId: hol.movieId, roomId: hol.roomId, startTime: hol.startTime, endTime: hol.endTime, projectionForm: 1, showTimeType: 0, isActive: true, basePrice },
      });
    const upd = await putShowTime(10_000);
    expect(upd.status(), await body(upd)).toBe(200);
    const withBase = await getPrices(request, hol.showTimeId, hol.roomId);
    for (const row of x3.filter((r) => !r.requiresIdCheck && !r.isDouble)) {
      const r = withBase.find((p) => p.patronCategoryId === row.patronCategoryId && p.isDouble === row.isDouble)!;
      expect(r.price - row.price, `${row.patronCategoryName}: BasePrice is a flat add, never multiplied`).toBe(10_000);
    }

    // Removing the holiday restores the weekday-matrix price exactly: the holiday did not stack on top of it.
    await putShowTime(0);
    await call(request, 'DELETE', '/api/Cinema/DeleteHoliday', { headers: admin, params: { id: createdHoliday.id } });
    CREATED_HOLIDAYS.splice(CREATED_HOLIDAYS.indexOf(createdHoliday.id), 1);
    const after = await getPrices(request, hol.showTimeId, hol.roomId);
    expect(pick(after), 'prices return to the pre-holiday values').toEqual(pick(before));
    expect(movie.duration).toBeGreaterThan(0);
  });

  test('the 3D surcharge is a flat add on top of the category price', { tag: ['@BR-PRICE-06'] }, async ({ request }) => {
    test.setTimeout(120_000);
    const admin = await auth(request, ADMIN);
    const roomTypes = await callOk<any>(request, 'POST', '/api/Cinema/GetRoomTypes', { data: { pageIndex: 1, pageSize: 200 } });
    const threeD = new Map<string, any>(roomTypes.results.filter((t: any) => t.supportsThreeD && t.threeDSurcharge > 0).map((t: any) => [t.id, t]));
    test.skip(threeD.size === 0, 'no room type supports 3D with a surcharge in this database');
    const rooms = await callOk<any>(request, 'POST', '/api/Cinema/GetRooms', { headers: admin, data: { pageIndex: 1, pageSize: 200 } });
    const room = rooms.results.find((r: any) => threeD.has(r.roomTypeId) && r.status === 0);
    test.skip(!room, 'no active room of a 3D-capable type');
    const rt = threeD.get(room.roomTypeId);

    const fx = await createShowTime(request, { roomId: room.id, needs: [] });
    const flat = await getPrices(request, fx.showTimeId, fx.roomId);
    const movie = await callOk<any>(request, 'GET', '/api/Cinema/GetMovie', { params: { id: fx.movieId } });
    const upd = await call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
      headers: admin,
      data: { id: fx.showTimeId, movieId: fx.movieId, roomId: fx.roomId, startTime: fx.startTime, endTime: fx.endTime, projectionForm: 2, showTimeType: 0, isActive: true, basePrice: 0 },
    });
    expect(upd.status(), await body(upd)).toBe(200);
    const three = await getPrices(request, fx.showTimeId, fx.roomId);
    for (const row of flat.filter((r) => !r.requiresIdCheck && !r.isDouble)) {
      const r = three.find((p) => p.patronCategoryId === row.patronCategoryId && p.isDouble === row.isDouble)!;
      expect(r.price - row.price, `${row.patronCategoryName}: 3D adds the room type's flat surcharge`).toBeCloseTo(rt.threeDSurcharge, 0);
    }
    expect(movie.id).toBe(fx.movieId);
  });

  // ── Step 8 · Aisle cells (needs a room that has them) ─────────────────────────────────────────────
  test('an aisle cell in a room that has aisles is refused', { tag: ['@BR-SEAT-07'] }, async ({ request }) => {
    test.setTimeout(120_000);
    let fx: ShowTimeFixture;
    try {
      fx = await createShowTime(request, { needs: ['aisle'], minSeats: 10 });
    } catch (e) {
      test.skip(true, `no active room with an aisle cell could be scheduled: ${String(e).slice(0, 120)}`);
      return;
    }
    const seats = await getSeats(request, fx.showTimeId, fx.roomId);
    const aisle = seats.find((s) => s.isAisle)!;
    const px = await getPrices(request, fx.showTimeId, fx.roomId);
    const res = await createBooking(request, {
      showTimeId: fx.showTimeId,
      roomId: fx.roomId,
      seatItems: [{ seatId: aisle.id, patronCategoryId: px.find((p) => !p.requiresIdCheck)!.patronCategoryId }],
    });
    expect(res.status()).toBe(400);
    expect(await body(res)).toMatch(/is an aisle and cannot be booked/);
    // Why: an aisle is a gap cell, always reported Available with no price, and is excluded from seat counts.
    expect(aisle.status).toBe(0);
    expect(aisle.price).toBe(0);
  });

  // ── Gap note ──────────────────────────────────────────────────────────────────────────────────────
  // BR-SEAT-03 / BR-BOOK-06 (the 15-minute PendingBookingReaper) cannot be driven from outside: it is a timer inside
  // the API with no endpoint and no configurable window at runtime. The admin cancel above proves the side effect
  // (seats freed, rebook possible); the timer itself is covered by BookingServiceTests. See coverage/api.md.
});
