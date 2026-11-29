import { test, expect } from './fixtures';
import { API_URL, ADMIN_URL, CUSTOMER, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, expectListLayout } from './admin-helpers';

// Comment moderation (/comments): approve / hide / delete customer comments, Admin only (US-23).
// A comment can only be written by a customer who WATCHED the movie (a paid ticket for a showtime already in the past),
// and the API cannot create past showtimes, so this spec cannot create a comment to moderate. It therefore proves what
// is reachable without one: the screen and its status filter render (empty or not), moderating or deleting an unknown id
// is answered 404 (AC-23.2), and customers are refused. The approve/hide/delete clicks stay a Gap (see coverage/admin.md).
// Data: none created.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

test.describe('CinemaAdmin: comment moderation', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('the list and its approved/hidden filter load', async ({ page }) => {
    await page.goto('/comments');
    await expect(page.locator('.ad-filter-card mat-select')).toBeVisible({ timeout: 45_000 }); // first lazy-chunk load can be slow
    await page.locator('.ad-filter-card mat-select').click();
    const reload = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetCommentsForModeration'));
    await page.locator('.mat-mdc-select-panel mat-option').nth(1).click();
    expect((await reload).status()).toBe(200);
  });

  test('moderating or deleting an unknown comment is refused with 404 (AC-23.2)', async ({ request }) => {
    const ghost = '00000000-0000-0000-0000-00000000dead';
    const moderate = await adminApi(request, 'POST', 'ModerateComment', { data: { commentId: ghost, approved: true } });
    expect(moderate.status(), 'the manager returns false, the API maps it to 404').toBe(404);
    const del = await adminApi(request, 'POST', 'DeleteComment', { data: { commentId: ghost } });
    expect(del.status()).toBe(404);
  });

  test('a customer cannot moderate (403)', async ({ request }) => {
    const login = await request.post(`${API_URL}/api/Identity/Login`, { data: { emailOrPhone: CUSTOMER.email, password: CUSTOMER.password } });
    const token = (await login.json()).token;
    const res = await request.post(`${API_URL}/api/Cinema/GetCommentsForModeration`, {
      headers: { Authorization: `Bearer ${token}` }, data: { pageIndex: 1, pageSize: 5, filters: {} },
    });
    expect(res.status()).toBe(403);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/comments', vp);
    });
  }
});
