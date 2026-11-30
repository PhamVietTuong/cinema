import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, clickAdd, confirmDialog, dialog, fill, filterBy, gridRow, hasHorizontalScroll, iconButton, mobileCard,
  purge, saveDialog, toast,
} from './admin-helpers';

// Reference data: age restrictions (/age-restrictions). Movies pick one of these ratings (movie.dialog requires it), so
// the catalog has to be maintainable by the admin without code changes (US-20).
// Proves: create -> list/filter -> edit -> delete through the real UI, required-field validation keeps the dialog open
// and sends nothing, an empty filter result shows the empty state, and the list swaps grid <-> cards when narrow.
// Data: creates one `e2e-ar-*` rating and deletes it; afterAll purges leftovers through the API.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-ar';
const code = uniqueName(PREFIX);
const description = `${code} description`;

test.describe('CinemaAdmin: reference data - age restrictions', () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/age-restrictions');
    await expect(page.locator('.ad-page-header h1')).toBeVisible();
  });

  test.afterAll(async ({ request }) => {
    await purge(request, 'GetAgeRestrictions', 'DeleteAgeRestriction', 'code', PREFIX);
  });

  test('validation: an empty form is refused and nothing is saved', async ({ page }) => {
    await clickAdd(page);
    // ── Step 1 · Submit empty ──
    // code and description are required: the dialog must stay open and show the required error.
    let created = false;
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/CreateAgeRestriction')) {
        created = true;
      }
    });
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('mat-error').first()).toBeVisible();
    expect(created, 'no create request may be sent for an invalid form').toBe(false);

    // ── Step 2 · Negative age ── min(0) validator
    await fill(dialog(page), 'code', 'x');
    await fill(dialog(page), 'description', 'x');
    await fill(dialog(page), 'minAge', -1);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page)).toBeVisible();
    expect(created).toBe(false);

    // Cancel closes without saving.
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
  });

  test('create, find, edit and delete a rating', async ({ page }) => {
    // ── Step 1 · Create ──
    await clickAdd(page);
    await fill(dialog(page), 'code', code);
    await fill(dialog(page), 'description', description);
    await fill(dialog(page), 'minAge', 16);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    // ── Step 2 · It is findable by the code filter and shows the "16+" age ──
    await filterBy(page, 'GetAgeRestrictions', 'code', code);
    const row = gridRow(page, code);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('16+');
    await expect(row).toContainText(description);

    // ── Step 3 · Edit the minimum age ──
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="code"]')).toHaveValue(code); // the dialog is pre-filled
    await fill(dialog(page), 'minAge', 18);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(gridRow(page, code)).toContainText('18+');

    // ── Step 4 · Delete asks for confirmation; cancelling keeps the row ──
    await iconButton(gridRow(page, code), 'delete').click();
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
    await expect(gridRow(page, code)).toHaveCount(1);

    await iconButton(gridRow(page, code), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, code)).toHaveCount(0);
  });

  test('a filter with no match shows the empty state', async ({ page }) => {
    await filterBy(page, 'GetAgeRestrictions', 'code', `zz-no-such-${Date.now()}`);
    await expect(page.locator('.ad-desktop-only .datatable-body-row')).toHaveCount(0);
    await expect(page.locator('.ad-desktop-only .empty-row, .ad-desktop-only .datatable-empty')).toBeVisible();
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: no horizontal scroll and the right list pattern`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/age-restrictions');
      await expect(page.locator('.ad-page-header h1')).toBeVisible();
      expect(await hasHorizontalScroll(page), 'page-level horizontal scroll').toBe(false);
      // <= 768px the grid is hidden and the card list is shown (ad-desktop-only / ad-mobile-only pattern).
      if (vp.width <= 768) {
        await expect(page.locator('.ad-desktop-only')).toBeHidden();
        await expect(page.locator('.ad-mobile-only')).toBeVisible();
        await expect(mobileCard(page, /\+/).first()).toBeVisible();
      } else {
        await expect(page.locator('.ad-desktop-only')).toBeVisible();
        await expect(page.locator('.ad-mobile-only')).toBeHidden();
      }
    });
  }
});
