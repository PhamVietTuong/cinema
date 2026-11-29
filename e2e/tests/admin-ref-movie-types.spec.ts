import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge, saveDialog, toast,
} from './admin-helpers';

// Reference data: movie types / genres (/movie-types) - a single-field lookup movies are tagged with.
// Proves create -> filter -> rename -> delete through the UI, the required-name validation, the empty state and the
// responsive list pattern. Data: one `e2e-mt-*` row, deleted at the end; afterAll purges leftovers through the API.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-mt';
const name = uniqueName(PREFIX);
const renamed = `${name}-renamed`;

test.describe('CinemaAdmin: reference data - movie types', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/movie-types');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetMovieTypes', 'DeleteMovieType', 'name', PREFIX);
  });

  test('validation: an empty name is refused', async ({ page }) => {
    await clickAdd(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateMovieType'));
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

    await filterBy(page, 'GetMovieTypes', 'name', name);
    await expect(gridRow(page, name)).toHaveCount(1);

    await iconButton(gridRow(page, name), 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="name"]')).toHaveValue(name);
    await fill(dialog(page), 'name', renamed);
    await saveDialog(page);
    await filterBy(page, 'GetMovieTypes', 'name', renamed);
    await expect(gridRow(page, renamed)).toHaveCount(1);

    await iconButton(gridRow(page, renamed), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, renamed)).toHaveCount(0);
  });

  test('a filter with no match shows no rows', async ({ page }) => {
    await filterBy(page, 'GetMovieTypes', 'name', `zz-none-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/movie-types', vp);
    });
  }
});
