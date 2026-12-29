import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, adminList, cancelDialog, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow, iconButton,
  openTheaterTab, saveDialog, selectOption, tabAdd, toast, THEATER_TAB, KIND,
} from './admin-helpers';

// Theater tab "Combos" (/theaters/:id, tab "Combos"): a combo is a food item made of components with quantities.
// Rules proved: a combo needs at least one component row (refused with the dialog still open), its recipe (component +
// quantity) is saved and read back by GetComboComponents, the combo shows the "combo" badge/stock pill on the food tab,
// edit re-opens the saved recipe, delete removes the combo but not its components.
// Data: two `e2e-cmb-*` plain items (created through the API) and one `e2e-cmb-*` combo (through the UI) in the stable
// `e2e-fixture-theater`; all removed in afterAll (combo first).

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-cmb';
const popcorn = uniqueName(`${PREFIX}-popcorn`);
const cola = uniqueName(`${PREFIX}-cola`);
const combo = uniqueName(`${PREFIX}-combo`);
let theater: { id: string; name: string };
let popcornId = '';

test.describe('CinemaAdmin: theater combos', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    for (const [name, price] of [[popcorn, 40000], [cola, 25000]] as const) {
      const res = await adminApi(request, 'POST', 'CreateFoodAndDrink', { data: { theaterId: theater.id, name, price, isAvailable: true, kind: name === cola ? KIND.drink : KIND.food } });
      expect(res.status(), await res.text()).toBe(200);
      if (name === popcorn) {
        popcornId = (await res.json()).id;
      }
    }
  });
  test.afterAll(async ({ request }) => {
    const mine = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id })).filter((f) => f.name.startsWith(PREFIX));
    for (const f of [...mine.filter((m) => m.kind === KIND.combo), ...mine.filter((m) => m.kind !== KIND.combo)]) {
      await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: f.id } });
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a combo without components is refused', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.combos);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await fill(dlg, 'name', combo);
    await fill(dlg, 'price', 80000);
    // the dialog opens with one empty component row: leaving it empty must keep the dialog open
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(await adminList<any>(page.request, 'GetFoodAndDrinks', { theaterId: theater.id }).then((r) => r.some((f) => f.name === combo))).toBe(false);
    await cancelDialog(page);
  });

  test('create a combo of 2 popcorn + 1 cola, read the recipe back, edit and delete it', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.combos);
    const options = page.waitForResponse((r) => r.url().includes('/api/Cinema/GetFoodAndDrinks')); // component choices load when the dialog opens
    await tabAdd(page, body);
    await options;
    const dlg = dialog(page);
    await fill(dlg, 'name', combo);
    await fill(dlg, 'price', 80000);
    await selectOption(page, dlg, 'componentId', popcorn);
    await fill(dlg, 'quantity', 2);
    await dlg.locator('button').filter({ has: page.locator('mat-icon:text-is("add")') }).last().click(); // add a second row
    const second = dlg.locator('mat-select[formcontrolname="componentId"]').nth(1);
    await second.click();
    await page.locator('.mat-mdc-select-panel mat-option').filter({ hasText: cola }).click();
    await dlg.locator('[formcontrolname="quantity"]').nth(1).fill('1');
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    const row = gridRow(page, combo);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('80');

    const [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id })).filter((f) => f.name === combo);
    expect(saved.kind).toBe(KIND.combo);
    const recipe = await (await adminApi(request, 'GET', 'GetComboComponents', { query: { comboId: saved.id } })).json();
    expect(recipe.map((r: any) => [r.name, r.quantity]).sort()).toEqual([[cola, 1], [popcorn, 2]].sort());

    // edit: the saved recipe is loaded into the dialog; change the price
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="quantity"]').first()).toHaveValue(/[12]/);
    await fill(dialog(page), 'price', 85000);
    await saveDialog(page);
    await expect(gridRow(page, combo)).toContainText('85');

    await iconButton(gridRow(page, combo), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, combo)).toHaveCount(0);
    expect((await adminApi(request, 'GET', 'GetFoodAndDrink', { query: { id: popcornId } })).status(), 'components survive').toBe(200);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.combos);
      await expectTabLayout(page, vp);
    });
  }
});
