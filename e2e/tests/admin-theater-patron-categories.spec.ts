import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, adminList, cancelDialog, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow, iconButton,
  openTheaterTab, saveDialog, selectOption, tabAdd, toast, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Patron categories" (/theaters/:id, tab "Patron categories"): ticket categories (Adult, Student, ...) priced per seat type.
// Rules proved (AC-20.6): required name and a non-negative price; the same name on the same seat type is refused (error toast,
// dialog stays open) while the same name on another seat type is allowed; edit; the "requires ID check" flag; delete.
// Data: `e2e-pc-*` categories in the stable `e2e-fixture-theater`, deleted in the test / afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-pc';
const name = uniqueName(PREFIX);
let theater: { id: string; name: string };

test.describe('CinemaAdmin: theater patron categories', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
  });
  test.afterAll(async ({ request }) => {
    for (const c of await adminList<any>(request, 'GetPatronCategories', { theaterId: theater.id })) {
      if (c.name.startsWith(PREFIX)) {
        await adminApi(request, 'DELETE', 'DeletePatronCategory', { query: { id: c.id } });
      }
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('validation: name and price are required, price cannot be negative', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.patronCategories);
    await tabAdd(page, body);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreatePatronCategory'));
    });
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();
    await fill(dlg, 'name', name);
    await fill(dlg, 'price', -5);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent).toBe(false);
    await cancelDialog(page);
  });

  test('create, duplicate on the same seat type is refused, edit, delete (AC-20.6)', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.patronCategories);

    // ── Step 1 · create on the first seat type ──
    await tabAdd(page, body);
    await fill(dialog(page), 'name', name);
    await selectOption(page, dialog(page), 'seatTypeId', 0);
    await fill(dialog(page), 'price', 70000);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    const row = gridRow(page, name);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('70');

    // ── Step 2 · the same name on the same seat type is refused ──
    await tabAdd(page, body);
    await fill(dialog(page), 'name', name);
    await selectOption(page, dialog(page), 'seatTypeId', 0);
    await fill(dialog(page), 'price', 60000);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dialog(page)).toBeVisible();

    // ── Step 3 · the same name on ANOTHER seat type is fine ──
    await selectOption(page, dialog(page), 'seatTypeId', 1);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(page.locator('mat-dialog-container')).toHaveCount(0);
    await expect(gridRow(page, name)).toHaveCount(2);
    const mine = (await adminList<any>(request, 'GetPatronCategories', { theaterId: theater.id })).filter((c) => c.name === name);
    expect(new Set(mine.map((c) => c.seatTypeId)).size).toBe(2);

    // ── Step 4 · edit the price of the first, switch ID check on ──
    await iconButton(gridRow(page, name).first(), 'edit').click();
    await fill(dialog(page), 'price', 75000);
    await dialog(page).locator('mat-slide-toggle[formcontrolname="requiresIdCheck"] button').click();
    await saveDialog(page);
    const after = (await adminList<any>(request, 'GetPatronCategories', { theaterId: theater.id })).filter((c) => c.name === name);
    expect(after.some((c) => c.price === 75000 && c.requiresIdCheck)).toBe(true);

    // ── Step 5 · delete both ──
    // Wait for the grid to drop a row after each delete: clicking the first row again before it re-rendered would
    // target a row that is already gone and leave the second category behind.
    for (let remaining = 2; remaining > 0; remaining--) {
      await expect(gridRow(page, name)).toHaveCount(remaining);
      await iconButton(gridRow(page, name).first(), 'delete').click();
      await confirmDialog(page);
      await expect(gridRow(page, name)).toHaveCount(remaining - 1);
    }
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.patronCategories);
      await expectTabLayout(page, vp);
    });
  }
});
