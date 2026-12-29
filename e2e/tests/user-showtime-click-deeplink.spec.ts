import { expect } from './fixtures';
import { SESSION, USER_URL, blockExternalMedia } from './helpers';
import { cleanupAll, createShowTime, createShowTimeInWindow, type ShowTimeFixture } from './data';
import { apiTest as test } from './user-support';

// CinemaUser movie page: the showtime button, the Movies > Showtimes deep link and the empty/failed seat map.
// What it proves (nothing here is a business rule, so no @BR tag; each test names the bug it guards):
//   - a showtime button works for a real press: mouse down, a pause, mouse up. The showtime list used to be
//     rebuilt on every change-detection pass (no trackBy), which replaced the pressed button between down and
//     up, so the click was lost and the seat panel only opened when the button was held;
//   - /movies/<slug>?showTimeId=<id> (the link a row of Movies > Showtimes uses) opens the seat panel on that
//     showtime; an unknown id, or a showtime beyond the 4-day window the detail API returns, is ignored: the page
//     opens normally and no panel is left open for a showtime the list does not show;
//   - a room whose seat request fails shows a message and a "try again" button that recovers; a room with no
//     seat map shows a different message and no retry button.
// Data: two showtimes created through the admin API (tomorrow and nine days ahead, outside the detail window), removed in afterAll. The only
// stub is the seat request in the last two tests (forced failure / empty result), because the real API cannot be
// made to fail on demand. Nothing is booked.
test.use({ baseURL: USER_URL, storageState: SESSION.user });

let soon: ShowTimeFixture;
let far: ShowTimeFixture;

/** `12/12` for a local ISO wall-clock string such as `2026-12-12T18:45:00`. */
function ddmm(iso: string): string {
  const [, month, day] = /^\d{4}-(\d{2})-(\d{2})/.exec(iso)!;
  return `${day}/${month}`;
}

function hhmm(iso: string): string {
  return /T(\d{2}:\d{2})/.exec(iso)![1];
}

/** The showtime's own button, matched by its title (date, time, theater, room) so two showtimes never get mixed up. */
function slotOf(page: import('@playwright/test').Page, fx: ShowTimeFixture) {
  return page
    .locator(`button.time-slot[title*="${fx.theaterName}"][title*="${fx.roomName}"]`)
    .filter({ hasText: hhmm(fx.startTime) })
    .first();
}

async function openMovieOnDay(page: import('@playwright/test').Page, fx: ShowTimeFixture): Promise<void> {
  await page.goto(`/movies/${fx.movieSlug}`);
  const tab = page.locator('button.date-tab', { hasText: ddmm(fx.startTime) });
  await expect(tab, 'the date strip lists the day of the showtime').toBeVisible({ timeout: 20_000 });
  await tab.dispatchEvent('click'); // the strip scrolls sideways: a far date can sit outside the viewport
  await expect(slotOf(page, fx)).toBeVisible();
}

test.describe('CinemaUser: showtime button, deep link and seat map states', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    // Both fixtures lean on the public schedule window (today + 3, MovieManager.ScheduleWindowDays): `soon`
    // has to sit INSIDE it or its deep link cannot resolve, `far` outside it - and they must be the SAME
    // film, because the far test opens that film's page and expects the normal day tabs to be there. On a
    // film whose only showtime is the far one there are no tabs at all, and the page is right to show none.
    // Not every film is running on both days (release and end dates differ), so take a pair that is; the
    // showtimes of a failed attempt are cleaned up with the rest in afterAll.
    let pair: ShowTimeFixture | undefined;
    let lastError = '';
    for (let attempt = 0; attempt < 5 && !pair; attempt++) {
      const candidate = await createShowTime(request, { minSeats: 30, dayOffset: 9 });
      try {
        soon = await createShowTimeInWindow(request, { minSeats: 30, movieId: candidate.movieId });
        pair = candidate;
      } catch (error) {
        lastError = (error as Error).message; // that film is not running inside the window: try another
      }
    }
    if (!pair) {
      throw new Error(`no film running both inside the schedule window and on day 9: ${lastError}`);
    }
    far = pair;
  });

  test.afterAll(async ({ request }) => {
    expect(await cleanupAll(request), 'showtimes removed').toEqual([]);
  });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a showtime button opens the seat panel on a real press: mouse down, a pause, mouse up', async ({ page }) => {
    await openMovieOnDay(page, soon);
    const slot = slotOf(page, soon);
    await slot.scrollIntoViewIfNeeded();
    const box = (await slot.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // Why: the lost click happened because the list re-rendered while the button was held down.
    await page.waitForTimeout(250);
    await page.mouse.up();

    await expect(page.locator('cl-seat-map'), 'the panel opened although the press was not instantaneous').toBeVisible({ timeout: 15_000 });
    await expect(slot, 'the pressed showtime is the active one').toHaveClass(/active/);
  });

  test('the showtime link opens the seat panel on that showtime', async ({ page }) => {
    await page.goto(`/movies/${soon.movieSlug}?showTimeId=${soon.showTimeId}`);
    await expect(page.locator('cl-seat-map')).toBeVisible({ timeout: 20_000 });
    await expect(slotOf(page, soon), 'its day tab is selected so its button sits under the open panel').toHaveClass(/active/);
  });

  test('a showtime beyond the schedule window is ignored: no orphan panel for a showtime the list does not show', async ({ page }) => {
    // Why: the movie detail API only returns today + 3 days (MovieManager.ScheduleWindowDays), so a link to a
    // later showtime cannot be matched. The page must open normally instead of showing a seat panel for a
    // showtime that has no button in the list.
    await page.goto(`/movies/${far.movieSlug}?showTimeId=${far.showTimeId}`);
    await expect(page.locator('button.date-tab').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#inline-booking')).toHaveCount(0);
    await expect(page.locator('cl-seat-map')).toHaveCount(0);
    await expect(page.locator('button.date-tab', { hasText: ddmm(far.startTime) }), 'no tab for a day outside the window').toHaveCount(0);
  });

  test('an unknown showtime id is ignored and the page opens normally', async ({ page }) => {
    await page.goto(`/movies/${soon.movieSlug}?showTimeId=00000000-0000-0000-0000-000000000000`);
    await expect(page.locator('button.date-tab').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('cl-seat-map')).toHaveCount(0);
    await expect(page.locator('#inline-booking')).toHaveCount(0);
  });

  test('a failed seat request says so and "try again" recovers', async ({ page }) => {
    let fail = true;
    await page.route('**/api/Payment/GetSeats', (route) =>
      fail ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.continue());

    await page.goto(`/movies/${soon.movieSlug}?showTimeId=${soon.showTimeId}`);
    const notice = page.locator('.seat-empty');
    await expect(notice, 'a message replaces the blank panel').toBeVisible({ timeout: 20_000 });
    await expect(page.locator('cl-seat-map')).toHaveCount(0);

    fail = false;
    await notice.locator('.seat-retry').click();
    await expect(page.locator('cl-seat-map'), 'the retry loads the real seat map').toBeVisible({ timeout: 15_000 });
    await expect(notice).toHaveCount(0);
  });

  test('a room without a seat map shows a message and no retry button', async ({ page }) => {
    await page.route('**/api/Payment/GetSeats', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results: [], totalCount: 0 }) }));

    await page.goto(`/movies/${soon.movieSlug}?showTimeId=${soon.showTimeId}`);
    await expect(page.locator('.seat-empty')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.seat-retry'), 'nothing to retry: the room simply has no seats').toHaveCount(0);
    await expect(page.locator('cl-seat-map')).toHaveCount(0);
  });
});

