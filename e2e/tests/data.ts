import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { ADMIN, CUSTOMER, STAFF, bearer, uniqueName, type Credentials } from './helpers';

/**
 * Data set-up through the REAL API (no SQL). Every helper takes the Playwright `request` fixture (any `baseURL`,
 * the paths are absolute so the spec's `test.use({ baseURL })` does not matter as long as it is the API or the
 * helpers are given `API_URL`; `api()` below resolves paths against `API_URL` explicitly).
 *
 * The dev DB has no upcoming showtime, so a spec that needs one calls `createShowTime()` in `beforeAll`, buys what
 * it needs through `buyTicketsViaApi()`, and calls `cleanupAll()` in `afterAll`. Everything created through these
 * helpers is registered in a per-worker registry (module state), so one `cleanupAll(request)` removes the invoices
 * first (tickets reference the showtime) and then the showtimes.
 *
 * What cannot be removed: audit-log rows, loyalty points that were earned (the points stay on the customer), and
 * the e2e invoices' effect on report totals (the invoices themselves ARE deleted).
 */

const API = process.env.CINEMA_API_URL ?? 'http://localhost:5102';

function url(path: string): string {
  return path.startsWith('http') ? path : `${API}${path}`;
}

// ───────────────────────────── auth ─────────────────────────────

const tokenCache = new Map<string, Promise<Record<string, string>>>();
const TOKEN_FILE = path.resolve(__dirname, '../.auth/api-tokens.json');

function readTokenFile(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function stillValid(token: string | undefined): token is string {
  if (!token) {
    return false;
  }
  try {
    const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).exp as number;
    return exp * 1000 - Date.now() > 10 * 60_000;
  } catch {
    return false;
  }
}

async function loginWithBackoff(request: APIRequestContext, credentials: Credentials): Promise<Record<string, string>> {
  // The login endpoint allows 10 requests/minute/IP (RateLimiting:AuthPermitLimit): wait out a 429 instead of failing.
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      return await bearer(request, credentials);
    } catch (e) {
      if (!String(e).includes('429') || Date.now() > deadline) {
        throw e;
      }
      await new Promise((r) => setTimeout(r, 6_000)); // back-off on the rate-limit condition, not a fixed sleep between steps
    }
  }
}

/**
 * Cached `Authorization` header for an account. The login endpoint is rate limited per IP (10/min by default), and
 * every spec file runs in its own worker, so tokens are cached in memory AND in `.auth/api-tokens.json` (git-ignored,
 * JWT lives 24 h) and re-used until 10 minutes before they expire. Throwaway accounts are never cached on disk.
 * A 429 is waited out. Use this instead of `bearer()` in specs.
 */
export function auth(request: APIRequestContext, credentials: Credentials = ADMIN): Promise<Record<string, string>> {
  const key = credentials.email;
  let cached = tokenCache.get(key);
  if (!cached) {
    cached = (async () => {
      const onDisk = readTokenFile()[key];
      if (stillValid(onDisk)) {
        return { Authorization: `Bearer ${onDisk}` };
      }
      const headers = await loginWithBackoff(request, credentials);
      if ([ADMIN.email, CUSTOMER.email, STAFF.email].includes(key)) {
        const all = readTokenFile();
        all[key] = headers.Authorization.replace(/^Bearer /, '');
        fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
        fs.writeFileSync(TOKEN_FILE, JSON.stringify(all));
      }
      return headers;
    })();
    tokenCache.set(key, cached);
    cached.catch(() => tokenCache.delete(key));
  }
  return cached;
}

/** POST/GET/PUT/DELETE against the API with the given headers; JSON body is sent as JSON. */
export async function call(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  options: { headers?: Record<string, string>; data?: unknown; params?: Record<string, string | number | boolean> } = {},
): Promise<APIResponse> {
  return request.fetch(url(path), { method, headers: options.headers, data: options.data, params: options.params });
}

