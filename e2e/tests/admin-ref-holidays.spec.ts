import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge, saveDialog, toast,
} from './admin-helpers';

// Reference data: holidays (/holidays). A holiday carries a price multiplier that wins outright over the weekday
// matrix when a showtime falls on that date (AC-20.7), so admins must be able to maintain the calendar.
// Proves create -> filter -> edit multiplier -> delete via the UI, required-field validation, empty state, responsive list.
// Data: one `e2e-holiday-*` dated in 2031 (never touches real pricing); deleted at the end, afterAll purges leftovers.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-holiday';
const name = uniqueName(PREFIX);

test.describe('CinemaAdmin: reference data - holidays', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/holidays');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetHolidays', 'DeleteHoliday', 'name', PREFIX);
  });

  test('validation: name and date are required', async ({ page }) => {
    await clickAdd(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateHoliday'));
    });
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('mat-error').first()).toBeVisible();
    expect(sent).toBe(false);
  });

  test('create, find, edit the multiplier and delete a holiday', async ({ page }) => {
    // ── Step 1 · Create with a x2.5 multiplier ──
    await clickAdd(page);
    await fill(dialog(page), 'name', name);
    await fill(dialog(page), 'date', '2031-12-24');
    await fill(dialog(page), 'priceMultiplier', 2.5);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    // ── Step 2 · Listed with the dd/MM/yyyy date and the ×multiplier ──
    await filterBy(page, 'GetHolidays', 'name', name);
    const row = gridRow(page, name);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('24/12/2031');
    await expect(row).toContainText('×2.5');

    // ── Step 3 · Edit ──
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="date"]')).toHaveValue('2031-12-24');
    await fill(dialog(page), 'priceMultiplier', 1.8);
    await saveDialog(page);
    await expect(gridRow(page, name)).toContainText('×1.8');

    // ── Step 4 · Delete ──
    await iconButton(gridRow(page, name), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, name)).toHaveCount(0);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetHolidays', 'name', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/holidays', vp);
    });
  }
});
