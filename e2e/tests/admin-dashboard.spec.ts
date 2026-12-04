import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, hasHorizontalScroll } from './admin-helpers';

// Dashboard (/dashboard): four KPI cards (revenue and orders today with a vs-yesterday delta, pending orders, theaters),
// a revenue line chart with a period select, top movies and recent orders.
// Proves the cards show real numbers (the theaters card equals the API's active-theater count), the line chart renders
// one point per day for each period, and the layout stays inside the viewport at 360/768/1024 px. Read-only.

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
    await expect(page.locator('cl-kpi-card').nth(3)).toContainText(String(total));
  });

  test('revenue line chart draws one point per day and follows the period select', async ({ page }) => {
    await expect(page.locator('.line-chart .dot')).toHaveCount(7);
    await expect(page.locator('.line-chart path.line')).toHaveAttribute('d', /^M/);
    await page.locator('.period-select mat-select').click();
    await page.locator('.mat-mdc-select-panel mat-option').last().click();
    await expect(page.locator('.line-chart .dot')).toHaveCount(30);
  });

  test('only the revenue and orders cards carry a vs-yesterday delta, and it is never NaN/Infinity', async ({ page }) => {
    // Unhappy path: yesterday = 0 means no baseline, so the delta line is omitted rather than rendered as NaN%/Infinity%.
    const cards = page.locator('cl-kpi-card');
    await expect(cards.nth(2).locator('.kpi-delta')).toHaveCount(0);
    await expect(cards.nth(3).locator('.kpi-delta')).toHaveCount(0);
    for (let i = 0; i < 4; i++) {
      await expect(cards.nth(i)).not.toContainText(/NaN|Infinity/);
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