export async function callOk<T = any>(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  options: { headers?: Record<string, string>; data?: unknown; params?: Record<string, string | number | boolean> } = {},
): Promise<T> {
  const res = await call(request, method, path, options);
  if (!res.ok()) {
    throw new Error(`${method} ${path} -> ${res.status()} ${await res.text()}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// ───────────────────────────── VNPay signing ─────────────────────────────

/** Mirrors System.Net.WebUtility.UrlEncode as used by VnPayGateway: space is '+', ' and ~ are percent-encoded. */
export function vnpUrlEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/%20/g, '+')
    .replace(/['~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/** The API's `Payments:VnPay:HashSecret`, passed in by `scripts/run-locked.mjs` as `E2E_VNPAY_HASH_SECRET`. */
export function vnpaySecret(): string {
  const secret = process.env.E2E_VNPAY_HASH_SECRET ?? '';
  if (!secret) {
    throw new Error('E2E_VNPAY_HASH_SECRET is not set: run through `node scripts/run-locked.mjs`.');
  }
  return secret;
}

/** Adds `vnp_SecureHash` (HMAC-SHA512 over the sorted, URL-encoded params) exactly like VnPayGateway verifies it. */
export function signVnPay(params: Record<string, string>, secret: string = vnpaySecret()): Record<string, string> {
  const data = Object.keys(params)
    .filter((k) => k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType')
    .sort()
    .map((k) => `${vnpUrlEncode(k)}=${vnpUrlEncode(params[k])}`)
    .join('&');
  const hash = createHmac('sha512', secret).update(data, 'utf8').digest('hex');
  return { ...params, vnp_SecureHash: hash };
}

export interface IpnOptions {
  /** `vnp_TxnRef` from the redirect URL (invoice id N-format + per attempt suffix). */
  txnRef: string;
  /** VND amount (NOT x100); the helper multiplies. */
  amount: number;
  /** Default '00' (success). Any other value is a failed payment. */
  responseCode?: string;
  /** Default equals responseCode. */
  transactionStatus?: string;
  transactionNo?: string;
  /** Replace the computed signature with this value (bad-signature tests). */
  badSignature?: string;
}

/**
 * Delivers one gateway IPN (GET /api/Payment/PaymentCallback?provider=VNPay...) and returns the raw response. The
 * answer body is `{RspCode, Message}`; use `ipnCode(res)` to read it.
 */
export async function deliverIpn(request: APIRequestContext, o: IpnOptions): Promise<APIResponse> {
  const code = o.responseCode ?? '00';
  const params = signVnPay({
    vnp_TxnRef: o.txnRef,
    vnp_Amount: String(Math.round(o.amount) * 100),
    vnp_ResponseCode: code,
    vnp_TransactionStatus: o.transactionStatus ?? code,
    vnp_TransactionNo: o.transactionNo ?? `e2e${Date.now()}${Math.floor(Math.random() * 1000)}`,
  });
  if (o.badSignature !== undefined) {
    params.vnp_SecureHash = o.badSignature;
  }
  return request.get(url('/api/Payment/PaymentCallback'), { params: { provider: 'VNPay', ...params } });
}

export async function ipnCode(res: APIResponse): Promise<string> {
  expect(res.status(), 'a VNPay IPN is always answered HTTP 200').toBe(200);
  return (await res.json()).RspCode as string;
}

// ───────────────────────────── cleanup registry ─────────────────────────────

const created = { showTimes: new Set<string>(), invoices: new Set<string>() };

/** Remember an invoice so `cleanupAll` deletes it (use for invoices created by direct `createBooking` calls). */
export function trackInvoice(invoiceId: string): void {
  created.invoices.add(invoiceId);
}

/** Admin DeleteInvoice: removes a Pending/Paid/Cancelled invoice and its tickets (frees the seats). Tolerates 404. */
export async function cancelInvoice(request: APIRequestContext, invoiceId: string): Promise<void> {
  const admin = await auth(request, ADMIN);
  const res = await call(request, 'DELETE', '/api/Cinema/DeleteInvoice', { headers: admin, params: { id: invoiceId } });
  if (![204, 404].includes(res.status())) {
    throw new Error(`DeleteInvoice ${invoiceId} -> ${res.status()} ${await res.text()}`);
  }
  created.invoices.delete(invoiceId);
}

/** Admin DeleteShowTime. Fails (400/409) while invoices still reference it: delete those first or use `cleanupAll`. */
export async function deleteShowTime(request: APIRequestContext, showTimeId: string): Promise<void> {
  const admin = await auth(request, ADMIN);
  const res = await call(request, 'DELETE', '/api/Cinema/DeleteShowTime', { headers: admin, params: { id: showTimeId } });
  if (![200, 204, 404].includes(res.status())) {
    throw new Error(`DeleteShowTime ${showTimeId} -> ${res.status()} ${await res.text()}`);
  }
  created.showTimes.delete(showTimeId);
}

// ───────────────────────────── moving a showtime into the past ─────────────────────────────
// The API refuses to CREATE a showtime in the past but allows editing one into it, which is how specs get a "started" or "finished"
// showtime. A freshly seeded database (CI) has five showtimes a day in every room, and a room needs a turnover gap (10-25 minutes)
// around each screening, so the edit only works at a time the room is actually free: look for one instead of assuming it.

interface RoomSlot {
  start: number;
  end: number;
}

async function showTimesOfRoom(request: APIRequestContext, roomId: string, from: Date, to: Date, ignoreId?: string): Promise<RoomSlot[]> {
  const admin = await auth(request, ADMIN);
  const slots: RoomSlot[] = [];
  for (let pageIndex = 1; pageIndex <= 10; pageIndex++) {
    const res = await callOk<{ results: Array<{ id: string; startTime: string; endTime: string }> }>(request, 'POST', '/api/Cinema/GetShowTimeList', {
      headers: admin,
      data: { pageIndex, pageSize: 200, filters: { roomId, from: localIso(from), to: localIso(to) } },
    });
    for (const r of res.results) {
      if (r.id !== ignoreId) {
        slots.push({ start: new Date(r.startTime).getTime(), end: new Date(r.endTime).getTime() });
      }
    }
    if (res.results.length < 200) {
      break;
    }
  }
  return slots;
}

export interface PastSlotOptions {
  /** The showtime being moved (its own current slot does not count as busy). */
  ignoreId?: string;
  /** The slot starts (or, with `endedByNow`, ends) at least this long ago. Default 10. */
  minutesAgo?: number;
  /** The whole screening is over, not just started. */
  endedByNow?: boolean;
  /** How far back to look. Default 20 hours. */
  lookbackHours?: number;
  /** Free time wanted on each side of the screening (the largest room turnover is 25 minutes). Default 30. */
  gapMinutes?: number;
}

/** Start times in the past, latest first on a 5-minute grid, at which a screening of `durationMinutes` fits in the room. */
export async function freePastStarts(request: APIRequestContext, roomId: string, durationMinutes: number, o: PastSlotOptions = {}): Promise<Date[]> {
  const minute = 60_000;
  const now = Date.now();
  const gap = (o.gapMinutes ?? 30) * minute;
  const length = durationMinutes * minute;
  const latest = now - (o.minutesAgo ?? 10) * minute - (o.endedByNow ? length : 0);
  const earliest = now - (o.lookbackHours ?? 20) * 60 * minute;
  const busy = await showTimesOfRoom(request, roomId, new Date(earliest - 24 * 60 * minute), new Date(now + 60 * minute), o.ignoreId);
  const free: Date[] = [];
  let start = Math.floor(latest / (5 * minute)) * 5 * minute;
  while (start >= earliest && free.length < 12) {
    const clash = busy.some((b) => start - gap < b.end && start + length + gap > b.start);
    if (clash) {
      start -= 5 * minute;
    } else {
      free.push(new Date(start));
      start -= 30 * minute; // a spare candidate is only useful if it is a different slot
    }
  }
  return free;
}

/**
 * Edits a showtime into the past at a time its room is free (see above) and returns the answer of the edit that was accepted.
 * `extra` overrides fields of the update (for example `{ isActive: false }`). Throws when the room has no free past slot at all.
 */
export async function moveShowTimeIntoPast(
  request: APIRequestContext,
  st: { showTimeId: string; movieId: string; roomId: string },
  o: PastSlotOptions & { extra?: Record<string, unknown> } = {},
): Promise<{ response: APIResponse; start: Date; end: Date }> {
  const admin = await auth(request, ADMIN);
  const movie = await callOk<{ duration: number }>(request, 'GET', '/api/Cinema/GetMovie', { params: { id: st.movieId } });
  const length = (movie.duration + 5) * 60_000;
  const starts = await freePastStarts(request, st.roomId, movie.duration + 5, { ...o, ignoreId: st.showTimeId });
  if (starts.length === 0) {
    throw new Error(`moveShowTimeIntoPast: room ${st.roomId} has no free ${movie.duration + 5}-minute slot in the last ${o.lookbackHours ?? 20} hours`);
  }
  let last: { response: APIResponse; start: Date; end: Date } | undefined;
  for (const start of starts) {
    const end = new Date(start.getTime() + length);
    const response = await call(request, 'PUT', '/api/Cinema/UpdateShowTime', {
      headers: admin,
      data: {
        id: st.showTimeId, movieId: st.movieId, roomId: st.roomId, startTime: localIso(start), endTime: localIso(end),
        projectionForm: 1, showTimeType: 0, isActive: true, basePrice: 0, ...o.extra,
      },
    });
    last = { response, start, end };
    // 400 = a rule such as "the film is not released yet on that day": try the next, earlier or later, free slot.
    if (response.status() !== 400) {
      return last;
    }
  }
  return last!;
}

/**
 * Deletes every invoice and showtime this worker created through the helpers (invoices first). Never throws: a
 * failure is returned so the spec can assert on it or just log it. Call it in `test.afterAll`.
 */
export async function cleanupAll(request: APIRequestContext): Promise<string[]> {
  const problems: string[] = [];
  for (const id of [...created.invoices]) {
    try {
      await cancelInvoice(request, id);
    } catch (e) {
      problems.push(String(e));
    }
  }
  for (const id of [...created.showTimes]) {
    try {
      await deleteShowTime(request, id);
    } catch (e) {
      problems.push(String(e));
    }
  }
  return problems;
}

// ───────────────────────────── showtime ─────────────────────────────

export interface ShowTimeFixture {
  showTimeId: string;
  roomId: string;
  roomName: string;
  movieId: string;
  movieSlug: string;
  movieTitle: string;
  /** Numeric minimum age of the film's rating (K/P = 0, T13 = 13, T16 = 16, T18 = 18). */
  minAge: number;
  theaterId: string;
  theaterName: string;
  /** `Theater.MaxSeatsPerBooking` of the room's theater. */
  maxSeatsPerBooking: number;
  /** Local wall-clock ISO strings without a zone, the way the API stores them (`2026-11-30T14:05:00`). */
  startTime: string;
  endTime: string;
  seatCount: number;
}

export interface CreateShowTimeOptions {
  /** Force a movie (must be active and released). Default: random active movie. */
  movieId?: string;
  /** Force a room. Default: random active room of an active theater with at least `minSeats` seats. */
  roomId?: string;
  /** Only pick films whose minimum age is <= this (default 12: no age gate). Pass 18 to allow any film. */
  maxMinAge?: number;
  /** Only pick films whose minimum age is >= this (use 13 for the age-gate rules). */
  minMinAge?: number;
  /** Rooms with fewer seats are skipped (default 20). */
  minSeats?: number;
  /** Day offset from today (default 1 = tomorrow). */
  dayOffset?: number;
  /** Fixed local start `HH:mm` (default: a random free slot between 08:00 and 21:00). */
  startAt?: string;
  /** `Theater.MaxSeatsPerBooking` must be >= this (default 1). */
  minMaxSeatsPerBooking?: number;
  basePrice?: number;
  /** Only rooms of this theater. */
  theaterId?: string;
  /** `Theater.MaxSeatsPerBooking` must be <= this (use 12 to test the cap without needing a huge room). */
  maxMaxSeatsPerBooking?: number;
  /** 1 = 2D (default), 2 = 3D. A 3D showtime needs a room type that supports 3D. */
  projectionForm?: 1 | 2;
  /** The room must have these seat kinds (checked on the live seat map; other rooms are tried until one fits). */
  needs?: Array<'double' | 'aisle'>;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function minAgeOf(ageCode: string | null | undefined): number {
  const m = /(\d+)/.exec(ageCode ?? '');
  return m ? Number(m[1]) : 0;
}

async function page<T>(request: APIRequestContext, path: string, headers: Record<string, string>, filters: Record<string, string> = {}): Promise<T[]> {
  const out: T[] = [];
  for (let pageIndex = 1; pageIndex < 20; pageIndex++) {
    const res = await callOk<{ results: T[]; totalCount: number }>(request, 'POST', path, {
      headers,
      data: { pageIndex, pageSize: 200, filters },
    });
    out.push(...res.results);
    if (out.length >= res.totalCount || res.results.length === 0) {
      break;
    }
  }
  return out;
}

/**
 * Creates a real showtime through `POST /api/Cinema/CreateShowTime` (Admin) on tomorrow (or `dayOffset`) at a free
 * slot of a room whose prices resolve and whose theater is active, and registers it for `cleanupAll`. Retries other
 * slots/rooms when the overlap or availability rules refuse the first pick. Throws if nothing fits after 40 tries.
 */
/**
 * A showtime the PUBLIC pages can actually show. The movie detail payload every customer-facing page reads -
 * the detail list, the deep link, the quick-booking bar - carries only today + the next 3 days
 * (`MovieManager.ScheduleWindowDays`). `createShowTime` with no `dayOffset` is free to fall back to day
 * 15..17 when the nearer day is full, and a fixture placed there is invisible to those pages: the page is
 * then right to show nothing, and the spec fails on its own fixture rather than on the app.
 *
 * So name the day, and try each one inside the window before giving up.
 */
export async function createShowTimeInWindow(request: APIRequestContext, opts: CreateShowTimeOptions = {}): Promise<ShowTimeFixture> {
  let last: Error | undefined;
  for (const dayOffset of [1, 2, 3]) {
    try {
      return await createShowTime(request, { ...opts, dayOffset });
    } catch (error) {
      last = error as Error; // every room busy that day: try the next, still inside the window
    }
  }
  throw new Error(`createShowTimeInWindow: no free slot on day 1, 2 or 3 (${last?.message})`);
}

export async function createShowTime(request: APIRequestContext, opts: CreateShowTimeOptions = {}): Promise<ShowTimeFixture> {
  const admin = await auth(request, ADMIN);
  const today = new Date();
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (opts.dayOffset ?? 1));
  const dayIso = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;

  const [movies, rooms, theaters] = await Promise.all([
    page<any>(request, '/api/Cinema/GetMovies', admin),
    page<any>(request, '/api/Cinema/GetRooms', admin),
    page<any>(request, '/api/Cinema/GetTheaters', admin),
  ]);
  const theaterById = new Map(theaters.map((t) => [t.id, t]));
  const maxAge = opts.maxMinAge ?? 12;
  const minAge = opts.minMinAge ?? 0;

  const movieCandidates = shuffle(
    movies.filter((m) => {
      const age = minAgeOf(m.ageRestrictionCode);
      return (
        (opts.movieId ? m.id === opts.movieId : true) &&
        m.isActive &&
        m.duration > 0 &&
        m.releaseDate <= dayIso &&
        (!m.endDate || m.endDate >= dayIso) &&
        age <= maxAge &&
        age >= minAge
      );
    }),
  );
  const roomCandidates = shuffle(
    rooms.filter((r) => {
      const theater = theaterById.get(r.theaterId);
      return (
        (opts.roomId ? r.id === opts.roomId : true) &&
        (opts.theaterId ? r.theaterId === opts.theaterId : true) &&
        r.status === 0 &&
        theater?.isActive &&
        (theater.maxSeatsPerBooking ?? 10) >= (opts.minMaxSeatsPerBooking ?? 1) &&
        (theater.maxSeatsPerBooking ?? 10) <= (opts.maxMaxSeatsPerBooking ?? 50) &&
        r.seatCount >= (opts.minSeats ?? 20)
      );
    }),
  );
  if (movieCandidates.length === 0 || roomCandidates.length === 0) {
    throw new Error(`createShowTime: no candidate (movies ${movieCandidates.length}, rooms ${roomCandidates.length})`);
  }

  let lastError = '';
  // One attempt per room at least: a precheck is a single read, and on a seeded database most rooms are busy at any given time.
  const attempts = Math.max(40, roomCandidates.length * 2);
  for (let attempt = 0; attempt < attempts; attempt++) {
    const movie = movieCandidates[attempt % movieCandidates.length];
    const room = roomCandidates[attempt % roomCandidates.length];
    // A seeded database (CI) has five screenings a day in every room, so a blind random time almost always hits one: read what the
    // room has that day and pick a time with room to breathe on both sides (turnover is at most 25 minutes).
    const length = (movie.duration + 5) * 60_000;
    const gap = 25 * 60_000;
    // The seeded grid covers about two weeks. A spec that does not care which day it is (no `dayOffset`) may fall back to a day after it
    // when this room is full on the requested day; one that names its day (today, +3, ...) keeps it and tries another room.
    const shifts = opts.dayOffset === undefined ? [0, 15, 16, 17] : [0];
    let start: Date | undefined;
    for (const shift of shifts) {
      const attemptDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift);
      const busy = await showTimesOfRoom(request, room.id, new Date(attemptDay.getFullYear(), attemptDay.getMonth(), attemptDay.getDate() - 1, 12), new Date(attemptDay.getFullYear(), attemptDay.getMonth(), attemptDay.getDate() + 1, 1));
      const fits = (candidate: Date) => !busy.some((b) => candidate.getTime() - gap < b.end && candidate.getTime() + length + gap > b.start);
      const at = (minutes: number) => new Date(attemptDay.getFullYear(), attemptDay.getMonth(), attemptDay.getDate(), Math.floor(minutes / 60), minutes % 60);
      if (opts.startAt) {
        const [h, m] = opts.startAt.split(':').map(Number);
        if (fits(at(h * 60 + m))) {
          start = at(h * 60 + m);
          break;
        }
        continue;
      }
      // Every 5 minutes between 08:00 and 21:00 where the screening fits; random so parallel runs rarely collide.
      const options: Date[] = [];
      for (let minutes = 8 * 60; minutes <= 21 * 60; minutes += 5) {
        if (fits(at(minutes))) {
          options.push(at(minutes));
        }
      }
      if (options.length > 0) {
        start = options[Math.floor(Math.random() * options.length)];
        break;
      }
    }
    if (!start) {
      lastError = `room ${room.name} has no free slot${opts.startAt ? ` at ${opts.startAt}` : ''} on ${dayIso}`;
      continue;
    }
    const end = new Date(start.getTime() + (movie.duration + 5) * 60_000);
    const res = await call(request, 'POST', '/api/Cinema/CreateShowTime', {
      headers: admin,
      data: {
        movieId: movie.id,
        roomId: room.id,
        startTime: localIso(start),
        endTime: localIso(end),
        projectionForm: opts.projectionForm ?? 1,
        showTimeType: 0,
        isActive: true,
        basePrice: opts.basePrice ?? 0,
      },
    });
    if (!res.ok()) {
      lastError = `${res.status()} ${await res.text()}`;
      continue;
    }
    const st = await res.json();
    created.showTimes.add(st.id);
    // A room with no resolvable price (no patron-category rows for its type) cannot sell: try another one.
    const prices = await callOk<any[]>(request, 'POST', '/api/Payment/GetShowTimePrices', { params: { showTimeId: st.id, roomId: room.id } });
    if (prices.length === 0) {
      await deleteShowTime(request, st.id);
      lastError = 'room has no resolvable prices';
      continue;
    }
    if (opts.needs?.length) {
      const seats = await getSeats(request, st.id, room.id);
      const has = { double: seats.some((x) => x.isDouble), aisle: seats.some((x) => x.isAisle) };
      if (opts.needs.some((n) => !has[n])) {
        await deleteShowTime(request, st.id);
        lastError = 'room lacks ' + opts.needs.join('+');
        continue;
      }
    }
    const theater = theaterById.get(room.theaterId);
    return {
      showTimeId: st.id,
      roomId: room.id,
      roomName: room.name,
      movieId: movie.id,
      movieSlug: movie.slug,
      movieTitle: movie.title,
      minAge: minAgeOf(movie.ageRestrictionCode),
      theaterId: room.theaterId,
      theaterName: theater.name,
      maxSeatsPerBooking: theater.maxSeatsPerBooking ?? 10,
      startTime: st.startTime ?? localIso(start),
      endTime: st.endTime ?? localIso(end),
      seatCount: room.seatCount,
    };
  }
  throw new Error(`createShowTime: gave up after ${attempts} attempts, last error: ${lastError}`);
}

// ───────────────────────────── seats and prices ─────────────────────────────

export interface Seat {
  id: string;
  rowName: string;
  colIndex: number;
  displayNumber: number;
  isDouble: boolean;
  isAisle: boolean;
  /** 0 Available, 1 Reserved (advisory lock), 2 Occupied (Pending/Paid invoice). */
  status: number;
  price: number;
  isLocked: boolean;
  seatGroupId: string | null;
}

export interface PriceRow {
  patronCategoryId: string;
  patronCategoryName: string;
  seatTypeId: string;
  kind: number;
  isDouble: boolean;
  price: number;
  requiresIdCheck: boolean;
}

/** Seat map of a showtime/room (public endpoint), aisles included. Label = `${rowName}${displayNumber}`. */
export async function getSeats(request: APIRequestContext, showTimeId: string, roomId: string): Promise<Seat[]> {
  const res = await callOk<{ results: Seat[] }>(request, 'POST', '/api/Payment/GetSeats', {
    data: { pageIndex: 1, pageSize: 200, filters: { showTimeId, roomId } },
  });
  return res.results;
}

export async function getPrices(request: APIRequestContext, showTimeId: string, roomId: string): Promise<PriceRow[]> {
  return callOk<PriceRow[]>(request, 'POST', '/api/Payment/GetShowTimePrices', { params: { showTimeId, roomId } });
}

export const seatLabel = (s: Seat): string => `${s.rowName}${s.displayNumber}`;

/**
 * Picks `count` adjacent bookable Standard seats (Available, not aisle, not double) in one row. `skip` excludes seat ids
 * (so two callers can take disjoint seats). Throws when the room has no such run.
 */
export function pickSeats(seats: Seat[], count: number, skip: Iterable<string> = []): Seat[] {
  const skipSet = new Set(skip);
  const rows = new Map<string, Seat[]>();
  for (const s of seats) {
    if (!s.isAisle && !s.isDouble && !s.seatGroupId && s.status === 0 && !s.isLocked && !skipSet.has(s.id)) {
      rows.set(s.rowName, [...(rows.get(s.rowName) ?? []), s]);
    }
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.colIndex - b.colIndex);
    for (let i = 0; i + count <= row.length; i++) {
      const run = row.slice(i, i + count);
      if (run[run.length - 1].colIndex - run[0].colIndex === count - 1) {
        return run;
      }
    }
  }
  // fall back to non-adjacent seats from any rows (large counts in small rows)
  const flat = [...rows.values()].flat();
  if (flat.length >= count) {
    return flat.slice(0, count);
  }
  throw new Error(`pickSeats: only ${flat.length} bookable standard seats left, wanted ${count}`);
}

/** Seats that belong to a double (paired) seat group, or [] when the room has none. Returned as complete pairs. */
export function pickDoublePair(seats: Seat[], skip: Iterable<string> = []): Seat[] {
  const skipSet = new Set(skip);
  const groups = new Map<string, Seat[]>();
  for (const s of seats) {
    if (s.seatGroupId && !s.isAisle && s.status === 0 && !skipSet.has(s.id)) {
      groups.set(s.seatGroupId, [...(groups.get(s.seatGroupId) ?? []), s]);
    }
  }
  for (const g of groups.values()) {
    if (g.length >= 2) {
      return g;
    }
  }
  return [];
}

/** The cheapest Standard (or double) price row that needs no ID check: the patron category used for a seat. */
export function patronFor(prices: PriceRow[], seat: Seat): PriceRow {
  const wanted = prices
    .filter((p) => !p.requiresIdCheck && p.isDouble === seat.isDouble)
    .sort((a, b) => a.price - b.price);
  const row = wanted[0] ?? prices.filter((p) => !p.requiresIdCheck).sort((a, b) => a.price - b.price)[0];
  if (!row) {
    throw new Error('patronFor: no patron category without an ID check is priced for this showtime');
  }
  return row;
}

export interface BookingOptions {
  showTimeId: string;
  roomId: string;
  /** Explicit seats (take precedence over `seatCount`). */
  seats?: Seat[];
  seatCount?: number;
  customer?: Credentials;
  ageConfirmed?: boolean;
  discountCode?: string;
  pointsToRedeem?: number;
  connectionId?: string;
  paymentMethod?: string;
  /** Overrides the computed seat items, e.g. `[{ seatId, patronCategoryId: null }]` for negative tests. */
  seatItems?: { seatId: string; patronCategoryId: string | null }[];
}

/**
 * The raw CreateBooking call as `customer` (default `khach01@cinema.vn`), returning the response so a spec can assert a
 * 400. On success the invoice is registered for `cleanupAll`. `ageConfirmed` defaults to true.
 */
export async function createBooking(request: APIRequestContext, o: BookingOptions): Promise<APIResponse> {
  const headers = await auth(request, o.customer ?? CUSTOMER);
  let seatItems = o.seatItems;
  if (!seatItems) {
    const seats = o.seats ?? pickSeats(await getSeats(request, o.showTimeId, o.roomId), o.seatCount ?? 1);
    const prices = await getPrices(request, o.showTimeId, o.roomId);
    seatItems = seats.map((s) => ({ seatId: s.id, patronCategoryId: patronFor(prices, s).patronCategoryId }));
  }
  const res = await call(request, 'POST', '/api/Payment/CreateBooking', {
    headers,
    data: {
      showTimeId: o.showTimeId,
      roomId: o.roomId,
      seats: seatItems,
      foods: [],
      discountCode: o.discountCode,
      paymentMethod: o.paymentMethod ?? 'VNPay',
      pointsToRedeem: o.pointsToRedeem ?? 0,
      connectionId: o.connectionId,
      ageConfirmed: o.ageConfirmed ?? true,
    },
  });
  if (res.ok()) {
    const body = await res.json();
    trackInvoice(body.invoiceId);
  }
  return res;
}

export interface PaymentStart {
  provider: string;
  paymentReference: string;
  redirectUrl?: string;
  alreadyPaid: boolean;
}

/** InitiatePayment as the owner; returns the raw response (400 when the invoice cannot be paid). */
export async function initiatePayment(request: APIRequestContext, invoiceId: string, customer: Credentials = CUSTOMER, provider = 'VNPay'): Promise<APIResponse> {
  return call(request, 'POST', '/api/Payment/InitiatePayment', {
    headers: await auth(request, customer),
    data: { invoiceId, provider },
  });
}

/** `vnp_TxnRef` and amount (VND) from a VNPay redirect URL, to build the matching IPN. */
export function parseRedirect(redirectUrl: string): { txnRef: string; amount: number; params: Record<string, string> } {
  const params = Object.fromEntries(new URL(redirectUrl).searchParams.entries());
  return { txnRef: params.vnp_TxnRef, amount: Number(params.vnp_Amount) / 100, params };
}

export interface PurchasedTicket {
  seatLabel: string;
  qrCode: string | null;
  price: number;
}

export interface Purchase {
  invoiceId: string;
  invoiceCode: string;
  finalAmount: number;
  tickets: PurchasedTicket[];
  seats: Seat[];
}

/**
 * The honest purchase: CreateBooking (Pending) as the customer -> InitiatePayment(VNPay) -> a SIGNED IPN with
 * ResponseCode 00 -> GetInvoice, asserting it is Paid. Registers the invoice for cleanup. `tickets[].qrCode` is what
 * the gate scans. Needs `E2E_VNPAY_HASH_SECRET` (use `run-locked.mjs`). A zero-amount booking is already Paid after
 * InitiatePayment and skips the IPN.
 */
export async function buyTicketsViaApi(request: APIRequestContext, o: BookingOptions): Promise<Purchase> {
  const customer = o.customer ?? CUSTOMER;
  const seats = o.seats ?? pickSeats(await getSeats(request, o.showTimeId, o.roomId), o.seatCount ?? 1);
  const bookingRes = await createBooking(request, { ...o, seats });
  if (!bookingRes.ok()) {
    throw new Error(`CreateBooking -> ${bookingRes.status()} ${await bookingRes.text()}`);
  }
  const booking = await bookingRes.json();

  const payRes = await initiatePayment(request, booking.invoiceId, customer);
  if (!payRes.ok()) {
    throw new Error(`InitiatePayment -> ${payRes.status()} ${await payRes.text()}`);
  }
  const pay = (await payRes.json()) as PaymentStart;
  if (!pay.alreadyPaid) {
    expect(pay.redirectUrl, 'VNPay InitiatePayment returns a redirect url').toBeTruthy();
    const { txnRef, amount } = parseRedirect(pay.redirectUrl!);
    const ipn = await deliverIpn(request, { txnRef, amount });
    expect(await ipnCode(ipn), 'signed success IPN confirms the invoice').toBe('00');
  }

  const invoice = await callOk<any>(request, 'GET', '/api/Payment/GetInvoice', { headers: await auth(request, customer), params: { id: booking.invoiceId } });
  expect(invoice.status, 'invoice is Paid after the signed IPN').toBe(1);
  return {
    invoiceId: booking.invoiceId,
    invoiceCode: booking.invoiceCode,
    finalAmount: invoice.finalAmount,
    tickets: invoice.tickets.map((t: any) => ({ seatLabel: t.seatLabel, qrCode: t.qrCode, price: t.price })),
    seats,
  };
}

export { uniqueName };

// ───────────────────────────── throwaway accounts ─────────────────────────────

export interface Throwaway extends Credentials {
  id: string;
  name: string;
  phone: string;
}

/** `UserType.Id` for a role name (`Customer`, `TheaterStaff`, `Admin`). */
export async function userTypeId(request: APIRequestContext, name: 'Customer' | 'TheaterStaff' | 'Admin'): Promise<string> {
  const res = await callOk<{ results: { id: string; name: string }[] }>(request, 'POST', '/api/Cinema/GetUserTypes', { headers: await auth(request, ADMIN), data: { pageIndex: 1, pageSize: 50 } });
  const hit = res.results.find((t) => t.name === name);
  if (!hit) {
    throw new Error(`user type ${name} not found`);
  }
  return hit.id;
}

const throwaways = new Set<string>();

/**
 * Creates an account through the admin API (`CreateUser`), unique
 * by `uniqueName`. Password is `E2e@12345`. The account is created e-mail-confirmed (an admin vouches for it), so it can sign in
 * straight away: use it for lockout, password-change and demotion checks instead of the seeded accounts. Deleted (soft: status Inactive, the API has no hard delete) by
 * `cleanupThrowaways`. Never reuse the seeded accounts for destructive checks (lockout, password change, demotion).
 */
export async function createThrowawayUser(
  request: APIRequestContext,
  role: 'Customer' | 'TheaterStaff' = 'Customer',
  theaterId?: string,
): Promise<Throwaway> {
  const admin = await auth(request, ADMIN);
  const stamp = uniqueName('e2e-user');
  const phone = '09' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const password = 'E2e@12345';
  const user = await callOk<{ id: string; email: string }>(request, 'POST', '/api/Identity/CreateUser', {
    headers: admin,
    data: { name: stamp, email: `${stamp}@e2e.test`, phone, password, userTypeId: await userTypeId(request, role), theaterId: theaterId ?? null, status: 0 },
  });
  throwaways.add(user.id);
  return { id: user.id, name: stamp, email: user.email, password, phone };
}

/** Admin DeleteUser (soft delete: the account becomes Inactive and can no longer sign in). Tolerates 404. */
export async function deleteUser(request: APIRequestContext, id: string): Promise<void> {
  const res = await call(request, 'POST', '/api/Identity/DeleteUser', { headers: await auth(request, ADMIN), params: { id } });
  if (![200, 204, 404].includes(res.status())) {
    throw new Error(`DeleteUser ${id} -> ${res.status()} ${await res.text()}`);
  }
  throwaways.delete(id);
}

/** Deactivates every throwaway user this worker created. Never throws; returns the problems. */
export async function cleanupThrowaways(request: APIRequestContext): Promise<string[]> {
  const problems: string[] = [];
  for (const id of [...throwaways]) {
    try {
      await deleteUser(request, id);
    } catch (e) {
      problems.push(String(e));
    }
  }
  return problems;
}

/** Decodes the payload of a JWT (no verification: the server is the judge) for claim assertions. */
export function jwtClaims(token: string): Record<string, any> {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

/**
 * Like `call`, but waits out HTTP 429 (the per-IP auth bucket: 10 requests/minute) by retrying for up to 2 minutes.
 * Use for Login/Register/ResetPassword/ConfirmEmail/VerifyTwoFactor/Google/Facebook calls.
 */
export async function callBackoff(
  request: APIRequestContext,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  options: { headers?: Record<string, string>; data?: unknown; params?: Record<string, string | number | boolean> } = {},
): Promise<APIResponse> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const res = await call(request, method, path, options);
    if (res.status() !== 429 || Date.now() > deadline) {
      return res;
    }
    const wait = Math.min(Number(res.headers()['retry-after'] ?? 5), 20) * 1000;
    await new Promise((r) => setTimeout(r, wait)); // back-off on an explicit rate-limit signal
  }
}
