import fs from 'node:fs';
import path from 'node:path';
import { expect, chromium, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL, SESSION, STAFF, STAFF_URL } from './helpers';
import { createShowTime, type ShowTimeFixture } from './data';

// Support code shared by the `staff-*` specs only (app-agnostic helpers live in helpers.ts / data.ts, owned elsewhere).
// It never talks to the database directly: everything goes through the real API with real tokens.

/** Session of the theater-staff account (`STAFF`), created lazily because global-setup only saves the admin session. */
export const STAFF_THEATER_SESSION = path.resolve(__dirname, '../.auth/staff-theater.json');

const TOKEN_KEY = 'cinema_token';
const USER_KEY = 'cinema_user';
const FRESH_MS = 25 * 60 * 1000;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  userTypeName: string;
  theaterId: string | null;
  phone?: string | null;
}

function readLocalStorage(file: string, key: string): string | null {
  const state = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    origins: { localStorage: { name: string; value: string }[] }[];
  };
  for (const origin of state.origins) {
    const hit = origin.localStorage.find((item) => item.name === key);
    if (hit) {
      return hit.value;
    }
  }
  return null;
}

/** Bearer header taken from a saved browser session, so API set-up never spends a login (10 per minute per IP). */
export function authFromSession(file: string): Record<string, string> {
  const token = readLocalStorage(file, TOKEN_KEY);
  if (!token) {
    throw new Error(`No ${TOKEN_KEY} in ${file}: global-setup should have saved the session`);
  }
  return { Authorization: `Bearer ${token}` };
}

export function userFromSession(file: string): SessionUser {
  const raw = readLocalStorage(file, USER_KEY);
  if (!raw) {
    throw new Error(`No ${USER_KEY} in ${file}`);
  }
  return JSON.parse(raw) as SessionUser;
}

export const adminAuth = (): Record<string, string> => authFromSession(SESSION.staff);
export const customerAuth = (): Record<string, string> => authFromSession(SESSION.user);

/**
 * Makes sure `.auth/staff-theater.json` holds a recent sign-in of the theater-staff account, through the real login form
 * (once per 25 minutes across all staff specs). Call from `test.beforeAll`; `test.use({ storageState })` is read afterwards.
 */
export async function ensureStaffTheaterSession(): Promise<void> {
  try {
    if (Date.now() - fs.statSync(STAFF_THEATER_SESSION).mtimeMs < FRESH_MS) {
      return;
    }
  } catch {
    // no session yet: log in below
  }
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ baseURL: STAFF_URL, ignoreHTTPSErrors: true })).newPage();
    await page.goto('/auth/login');
    await page.locator('[formcontrolname="emailOrPhone"]').fill(STAFF.email);
    await page.locator('[formcontrolname="password"]').fill(STAFF.password);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((url) => !url.pathname.includes('/auth/login'), { timeout: 30_000 });
    // storageState only captures localStorage; the token is in sessionStorage unless "remember me".
    await page.evaluate(() => {
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i) as string;
        localStorage.setItem(key, sessionStorage.getItem(key) as string);
      }
    });
    fs.mkdirSync(path.dirname(STAFF_THEATER_SESSION), { recursive: true });
    await page.context().storageState({ path: STAFF_THEATER_SESSION });
  } finally {
    await browser.close();
  }
}

export const staffAuth = (): Record<string, string> => authFromSession(STAFF_THEATER_SESSION);
export const staffUser = (): SessionUser => userFromSession(STAFF_THEATER_SESSION);

/** The apps default to Vietnamese; text assertions in these specs read English, so every UI test pins the language. */
export async function forceEnglish(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cinema_lang', 'en');
    } catch {
      // storage unavailable: the app keeps its default language
    }
  });
}

/** The admin's topbar theater picker (a `mat-select` labelled by the `theaterPicker.label` key). */
export function theaterPicker(page: Page) {
  return page.locator('.theater-picker mat-select');
}

/** The theaters offered by the picker; they are only in the page while it is open. */
export function theaterOptions(page: Page) {
  return page.locator('.mat-mdc-select-panel mat-option[data-theater-id]');
}

/** Admin only: picks the working theater the way a person does, in the topbar. */
export async function pickTheater(page: Page, theaterId: string): Promise<void> {
  // The list loads after the page does, so an option that is not there yet is waited for with the panel open.
  await theaterPicker(page).click();
  await page.locator(`mat-option[data-theater-id="${theaterId}"]`).click();
  await expect(theaterOptions(page)).toHaveCount(0);
}

/** Remembers the admin's theater choice before the app boots (the same localStorage key the topbar picker writes). */
export async function presetTheater(page: Page, theaterId: string): Promise<void> {
  await page.addInitScript((id) => {
    try {
      localStorage.setItem('cinema_staff_theater', id);
    } catch {
      // ignore
    }
  }, theaterId);
}

// ── Thin typed API wrappers (the real endpoints, as the apps call them) ─────────────────────────────

type Auth = Record<string, string>;

