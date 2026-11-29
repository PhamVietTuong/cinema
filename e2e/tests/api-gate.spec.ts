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
  pickSeats,
  type Purchase,
  type ShowTimeFixture,
} from './data';

// API: the gate — ticket scan, lookup and the Admin-only ValidateTicket.
//
// Business rules proved (business-rules.md BR-BOOK-09/-10, BR-OPS-05, BR-SCHEMA-03, BR-DISC-01):
//   - a refused scan is still HTTP 200 with an Outcome (only auth problems are 401/403)
//   - Admitted once; a second scan is AlreadyUsed (atomic admit)        - NotFound for an unknown code
//   - NotPaid for a Pending invoice                                      - WrongTheater reveals nothing about the ticket
//   - TooEarly before the admit window (Gate:AdmitBeforeMinutes, 30)     - Expired after the showtime ended
//   - WrongShowTime when the keeper pinned another showtime              - AgeCheckRequired for MinAge >= 13 until AgeConfirmed
//   - every scan attempt writes a GateScan audit row (best effort)       - Lookup finds today's paid tickets by invoice code
//   - ValidateTicket (Admin only) admits once and applies NO theater/time-window check
//
// Data: a showtime that starts ~8 minutes from now TODAY (inside the 30-minute admit window) plus one tomorrow (outside),
// created through the admin API; the tickets are bought through the real flow with a throwaway customer. Everything is
// removed in afterAll (invoices, showtimes, user). Audit rows (GateScan) cannot be deleted and stay.
// The admit window needs the clock: the "soon" tests are skipped (with a reason) between 23:45 and 23:59 local time.

test.use({ baseURL: API_URL });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const SCAN = '/api/Cinema/Scan';
let soon: ShowTimeFixture | null = null;
let soonAged: ShowTimeFixture | null = null;
let tomorrow: ShowTimeFixture;
let admin: Record<string, string>;
const buyer = CUSTOMER;
let nearTicket: Purchase;
let tomorrowTicket: Purchase;

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

const scan = (request: any, code: string, theaterId: string, extra: Record<string, unknown> = {}) =>
  call(request, 'POST', SCAN, { headers: admin, data: { code, theaterId, ...extra } });

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  admin = await auth(request, ADMIN);
  tomorrow = await createShowTime(request, { minSeats: 20 });
  tomorrowTicket = await buyTicketsViaApi(request, { showTimeId: tomorrow.showTimeId, roomId: tomorrow.roomId, seatCount: 1, customer: buyer });

  const now = new Date();
  if (now.getHours() === 23 && now.getMinutes() >= 45) {
    return; // the near-start showtime would cross midnight: the "soon" tests skip below
  }
  const start = new Date(now.getTime() + 8 * 60_000);
  soon = await createShowTime(request, { dayOffset: 0, startAt: hhmm(start), minSeats: 20 });
  nearTicket = await buyTicketsViaApi(request, { showTimeId: soon.showTimeId, roomId: soon.roomId, seatCount: 2, customer: buyer });
  try {
    soonAged = await createShowTime(request, { dayOffset: 0, startAt: hhmm(new Date(Date.now() + 9 * 60_000)), minSeats: 20, minMinAge: 13, maxMinAge: 18 });
  } catch {
    soonAged = null; // no T13+ film/room free at that minute: the age test skips with a reason
  }
});

test.afterAll(async ({ request }) => {
  expect(await cleanupAll(request)).toEqual([]);
});

