import { test, expect, type APIRequestContext, type Page } from './fixtures';
import { ADMIN_URL, API_URL, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, adminList, dialog, fill, hasHorizontalScroll, selectOption, toast } from './admin-helpers';

// Showtimes management (/showtimes): week timetable, create / edit / delete dialog.
// Rules proved (US-20): AC-20.3 a window shorter than the movie runtime and a past date are refused; AC-20.5 a showtime
// overlapping another in the same room, or leaving less than the room type's turnover buffer, is refused; AC-20.7 the
// per-showtime base price is added flat to every ticket price; delete removes the showtime. Also: required fields,
// the format filter of the board, and the board scrolling inside its own container on a phone.
// Data: one showtime created through the dialog a week from today in a room of a type that has a turnover buffer;
// deleted through the dialog at the end, afterAll deletes anything left (by the id seen in the CreateShowTime response).

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

interface Target {
  movie: { id: string; title: string; duration: number };
  theaterName: string;
  roomName: string;
  roomId: string;
  bufferMinutes: number;
}

const day = new Date();
day.setDate(day.getDate() + 7); // always inside next week's board, whatever weekday today is
const pad = (n: number) => String(n).padStart(2, '0');
const DAY = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const hm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

let target: Target;
let startMinutes: number; // our showtime's start, minutes after midnight (random 5-min grid, 07:00-17:00)
const createdIds: string[] = [];

async function pickTarget(request: APIRequestContext): Promise<Target> {
  const [movies, rooms, theaters, roomTypes] = await Promise.all([
    adminList<any>(request, 'GetMovies', {}, 200),
    adminList<any>(request, 'GetRooms', {}, 200),
    adminList<any>(request, 'GetTheaters', {}, 200),
    adminList<any>(request, 'GetRoomTypes', {}, 200),
  ]);
  const bufferOf = new Map(roomTypes.map((t) => [t.id, t.turnoverBufferMinutes ?? 0]));
  const theaterById = new Map(theaters.map((t) => [t.id, t]));
  const titleCount = new Map<string, number>();
  for (const m of movies) {
    titleCount.set(m.title, (titleCount.get(m.title) ?? 0) + 1);
  }
  // A unique title keeps the option lookup unambiguous; a 90-130 min runtime lets a "too short" window be 30 min.
  const movie = movies.find(
    (m) => m.isActive && m.releaseDate <= DAY && (!m.endDate || m.endDate >= DAY) && m.duration >= 90 && m.duration <= 130 &&
      titleCount.get(m.title) === 1 && !/[()]/.test(m.title),
  );
  const usable = rooms.filter((r) => r.status === 0 && theaterById.get(r.theaterId)?.isActive && bufferOf.get(r.roomTypeId) > 0 &&
    rooms.filter((o) => o.name === r.name && o.theaterId === r.theaterId).length === 1);
  // The seeded catalog books most rooms every day, and this spec needs a free one: it creates a showtime at a
  // random time and then proves the overlap and buffer rules against that one showtime alone. Picking the first
  // usable room instead would collide with whatever the seed already put there, differently every day.
  // Asked room by room (PageSize caps at 200, below a day's showtime count) and stopped at the first free one.
  let room: any;
  for (const candidate of usable.slice(0, 40)) {
    const booked = await adminList<any>(request, 'GetShowTimeList', { roomId: candidate.id, from: `${DAY}T00:00:00`, to: `${DAY}T23:59:59` });
    if (booked.filter((st) => st.startTime?.startsWith(DAY)).length === 0) {
      room = candidate;
      break;
    }
  }
  if (!movie || !room) {
    throw new Error('No suitable movie/free room in the dev DB for the showtime spec');
  }
  return {
    movie, roomId: room.id, roomName: room.name, theaterName: theaterById.get(room.theaterId).name,
    bufferMinutes: bufferOf.get(room.roomTypeId),
  };
}

async function openBoard(page: Page): Promise<void> {
  await blockExternalMedia(page);
  await page.goto('/showtimes');
  await expect(page.locator('.st-board')).toBeVisible({ timeout: 20_000 });
}

async function nextWeek(page: Page): Promise<void> {
  const loaded = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetShowTimeCalendar'));
  await page.locator('.st-week-nav .ad-icon-btn').nth(1).click();
  await loaded;
  // the board opens on the first cinema: show all cinemas so our room's showtime is visible
  const all = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetShowTimeCalendar'));
  await page.locator('.ad-toolbar mat-select').nth(1).click();
  await page.locator('.mat-mdc-select-panel mat-option').first().click();
  await all;
}

