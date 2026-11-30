import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, cancelDialog, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge,
  saveDialog, selectOption, toast,
} from './admin-helpers';

// Notification templates (/templates): booking-confirmation e-mail / SMS content with {{Token}} placeholders (AC-28.4).
// Proves: an e-mail template needs a subject (SMS does not), create -> list -> live preview opens (e-mail only) -> edit
// (the code is immutable) -> delete, keyword filter, responsive list.
// Data: `e2e-tpl-*` templates, deleted in the test; afterAll purges leftovers.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-tpl';
const code = uniqueName(PREFIX);
const title = `${code} name`;

test.describe('CinemaAdmin: notification templates', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/templates');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetTemplates', 'DeleteTemplate', 'code', PREFIX, 'keyword');
  });

  test('validation: code, name and body are required; an e-mail template needs a subject', async ({ page }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    await dlg.locator('button[type="submit"]').click();
    for (const c of ['code', 'name', 'body']) {
      await expect(dlg.locator(`[formcontrolname="${c}"]`)).toHaveClass(/ng-invalid/);
    }
    await fill(dlg, 'code', uniqueName(PREFIX));
    await fill(dlg, 'name', 'n');
    await fill(dlg, 'body', 'Hello {{CustomerName}}');
    await dlg.locator('button[type="submit"]').click(); // e-mail by default: subject still empty
    await expect(dlg).toBeVisible();
    await expect(dlg.locator('[formcontrolname="subject"]')).toHaveClass(/ng-invalid/);
    await cancelDialog(page);
  });

  test('create an e-mail template, preview it, edit it, delete it', async ({ page }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    await fill(dlg, 'code', code);
    await fill(dlg, 'name', title);
    await fill(dlg, 'subject', 'Your tickets {{BookingCode}}');
    await fill(dlg, 'body', '<p>Hello {{CustomerName}}, your booking {{BookingCode}} is confirmed.</p>');
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await filterBy(page, 'GetTemplates', 'keyword', code);
    const row = gridRow(page, title);
    await expect(row).toHaveCount(1);

    // live preview with sample data (e-mail only): the placeholders are replaced
    await iconButton(row, 'visibility').click().catch(async () => iconButton(row, 'preview').click());
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('iframe')).toBeVisible();
    await expect(dialog(page)).not.toContainText('{{CustomerName}}');
    await dialog(page).locator('button').filter({ has: page.locator('mat-icon:text-is("close")') }).first().click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);

    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="code"]')).toBeDisabled(); // the code is the lookup key: immutable
    await fill(dialog(page), 'name', `${title} v2`);
    await saveDialog(page);
    await expect(gridRow(page, `${title} v2`)).toHaveCount(1);

    await iconButton(gridRow(page, `${title} v2`), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, `${title} v2`)).toHaveCount(0);
  });

  test('an SMS template needs no subject and has no preview', async ({ page }) => {
    const sms = uniqueName(PREFIX);
    await clickAdd(page);
    const dlg = dialog(page);
    await fill(dlg, 'code', sms);
    await fill(dlg, 'name', `${sms} sms`);
    await selectOption(page, dlg, 'channel', 1);
    await fill(dlg, 'body', 'Booking {{BookingCode}} confirmed');
    await saveDialog(page);
    await filterBy(page, 'GetTemplates', 'keyword', sms);
    const row = gridRow(page, `${sms} sms`);
    await expect(row).toHaveCount(1);
    await expect(row.locator('button').filter({ has: page.locator('mat-icon:text-is("visibility")') })).toHaveCount(0);
    await iconButton(row, 'delete').click();
    await confirmDialog(page);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/templates', vp);
    });
  }
});