test.describe('API: gate scan', () => {
  test('scan needs a gate role: anonymous 401, Customer 403; a refused scan is still 200', { tag: ['@BR-BOOK-10', '@BR-AUTH-10'] }, async ({ request }) => {
    expect((await call(request, 'POST', SCAN, { data: { code: 'x' } })).status()).toBe(401);
    expect((await call(request, 'POST', SCAN, { headers: await auth(request, CUSTOMER), data: { code: 'x', theaterId: tomorrow.theaterId } })).status()).toBe(403);
    const unknown = await scan(request, 'e2e-no-such-ticket', tomorrow.theaterId);
    expect(unknown.status(), 'a refusal is data, not an HTTP error').toBe(200);
    expect((await unknown.json()).outcome).toBe(1); // NotFound
    expect((await call(request, 'POST', SCAN, { headers: admin, data: { code: '', theaterId: tomorrow.theaterId } })).status(), 'Code is required').toBe(400);
  });

  test('a ticket for tomorrow is TooEarly; another theater learns nothing; a Pending invoice is NotPaid', { tag: ['@BR-BOOK-09', '@BR-BOOK-10'] }, async ({ request }) => {
    const code = tomorrowTicket.tickets[0].qrCode!;
    const early = await (await scan(request, code, tomorrow.theaterId)).json();
    // Why: admit opens 30 minutes before the start (Gate:AdmitBeforeMinutes); it is a refusal with ticket details, not an error.
    expect(early.outcome).toBe(6);
    expect(early.invoiceCode).toBe(tomorrowTicket.invoiceCode);
    expect(early.seatLabel).toBe(tomorrowTicket.tickets[0].seatLabel);

    // Wrong theater: Outcome only, no movie/seat/invoice leak (even for a ticket that exists).
    const theaters = await callOk<any>(request, 'POST', '/api/Cinema/GetTheaters', { data: { pageIndex: 1, pageSize: 50 } });
    const foreign = theaters.results.find((t: any) => t.id !== tomorrow.theaterId).id;
    const wrong = await (await scan(request, code, foreign)).json();
    expect(wrong.outcome).toBe(4);
    expect(wrong.invoiceCode, 'the theater check reveals nothing about the ticket').toBeFalsy();
    expect(wrong.movieTitle).toBeFalsy();

    // Pending invoice: the QR token exists but nothing is paid.
    const seats = pickSeats(await getSeats(request, tomorrow.showTimeId, tomorrow.roomId), 1);
    const pending = await (await createBooking(request, { showTimeId: tomorrow.showTimeId, roomId: tomorrow.roomId, seats, customer: buyer })).json();
    const notPaid = await (await scan(request, pending.tickets[0].qrCode, tomorrow.theaterId)).json();
    expect(notPaid.outcome).toBe(2);
  });

  test('WrongShowTime when the keeper pinned another showtime', { tag: ['@BR-BOOK-10'] }, async ({ request }) => {
    test.skip(!soon, 'the near-start showtime could not be created (too close to midnight)');
    const res = await (await scan(request, nearTicket.tickets[0].qrCode!, soon!.theaterId, { showTimeId: tomorrow.showTimeId })).json();
    expect(res.outcome).toBe(5);
  });

  test('a paid ticket inside the admit window is admitted once; the second scan is AlreadyUsed', { tag: ['@BR-BOOK-10', '@BR-SCHEMA-03'] }, async ({ request }) => {
    test.skip(!soon, 'the near-start showtime could not be created (too close to midnight)');
    test.skip(soon!.minAge >= 13, 'the picked film needs the age prompt; covered by the age test');
    const code = nearTicket.tickets[0].qrCode!;
    const first = await (await scan(request, code, soon!.theaterId)).json();
    expect(first.outcome, 'Admitted').toBe(0);
    expect(first.seatLabel).toBe(nearTicket.tickets[0].seatLabel);
    expect(first.movieTitle).toBe(soon!.movieTitle);

    const second = await (await scan(request, code, soon!.theaterId)).json();
    expect(second.outcome, 'AlreadyUsed: the atomic UPDATE ... WHERE IsUsed = 0 admits exactly once').toBe(3);
    expect(second.usedAt).toBeTruthy();

    // Two simultaneous scans of the OTHER ticket: exactly one wins.
    const other = nearTicket.tickets[1].qrCode!;
    const race = await Promise.all([scan(request, other, soon!.theaterId), scan(request, other, soon!.theaterId)]);
    const outcomes = (await Promise.all(race.map(async (r) => (await r.json()).outcome))).sort();
    expect(outcomes, 'one Admitted (0), one AlreadyUsed (3)').toEqual([0, 3]);

    // Every attempt is audited (GateScan = 17), whatever its outcome.
    const log = await callOk<any>(request, 'POST', '/api/Cinema/GetAuditLog', { headers: admin, data: { pageIndex: 1, pageSize: 50, filters: { action: '17' } } });
    expect(log.results.length, 'GateScan audit rows exist').toBeGreaterThan(0);
    expect(log.results.every((r: any) => r.action === 17)).toBe(true);
  });

  test('Lookup finds today\'s paid tickets by invoice code, scoped to the theater', { tag: ['@API-CIN-GATE'] }, async ({ request }) => {
    test.skip(!soon, 'the near-start showtime could not be created (too close to midnight)');
    const found = await callOk<any[]>(request, 'POST', '/api/Cinema/Lookup', { headers: admin, data: { invoiceCode: nearTicket.invoiceCode, theaterId: soon!.theaterId } });
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].invoiceCode).toBe(nearTicket.invoiceCode);
    expect(found[0].tickets.length).toBe(2);
    expect(found[0].maskedPhone, 'the phone is masked').not.toMatch(/^\d{9,}$/);

    const none = await callOk<any[]>(request, 'POST', '/api/Cinema/Lookup', { headers: admin, data: { invoiceCode: 'CIN-NO-SUCH-CODE', theaterId: soon!.theaterId } });
    expect(none).toEqual([]);
    // Tomorrow's ticket is not "today's".
    const notToday = await callOk<any[]>(request, 'POST', '/api/Cinema/Lookup', { headers: admin, data: { invoiceCode: tomorrowTicket.invoiceCode, theaterId: tomorrow.theaterId } });
    expect(notToday).toEqual([]);
    // At least one of code/phone is required.
    expect((await call(request, 'POST', '/api/Cinema/Lookup', { headers: admin, data: { theaterId: soon!.theaterId } })).status()).toBe(400);
  });

  test('a film rated T13+ is AgeCheckRequired until the keeper confirms the age', { tag: ['@BR-BOOK-09'] }, async ({ request }) => {
    test.skip(!soonAged, 'no T13+ film could be scheduled in the admit window');
    const bought = await buyTicketsViaApi(request, { showTimeId: soonAged!.showTimeId, roomId: soonAged!.roomId, seatCount: 1, customer: buyer });
    const code = bought.tickets[0].qrCode!;
    const first = await (await scan(request, code, soonAged!.theaterId)).json();
    expect(first.outcome, 'AgeCheckRequired').toBe(8);
    expect(first.minAge).toBeGreaterThanOrEqual(13);
    // The ticket stays unused: re-scan with AgeConfirmed admits it.
    const confirmed = await (await scan(request, code, soonAged!.theaterId, { ageConfirmed: true })).json();
    expect(confirmed.outcome).toBe(0);
  });

  test('a ticket for a finished showtime is Expired', { tag: ['@BR-BOOK-10'] }, async ({ request }) => {
    // Edit tomorrow's showtime into the past (the same trick the review spec uses): its end is behind us. A room refuses two
    // screenings closer than its turnover time, and other specs leave showtimes in the same room, so try a few hours back until one fits.
    const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
    const movie = await callOk<any>(request, 'GET', '/api/Cinema/GetMovie', { params: { id: tomorrow.movieId } });
    let moved: Awaited<ReturnType<typeof call>> | undefined;
    for (const hoursBack of [3, 5, 7, 9, 11, 13]) {
      const ago = new Date(Date.now() - hoursBack * 3_600_000);
      moved = await call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
        headers: admin,
        data: { id: tomorrow.showTimeId, movieId: tomorrow.movieId, roomId: tomorrow.roomId, startTime: iso(ago), endTime: iso(new Date(ago.getTime() + (movie.duration + 5) * 60_000)), projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0 },
      });
      if (moved.status() !== 400 || !(await moved.text()).includes('turnover')) {
        break;
      }
    }
    expect(moved!.status(), await moved!.text()).toBe(200);
    const res = await (await scan(request, tomorrowTicket.tickets[0].qrCode!, tomorrow.theaterId)).json();
    expect(res.outcome, 'Expired').toBe(7);
  });
});