export async function post<T = unknown>(request: APIRequestContext, auth: Auth, action: string, data: unknown): Promise<{ status: number; body: T }> {
  const res = await request.post(`${API_URL}/api/Cinema/${action}`, { headers: auth, data });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // plain-text error body
  }
  return { status: res.status(), body: body as T };
}

export async function get<T = unknown>(request: APIRequestContext, auth: Auth, action: string, params: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  const res = await request.get(`${API_URL}/api/Cinema/${action}`, { headers: auth, params });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // plain-text error body
  }
  return { status: res.status(), body: body as T };
}

export interface Room {
  id: string;
  name: string;
  theaterId: string;
  seatCount: number;
}
export interface RoomSeat {
  id: string;
  rowName: string;
  colIndex: number;
  isDouble: boolean;
  isAisle: boolean;
  isActive: boolean;
}
export interface Incident {
  id: string;
  title: string;
  status: number;
  blocksSeat?: boolean;
  blocksRoom?: boolean;
  roomId?: string;
  seatId?: string;
  theaterId: string;
}

/** Enum values of the incident DTOs (the NSwag enums are numeric). */
export const IncidentCategory = { Other: 0, Seat: 1, Room: 2, Projection: 3, Sound: 4, Safety: 5, Customer: 6 } as const;
export const IncidentSeverity = { Low: 0, Medium: 1, High: 2, Critical: 3 } as const;
export const IncidentStatus = { Open: 0, Resolved: 1 } as const;

export async function roomsOf(request: APIRequestContext, auth: Auth, theaterId: string): Promise<Room[]> {
  const { body } = await post<{ results: Room[] }>(request, auth, 'GetRooms', { pageIndex: 1, pageSize: 100, filters: { theaterId } });
  return body.results;
}

/**
 * A room of `theaterId` and a start time today, free for a screening, at or soon after `notBefore` (HH:mm).
 *
 * The staff specs need a showtime starting a few minutes from now, and the seeded catalog books every room all
 * evening - asking for one fixed minute made them fail with "no free slot at HH:mm" whenever the run fell on a
 * busy hour. The time is walked forward in 5-minute steps (default up to 2 hours, still today) and every room is
 * tried at each step, with the same 25-minute turnover margin `createShowTime` uses. Throws when nothing is
 * free in that window, so the caller can skip with a reason instead of failing deep inside createShowTime.
 */
