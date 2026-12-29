import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { ADMIN_URL, API_URL, CUSTOMER, SESSION, STAFF, bearer, blockExternalMedia, uniqueName } from './helpers';
import {
  adminApi, adminList, cancelDialog, dialog, ensureFixtureTheater, fill, gridRow, hasHorizontalScroll, iconButton, openTheaterTab,
  saveDialog, tabAdd, toast, THEATER_TAB, KIND,
} from './admin-helpers';

// Admin sets the stock of a food/drink item: dialog "Track stock" toggle + "Quantity on hand", backed by the admin-only
// GetFoodStock / SetFoodStock endpoints. Every quantity change is one signed `Adjust` row in the StockMovement ledger
// (OpeningBalance first, StockCountCorrection after), written in the same transaction as the new QuantityOnHand.
// Rules proved (BR-FOOD-01, food ordering and stock):
//   - only a tracked item has stock; the exact number is admin-only, the public list caps what it shows at 10;
//   - saving the dialog without touching the stock fields never rewrites the quantity;
//   - quantity 0 on a tracked item shows as out of stock; tracking off shows as untracked;
//   - a combo holds no stock, so it cannot be tracked; the endpoints refuse anonymous, customer and staff callers.
// Data: `e2e-stock-*` items (and one combo) in their own stable `e2e-fixture-theater-stock` (not the shared fixture theater). afterAll deletes them, but an item that ever
// had stock owns StockMovement rows (FK, no cascade) and the API has no way to delete ledger rows, so such an item is taken
// off sale instead of deleted: a handful of hidden `e2e-stock-*` rows stay behind, purged by hand on the dev DB.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-stock';
/** Its own stable theater: items that carry ledger rows cannot be deleted, and their leftovers must not page the shared fixture theater's food tab. */
const STOCK_THEATER = 'e2e-fixture-theater-stock';
const item = uniqueName(PREFIX);
let theater: { id: string; name: string };
let itemId = '';
/** Matches the main item only: the API tests add `${item}-api` and `${item}-combo` rows with the same prefix. */
const ITEM_ROW = new RegExp(`${item}(?!-)`);

/**
 * The food tab pages client-side with no search box, and `e2e-stock-*` items from earlier runs stay behind (see the header),
 * so the item can sit on any page: go to the first page, then walk forward until its row shows up.
 */
async function itemRow(page: Page): Promise<Locator> {
  const desktop = page.locator('.ad-desktop-only');
  await desktop.locator('.datatable-body-row').first().waitFor({ state: 'visible' });
  const first = desktop.locator('button.page-button[aria-label="go to first page"]:not([disabled])');
  if ((await first.count()) > 0) {
    await first.first().click();
    await desktop.locator('.datatable-body-row').first().waitFor({ state: 'visible' });
  }
  for (let i = 0; i < 30; i++) {
    if ((await gridRow(page, ITEM_ROW).count()) > 0) {
      break;
    }
    const next = desktop.locator('button.page-button[aria-label="go to next page"]:not([disabled])');
    if ((await next.count()) === 0) {
      break;
    }
    await next.first().click();
    await desktop.locator('.datatable-body-row').first().waitFor({ state: 'visible' });
  }
  return gridRow(page, ITEM_ROW);
}