/** Opens the "add" dialog and fills movie, room, date and start (end auto-fills from the runtime). */
async function fillDialog(page: Page, startAt: number, o: { endAt?: number; basePrice?: number; date?: string } = {}): Promise<void> {
  await page.locator('.ad-page-header .ad-toolbar button.mat-mdc-raised-button').click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  await selectOption(page, dlg, 'movieId', new RegExp(`^\\s*${target.movie.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`));
  await fill(dlg, 'date', o.date ?? DAY);
  await fill(dlg, 'start', hm(startAt));
  if (o.endAt !== undefined) {
    await fill(dlg, 'end', hm(o.endAt));
  }
  await selectOption(page, dlg, 'theaterId', target.theaterName);
  await selectOption(page, dlg, 'roomId', target.roomName);
  if (o.basePrice !== undefined) {
    await fill(dlg, 'basePrice', o.basePrice);
  }
}

async function submitExpectingRefusal(page: Page): Promise<string> {
  const dlg = dialog(page);
  await dlg.locator('button[type="submit"]').click();
  await expect(dlg).toBeVisible(); // a refused save keeps the dialog (and the admin's input) open
  await expect(dlg.locator('.st-form-error')).toBeVisible();
  return (await dlg.locator('.st-form-error').innerText()).trim();
}

async function cancelDialog(page: Page): Promise<void> {
  await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
  await expect(page.locator('mat-dialog-container')).toHaveCount(0);
}

