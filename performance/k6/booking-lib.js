// Shared helpers for the write-path k6 scripts (booking contention + booking flow).
//
// These scripts WRITE to the database: they create throwaway customers through the admin API, book seats on one
// existing showtime, and remove every invoice and user they made in teardown(). Dev/staging only, never production.
//
// Required env (no defaults, so no credential is ever committed):
//   ADMIN_EMAIL, ADMIN_PASSWORD   an Admin account (creates users, frees seats)
//   SHOWTIME_ID, ROOM_ID          a future, active showtime with free seats (copy both from the admin UI or GetShowTimes)
// Optional env:
//   CINEMA_API_URL (default http://localhost:5102)   USERS (default 20)   USER_PASSWORD (default Perf@12345)
//
// The API must run with the auth rate limit raised (it is 10 logins/min per IP by default), otherwise setup() stops on a
// 429:   $env:RateLimiting__AuthPermitLimit = '1000'   before `dotnet run`.
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

export const API = __ENV.CINEMA_API_URL || 'http://localhost:5102';
export const USERS = parseInt(__ENV.USERS || '20', 10);
const USER_PASSWORD = __ENV.USER_PASSWORD || 'Perf@12345';

// A seat conflict is a business answer (400 "already booked"), not a server failure, so it is expected in the race.
export const RACE_STATUSES = http.expectedStatuses(200, 400);

export const bookingWon = new Counter('booking_won');
export const bookingLost = new Counter('booking_lost');
export const bookingServerError = new Counter('booking_server_error');
export const doubleBooking = new Counter('double_booking');
export const createBookingMs = new Trend('create_booking_ms', true);

function need(name) {
  const value = __ENV[name];
  if (!value) {
    fail(`Missing env ${name}. See the header of performance/k6/booking-lib.js.`);
  }
  return value;
}

export function jsonParams(token, extra = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return { headers, ...extra };
}

function post(path, body, token, extra) {
  return http.post(`${API}${path}`, JSON.stringify(body ?? {}), jsonParams(token, extra));
}

export function login(email, password) {
  const res = post('/api/Identity/Login', { emailOrPhone: email, password });
  if (res.status === 429) {
    fail('Login was rate limited (429). Start the API with RateLimiting__AuthPermitLimit=1000 for perf runs.');
  }
  if (res.status !== 200 || !res.json('token')) {
    fail(`Login failed for ${email}: ${res.status} ${res.body}`);
  }
  return res.json('token');
}

function pageAll(path, token) {
  const out = [];
  for (let pageIndex = 1; pageIndex < 20; pageIndex++) {
    const res = post(path, { pageIndex, pageSize: 200 }, token).json();
    out.push(...(res.results || []));
    if (out.length >= res.totalCount || !(res.results || []).length) {
      break;
    }
  }
  return out;
}

function localIso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

/**
 * The showtime the write scripts book on. With SHOWTIME_ID + ROOM_ID it uses that one; otherwise it creates a throwaway
 * showtime (admin API) on a room with enough seats, a few days ahead, trying slots until the overlap rules accept one.
 * `createdShowTime` tells teardownFixture to delete it again.
 */
function ensureShowtime(admin) {
  if (__ENV.SHOWTIME_ID && __ENV.ROOM_ID) {
    return { showTimeId: __ENV.SHOWTIME_ID, roomId: __ENV.ROOM_ID, theaterId: __ENV.THEATER_ID, createdShowTime: false };
  }
  const movies = pageAll('/api/Cinema/GetMovies', admin).filter((m) => m.isActive && m.duration > 0 && (parseInt(/(\d+)/.exec(m.ageRestrictionCode || '') ? /(\d+)/.exec(m.ageRestrictionCode)[1] : '0', 10) <= 12));
  const theaters = pageAll('/api/Cinema/GetTheaters', admin);
  const theaterById = {};
  theaters.forEach((t) => { theaterById[t.id] = t; });
  const rooms = pageAll('/api/Cinema/GetRooms', admin).filter((r) => r.status === 0 && theaterById[r.theaterId] && theaterById[r.theaterId].isActive && r.seatCount >= 40);
  if (!movies.length || !rooms.length) {
    fail(`Cannot create a showtime: ${movies.length} usable movies, ${rooms.length} usable rooms. Pass SHOWTIME_ID and ROOM_ID instead.`);
  }

  for (let attempt = 0; attempt < 80; attempt++) {
    const movie = movies[attempt % movies.length];
    const room = rooms[attempt % rooms.length];
    const dayOffset = 2 + (attempt % 5);
    const start = new Date();
    start.setDate(start.getDate() + dayOffset);
    start.setHours(8 + (attempt % 13), (attempt % 2) * 30, 0, 0);
    const end = new Date(start.getTime() + (movie.duration + 5) * 60000);
    const dayIso = localIso(start).slice(0, 10);
    if ((movie.releaseDate && movie.releaseDate.slice(0, 10) > dayIso) || (movie.endDate && movie.endDate.slice(0, 10) < dayIso)) {
      continue; // not showing that day; asking the server would only produce a 400
    }
    // A refused slot (overlap, availability) is part of the search, not a failure of the system under test.
    const res = post('/api/Cinema/CreateShowTime', {
      movieId: movie.id, roomId: room.id, startTime: localIso(start), endTime: localIso(end),
      projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0,
    }, admin, { responseCallback: http.expectedStatuses(200, 400), tags: { name: 'setup_create_showtime' } });
    if (res.status !== 200) {
      continue;
    }
    const showTimeId = res.json('id');
    const prices = http.post(`${API}/api/Payment/GetShowTimePrices?showTimeId=${showTimeId}&roomId=${room.id}`, null, jsonParams(null)).json();
    if (prices && prices.length) {
      return { showTimeId, roomId: room.id, theaterId: room.theaterId, createdShowTime: true };
    }
    http.del(`${API}/api/Cinema/DeleteShowTime?id=${showTimeId}`, null, jsonParams(admin));
  }
  fail('Could not create a showtime in 80 attempts. Pass SHOWTIME_ID and ROOM_ID instead.');
}