export async function freeSlotToday(
  request: APIRequestContext,
  auth: Auth,
  theaterId: string,
  notBefore: string,
  o: { skip?: string[]; minSeats?: number; minutes?: number; searchMinutes?: number } = {},
): Promise<{ roomId: string; startAt: string }> {
  const skip = o.skip ?? [];
  const rooms = (await roomsOf(request, auth, theaterId)).filter((r) => !skip.includes(r.id) && r.seatCount >= (o.minSeats ?? 20));
  const day = new Date();
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const from = midnight;
  const to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 2, 0, 0);
  // 140 = the longest seeded runtime (~130) plus the 5 minutes createShowTime adds, rounded up. Guessing high
  // (180) rejected rooms that do fit: a 3-hour window between two seeded shows is a free slot, not a busy one.
  const length = (o.minutes ?? 140) * 60_000;
  const gap = 25 * 60_000;

  // One list call per room, then every candidate minute is checked in memory.
  const busyByRoom = new Map<string, Array<{ start: number; end: number }>>();
  for (const room of rooms) {
    const { body } = await post<{ results: Array<{ startTime: string; endTime: string }> }>(request, auth, 'GetShowTimeList', {
      pageIndex: 1,
      pageSize: 200,
      filters: { roomId: room.id, from: localIsoOf(from), to: localIsoOf(to) },
    });
    busyByRoom.set(room.id, body.results.map((r) => ({ start: new Date(r.startTime).getTime(), end: new Date(r.endTime).getTime() })));
  }

  const [h, m] = notBefore.split(':').map(Number);
  for (let step = 0; step <= (o.searchMinutes ?? 120); step += 5) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m + step, 0, 0);
    if (at.getDate() !== day.getDate()) {
      break; // past midnight: the showtime must be today
    }
    const start = at.getTime();
    for (const room of rooms) {
      const busy = busyByRoom.get(room.id) ?? [];
      if (!busy.some((b) => start - gap < b.end && start + length + gap > b.start)) {
        return { roomId: room.id, startAt: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` };
      }
    }
  }
  throw new Error(`theater ${theaterId}: no room free today from ${notBefore} (${rooms.length} rooms, +${o.searchMinutes ?? 120} min searched)`);
}

/** `YYYY-MM-DDTHH:mm:ss` in theater time - the API reads naive local times, never a UTC `toISOString()`. */
function localIsoOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export async function seatsOf(request: APIRequestContext, auth: Auth, roomId: string): Promise<RoomSeat[]> {
  const { body } = await get<RoomSeat[]>(request, auth, 'GetRoomSeatMap', { roomId });
  return body.filter((seat) => seat.isActive && !seat.isAisle);
}

export async function theatersOf(request: APIRequestContext, auth: Auth): Promise<{ id: string; name: string }[]> {
  const { body } = await post<{ results: { id: string; name: string }[] }>(request, auth, 'GetTheaters', { pageIndex: 1, pageSize: 100 });
  return body.results;
}

export async function listIncidents(request: APIRequestContext, auth: Auth, theaterId: string, filters: Record<string, string> = {}): Promise<Incident[]> {
  const { body } = await post<{ results: Incident[] }>(request, auth, 'GetIncidents', { pageIndex: 1, pageSize: 100, filters: { theaterId, ...filters } });
  return body.results;
}

/** Resolves every open incident whose title starts with `prefix` (admin, with unblock) so a failed run leaves nothing blocked. */
export async function resolveIncidentsByPrefix(request: APIRequestContext, theaterId: string, prefix: string): Promise<void> {
  const admin = adminAuth();
  const open = (await listIncidents(request, admin, theaterId)).filter((i) => i.title.startsWith(prefix) && i.status === IncidentStatus.Open);
  for (const incident of open) {
    await post(request, admin, 'ResolveIncident', { incidentId: incident.id, resolutionNote: 'e2e cleanup', unblock: true });
  }
}

/** A throw-away `yyyy-MM-dd` for date inputs. */
export function dayString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The BUSINESS date of an instant, in theater time (the worker's TZ is pinned to Asia/Ho_Chi_Minh): a business day starts at
 * the cut-off hour (`Business:DayCutoffHour`, default 06:00, decision D4) so a late show still counts toward the previous day.
 * At 03:00 on the 2nd the business date is still the 1st. Use it for the sales and KPI reports; `dayString(new Date())` is the
 * CALENDAR date and is only right for filters that work on calendar days (the audit log).
 */
export function businessDayString(date: Date = new Date(), cutoffHour = 6): string {
  return dayString(new Date(date.getTime() - cutoffHour * 3_600_000));
}

/** Asserts the page has no horizontal scroll (the layout rule for every route). */
export async function expectNoHorizontalScroll(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page-level horizontal scroll on ${label}`).toBeLessThanOrEqual(1);
}

// ── Showtime and ticket fixtures for the gate / POS specs (built on data.ts, never on SQL) ──────────

/** `HH:mm` of "now + minutesAhead" rounded up to 5 minutes, or null when that falls on tomorrow (a spec then skips: the
 *  showtime would not be "today", and the gate admit window is only meaningful around the start). */
export function nearNowStart(minutesAhead = 10): string | null {
  const t = new Date(Date.now() + minutesAhead * 60_000);
  t.setMinutes(Math.ceil(t.getMinutes() / 5) * 5, 0, 0);
  if (t.getDate() !== new Date().getDate()) {
    return null;
  }
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

export interface MovieRef {
  id: string;
  title: string;
  ageRestrictionCode: string;
}

/** An active, currently released movie with the given age-rating code (K, P, T13, T16, T18), or undefined. */
export async function movieWithRating(request: APIRequestContext, code: string): Promise<MovieRef | undefined> {
  const today = dayString(new Date());
  const { body } = await post<{ results: (MovieRef & { isActive: boolean; duration: number; releaseDate: string; endDate?: string | null })[] }>(
    request, adminAuth(), 'GetMovies', { pageIndex: 1, pageSize: 200 },
  );
  return body.results.find((m) => m.isActive && m.ageRestrictionCode === code && m.duration > 0 && m.releaseDate <= today && (!m.endDate || m.endDate >= today));
}

/** Starts an Admin with NO remembered theater, only on the first document load (a later reload keeps what the picker stored). */
export async function forgetTheater(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('e2e-theater-cleared')) {
        localStorage.removeItem('cinema_staff_theater');
        sessionStorage.setItem('e2e-theater-cleared', '1');
      }
    } catch {
      // storage unavailable
    }
  });
}

/** A showtime of ANOTHER theater than `theaterId`, today at `startAt` (for the wrong-theater rules). Tries each theater in turn. */
export async function createForeignShowTime(request: APIRequestContext, theaterId: string, startAt: string): Promise<ShowTimeFixture> {
  for (const other of (await theatersOf(request, adminAuth())).filter((t) => t.id !== theaterId)) {
    try {
      const rooms = (await roomsOf(request, adminAuth(), other.id)).filter((r) => r.seatCount >= 20);
      if (rooms.length > 0) {
        return await createShowTime(request, { roomId: rooms[0].id, dayOffset: 0, startAt, maxMinAge: 12 });
      }
    } catch {
      // that theater is inactive or the slot is taken: try the next theater
    }
  }
  throw new Error('no other theater could host a showtime');
}

/** A `mat-select` of a `cl-filter-bar`, found by its label (the bar binds `[formControlName]`, so there is no attribute to select on). */
export function filterSelect(page: Page, label: RegExp) {
  return page.locator('cl-filter-bar mat-form-field', { has: page.locator('mat-label', { hasText: label }) }).locator('mat-select');
}

/** A date `input` of a `cl-filter-bar`, found by its label. */
export function filterDate(page: Page, label: RegExp) {
  return page.locator('cl-filter-bar mat-form-field', { has: page.locator('mat-label', { hasText: label }) }).locator('input[type="date"]');
}
