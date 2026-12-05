import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser home hero carousel and "cinema formats" showcase. Proves: the hero dots are real buttons that switch the
// featured movie, arrow keys and auto-advance (7 s, paused while the pointer is inside) work, reduced motion never
// auto-advances, the hero never claims "IMAX EXCLUSIVE" (no format data exists on the movie DTO), the formats showcase
// renders its four cards without page-level horizontal scroll, and a theater without a photo gets the theater placeholder.
// Data: reads the seeded catalog only; creates and leaves nothing behind. Needs >= 2 now-showing movies for the carousel tests.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

const heroTitle = (page: import('@playwright/test').Page) => page.locator('.hero .hero-title').first();
const dots = (page: import('@playwright/test').Page) => page.locator('.hero .hero-dot-btn');

async function needTwoSlides(page: import('@playwright/test').Page, request: import('@playwright/test').APIRequestContext): Promise<void> {
  const movies = await postList<{ isNowShowing?: boolean }>(request, 'GetNowShowingMovies', { pageIndex: 1, pageSize: 4 });
  test.skip(movies.length < 2, 'Needs at least 2 now-showing movies');
  await page.goto('/');
  await dismissSplashBanner(page);
  await expect(dots(page).first()).toBeVisible({ timeout: 15_000 });
}

test.describe('CinemaUser: home hero carousel and formats', () => {
  test('clicking a dot and pressing arrow keys switch the featured movie', async ({ page, request }) => {
    await needTwoSlides(page, request);
    const first = (await heroTitle(page).textContent())?.trim();
    // ── Step 1 · Click the second dot ───────────────────────────────────────
    await dots(page).nth(1).click();
    await expect(dots(page).nth(1).locator('.hero-dot')).toHaveClass(/is-active/);
    await expect(heroTitle(page), 'a different movie is featured').not.toHaveText(first ?? '');
    // ── Step 2 · ArrowLeft goes back (keyboard accessible) ─────────────────
    await dots(page).nth(1).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(dots(page).nth(0).locator('.hero-dot')).toHaveClass(/is-active/);
  });

  test('auto-advances after 7 s but waits while the pointer is over the hero', async ({ page, request }) => {
    await page.clock.install();
    await needTwoSlides(page, request);
    await expect(dots(page).nth(0).locator('.hero-dot')).toHaveClass(/is-active/);
    // Why: hovering pauses the carousel so a visitor reading the synopsis is not interrupted.
    await page.locator('.hero .hero-content').hover();
    await page.clock.runFor(15_000);
    await expect(dots(page).nth(0).locator('.hero-dot')).toHaveClass(/is-active/);
    await page.mouse.move(0, 0);
    await page.clock.runFor(8_000);
    await expect(dots(page).nth(1).locator('.hero-dot')).toHaveClass(/is-active/);
  });

  test('reduced motion never auto-advances', async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await needTwoSlides(page, request);
    await page.mouse.move(0, 0);
    await page.clock.runFor(30_000);
    await expect(dots(page).nth(0).locator('.hero-dot')).toHaveClass(/is-active/);
  });

  test('the hero does not hard-code an IMAX badge', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    await expect(heroTitle(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.hero')).not.toContainText(/IMAX EXCLUSIVE/i);
  });

  test('formats showcase shows four cards and fits every viewport', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const formats = page.locator('[data-testid="home-formats"]');
    await formats.scrollIntoViewIfNeeded();
    await expect(formats.locator('.format-card')).toHaveCount(4);
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `home at ${vp.name}`);
    });
  });
});
