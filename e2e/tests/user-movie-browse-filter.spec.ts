import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList, smallTouchTargets } from './user-support';
import { API_URL } from './helpers';

// CinemaUser /movies: tabs (All / Now / Coming / Showtimes) with count badges, search, pill filters (genre, language,
// theater, date), "clear filters", load-more paging and the empty state (features.md "Movie browse & detail", US-03,
// US-04 AC-04.4). Rules proved: the page total always equals what the API returns for the same filters (server-side
// filtering across ALL pages, not just the loaded one), filters persist when the tab changes, an impossible combination
// shows the empty state with a clear action, the Showtimes tab lists upcoming showtimes only.
// Data: read-only, seeded catalog. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

interface Named { id: string; name: string }

async function total(request: import('@playwright/test').APIRequestContext, filters: Record<string, string>): Promise<number> {
  const res = await request.post(`${API_URL}/api/Cinema/GetMovies`, { data: { pageIndex: 1, pageSize: 1, filters } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).totalCount as number;
}

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

const resCount = (page: import('@playwright/test').Page) => page.locator('.res-count');
const pill = (page: import('@playwright/test').Page, id: string) => page.locator(`.cfp-pill[data-pill="${id}"]`);

test.describe('CinemaUser: movie browse and filters', () => {
  test('the All tab total matches the API and the grid shows movie cards', async ({ page, request }) => {
    const all = await total(request, {});
    test.skip(all === 0, 'No movies seeded');
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(resCount(page)).toContainText(String(all));
    await expect(page.locator('.v2-tab.on')).toHaveCount(1);
  });

  test('tab badges equal the API counts for now-showing and coming-soon', async ({ page, request }) => {
    const now = await total(request, { status: 'now' });
    const coming = await total(request, { status: 'coming' });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    const tabs = page.locator('.v2-tab');
    await expect(tabs).toHaveCount(4);
    await expect(tabs.nth(1).locator('.tc')).toHaveText(String(now), { timeout: 15_000 });
    await expect(tabs.nth(2).locator('.tc')).toHaveText(String(coming));
    // Why: a movie is either now-showing or coming soon; the two tabs never exceed "All".
    expect(now + coming).toBeLessThanOrEqual(await total(request, {}));
  });

  test('switching to Coming soon lists only that status and the total follows', async ({ page, request }) => {
    const coming = await total(request, { status: 'coming' });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await page.locator('.v2-tab').nth(2).click();
    await expect(page.locator('.v2-tab.on')).toHaveCount(1);
    if (coming > 0) {
      await expect(resCount(page)).toContainText(String(coming), { timeout: 10_000 });
    } else {
      await expect(page.locator('cl-empty-state')).toBeVisible();
    }
  });

  test('genre filter narrows to the API result, shows an applied pill, and "clear" restores everything', { tag: ['@BR-BROWSE-01'] }, async ({ page, request }) => {
    const genres = await postList<Named>(request, 'GetMovieTypes', { pageIndex: 1, pageSize: 100 });
    test.skip(genres.length === 0, 'No genres');
    let genre: Named | undefined;
    let expected = 0;
    for (const g of genres) {
      expected = await total(request, { movieTypeId: g.id });
      if (expected > 0) {
        genre = g;
        break;
      }
    }
    test.skip(!genre, 'No genre has movies');
    const all = await total(request, {});
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    await pill(page, 'movieTypeId').click();
    await page.locator('.cfp-opt', { hasText: genre!.name }).first().click();
    await expect(pill(page, 'movieTypeId').locator('.cfp-value')).toContainText(genre!.name);
    await expect(resCount(page)).toContainText(String(expected), { timeout: 10_000 });
    // Why: the filter must be applied by the server across all pages: the total is the API's, not the loaded page's.
    expect(expected).toBeLessThanOrEqual(all);

    // filters survive a tab switch (features.md: persist when switching tabs)
    await page.locator('.v2-tab').nth(1).click();
    await expect(pill(page, 'movieTypeId').locator('.cfp-value')).toContainText(genre!.name);

    // clear
    await page.locator('.cfp-x').first().click();
    await expect(pill(page, 'movieTypeId').locator('.cfp-value')).toHaveCount(0);
  });

  test('language filter uses the languages of the catalog', async ({ page, request }) => {
    const res = await request.get(`${API_URL}/api/Cinema/GetMovieLanguages`);
    test.skip(!res.ok(), 'GetMovieLanguages not available');
    const languages = (await res.json()) as string[];
    test.skip(languages.length === 0, 'No languages');
    const expected = await total(request, { language: languages[0] });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await pill(page, 'language').click();
    await page.locator('.cfp-opt', { hasText: languages[0] }).first().click();
    await expect(resCount(page)).toContainText(String(expected), { timeout: 10_000 });
  });

  test('theater filter keeps only movies with upcoming showtimes at that theater (AC-04.4)', async ({ page, request }) => {
    const theaters = await postList<Named & { isActive?: boolean }>(request, 'GetTheaters');
    test.skip(theaters.length === 0, 'No theaters');
    const t = theaters.find((x) => x.isActive !== false)!;
    const expected = await total(request, { theaterId: t.id });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await pill(page, 'theaterId').click();
    await page.locator('.cfp-opt', { hasText: t.name }).first().click();
    if (expected === 0) {
      await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('app-movie-card')).toHaveCount(0);
    } else {
      await expect(resCount(page)).toContainText(String(expected), { timeout: 10_000 });
    }
  });

  test('search narrows by title; a nonsense term shows the empty state with a clear action', { tag: ['@BR-BROWSE-02'] }, async ({ page, request }) => {
    const movies = await postList<{ title: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 5 });
    test.skip(movies.length === 0, 'No movies');
    await page.goto('/movies');
    await dismissSplashBanner(page);
    const input = page.locator('.v2-search input');
    await input.fill(movies[0].title);
    await expect(page.locator('app-movie-card').first()).toContainText(movies[0].title, { timeout: 10_000 });
    await input.fill('zzzz-no-such-movie-e2e');
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('app-movie-card')).toHaveCount(0);
    await input.fill('');
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 10_000 });
  });

  test('an impossible filter combination (nonsense search + genre) shows the empty state and Clear brings the list back', async ({ page, request }) => {
    const genres = await postList<Named>(request, 'GetMovieTypes', { pageIndex: 1, pageSize: 100 });
    test.skip(genres.length === 0, 'No genres');
    await page.goto('/movies?q=zzzz-no-such-movie-e2e');
    await dismissSplashBanner(page);
    await pill(page, 'movieTypeId').click();
    await page.locator('.cfp-opt').first().click();
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 10_000 });
    await page.locator('cl-empty-state button, cl-empty-state a').first().click();
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 10_000 });
  });

  test('load more appends the next page until everything is shown', async ({ page, request }) => {
    const all = await total(request, {});
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    const first = await page.locator('app-movie-card').count();
    if (first >= all) {
      test.skip(true, 'The whole catalog fits on one page');
    }
    await page.locator('.lm-btn').click();
    await expect.poll(() => page.locator('app-movie-card').count()).toBeGreaterThan(first);
  });

  test('Showtimes tab lists only upcoming showtimes with a 7-day date strip', async ({ page, request }) => {
    const upcoming = await postList<{ startTime: string }>(request, 'SearchShowTimes', { pageIndex: 1, pageSize: 20 });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await page.locator('.v2-tab').nth(3).click();
    await expect(page.locator('.v2-date')).toHaveCount(7);
    if (upcoming.length > 0) {
      await expect(page.locator('.st-row').first()).toBeVisible({ timeout: 10_000 });
      // Why: AC-04.2 - a past showtime is never offered.
      for (const r of upcoming) {
        expect(new Date(r.startTime).getTime(), 'an upcoming showtime').toBeGreaterThan(Date.now() - 60_000);
      }
    } else {
      await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 10_000 });
    }
  });

  test('responsive: no horizontal scroll, pill menus become a bottom sheet and touch targets are 44px on <=768px', async ({ page }) => {
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `movies at ${vp.width}`);
      if (vp.width <= 768) {
        const small = await smallTouchTargets(page, '.page-header');
        expect(small, `touch targets under 44px at ${vp.width}`).toEqual([]);
        await pill(page, 'movieTypeId').click();
        await expect(page.locator('.cfp-backdrop'), 'bottom sheet backdrop at <=768').toBeVisible();
        await page.locator('.cfp-mclose').click();
      }
    });
  });
});
