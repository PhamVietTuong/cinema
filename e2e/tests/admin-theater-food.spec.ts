import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, adminApi, adminList, cancelDialog, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow,
  iconButton, openTheaterTab, saveDialog, tabAdd, toast, THEATER_TAB, KIND,
} from './admin-helpers';

// Theater tab "Food & drink" (/theaters/:id, tab "Food & drink"): the concession catalog of one theater.
// Rules proved: required name / non-negative price, image upload, on-sale toggle shown as a pill, edit, delete, and
// FoodAndDriveManager's "used in combo(s)" rule: an item that is a component of a combo cannot be deleted (error toast,
// the row stays). Scoped per theater (the item is created with the tab's theaterId).
// Data: `e2e-food-*` items in the stable `e2e-fixture-theater`; the combo used for the rule is created through the API and
// removed first, afterAll purges everything left. The uploaded 1px image stays on the server disk.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-food';
const item = uniqueName(PREFIX);
let theater: { id: string; name: string };

test.describe('CinemaAdmin: theater food and drink', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
  });
  test.afterAll(async ({ request }) => {
    // combos first (they reference the items), then the plain items
    const mine = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id })).filter((f) => f.name.startsWith(PREFIX));
    for (const f of [...mine.filter((m) => m.kind === KIND.combo), ...mine.filter((m) => m.kind !== KIND.combo)]) {
      await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: f.id } });
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('validation: name is required and the price cannot be negative', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await tabAdd(page, body);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateFoodAndDrink'));
    });
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();
    await fill(dlg, 'name', item);
    await fill(dlg, 'price', -1);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent).toBe(false);
    await cancelDialog(page);
  });

  test('create with an image, edit the price, toggle availability', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await fill(dlg, 'name', item);
    await fill(dlg, 'price', 45000);
    const up = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
    await dlg.locator('input[type="file"]').setInputFiles({ name: 'food.png', mimeType: 'image/png', buffer: PNG_1PX });
    expect((await up).status()).toBe(200);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    const row = gridRow(page, item);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('45');
    await expect(row.locator('.ad-pill--success').first()).toBeVisible(); // on sale
    await expect(row.locator('img')).toBeVisible();

    await iconButton(row, 'edit').click();
    await fill(dialog(page), 'price', 52000);
    await dialog(page).locator('mat-slide-toggle[formcontrolname="isAvailable"] button').click();
    await saveDialog(page);
    await expect(gridRow(page, item).locator('.ad-pill--neutral').first()).toBeVisible(); // off sale now
    const [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id })).filter((f) => f.name === item);
    expect(saved.price).toBe(52000);
    expect(saved.isAvailable).toBe(false);
  });

  test('an item used in a combo cannot be deleted; deleting the combo first frees it', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    const [food] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id })).filter((f) => f.name === item);
    const comboRes = await adminApi(request, 'POST', 'CreateFoodAndDrink', { data: { theaterId: theater.id, name: `${item}-combo`, price: 90000, isAvailable: true, kind: KIND.food } });
    expect(comboRes.status()).toBe(200);
    const combo = await comboRes.json();
    const save = await adminApi(request, 'POST', 'SaveComboComposition', { data: { comboId: combo.id, isCombo: true, components: [{ componentId: food.id, quantity: 2 }] } });
    expect(save.status(), await save.text()).toBeLessThan(300);

    await page.reload();
    await page.locator('[role="tab"]').nth(THEATER_TAB.food).click();
    await iconButton(gridRow(page, item).first(), 'delete').click();
    await confirmDialog(page);
    await expect(toast(page, 'error')).toBeVisible(); // "Used in combo(s): ..."
    await expect(gridRow(page, new RegExp(`${item}(?!-combo)`))).toHaveCount(1); // still there

    await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: combo.id } });
    await page.reload();
    await page.locator('[role="tab"]').nth(THEATER_TAB.food).click();
    await iconButton(gridRow(page, new RegExp(`${item}(?!-combo)`)).first(), 'delete').click();
    await confirmDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(gridRow(page, item)).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.food);
      await expectTabLayout(page, vp);
    });
  }
});
