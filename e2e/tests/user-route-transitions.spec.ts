import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { postList } from './user-support';

// CinemaUser route transitions (features.md "Route transitions"): the router runs every navigation inside a View
// Transition (enableViewTransitions), a clicked poster is named `movie-poster` so it morphs into the movie-detail hero
// (`.hero-backdrop`), the hero backdrop drifts on scroll (scroll-driven parallax), and prefers-reduced-motion switches
// all of it off while navigation itself keeps working.
// Data: read-only (reads one movie through the public API). Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

/** Counts document.startViewTransition calls so the spec can prove the router used the API. */
async function countViewTransitions(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as any;
    w.__vtCalls = 0;
    const original = document.startViewTransition?.bind(document);
    if (original) {
      document.startViewTransition = ((cb: any) => {
        w.__vtCalls++;
        return original(cb);
      }) as any;
    }
  });
}

test.describe('CinemaUser: route transitions', () => {
  test('a poster click names the poster and the detail hero is the morph target', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await countViewTransitions(page);
    await page.goto('/movies');
    await dismissSplashBanner(page);
    const card = page.locator('app-movie-card .mc-title--link').first();
    await expect(card).toBeVisible({ timeout: 15_000 });

    // ── Step 1 · Click a poster ──────────────────────────────────
    // Why: the name is set synchronously on click, before the router captures the old state.
    await card.click();
    await expect(page).toHaveURL(/\/movies\/.+/);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });

    // ── Step 2 · The router really used a View Transition, and the hero carries the target name ─
    const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
    test.skip(!supported, 'Browser has no View Transitions API');
    expect(await page.evaluate(() => (window as any).__vtCalls)).toBeGreaterThan(0);
    const heroName = await page.locator('.hero-backdrop').evaluate(el => getComputedStyle(el).viewTransitionName);
    expect(heroName).toBe('movie-poster');
  });

  // Regression (browser test finding): on a FIRST visit the movie is still loading when the router captures the new
  // state, so without a placeholder hero there is no `new(movie-poster)` and the poster only fades out in place.
  test('first visit: the poster morph has a target before the movie data arrives', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await page.addInitScript(() => {
      const w = window as any;
      w.__vtPseudos = [];
      const original = document.startViewTransition?.bind(document);
      if (original) {
        document.startViewTransition = ((cb: any) => {
          const t = original(cb);
          t.ready.then(() => {
            w.__vtPseudos.push(...document.getAnimations().map(a => (a.effect as any)?.pseudoElement as string).filter(Boolean));
          }).catch(() => undefined);
          return t;
        }) as any;
      }
    });
    await page.goto('/movies');
    await dismissSplashBanner(page);
    const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
    test.skip(!supported, 'Browser has no View Transitions API');
    await page.locator('app-movie-card .mc-title--link').first().click();
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    const pseudos = await page.evaluate(() => (window as any).__vtPseudos as string[]);
    expect(pseudos).toContain('::view-transition-new(movie-poster)');
  });

  test('the topbar is excluded from the page cross-fade', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const supported = await page.evaluate(() => CSS.supports('view-transition-name', 'none'));
    test.skip(!supported, 'Browser has no View Transitions API');
    // Why: a topbar that fades with the page would flash on every navigation.
    const name = await page.locator('.topbar').evaluate(el => getComputedStyle(el).viewTransitionName);
    expect(name).toBe('cu-topbar');
  });

  test('the detail hero backdrop drifts while scrolling (parallax)', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    const supported = await page.evaluate(() => CSS.supports('animation-timeline', 'scroll()'));
    test.skip(!supported, 'Browser has no scroll-driven animations');
    const before = await page.locator('.hero-backdrop').evaluate(el => getComputedStyle(el).transform);
    await page.evaluate(() => window.scrollTo(0, 300));
    // Why poll: the scroll-driven animation updates on the next frame, not synchronously.
    await expect.poll(() => page.locator('.hero-backdrop').evaluate(el => getComputedStyle(el).transform)).not.toBe(before);
  });

  test('reduced motion: navigation still works, with no transition and no parallax', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => window.scrollTo(0, 300));
    // Why: vestibular-sensitive visitors must get a static backdrop.
    const animation = await page.locator('.hero-backdrop').evaluate(el => getComputedStyle(el).animationName);
    expect(animation).toBe('none');
    await page.goto('/movies');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card .mc-title--link').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('app-movie-card .mc-title--link').first().click();
    await expect(page).toHaveURL(/\/movies\/.+/);
    await expect(page.locator('h1.hero-title')).toBeVisible();
  });
});
