import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser movie detail / showtimes / card polish (features.md "Movie detail polish"):
//  - detail hero: Share (native share or copy-link fallback) and "Add to calendar" (.ics, only for a movie that is not out yet);
//  - inline trailer section (the iframe is created on play, never autoplays on load);
//  - date chips: weekday + dd/MM, selected state, horizontally scrollable on phones (no page-level scroll);
//  - showtime buttons carry a seats-left tier computed from the real `availableSeats` (low <= 10, sold out = 0);
//  - sticky mobile "Book now" bar, hidden while the showtimes section is on screen, 44px target;
//  - movie cards: NEW/HOT ribbon and the coming-soon "days to go" countdown, only from real release/rating data.
// Data: read-only (reads movies through the public API). Leaves nothing behind.
// Dates are theater time (Asia/Ho_Chi_Minh): the countdown is asserted against the business calendar, not toISOString().
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

/** Whole days from the theater's today to a release date (a business date, read by its own calendar fields). */
function businessDaysUntil(release: string): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  const r = release.slice(0, 10);
  return Math.round((Date.parse(`${r}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

test.describe('CinemaUser: movie detail / showtime / card polish', () => {
  test('detail hero offers Share and the date chips show weekday + dd/MM', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetNowShowingMovies', { pageIndex: 1, pageSize: 20 });
    test.skip(movies.length === 0, 'No now-showing movies');
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });

    // ── Step 1 · Share ─────────────────────────────────────────
    // Why: without navigator.share (desktop) the button must fall back to copying the link and say so.
    await expect(page.locator('button.hero-share')).toBeVisible();
    await page.evaluate(() => {
      (navigator as any).share = undefined;
    });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
    await page.locator('button.hero-share').click();
    await expect(page.locator('.mat-mdc-snack-bar-container')).toBeVisible();

    // ── Step 2 · Date chips ────────────────────────────────────
    const chips = page.locator('.date-strip button.date-tab');
    test.skip((await chips.count()) === 0, 'Movie has no showtimes');
    await expect(chips).toHaveCount(4);
    await expect(chips.first().locator('.date-tab-date')).toHaveText(/^\d{2}\/\d{2}$/);
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'true');
    await chips.nth(1).click();
    // Why: selecting a chip must move the selected state, or the visitor cannot tell which day is shown.
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.first()).toHaveAttribute('aria-pressed', 'false');
  });

  test('phone: sticky Book now bar, scrollable date chips, no page-level scroll', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetNowShowingMovies', { pageIndex: 1, pageSize: 20 });
    test.skip(movies.length === 0, 'No now-showing movies');
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    test.skip((await page.locator('#showtimes .date-tab').count()) === 0, 'Movie has no showtimes');

    const bar = page.locator('.book-bar-btn');
    await expect(bar).toBeVisible();
    // Why: touch targets are >= 44px on phones (AGENTS.md responsive rule).
    expect((await bar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page, 'movie detail 360px');

    // Why: the bar's only job is to bring the visitor to the showtimes, where it then gets out of the way.
    await bar.click();
    await expect(page.locator('#showtimes')).toBeInViewport();
    await expect(bar).toBeHidden();
  });

  test('showtime buttons tier the seats-left from real availableSeats', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetNowShowingMovies', { pageIndex: 1, pageSize: 20 });
    test.skip(movies.length === 0, 'No now-showing movies');
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    const slots = page.locator('button.time-slot');
    test.skip((await slots.count().catch(() => 0)) === 0, 'No showtimes today');
    await expect(slots.first()).toBeVisible({ timeout: 15_000 });
    // Why: a tier class must agree with the number printed on the same button, never contradict it.
    for (const slot of await slots.all()) {
      const text = (await slot.locator('.slot-seats').innerText()).trim();
      const seats = Number(/(\d+)\s/.exec(text)?.[1] ?? 0);
      const low = (await slot.getAttribute('class'))?.includes('seats-low') ?? false;
      const soldOut = (await slot.getAttribute('class'))?.includes('seats-soldout') ?? false;
      expect(low).toBe(seats > 0 && seats <= 10 && !soldOut);
    }
  });

  test('movie cards: coming-soon countdown matches the business calendar; ribbons only with data', async ({ page, request }) => {
    const coming = await postList<{ title: string; releaseDate: string }>(request, 'GetComingSoonMovies', { pageIndex: 1, pageSize: 20 });
    test.skip(coming.length === 0, 'No coming-soon movies');
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await page.getByRole('tab', { name: /sắp chiếu|coming/i }).first().click().catch(() => undefined);
    const flags = page.locator('app-movie-card .mc-flag--countdown');
    test.skip((await flags.count()) === 0, 'Coming-soon tab not reachable');
    const days = businessDaysUntil(coming[0].releaseDate);
    // Why: "Còn N ngày" must come from the release date on the theater's calendar (a UTC date string shifts a day).
    if (days >= 2) {
      await expect(flags.first()).toContainText(String(days));
    }
    // Why: a NEW/HOT ribbon never appears on a coming-soon card (it is only for movies that are showing).
    await expect(page.locator('app-movie-card:has(.mc-coming-badge) .mc-flag--new, app-movie-card:has(.mc-coming-badge) .mc-flag--hot')).toHaveCount(0);
  });
});
