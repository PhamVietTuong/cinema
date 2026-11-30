import { test, expect, type Page } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia } from './helpers';
import { hasHorizontalScroll } from './admin-helpers';

// Cross-cutting admin UX: the dark-mode toggle of the shared shell and the responsive contract (features.md "Responsive
// admin"): no page-level horizontal scroll at 360px on every route and touch targets >= 44px on <= 768px.
// Proves: the toggle flips `data-theme` on <html>, the choice is stored (cinema_theme) and survives a reload, and the page
// colours really change; the phone sidebar is an overlay drawer. The theme is put back at the end.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const THEME_BTN = '.topbar-right .ad-icon-btn:has(mat-icon:text-matches("dark_mode|light_mode"))';
const theme = (page: Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));

test.describe('CinemaAdmin: dark mode', () => {
  test('toggle flips the theme, persists across a reload, and flips back', async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/dashboard');
    await expect(page.locator(THEME_BTN)).toBeVisible({ timeout: 20_000 });
    const start = await theme(page);
    await page.locator(THEME_BTN).click();
    const flipped = start === 'dark' ? 'light' : 'dark';
    await expect.poll(() => theme(page)).toBe(flipped);
    expect(await page.evaluate(() => localStorage.getItem('cinema_theme'))).toBe(flipped);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    await page.reload();
    await expect(page.locator(THEME_BTN)).toBeVisible();
    expect(await theme(page), 'the choice survives a reload').toBe(flipped);

    await page.locator(THEME_BTN).click();
    await expect.poll(() => theme(page)).toBe(start);
    const bg2 = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg, 'page background differs between the themes').not.toBe(bg2);
  });
});

const ROUTES = ['/movies', '/theaters', '/users', '/invoices', '/age-restrictions', '/movie-types', '/memberships', '/user-types',
  '/holidays', '/news', '/templates', '/promotion-campaigns', '/promotion-programs', '/splash-banners', '/comments', '/audit-log',
  '/dashboard', '/reports', '/showtimes', '/profile'];

test.describe('CinemaAdmin: responsive contract', () => {
  test('360px: no page-level horizontal scroll on any route; touch targets >= 44px', async ({ page }) => {
    test.setTimeout(240_000);
    await blockExternalMedia(page);
    await page.setViewportSize({ width: 360, height: 740 });
    for (const route of ROUTES) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      expect(await hasHorizontalScroll(page), `horizontal scroll on ${route} at 360px`).toBe(false);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('main button, .topbar button, main a.ad-btn')]
          .filter((el) => (el as HTMLElement).offsetParent !== null)
          .map((el) => (el as HTMLElement).getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height < 43.5).length);
      expect(small, `buttons under 44px tall on ${route}`).toBe(0);
    }
  });

  test('the sidebar is an overlay drawer on a phone and opens from the menu button', async ({ page }) => {
    await blockExternalMedia(page);
    await page.setViewportSize({ width: 360, height: 740 });
    // The Vite dev server occasionally re-optimises dependencies right after a navigation and the first load stays a
    // blank page (seen once in four full runs). Retry the navigation as a whole; a page that never renders still fails.
    await expect(async () => {
      await page.goto('/dashboard');
      await expect(page.locator('.menu-toggle')).toBeVisible({ timeout: 8_000 });
    }).toPass({ timeout: 40_000 });
    await expect(page.locator('mat-sidenav.sidebar')).not.toHaveClass(/mat-drawer-opened/);
    await page.locator('.menu-toggle').click();
    await expect(page.locator('mat-sidenav.sidebar')).toHaveClass(/mat-drawer-opened/);
    await page.locator('mat-sidenav.sidebar a.nav-item[href="/movies"]').click();
    await expect(page).toHaveURL(/\/movies$/);
  });
});
