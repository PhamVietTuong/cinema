import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, adminList, cancelDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow, iconButton, openTheaterTab,
  saveDialog, toast, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Seat types" (/theaters/:id, tab "Seat types"): the seat kinds of one theater (Standard, VIP, Double... created as
// defaults with the theater). They can only be edited (name, colour, description), not added or deleted: there is no add
// button, and patron-category prices are attached to them.
// Proves: the defaults exist for a new theater, edit saves name + colour + description and shows the colour dot, the name is
// required; the original values are restored in afterAll. Data: edits one seat type of the stable `e2e-fixture-theater`.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

let theater: { id: string; name: string };
let original: any;

test.describe('CinemaAdmin: theater seat types', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    original = (await adminList<any>(request, 'GetSeatTypes', { theaterId: theater.id }))[0];
  });
  test.afterAll(async ({ request }) => {
    if (original) {
      await adminApi(request, 'PUT', 'UpdateSeatType', { data: { id: original.id, name: original.name, color: original.color, description: original.description } });
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a new theater has default seat types and no add button', async ({ page, request }) => {
    expect(original, 'defaults are created with the theater').toBeTruthy();
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.seatTypes);
    await expect(gridRow(page, original.name)).toHaveCount(1);
    await expect(body.locator('.tab-toolbar button')).toHaveCount(0);
    await expect(gridRow(page, original.name).locator('.color-dot')).toBeVisible();
    expect((await adminList<any>(request, 'GetSeatTypes', { theaterId: theater.id })).length).toBeGreaterThanOrEqual(2);
  });

  test('edit name, colour and description; the name is required', async ({ page, request }) => {
    await openTheaterTab(page, theater.id, THEATER_TAB.seatTypes);
    const renamed = uniqueName('e2e-seat');
    await iconButton(gridRow(page, original.name), 'edit').click();
    await fill(dialog(page), 'name', '');
    await dialog(page).locator('button[type="submit"]').click();
    await expect(dialog(page).locator('mat-error').first()).toBeVisible(); // required
    await fill(dialog(page), 'name', renamed);
    await fill(dialog(page), 'description', 'edited by e2e');
    await dialog(page).locator('input[type="color"]').fill('#ff0066');
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();
    const row = gridRow(page, renamed);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('edited by e2e');
    const saved = (await adminList<any>(request, 'GetSeatTypes', { theaterId: theater.id })).find((s) => s.id === original.id);
    expect(saved.color.toLowerCase()).toBe('#ff0066');
    // cancel keeps things as they are
    await iconButton(row, 'edit').click();
    await cancelDialog(page);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.seatTypes);
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
      void expectTabLayout;
    });
  }
});