async function stockOf(request: Parameters<typeof adminApi>[0], id: string): Promise<{ trackInventory: boolean; quantityOnHand: number }> {
  const res = await adminApi(request, 'GET', 'GetFoodStock', { query: { id } });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

/** The public list shows a capped number and a sold-out flag, never the exact quantity. */
async function publicView(request: Parameters<typeof adminApi>[0], id: string): Promise<{ availableQuantity: number | null; isOutOfStock: boolean }> {
  const res = await request.post(`${API_URL}/api/Cinema/GetFoodAndDrinks`, { data: { pageIndex: 1, pageSize: 50, filters: { theaterId: theater.id, keyword: item } } });
  expect(res.status()).toBe(200);
  const found = (await res.json()).results.find((f: { id: string }) => f.id === id);
  expect(found, 'item is in the public list').toBeTruthy();
  return found;
}

test.describe('CinemaAdmin: food and drink stock', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request, STOCK_THEATER);
  });
  test.afterAll(async ({ request }) => {
    // Items that ever had stock keep ledger rows (no cascade), so DeleteFoodAndDrink may refuse them: take them off sale instead
    // so they never show on the storefront, and keep the leftovers to the minimum (documented above).
    const mine = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: PREFIX }, 200)).filter((f) => f.name.startsWith(PREFIX));
    for (const f of [...mine.filter((m) => m.kind === KIND.combo), ...mine.filter((m) => m.kind !== KIND.combo)]) {
      const del = await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: f.id } });
      if (del.status() >= 400) {
        await adminApi(request, 'PUT', 'UpdateFoodAndDrink', {
          data: { id: f.id, theaterId: theater.id, name: f.name, price: f.price, isAvailable: false, kind: f.kind === KIND.combo ? KIND.food : f.kind },
        });
      }
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  // ── Step 1 · Who may call the endpoints ──────────────────────────────────────────────────────
  test('the stock endpoints are admin-only and validate their input', async ({ request }) => {
    const created = await adminApi(request, 'POST', 'CreateFoodAndDrink', { data: { theaterId: theater.id, name: `${item}-api`, price: 1000, isAvailable: true, kind: KIND.food } });
    expect(created.status()).toBe(200);
    const probe = (await created.json()).id as string;

    const asAnonymous = await request.get(`${API_URL}/api/Cinema/GetFoodStock?id=${probe}`);
    expect(asAnonymous.status()).toBe(401);
    for (const who of [CUSTOMER, STAFF]) {
      const headers = await bearer(request, who);
      const read = await request.get(`${API_URL}/api/Cinema/GetFoodStock?id=${probe}`, { headers });
      expect(read.status(), `${who.email} reads stock`).toBe(403);
      const write = await request.put(`${API_URL}/api/Cinema/SetFoodStock`, { headers, data: { foodAndDrinkId: probe, trackInventory: true, quantity: 5 } });
      expect(write.status(), `${who.email} sets stock`).toBe(403);
    }

    // Unhappy input: a negative count and an unknown item are refused, and neither touches the item.
    const negative = await adminApi(request, 'PUT', 'SetFoodStock', { data: { foodAndDrinkId: probe, trackInventory: true, quantity: -1 } });
    expect(negative.status()).toBe(400);
    const unknown = await adminApi(request, 'PUT', 'SetFoodStock', { data: { foodAndDrinkId: '00000000-0000-0000-0000-00000000dead', trackInventory: true, quantity: 1 } });
    expect([400, 404]).toContain(unknown.status());
    expect(await stockOf(request, probe)).toEqual({ foodAndDrinkId: probe, trackInventory: false, quantityOnHand: 0 });
  });

  // ── Step 2 · A combo holds no stock ──────────────────────────────────────────────────────────
  test('a combo cannot be tracked, and a tracked item cannot become a combo', async ({ request }) => {
    const base = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).find((f) => f.name === `${item}-api`);
    const comboRes = await adminApi(request, 'POST', 'CreateFoodAndDrink', { data: { theaterId: theater.id, name: `${item}-combo`, price: 5000, isAvailable: true, kind: KIND.food } });
    const combo = await comboRes.json();
    const save = await adminApi(request, 'POST', 'SaveComboComposition', { data: { comboId: combo.id, isCombo: true, components: [{ componentId: base.id, quantity: 1 }] } });
    expect(save.status(), await save.text()).toBeLessThan(300);

    const trackCombo = await adminApi(request, 'PUT', 'SetFoodStock', { data: { foodAndDrinkId: combo.id, trackInventory: true, quantity: 3 } });
    expect(trackCombo.status()).toBe(400); // "A combo holds no stock"
    expect((await stockOf(request, combo.id)).trackInventory).toBe(false);

    // Drop the recipe so the component can be tracked, track it, then the combo rule from the other side.
    await adminApi(request, 'POST', 'SaveComboComposition', { data: { comboId: combo.id, isCombo: false, components: [] } });
    await adminApi(request, 'PUT', 'SetFoodStock', { data: { foodAndDrinkId: base.id, trackInventory: true, quantity: 4 } });
    const makeCombo = await adminApi(request, 'POST', 'SaveComboComposition', { data: { comboId: base.id, isCombo: true, components: [{ componentId: combo.id, quantity: 1 }] } });
    expect(makeCombo.status()).toBe(400); // "turn off inventory tracking on it first"

    // An item that has stock history is kept (the ledger is insert-only and keeps its FK): a clear 400, not a 500.
    await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: combo.id } });
    const del = await adminApi(request, 'DELETE', 'DeleteFoodAndDrink', { query: { id: base.id } });
    expect(del.status()).toBe(400);
    expect(await del.text()).toMatch(/stock history/i);
    expect((await stockOf(request, base.id)).quantityOnHand).toBe(4);
  });

  // ── Step 3 · Create a tracked item in the dialog ─────────────────────────────────────────────
  test('create an item with stock: quantity is required while tracked, the public list stays capped', { tag: ['@BR-FOOD-01'] }, async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await fill(dlg, 'name', item);
    await fill(dlg, 'price', 30000);

    // Untracked by default: no quantity field until the toggle is on.
    await expect(dlg.locator('[formcontrolname="stockQuantity"]')).toHaveCount(0);
    await dlg.locator('mat-slide-toggle[formcontrolname="trackStock"] button').click();
    await expect(dlg.locator('[formcontrolname="stockQuantity"]')).toBeVisible();

    // An empty count blocks the save and sends nothing (why: a blank would otherwise be read as 0 = sold out).
    let sent = false;
    page.on('request', (r) => {
      sent = sent || r.url().includes('/SetFoodStock') || r.url().includes('/CreateFoodAndDrink');
    });
    await dlg.locator('[formcontrolname="stockQuantity"]').fill('');
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();
    expect(sent).toBe(false);

    await fill(dlg, 'stockQuantity', 12);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    const row = await itemRow(page);
    await expect(row.locator('.ad-pill--success').first()).toBeVisible(); // in stock
    await expect(row).toContainText('10+'); // the list never shows more than 10

    const [saved] = (await adminList<any>(request, 'GetFoodAndDrinks', { theaterId: theater.id, keyword: item })).filter((f) => f.name === item);
    itemId = saved.id;
    expect(await stockOf(request, itemId)).toMatchObject({ trackInventory: true, quantityOnHand: 12 });
    // Public view: capped at 10, so the exact 12 is not revealed.
    expect(await publicView(request, itemId)).toMatchObject({ availableQuantity: 10, isOutOfStock: false });
  });

  // ── Step 4 · Edit: the dialog shows the exact stock, an untouched stock is never rewritten ───
  test('edit loads the exact quantity; changing only the price leaves the stock alone', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await iconButton((await itemRow(page)).first(), 'edit').click();
    const dlg = dialog(page);

    // The public list says "10+", but the admin dialog loads the exact 12 from GetFoodStock.
    await expect(dlg.locator('[formcontrolname="stockQuantity"]')).toHaveValue('12');

    await fill(dlg, 'stockQuantity', 3);
    await saveDialog(page);
    await expect(await itemRow(page)).toContainText('3');
    expect((await stockOf(request, itemId)).quantityOnHand).toBe(3);

    // Price-only edit: the quantity must still be 3 and no SetFoodStock call may go out.
    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    let stockCalls = 0;
    page.on('request', (r) => {
      if (r.url().includes('/SetFoodStock')) {
        stockCalls++;
      }
    });
    await iconButton((await itemRow(page)).first(), 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="stockQuantity"]')).toHaveValue('3');
    await fill(dialog(page), 'price', 31000);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    expect(stockCalls).toBe(0);
    expect(await stockOf(request, itemId)).toMatchObject({ trackInventory: true, quantityOnHand: 3 });
  });

  // ── Step 5 · Sold out, then untracked ────────────────────────────────────────────────────────
  test('quantity 0 reads as out of stock; tracking off reads as untracked and keeps the item sellable', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await iconButton((await itemRow(page)).first(), 'edit').click();
    await fill(dialog(page), 'stockQuantity', 0);
    await saveDialog(page);
    await expect((await itemRow(page)).locator('.ad-pill--danger').first()).toBeVisible();
    expect(await publicView(request, itemId)).toMatchObject({ availableQuantity: 0, isOutOfStock: true });

    await iconButton((await itemRow(page)).first(), 'edit').click();
    await dialog(page).locator('mat-slide-toggle[formcontrolname="trackStock"] button').click();
    await expect(dialog(page).locator('[formcontrolname="stockQuantity"]')).toHaveCount(0);
    await saveDialog(page);
    await expect((await itemRow(page)).locator('.ad-pill--danger')).toHaveCount(0);
    expect((await stockOf(request, itemId)).trackInventory).toBe(false);
    // Untracked = sold without stock checks, so it is no longer reported as sold out.
    expect(await publicView(request, itemId)).toMatchObject({ availableQuantity: null, isOutOfStock: false });
  });

  // ── Step 6 · Phone layout ────────────────────────────────────────────────────────────────────
  test('the dialog fits a 360px phone with the quantity field open', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.food);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await dlg.locator('mat-slide-toggle[formcontrolname="trackStock"] button').click();
    await expect(dlg.locator('[formcontrolname="stockQuantity"]')).toBeVisible();
    expect(await hasHorizontalScroll(page)).toBe(false);
    // Touch target = the field's outline box (the bare <input> inside it is only ~25px), the same 44px as the name field.
    const outline = (control: string) => dlg.locator(`mat-form-field:has([formcontrolname="${control}"]) .mdc-text-field`).first().boundingBox();
    expect((await outline('stockQuantity'))!.height).toBeGreaterThanOrEqual(44);
    expect((await outline('stockQuantity'))!.height).toBeCloseTo((await outline('name'))!.height, 0);
    await cancelDialog(page);
  });
});
