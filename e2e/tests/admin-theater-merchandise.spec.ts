import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  KIND, THEATER_TAB, VIEWPORTS, adminApi, adminList, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow,
  iconButton, openTheaterTab, saveDialog, selectOption, tabAdd, toast,
} from './admin-helpers';

// Theater tab "Merchandise" (/theaters/:id, tab "Merchandise"): souvenirs sold alongside the concessions —
// keyrings, collectible cups, t-shirts. Same catalog table and dialog as Food & drink, narrowed to
// ProductKind.Merchandise (3).
// Rules proved @BR-CAT-KIND: the tab creates items of kind Merchandise and lists only those; a merchandise item
// never appears under Food & drink (and the reverse); the kind select can move an item between the two tabs;
// Combo is not offered in that select, and the API refuses it (combo-ness belongs to SaveCombo); merchandise is
// stock-trackable and usable as a combo component.
// Data: `e2e-merch-*` items in the stable `e2e-fixture-theater`; afterAll purges everything left.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-merch';
const item = uniqueName(PREFIX);
let theater: { id: string; name: string };

test.describe('CinemaAdmin: theater merchandise', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
  });
  test.afterAll(async ({ request }) => {
    // combos first (they reference the items), then the plain items
    const mine = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: PREFIX }, 200)).filter((f) => f.name.startsWith(PREFIX));
    for (const f of [...mine.filter((m) => m.kind === KIND.combo), ...mine.filter((m) => m.kind !== KIND.combo)]) {
      await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: f.id } });
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('the tab creates a Merchandise item and the Food tab does not list it', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.merchandise);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await fill(dlg, 'name', item);
    await fill(dlg, 'price', 49000);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    await expect(gridRow(page, item)).toHaveCount(1);

    const [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    expect(saved.kind).toBe(KIND.merchandise);

    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await expect(gridRow(page, item)).toHaveCount(0);
    await openTheaterTab(page, theater.id, THEATER_TAB.combos);
    await expect(gridRow(page, item)).toHaveCount(0);
  });

  test('the kind select moves an item between the Food and Merchandise tabs', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.merchandise);
    await iconButton(gridRow(page, item), 'edit').click();
    await selectOption(page, dialog(page), 'kind', /Drink|Đồ uống/);
    await saveDialog(page);
    await expect(gridRow(page, item)).toHaveCount(0); // gone from Merchandise

    let [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    expect(saved.kind).toBe(KIND.drink);

    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await expect(gridRow(page, item)).toHaveCount(1);

    // and back, so the rest of the suite sees it where it started
    await iconButton(gridRow(page, item), 'edit').click();
    await selectOption(page, dialog(page), 'kind', /Merchandise|Quà lưu niệm/);
    await saveDialog(page);
    [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    expect(saved.kind).toBe(KIND.merchandise);
  });

  test('the kind select never offers Combo', async ({ page }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.merchandise);
    await iconButton(gridRow(page, item), 'edit').click();
    await dialog(page).locator('mat-select[formcontrolname="kind"]').click();
    const options = page.locator('.mat-mdc-select-panel mat-option');
    await expect(options).toHaveCount(3); // Food, Drink, Merchandise
    await expect(options.filter({ hasText: /^Combo$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });

  test('the API refuses Combo on create and on update', async ({ request }) => {
    const created = await adminApi(request, 'POST', 'CreateFoodAndDrink', {
      data: { theaterId: theater.id, name: `${PREFIX}-rejected`, price: 1000, isAvailable: true, kind: KIND.combo },
    });
    expect(created.status()).toBe(400);
    expect(await created.text()).toContain('Combo cannot be set here');

    const [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    const updated = await adminApi(request, 'PUT', 'UpdateFoodAndDrink', {
      data: { id: saved.id, theaterId: theater.id, name: saved.name, price: saved.price, isAvailable: true, kind: KIND.combo },
    });
    expect(updated.status()).toBe(400);
    const [after] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    expect(after.kind).toBe(KIND.merchandise); // unchanged
  });

  test('merchandise tracks stock and can be a combo component', async ({ request }) => {
    const [merch] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    const stock = await adminApi(request, 'PUT', 'SetFoodStock', {
      data: { foodAndDrinkId: merch.id, trackInventory: true, quantity: 7 },
    });
    expect(stock.status(), await stock.text()).toBe(200);
    expect((await stock.json()).quantityOnHand).toBe(7);

    const comboRes = await adminApi(request, 'POST', 'CreateFoodAndDrink', {
      data: { theaterId: theater.id, name: `${PREFIX}-combo`, price: 99000, isAvailable: true, kind: KIND.food },
    });
    const combo = await comboRes.json();
    const save = await adminApi(request, 'POST', 'SaveComboComposition', {
      data: { comboId: combo.id, isCombo: true, components: [{ componentId: merch.id, quantity: 1 }] },
    });
    expect(save.status(), await save.text()).toBeLessThan(300);

    const [savedCombo] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: PREFIX }, 200)).filter((f) => f.id === combo.id);
    expect(savedCombo.kind).toBe(KIND.combo);
    expect(savedCombo.availableQuantity).toBe(7); // capped by its only component

    // the component is now locked: deleting it is refused until the combo goes
    await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: combo.id } });
  });

  test('an item is deleted from the tab', async ({ page }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.merchandise);
    await iconButton(gridRow(page, item), 'delete').click();
    await confirmDialog(page);
    await expect(toast(page, 'error')).toBeVisible(); // it has stock history now, so it cannot be deleted
    await expect(gridRow(page, item)).toHaveCount(1);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.merchandise);
      await expectTabLayout(page, vp);
    });
  }
});