test.describe('API: ValidateTicket (Admin only)', () => {
  test('is Admin-only, admits once and ignores the time window', { tag: ['@BR-BOOK-10', '@BR-DISC-01', '@API-PAY-VALIDATE'] }, async ({ request }) => {
    const validate = (code: string, h?: Record<string, string>) => call(request, 'POST', '/api/Payment/ValidateTicket', { headers: h, data: { qrCode: code } });
    expect((await validate('x')).status()).toBe(401);
    expect((await validate('x', await auth(request, CUSTOMER))).status(), 'Customer').toBe(403);

    // A fresh ticket for a showtime days away: no window check here (unlike Gate.Scan, which says TooEarly).
    const fx = await createShowTime(request, { dayOffset: 3, minSeats: 20 });
    const bought = await buyTicketsViaApi(request, { showTimeId: fx.showTimeId, roomId: fx.roomId, seatCount: 1, customer: buyer });
    const code = bought.tickets[0].qrCode!;
    const first = await (await validate(code, admin)).json();
    expect(first.valid).toBe(true);
    expect(first.invoiceCode).toBe(bought.invoiceCode);
    // A second or unknown validation is refused: either valid=false (200) or a 4xx, never a second admit.
    const refused = async (c: string) => {
      const r = await validate(c, admin);
      return r.status() >= 400 || (await r.json()).valid === false;
    };
    expect(await refused(code), 'already used').toBe(true);
    expect(await refused('e2e-unknown'), 'unknown code').toBe(true);
  });
});