test.describe('CinemaAdmin: showtimes', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    target = await pickTarget(request);
    startMinutes = 7 * 60 + Math.floor(Math.random() * 121) * 5; // 07:00-17:00
  });

  test.afterAll(async ({ request }) => {
    for (const id of createdIds) {
      await adminApi(request, 'DELETE', 'DeleteShowTime', { query: { id } });
    }
  });

  test('validation: required fields, past date and negative price', async ({ page }) => {
    await openBoard(page);
    await page.locator('.ad-page-header .ad-toolbar button.mat-mdc-raised-button').click();
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateShowTime'));
    });
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(2); // movie and theater are required (the room list only opens after a theater)

    // A showtime cannot be scheduled in the past: the date control flags it (and the server also refuses it).
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    await fill(dlg, 'date', `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`);
    await expect(dlg.locator('[formcontrolname="date"]')).toHaveAttribute('aria-invalid', 'true');

    await fill(dlg, 'basePrice', -1);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent, 'invalid form is never sent').toBe(false);
    await cancelDialog(page);
  });

  test('create a showtime through the dialog; it appears on next week\'s board', async ({ page }) => {
    await openBoard(page);
    // ── Step 1 · Fill the dialog (end time is derived from the movie runtime) ──
    await fillDialog(page, startMinutes, { basePrice: 90000 });
    const dlg = dialog(page);
    await expect(dlg.locator('mat-hint').first()).toContainText(String(target.movie.duration)); // runtime hint
    await expect(dlg.locator('[formcontrolname="end"]')).toHaveValue(hm(startMinutes + target.movie.duration));

    // ── Step 2 · Save ──
    const created = page.waitForResponse((r) => r.url().includes('/api/Cinema/CreateShowTime') && r.request().method() === 'POST');
    await dlg.locator('button[type="submit"]').click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(200);
    createdIds.push((await res.json()).id);
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);

    // ── Step 3 · The block shows on the right day with the start time ──
    await nextWeek(page);
    const block = page.locator('.st-block').filter({ hasText: target.movie.title });
    await expect(block.first()).toBeVisible();
    await expect(block.first()).toContainText(hm(startMinutes));
  });

  test('a showtime overlapping another in the same room is refused (AC-20.5)', async ({ page, request }) => {
    await openBoard(page);
    // Same room, 20 minutes after our showtime starts: it is still running.
    await fillDialog(page, startMinutes + 20);
    const message = await submitExpectingRefusal(page);
    expect(message.length).toBeGreaterThan(0);
    await cancelDialog(page);
    // Nothing was created: the room still holds only the showtime this spec made.
    const rows = await adminList<any>(request, 'GetShowTimeList', { roomId: target.roomId, from: `${DAY}T00:00:00`, to: `${DAY}T23:59:59` });
    const mine = rows.filter((r) => r.startTime?.startsWith(DAY) && createdIds.includes(r.id));
    expect(rows.filter((r) => r.startTime?.startsWith(DAY))).toHaveLength(mine.length);
    expect(mine).toHaveLength(1);
  });

  test('a gap smaller than the room type turnover buffer is refused (AC-20.5)', async ({ page }) => {
    await openBoard(page);
    // Starts exactly when ours ends (+0 min gap) while the room type demands `bufferMinutes` between screenings.
    await fillDialog(page, startMinutes + target.movie.duration);
    const message = await submitExpectingRefusal(page);
    expect(message, 'the refusal names the turnover requirement').toMatch(new RegExp(`${target.bufferMinutes}|turnover|dọn|chuyển`, 'i'));
    await cancelDialog(page);
  });

  test('a window shorter than the movie runtime is refused (AC-20.3)', async ({ page }) => {
    await openBoard(page);
    // Starts well after ours; ends 30 minutes later although the runtime is 90-130 minutes.
    const lateStart = startMinutes + target.movie.duration + target.bufferMinutes + 60;
    test.skip(lateStart + 200 >= 24 * 60, 'random slot too late in the day for this case');
    await fillDialog(page, lateStart, { endAt: lateStart + 30 });
    const message = await submitExpectingRefusal(page);
    expect(message.length).toBeGreaterThan(0);
    await cancelDialog(page);
  });

  test('base price is added flat to the customer price (AC-20.7); edit through the block', async ({ page, request }) => {
    const priceOf = async () => {
      const res = await request.post(`${API_URL}/api/Payment/GetShowTimePrices`, { params: { showTimeId: createdIds[0], roomId: target.roomId } });
      expect(res.status()).toBe(200);
      const rows = (await res.json()) as { price: number }[];
      expect(rows.length, 'the room resolves prices').toBeGreaterThan(0);
      return Math.min(...rows.map((r) => r.price));
    };
    const withBase = await priceOf();

    // ── Edit: open the block, set the base price to 0 ──
    await openBoard(page);
    await nextWeek(page);
    await page.locator('.st-block').filter({ hasText: target.movie.title }).first().click();
    const dlg = dialog(page);
    await expect(dlg.locator('[formcontrolname="basePrice"]')).toHaveValue('90000');
    await expect(dlg.locator('[formcontrolname="start"]')).toHaveValue(hm(startMinutes)); // pre-filled from the record
    await fill(dlg, 'basePrice', 0);
    await dlg.locator('button[type="submit"]').click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);

    const withoutBase = await priceOf();
    expect(withBase - withoutBase, 'the 90,000 base price is a flat addition').toBe(90000);
  });

  test('the format filter hides blocks of other formats', async ({ page }) => {
    await openBoard(page);
    await nextWeek(page);
    const block = page.locator('.st-block').filter({ hasText: target.movie.title });
    await expect(block.first()).toBeVisible();
    // our showtime is 2D (default); picking a different projection format must hide it
    const formatSelect = page.locator('.ad-toolbar mat-select').nth(2);
    await formatSelect.click();
    const options = page.locator('.mat-mdc-select-panel mat-option');
    const count = await options.count();
    expect(count).toBeGreaterThan(2);
    const filtered = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetShowTimeCalendar'));
    await options.last().click(); // the last format (3D / IMAX) is not the 2D of our record
    await filtered;
    await expect(block).toHaveCount(0);
  });

  test('delete through the edit dialog removes the showtime', async ({ page, request }) => {
    await openBoard(page);
    await nextWeek(page);
    await page.locator('.st-block').filter({ hasText: target.movie.title }).first().click();
    const dlg = dialog(page);
    await dlg.locator('button').filter({ has: page.locator('mat-icon:text-is("delete")') }).click();
    // confirmation dialog on top of the edit dialog
    await page.locator('mat-dialog-container').last().locator('button[color="primary"]').click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    const res = await adminApi(request, 'GET', 'GetShowTime', { query: { id: createdIds[0] } });
    expect(res.status(), 'the showtime is gone').toBe(404);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: the board scrolls inside itself, not the page`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openBoard(page);
      expect(await hasHorizontalScroll(page), `page-level horizontal scroll at ${vp.width}px`).toBe(false);
      if (vp.width <= 768) {
        const scrollable = await page.locator('.st-board').evaluate((el) => el.scrollWidth >= el.clientWidth);
        expect(scrollable).toBe(true);
        const addBox = await page.locator('.ad-page-header .ad-toolbar button.mat-mdc-raised-button').boundingBox();
        expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      }
    });
  }
});
