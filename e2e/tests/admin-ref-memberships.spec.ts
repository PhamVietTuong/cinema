import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge, saveDialog, toast,
} from './admin-helpers';

// Reference data: membership tiers (/memberships) - a name plus the loyalty-point range that earns the tier.
// Proves create -> list shows "min – max" -> edit -> delete, required/negative validation, empty state, responsive list.
// Data: one `e2e-tier-*` tier in an unreachable points range (900000+); deleted at the end, afterAll purges leftovers.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-tier';
const name = uniqueName(PREFIX);

test.describe('CinemaAdmin: reference data - memberships', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/memberships');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetMemberShips', 'DeleteMemberShip', 'name', PREFIX);
  });

  test('validation: the name is required and points cannot be negative', async ({ page }) => {
    await clickAdd(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateMemberShip'));
    });
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page).locator('mat-error').first()).toBeVisible();
    await fill(dialog(page), 'name', 'x');
    await fill(dialog(page), 'minPoints', -5);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible(); // min(0) keeps the dialog open
    expect(sent).toBe(false);
  });

  test('create, find, edit and delete a tier', async ({ page }) => {
    await clickAdd(page);
    await fill(dialog(page), 'name', name);
    await fill(dialog(page), 'minPoints', 900000);
    await fill(dialog(page), 'maxPoints', 900999);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await filterBy(page, 'GetMemberShips', 'name', name);
    const row = gridRow(page, name);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('900000 – 900999');

    await iconButton(row, 'edit').click();
    await fill(dialog(page), 'maxPoints', 901999);
    await saveDialog(page);
    await expect(gridRow(page, name)).toContainText('900000 – 901999');

    await iconButton(gridRow(page, name), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, name)).toHaveCount(0);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetMemberShips', 'name', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/memberships', vp);
    });
  }
});
