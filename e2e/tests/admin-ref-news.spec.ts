import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge,
  saveDialog, toast,
} from './admin-helpers';

// Reference data: news articles (/news) shown on the customer site when published.
// Proves create (with thumbnail upload through the real UploadImage endpoint) -> draft/published pill -> edit ->
// delete, required title/content validation, the filter by title and by published flag, and the responsive list.
// Data: one `e2e-news-*` article; deleted at the end, afterAll purges leftovers. The uploaded 1px PNG stays on the
// server's upload folder (the API has no delete for uploads).

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-news';
const title = uniqueName(PREFIX);

test.describe('CinemaAdmin: reference data - news', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/news');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetNewsList', 'DeleteNews', 'title', PREFIX);
  });

  test('validation: title and content are required', async ({ page }) => {
    await clickAdd(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateNews'));
    });
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    expect(await dialog(page).locator('mat-error').count()).toBeGreaterThanOrEqual(2);
    expect(sent).toBe(false);
  });

  test('create a draft with a thumbnail, publish it, then delete it', async ({ page }) => {
    // ── Step 1 · Create as a draft, uploading the thumbnail ──
    await clickAdd(page);
    await fill(dialog(page), 'title', title);
    await fill(dialog(page), 'author', 'e2e robot');
    await fill(dialog(page), 'content', 'Body text written by the e2e suite.');
    const upload = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
    await dialog(page).locator('input[type="file"]').setInputFiles({ name: 'e2e.png', mimeType: 'image/png', buffer: PNG_1PX });
    expect((await upload).status(), 'UploadImage accepts a PNG').toBe(200);
    // the returned URL is written into the thumbnail field and previewed
    await expect(dialog(page).locator('[formcontrolname="thumbnailUrl"]')).not.toHaveValue('');
    await expect(dialog(page).locator('.img-preview img')).toBeVisible();
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    // ── Step 2 · Listed as a draft; the published filter hides it ──
    await filterBy(page, 'GetNewsList', 'title', title);
    const row = gridRow(page, title);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('e2e robot');
    await expect(row.locator('.ad-pill--neutral')).toBeVisible();
    await expect(row.locator('.ad-pill--success')).toHaveCount(0);

    // ── Step 3 · Publish through the edit dialog ──
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="content"]')).toHaveValue(/Body text/);
    await dialog(page).locator('mat-slide-toggle[formcontrolname="isPublished"] button').click();
    await saveDialog(page);
    await expect(gridRow(page, title).locator('.ad-pill--success')).toBeVisible();

    // ── Step 4 · Delete ──
    await iconButton(gridRow(page, title), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, title)).toHaveCount(0);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetNewsList', 'title', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/news', vp);
    });
  }
});