/** Everything the write-path scripts need: admin token, N logged-in customers, free seats and a patron category. */
export function provisionFixture(userCount) {
  const admin = login(need('ADMIN_EMAIL'), need('ADMIN_PASSWORD'));
  const slot = ensureShowtime(admin);
  const { showTimeId, roomId } = slot;

  const types = post('/api/Cinema/GetUserTypes', { pageIndex: 1, pageSize: 50 }, admin).json('results');
  const customerType = (types || []).find((t) => t.name === 'Customer');
  if (!customerType) {
    fail('User type "Customer" not found.');
  }

  const stamp = Date.now();
  const users = [];
  for (let i = 0; i < userCount; i++) {
    const email = `perf-${stamp}-${i}@perf.test`;
    const phone = '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const created = post('/api/Identity/CreateUser', {
      name: `perf-${stamp}-${i}`, email, phone, password: USER_PASSWORD, userTypeId: customerType.id, theaterId: null, status: 0,
    }, admin);
    if (created.status !== 200) {
      teardownFixture({ admin, users, showTimeId, createdShowTime: slot.createdShowTime });
      fail(`CreateUser ${i} failed: ${created.status} ${created.body}`);
    }
    users.push({ id: created.json('id'), email, password: USER_PASSWORD, token: login(email, USER_PASSWORD) });
  }

  const seatRes = post('/api/Payment/GetSeats', { pageIndex: 1, pageSize: 200, filters: { showTimeId, roomId } });
  const seatIds = (seatRes.json('results') || [])
    .filter((s) => s.status === 0 && !s.isLocked && !s.isAisle && !s.isDouble && !s.seatGroupId)
    .map((s) => s.id);

  const priceRes = http.post(`${API}/api/Payment/GetShowTimePrices?showTimeId=${showTimeId}&roomId=${roomId}`, null, jsonParams(null));
  const category = (priceRes.json() || [])
    .filter((p) => !p.requiresIdCheck && !p.isDouble)
    .sort((a, b) => a.price - b.price)[0];
  if (!category) {
    teardownFixture({ admin, users, showTimeId, createdShowTime: slot.createdShowTime });
    fail('No Standard patron category without an ID check is priced for this showtime.');
  }

  return {
    admin, users, seatIds, patronCategoryId: category.patronCategoryId, showTimeId, roomId,
    theaterId: slot.theaterId, createdShowTime: slot.createdShowTime,
  };
}

export function bookingBody(fixture, seatId) {
  return {
    showTimeId: fixture.showTimeId,
    roomId: fixture.roomId,
    seats: [{ seatId, patronCategoryId: fixture.patronCategoryId }],
    foods: [],
    paymentMethod: 'VNPay',
    pointsToRedeem: 0,
    ageConfirmed: true,
  };
}

/** Deletes every invoice the throwaway users own (admin DeleteInvoice frees the seats), then deactivates the users. */
export function teardownFixture(fixture) {
  for (const user of fixture.users) {
    const mine = post('/api/Payment/GetMyInvoices', { pageIndex: 1, pageSize: 200 }, user.token);
    for (const invoice of (mine.status === 200 ? mine.json('results') : []) || []) {
      http.del(`${API}/api/Cinema/DeleteInvoice?id=${invoice.id}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
    }
    http.post(`${API}/api/Identity/DeleteUser?id=${user.id}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  }
  if (fixture.createdShowTime) {
    http.del(`${API}/api/Cinema/DeleteShowTime?id=${fixture.showTimeId}`, null, jsonParams(fixture.admin, { tags: { name: 'cleanup' } }));
  }
}

/** Counts the Pending invoices the throwaway users hold, i.e. how many bookings actually got through. */
export function countHeldInvoices(fixture) {
  let held = 0;
  for (const user of fixture.users) {
    const mine = post('/api/Payment/GetMyInvoices', { pageIndex: 1, pageSize: 200 }, user.token);
    held += ((mine.status === 200 ? mine.json('results') : []) || []).length;
  }
  return held;
}

export function checkStatus(res, expected, name) {
  return check(res, { [`${name} is ${expected}`]: (r) => r.status === expected });
}

/** Writes the end-of-run summary to logs/ (git-ignored) as well as printing it. */
export function summaryTo(name) {
  return (data) => ({
    stdout: textSummary(data, { indent: ' ', enableColors: false }),
    [`.local/logs/k6-${name}-summary.json`]: JSON.stringify(data, null, 2),
  });
}
