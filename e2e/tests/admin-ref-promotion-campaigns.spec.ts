import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge, saveDialog, toast,
} from './admin-helpers';

// Reference data: promotion campaigns (/promotion-campaigns) - a single-field lookup promotion programs are grouped under (CinemaUser filter tabs).
// Proves create -> filter -> rename -> delete through the UI, the required-name validation, the empty state and the
// responsive list pattern. Data: one `e2e-camp-*` row, deleted at the end; afterAll purges leftovers through the API.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-camp';
const name = uniqueName(PREFIX);
const renamed = `${name}-renamed`;

test.describe('CinemaAdmin: reference data - promotion campaigns', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/promotion-campaigns');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 }); // first hit compiles the lazy chunk on the dev server
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetPromotionCampaigns', 'DeletePromotionCampaign', 'name', PREFIX);
  });

  test('validation: an empty name is refused', async ({ page }) => {
    await clickAdd(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreatePromotionCampaign'));
    });
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('mat-error').first()).toBeVisible();
    expect(sent).toBe(false);
  });

  test('create, find, rename and delete', async ({ page }) => {
    await clickAdd(page);
    await fill(dialog(page), 'name', name);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await expect(gridRow(page, name)).toHaveCount(1); // few campaigns exist: the first page is enough (the name filter itself is proved below)

    await iconButton(gridRow(page, name), 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="name"]')).toHaveValue(name);
    await fill(dialog(page), 'name', renamed);
    await saveDialog(page);
    await expect(gridRow(page, renamed)).toHaveCount(1);

    await iconButton(gridRow(page, renamed), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, renamed)).toHaveCount(0);
  });

  test('a duplicate campaign name is refused with an error toast', async ({ page }) => {
    // PromotionCampaignManager: a campaign name is unique (case-sensitive match on the trimmed name).
    const dup = uniqueName(PREFIX);
    await clickAdd(page);
    await fill(dialog(page), 'name', dup);
    await saveDialog(page);
    await clickAdd(page);
    await fill(dialog(page), 'name', dup);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dialog(page)).toBeVisible(); // stays open so the admin can fix the name
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
    await expect(gridRow(page, dup)).toHaveCount(1); // only the first one exists
  });

  test('the name filter narrows the list', async ({ page }) => {
    // Regression: the screen sends filters.name but PromotionCampaignManager only read "keyword", so the filter box did
    // nothing and every campaign was listed. The API side is proved by api-promotion-campaign-filter.
    await filterBy(page, 'GetPromotionCampaigns', 'name', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/promotion-campaigns', vp);
    });
  }
});
