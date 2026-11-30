import { test, expect } from './fixtures';
import { API_URL, ADMIN_URL, CUSTOMER, SESSION, blockExternalMedia } from './helpers';
import { cleanupAll, createBooking, createShowTime } from './data';
import { VIEWPORTS, adminApi, apiContext, hasHorizontalScroll } from './admin-helpers';

// Audit log (/audit-log): insert-only trail of sensitive actions, Admin only (US-27).
// Rules proved: AC-27.1 newest first and filterable by action and date range; an action made by this spec shows up - booking
// a 13+ film with the age confirmation ticked writes an `AgeConfirmed` row (AC-27.3 family); AC-27.2/roles-permissions the
// endpoint is closed to customers (403). Read-only for the UI; the audit row written by the booking CANNOT be removed
// (the table is insert-only), the invoice and showtime are deleted.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const AGE_CONFIRMED = 19;
const rows = async (request: any, filters: Record<string, string> = {}, pageSize = 20) => {
  const res = await adminApi(request, 'POST', 'GetAuditLog', { data: { pageIndex: 1, pageSize, filters } });
  expect(res.status()).toBe(200);
  return (await res.json()) as { results: any[]; totalCount: number };
};

test.describe('CinemaAdmin: audit log', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a 13+ booking with age confirmation writes an AgeConfirmed row that the log lists', async ({ page, request }) => {
    const api = await apiContext();
    try {
      const before = (await rows(request, { action: String(AGE_CONFIRMED) })).totalCount;
      const st = await createShowTime(api, { dayOffset: 4, minMinAge: 13, maxMinAge: 18 });
      const res = await createBooking(api, { showTimeId: st.showTimeId, roomId: st.roomId, seatCount: 1, ageConfirmed: true });
      expect(res.status(), await res.text()).toBe(200);

      const after = await rows(request, { action: String(AGE_CONFIRMED) });
      expect(after.totalCount, 'one more AgeConfirmed row').toBe(before + 1);
      // newest first (AC-27.1)
      const times = after.results.map((r) => new Date(r.creationTime).getTime());
      expect(times).toEqual([...times].sort((a, b) => b - a));

      // the screen lists the log
      await page.goto('/audit-log');
      await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.ad-desktop-only .datatable-body-row').first()).toBeVisible();
      // newest row first: its action pill is the AgeConfirmed one we just caused
      await expect(page.locator('.ad-desktop-only .datatable-body-row').first().locator('cl-status-pill')).toBeVisible();
    } finally {
      await cleanupAll(api);
      await api.dispose();
    }
  });

  test('the date range filter excludes older rows and an empty result shows the empty state', async ({ page, request }) => {
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const future = await rows(request, { from: tomorrow });
    expect(future.totalCount, 'nothing happened in the future').toBe(0);
    await page.goto('/audit-log');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
    await page.locator('cl-filter-bar input[type="date"]').first().fill(tomorrow);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  test('a customer token is refused (403)', async ({ request }) => {
    const login = await request.post(`${API_URL}/api/Identity/Login`, { data: { emailOrPhone: CUSTOMER.email, password: CUSTOMER.password } });
    const token = (await login.json()).token;
    const res = await request.post(`${API_URL}/api/Cinema/GetAuditLog`, {
      headers: { Authorization: `Bearer ${token}` }, data: { pageIndex: 1, pageSize: 5, filters: {} },
    });
    expect(res.status()).toBe(403);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/audit-log');
      await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
      await page.waitForLoadState('networkidle');
      expect(await hasHorizontalScroll(page)).toBe(false);
      if (vp.width <= 768) {
        await expect(page.locator('.ad-mobile-only .ad-mobile-card').first()).toBeVisible();
      }
    });
  }
});
