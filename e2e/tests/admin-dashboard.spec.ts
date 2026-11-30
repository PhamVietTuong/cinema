import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, hasHorizontalScroll } from './admin-helpers';

// Dashboard (/dashboard): four KPI cards, revenue trend with a period select, top movies and the quick-action links.
// Proves the cards show real numbers (the theaters card equals the API's active-theater count), the quick actions navigate,
// the revenue period select keeps the page rendering, and the layout stays inside the viewport at 360/768/1024 px. Read-only.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

test.describe('CinemaAdmin: dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/dashboard');
    await expect(page.locator('cl-kpi-card').first()).toBeVisible({ timeout: 20_000 });
  });

  test('four KPI cards; the theaters card matches the API', async ({ page, request }) => {
    await expect(page.locator('cl-kpi-card')).toHaveCount(4);
    const total = (await (await adminApi(request, 'POST', 'GetTheaters', { data: { pageIndex: 1, pageSize: 1, filters: {} } })).json()).totalCount;
    await expect(page.locator('cl-kpi-card').nth(1)).toContainText(String(total));
  });

  test('the revenue period select changes the period and the page keeps rendering', async ({ page }) => {
    await page.locator('.period-select mat-select').click();
    await page.locator('.mat-mdc-select-panel mat-option').last().click();
    await expect(page.locator('.chart, .ad-empty, .no-data').first()).toBeVisible();
  });

  test('quick actions open the management screens', async ({ page }) => {
    for (const [href, re] of [['/movies', /\/movies$/], ['/theaters', /\/theaters$/], ['/showtimes', /\/showtimes$/], ['/users', /\/users$/]] as const) {
      await page.goto('/dashboard');
      await page.locator(`.quick-actions a[href="${href}"]`).click();
      await expect(page).toHaveURL(re);
    }
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: no page-level horizontal scroll`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/dashboard');
      await expect(page.locator('cl-kpi-card').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForLoadState('networkidle');
      expect(await hasHorizontalScroll(page)).toBe(false);
    });
  }
});
