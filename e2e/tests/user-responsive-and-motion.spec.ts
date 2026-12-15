import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { expectNoHorizontalScroll, postList, smallTouchTargets } from './user-support';

// CinemaUser cross-cutting layout rules for every PUBLIC page (features.md "Responsive CinemaUser" and "Motion polish"):
//   - no page-level horizontal scroll at 360 / 768 / 1024
//   - touch targets >= 44px at <= 768px (seat-map seats are covered by a touch margin, asserted in user-booking-checkout)
//   - the topbar collapses into a burger drawer at <= 1024
//   - prefers-reduced-motion: no scroll-reveal hiding (content is fully visible without scrolling), the home hero stays
//     on its first movie instead of cycling every 5 s, no infinite running animations on the page
// The per-feature specs repeat the responsive block for their own page; this one is the sweep over all public routes,
// including the movie detail and auth pages. Data: read-only. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

const ROUTES = ['/', '/movies', '/theaters', '/promotions', '/membership', '/auth/login', '/auth/register', '/auth/forgot-password', '/auth/verify-email'];
const WIDTHS = [360, 768, 1024];

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: responsive sweep', () => {
  for (const route of ROUTES) {
    test(`${route} has no horizontal scroll at 360, 768 and 1024`, async ({ page }) => {
      await page.goto(route);
      await dismissSplashBanner(page);
      await page.waitForLoadState('networkidle');
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width === 360 ? 740 : 900 });
        await expectNoHorizontalScroll(page, `${route} at ${width}`);
      }
    });
  }

  test('a movie detail page has no horizontal scroll at 360, 768 and 1024', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalScroll(page, `movie detail at ${width}`);
    }
  });

  // Pilot finding U4: ten 44px rating stars were wider than a phone and the last ones were cut off.
  test('a movie detail page keeps all ten rating stars on screen at 360', async ({ page, request }) => {
    const movies = await postList<{ slug: string }>(request, 'GetMovies', { pageIndex: 1, pageSize: 1 });
    test.skip(movies.length === 0, 'No movies');
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`/movies/${movies[0].slug}`);
    await dismissSplashBanner(page);
    await expect(page.locator('h1.hero-title')).toBeVisible({ timeout: 15_000 });
    const stars = page.locator('.score-star');
    await expect(stars).toHaveCount(10);
    for (let i = 0; i < 10; i++) {
      const box = (await stars.nth(i).boundingBox())!;
      expect(box.x, `star ${i + 1} starts inside the screen`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `star ${i + 1} ends inside the screen`).toBeLessThanOrEqual(360);
      expect(box.height, `star ${i + 1} is a 44px target`).toBeGreaterThanOrEqual(43.5);
    }
  });

  for (const route of ROUTES) {
    // Regression: the "view all" (a.section-more) links on the home page were 23px high at <=768px; the rule wants >= 44px.
    test(`${route}: touch targets are at least 44px high at 360 and 768`, async ({ page }) => {
      await page.goto(route);
      await dismissSplashBanner(page);
      await page.waitForLoadState('networkidle');
      for (const width of [360, 768]) {
        await page.setViewportSize({ width, height: 900 });
        const small = await smallTouchTargets(page, 'body');
        expect(small, `${route} controls under 44px at ${width}`).toEqual([]);
      }
    });
  }

  test('the burger drawer carries the same links as the desktop topbar', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await dismissSplashBanner(page);
    await expect(page.locator('.nav-links')).toBeHidden();
    await page.locator('.nav-burger').click();
    for (const route of ['movies', 'theaters', 'promotions', 'membership']) {
      await expect(page.locator(`.mobile-menu a[href="/${route}"]`)).toBeVisible();
    }
    await expect(page.locator('.mobile-menu a[href="/auth/login"]')).toBeVisible();
  });
});

test.describe('CinemaUser: reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('scroll-reveal content is visible without scrolling and nothing animates forever', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    await expect(page.locator('app-movie-card').first()).toBeVisible({ timeout: 15_000 });
    // Why: with reduced motion, reveal-on-scroll must not leave content hidden (opacity 0) waiting for a scroll.
    const hidden = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.cu-reveal, .cu-rise')]
      .filter((el) => el.getBoundingClientRect().top < window.innerHeight * 2 && getComputedStyle(el).opacity === '0').length);
    expect(hidden, 'elements stuck at opacity 0').toBe(0);
    const infinite = await page.evaluate(() => document.getAnimations()
      .filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming().iterations ?? 1) === Infinity
        && !((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.closest('mat-spinner, .mat-mdc-progress-spinner, .cu-sk, .cu-skeleton-card'))
      .map((a) => ((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.className ?? '?'));
    expect(infinite, 'looping animations under reduced motion').toEqual([]);
  });

  test('the home hero does not cycle to the next movie', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const title = page.locator('h1.hero-title');
    await expect(title).toBeVisible({ timeout: 15_000 });
    const first = (await title.innerText()).trim();
    // The normal cycle is 5 s; wait past two cycles on a condition that must stay true.
    await expect.poll(async () => (await title.innerText()).trim(), { timeout: 12_000, intervals: [6_000] }).toBe(first);
  });
});

test.describe('CinemaUser: motion allowed', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('the topbar compacts on scroll (motion polish) and returns at the top', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await dismissSplashBanner(page);
    const bar = page.locator('nav.topbar');
    const tall = (await bar.boundingBox())!.height;
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(async () => (await bar.boundingBox())!.height, { timeout: 5_000 }).toBeLessThan(tall);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(async () => (await bar.boundingBox())!.height, { timeout: 5_000 }).toBeGreaterThanOrEqual(tall - 1);
  });
});
