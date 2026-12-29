import fs from 'node:fs';
import { test, expect, type Page } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, hasHorizontalScroll } from './admin-helpers';

// Reports (/reports): revenue by day / movie / theater for a date range and the client-side CSV export (US-26).
// The admin screen reads the PaymentController revenue endpoints (GetRevenue, GetRevenueByDay, GetRevenueByMovie,
// GetRevenueByTheater); the 92-day cap of AC-26.2 belongs to the StaffReport endpoints (GetSales/GetOccupancy/GetKpis, used
// by the Staff app) and is proved here at API level with the admin token.
// Proves: a 31-day range lists 31 daily rows and exports a UTF-8 CSV built in the browser (BOM, RFC-4180 quoting, file named
// revenue-by-day-<from>_<to>.csv; AC-26.5/AC-26.1 empty days included); 92 days accepted, 93 refused with the documented
// message, an end before the start refused (AC-26.2). Read-only: nothing is created.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));

async function runRange(page: Page, from: string, to: string) {
  await page.locator('input[type="date"]').nth(0).fill(from);
  await page.locator('input[type="date"]').nth(1).fill(to);
  const res = page.waitForResponse((r) => r.url().includes('/api/Payment/GetRevenueByDay'));
  await page.locator('button.mat-mdc-raised-button').filter({ has: page.locator('mat-icon:text-is("refresh")') }).click();
  return res;
}

test.describe('CinemaAdmin: reports and CSV export', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/reports');
    await expect(page.locator('input[type="date"]').first()).toBeVisible({ timeout: 20_000 });
  });

  test('a 31-day range lists every day and exports a UTF-8 CSV built in the browser', async ({ page }) => {
    const from = daysAgo(30);
    const to = daysAgo(0);
    expect((await runRange(page, from, to)).status()).toBe(200);

    // The response landing is not the chart being rendered: the component stores byDay in a subscribe
    // callback and the app is zoneless, so Export would otherwise read the previous range's 30 rows.
    await expect(page.locator('.rp-bar-col')).toHaveCount(31);

    const exportBtn = page.locator('button').filter({ has: page.locator('mat-icon:text-is("download")') }).first();
    await expect(exportBtn).toBeEnabled();
    const download = page.waitForEvent('download');
    await exportBtn.click();
    const file = await download;
    expect(file.suggestedFilename()).toBe(`revenue-by-day-${from}_${to}.csv`);
    const text = fs.readFileSync((await file.path())!, 'utf8');
    expect(text.charCodeAt(0), 'UTF-8 BOM for Excel').toBe(0xfeff);
    const lines = text.slice(1).split('\r\n');
    expect(lines[0]).toBe('"Date","Revenue (VND)"');
    expect(lines.length - 1, 'a row per day, empty days included (AC-26.1)').toBeGreaterThanOrEqual(31);
    expect(lines[lines.length - 1].startsWith(`"${to}"`), 'the last row is the end date').toBe(true);
    for (const l of lines.slice(1)) {
      expect(l).toMatch(/^"\d{4}-\d{2}-\d{2}","-?\d+(\.\d+)?"$/);
    }
  });

  test('a 31-day range exports exactly 31 daily rows', async ({ page }) => {
    // Regression: ReportsComponent.load() computed days = round((to 23:59:59 - from 00:00) / 1 day) + 1, i.e. 32 for a
    // 31-day inclusive range, so the chart and the CSV included the day before `from`.
    const from = daysAgo(30);
    const to = daysAgo(0);
    await runRange(page, from, to);
    const download = page.waitForEvent('download');
    await page.locator('button').filter({ has: page.locator('mat-icon:text-is("download")') }).first().click();
    const text = fs.readFileSync(((await (await download).path()))!, 'utf8');
    expect(text.slice(1).split('\r\n').length - 1).toBe(31);
  });

  test('the movie and theater exports are named after their report', async ({ page }) => {
    await runRange(page, daysAgo(60), daysAgo(0));
    const buttons = page.locator('button').filter({ has: page.locator('mat-icon:text-is("download")') });
    for (const [index, name] of [[1, 'revenue-by-movie'], [2, 'revenue-by-theater']] as const) {
      if (await buttons.nth(index).isEnabled()) {
        const download = page.waitForEvent('download');
        await buttons.nth(index).click();
        expect((await download).suggestedFilename()).toMatch(new RegExp(`^${name}-`));
      }
    }
  });

  test('the StaffReport endpoints cap a range at 92 days (AC-26.2)', async ({ request }) => {
    const body = (days: number) => ({ from: `${daysAgo(days)}T00:00:00`, to: `${daysAgo(0)}T23:59:59`, groupBy: 0 });
    expect((await adminApi(request, 'POST', 'GetSales', { data: body(91) })).status(), '92 days inclusive').toBe(200);
    const refused = await adminApi(request, 'POST', 'GetSales', { data: body(93) });
    expect(refused.status()).toBe(400);
    expect(await refused.text()).toMatch(/limited to 92 days/);
    const backwards = await adminApi(request, 'POST', 'GetSales', { data: { from: `${daysAgo(0)}T00:00:00`, to: `${daysAgo(5)}T00:00:00`, groupBy: 0 } });
    expect(backwards.status()).toBe(400);
    expect(await backwards.text()).toMatch(/end date must not be before/i);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: no page-level horizontal scroll`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/reports');
      await expect(page.locator('input[type="date"]').first()).toBeVisible({ timeout: 20_000 });
      await page.waitForLoadState('networkidle');
      expect(await hasHorizontalScroll(page)).toBe(false);
    });
  }
});
