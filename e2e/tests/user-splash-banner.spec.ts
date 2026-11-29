import { test, expect } from './fixtures';
import { ANONYMOUS, API_URL, USER_URL, blockExternalMedia } from './helpers';
import { atEachViewport, expectNoHorizontalScroll } from './user-support';

// Splash banner popup (US-11, business-rules "Splash banner active rule"): the active banner opens once per browser
// session on the first page outside /booking and /auth, is remembered per banner id in sessionStorage, and a link
// banner navigates when its image is clicked.
// Data: the "which banner is active" rule itself is server logic covered by the admin/api specs. Here the browser
// behaviour is proved against a stubbed GetActiveSplashBanner answer (page.route) so the spec is deterministic no
// matter which real banner the dev DB holds; one extra test compares the popup with the REAL API answer.
// Leaves nothing behind (no DB writes).
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

const SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#c33"/></svg>');

function banner(id: string, linkUrl: string | null) {
  return { id, title: 'e2e banner', imageUrl: SVG, linkUrl, startDate: '2020-01-01T00:00:00', endDate: '2099-01-01T00:00:00', isPublished: true };
}

async function stubBanners(page: import('@playwright/test').Page, banners: object[]): Promise<void> {
  await page.route('**/api/Cinema/GetActiveSplashBanner', (route) => route.fulfill({ json: banners }));
}

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: splash banner popup', () => {
  test('first visit opens the popup; closing it works; a reload in the same session does not reopen it', { tag: ['@BR-SPLASH-01'] }, async ({ page }) => {
    // ── Step 1 · First landing ──────────────────────────────────────────────
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e1', null)]);
    await page.goto('/');
    await expect(page.locator('.sb-close'), 'the active banner opens on the first page').toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.sb-image')).toBeVisible();

    // ── Step 2 · Close ──────────────────────────────────────────────────────
    await page.locator('.sb-close').click();
    await expect(page.locator('.sb-close')).toBeHidden();

    // ── Step 3 · Not shown again ────────────────────────────────────────────
    // Why: AC-11.2 - the banner id is stored in sessionStorage, so the same session never sees it twice.
    const seen = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('cinema.splashBanner.seen.')));
    expect(seen, 'the banner id is remembered').toContain('cinema.splashBanner.seen.00000000-0000-0000-0000-00000000e2e1');
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.sb-close')).toHaveCount(0);
    await page.goto('/movies');
    await expect(page.locator('.sb-close')).toHaveCount(0);
  });

  test('a different banner id in the same session is shown (memory is per banner)', async ({ page }) => {
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e2', null)]);
    await page.goto('/');
    await page.locator('.sb-close').click();
    await page.unroute('**/api/Cinema/GetActiveSplashBanner');
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e3', null)]);
    await page.reload();
    await expect(page.locator('.sb-close')).toBeVisible({ timeout: 10_000 });
  });

  test('a link banner navigates when its image is clicked', async ({ page }) => {
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e4', '/theaters')]);
    await page.goto('/');
    const image = page.locator('.sb-image--clickable');
    await expect(image).toBeVisible({ timeout: 10_000 });
    // Why: the link opens in a NEW tab (window.open _blank) so the visitor keeps the page they landed on.
    const [popup] = await Promise.all([page.waitForEvent('popup'), image.click()]);
    expect(new URL(popup.url()).pathname).toBe('/theaters');
    await popup.close();
    await expect(page.locator('.sb-close')).toBeHidden();
  });

  test('no active banner: nothing opens', async ({ page }) => {
    await stubBanners(page, []);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.sb-close')).toHaveCount(0);
  });

  test('a failing banner request is swallowed: the page still loads', async ({ page }) => {
    await page.route('**/api/Cinema/GetActiveSplashBanner', (route) => route.fulfill({ status: 500, body: 'boom' }));
    await page.goto('/');
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.locator('.sb-close')).toHaveCount(0);
  });

  test('landing on /auth first suppresses the popup (not mid sign-in)', { tag: ['@BR-SPLASH-01'] }, async ({ page }) => {
    // Why: AC-11.3 - /auth and /booking navigations are filtered out before take(1), so the popup waits for a real page.
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e5', null)]);
    await page.goto('/auth/login');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.sb-close')).toHaveCount(0);
  });

  test('popup matches the real API answer', async ({ page, request }) => {
    const res = await request.get(`${API_URL}/api/Cinema/GetActiveSplashBanner`);
    expect(res.ok()).toBeTruthy();
    const active = (await res.json()) as { id: string }[];
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    if (active.length > 0) {
      await expect(page.locator('.sb-close'), 'an active banner exists in the DB, so the popup opens').toBeVisible({ timeout: 10_000 });
    } else {
      await expect(page.locator('.sb-close')).toHaveCount(0);
    }
  });

  test('responsive: the popup fits the viewport at 360/768/1024', async ({ page }) => {
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e6', null)]);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const close = page.locator('.sb-close');
    await expect(close).toBeVisible({ timeout: 10_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `splash at ${vp.width}`);
      const box = await page.locator('.sb-image').boundingBox();
      expect(box, 'image rendered').toBeTruthy();
      expect(box!.width, `image fits ${vp.width}`).toBeLessThanOrEqual(vp.width);
    });
  });

  // PRODUCT BUG: the close icon button is 40x40 at <=768px; the responsive rule (AGENTS.md) wants touch targets >= 44px.
  test.fixme('responsive: the close button is a 44px touch target at <=768px', async ({ page }) => {
    await stubBanners(page, [banner('00000000-0000-0000-0000-00000000e2e7', null)]);
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');
    const c = await page.locator('.sb-close').boundingBox();
    expect(c!.width).toBeGreaterThanOrEqual(43.5);
    expect(c!.height).toBeGreaterThanOrEqual(43.5);
  });
});
