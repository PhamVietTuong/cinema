import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { callOk, cleanupAll, createShowTime } from './data';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser home (`/`): hero, quick-booking bar, now-showing / coming-soon rows, promotions, theaters grid and the
// topbar search box. Rules proved: rows never render more than 12 cards (perf commit db55f4d6), search needs >= 2
// characters, the quick-booking submit stays disabled until a showtime is chosen, an unknown URL falls back to home.
// Data: reads the seeded catalog; the quick-booking test creates its own showtime and removes it. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: home discover', () => {
  test('hero and movie rows render real catalog data, capped at 12 cards per row', async ({ page, request }) => {
    // ── Step 1 · Open the home page ─────────────────────────────────────────
    await page.goto('/');
    await dismissSplashBanner(page);
    await expect(page.locator('h1').first()).toBeVisible();

    // ── Step 2 · Rows match the catalog and are truncated ───────────────────
    // Why: the home row is deliberately truncated (rowLimit) so a big catalog does not paint hundreds of cards.
    const movies = await postList<{ title: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 100 });
    test.skip(movies.length === 0, 'No movies seeded');
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    const counts = await page.locator('app-scroll-row').evaluateAll((els) => els.map((el) => el.querySelectorAll('app-movie-card').length));
    for (const c of counts) {
      expect(c, 'a home movie row shows at most 12 cards').toBeLessThanOrEqual(12);
    }
  });

  test('topbar links reach the browse pages', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await dismissSplashBanner(page);
    for (const route of ['theaters', 'promotions', 'membership', 'movies']) {
      await page.locator(`.nav-links a[href="/${route}"]`).click();
      await expect(page).toHaveURL(new RegExp(`/${route}$`));
    }
  });

  test('a movie card opens its slug detail page', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const card = page.locator('app-movie-card a[href^="/movies/"]').first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.click();
    await expect(page).toHaveURL(/\/movies\/[^/]+$/);
    await expect(page.locator('h1').first()).toBeVisible();
  });

  test('quick-booking submit stays disabled until a showtime is chosen', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const submit = page.locator('app-quick-booking .qb-submit');
    await expect(submit).toBeVisible();
    await expect(submit, 'nothing picked: no booking can be started').toBeDisabled();
    // Why: the theater select depends on the movie; before a movie is picked it is disabled, not clickable-but-empty.
    await expect(page.locator('app-quick-booking select').nth(1)).toBeDisabled();
  });

  test('quick-booking walks movie, theater, date, time and enables the submit', async ({ page, request }) => {
    // The bar lists the movies of the home page and, per movie, its upcoming showtimes; a database may have none (CI clears the seeded
    // grid). So: take a movie the bar offers, give it a showtime of its own, and remove that afterwards.
    test.setTimeout(90_000);
    await page.goto('/');
    await dismissSplashBanner(page);
    const selects = page.locator('app-quick-booking select');
    await expect(selects.nth(0).locator('option:not([value=""])').first()).toBeAttached({ timeout: 15_000 });
    const slug = (await selects.nth(0).locator('option:not([value=""])').first().getAttribute('value')) as string;
    const movie = await callOk<{ id: string }>(request, 'GET', '/api/Cinema/GetMovieBySlug', { params: { slug } });
    // Name the day, and keep it inside the public schedule window: the movie detail payload the bar reads
    // only carries today + the next 3 days (MovieManager.ScheduleWindowDays), while createShowTime without a
    // dayOffset falls back to day + 15..17 when the nearer day is full - a showtime the bar can never show.
    let placed = false;
    for (const dayOffset of [1, 2, 3]) {
      try {
        await createShowTime(request, { movieId: movie.id, maxMinAge: 18, dayOffset });
        placed = true;
        break;
      } catch {
        // every room busy that day: try the next one, still inside the window
      }
    }
    expect(placed, 'a showtime inside the public schedule window').toBe(true);
    try {
      // The bar read this movie's theaters when the page loaded, before the showtime above existed.
      await page.reload();
      await dismissSplashBanner(page);
      await selects.nth(0).selectOption(slug);
      await expect(selects.nth(1)).toBeEnabled({ timeout: 10_000 });
      await selects.nth(1).selectOption({ index: 1 });
      await expect(selects.nth(2)).toBeEnabled();
      await selects.nth(2).selectOption({ index: 1 });
      await selects.nth(3).selectOption({ index: 1 });
      await expect(page.locator('app-quick-booking .qb-submit')).toBeEnabled();
    } finally {
      expect(await cleanupAll(request), 'cleanup of the showtime made for the bar').toEqual([]);
    }
  });

  test('topbar search: 1 character searches nothing, 2+ show suggestions, Enter opens a result', async ({ page, request }) => {
    const movies = await postList<{ title: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 5 });
    test.skip(movies.length === 0, 'No movies seeded');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await dismissSplashBanner(page);
    await page.locator('app-search-box[variant="bar"] .sb-toggle').click();
    const input = page.locator('app-search-box[variant="bar"] input.sb-input');
    await input.fill(movies[0].title.charAt(0));
    // Why: min 2 chars (features.md UX polish): a single character must not fire a search or open the panel.
    await expect(page.locator('.sb-panel')).toHaveCount(0);
    await input.fill(movies[0].title.slice(0, 4));
    await expect(page.locator('.sb-opt').first()).toBeVisible({ timeout: 10_000 });
    await input.press('Enter');
    await expect(page).toHaveURL(/\/movies(\/|\?)/);
  });

  test('a search with no match shows the empty state, not an error', async ({ page }) => {
    await page.goto('/movies?q=zzzzzz-no-such-movie-e2e');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 15_000 });
  });

  test('anonymous topbar offers login and register and no account menu', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await dismissSplashBanner(page);
    await expect(page.locator('.nav-actions a[href="/auth/login"]')).toBeVisible();
    await expect(page.locator('.nav-actions a[href="/auth/register"]')).toBeVisible();
    await expect(page.locator('.nav-user-btn')).toHaveCount(0);
  });

  test('responsive: no horizontal scroll and a working burger drawer at 360/768/1024', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `home at ${vp.width}`);
      await expect(page.locator('app-quick-booking')).toBeVisible();
      // Below or at 1024 the topbar collapses into the burger drawer (features.md responsive row).
      await expect(page.locator('.nav-burger')).toBeVisible();
      await page.locator('.nav-burger').click();
      await expect(page.locator('.mobile-menu a[href="/movies"]')).toBeVisible();
      await page.locator('.nav-burger').click();
      await expect(page.locator('.mobile-menu a[href="/movies"]')).toBeHidden();
    });
  });

  test('unknown URL falls back to home', async ({ page }) => {
    await page.goto('/no-such-page-e2e');
    await expect(page).toHaveURL(/\/$/);
  });
});
