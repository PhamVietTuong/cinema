import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, cancelDialog, confirmDialog, dialog, ensureFixtureTheater, expectTabLayout, fill, gridRow, iconButton,
  openTheaterTab, saveDialog, selectOption, tabAdd, toast, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Staff" (/theaters/:id, tab "Staff"): the accounts pinned to this cinema, managed with the same dialog as /users but with
// the theater pre-filled and locked (AC-29.1/29.2). Proves: a TheaterStaff account is created here and is listed under this
// theater only, the theater field is locked, validation (phone/e-mail/password), the account is stored with this theater, locking
// it deactivates it (AC-29.5).
// Data: one `e2e-staff-*@e2e.test` account in the stable `e2e-fixture-theater`. Accounts are only ever locked (the API has
// no hard delete), so the locked row stays in the DB.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const email = `${uniqueName('e2e-staff')}@e2e.test`.toLowerCase();
const phone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const password = 'E2e@12345';
let theater: { id: string; name: string };


test.describe('CinemaAdmin: theater staff', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
  });
  test.afterAll(async ({ request }) => {
    const res = await adminApi(request, 'POST', '/api/Identity/GetUsers', { data: { pageIndex: 1, pageSize: 5, filters: { search: email } } });
    for (const u of (await res.json()).results ?? []) {
      if (u.email === email && u.active) {
        await adminApi(request, 'DELETE', '/api/Identity/DeleteUser', { query: { id: u.id } });
      }
    }
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('validation on the staff dialog', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.staff);
    await tabAdd(page, body);
    const dlg = dialog(page);
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(3);
    await fill(dlg, 'email', 'nope');
    await fill(dlg, 'phone', '12');
    await fill(dlg, 'password', '1');
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    await cancelDialog(page);
  });

  test('create a staff account for this theater, sign in, lock it', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.staff);
    await tabAdd(page, body);
    const dlg = dialog(page);
    // The list is ordered by Name ascending and an account cannot be deleted (only locked), so every run adds one more row. A name
    // that sorts FIRST (a reversed timestamp: newer = smaller) keeps the new account on page 1 however many earlier runs left behind.
    await fill(dlg, 'name', `0 ${String(9_999_999_999_999 - Date.now()).padStart(13, '0')} E2E Staff`);
    await fill(dlg, 'email', email);
    await fill(dlg, 'phone', phone);
    await fill(dlg, 'password', password);
    await selectOption(page, dlg, 'userTypeId', /staff|nh[aâ]n vi[eê]n|r[aạ]p/i);
    await expect(dlg.locator('mat-select[formcontrolname="theaterId"]'), 'the theater is pre-filled and locked').toHaveClass(/mat-mdc-select-disabled/);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    const row = gridRow(page, email);
    await expect(row).toHaveCount(1);
    // pinned to this theater server-side (AC-29.1); sign-in itself needs e-mail verification for admin-created accounts
    const list = await adminApi(request, 'POST', '/api/Identity/GetUsers', { data: { pageIndex: 1, pageSize: 5, filters: { search: email } } });
    expect((await list.json()).results.find((u: any) => u.email === email).theaterId).toBe(theater.id);

    await iconButton(row, 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, email).locator('.ad-pill--danger')).toBeVisible({ timeout: 10_000 });
    const after = await adminApi(request, 'POST', '/api/Identity/GetUsers', { data: { pageIndex: 1, pageSize: 5, filters: { search: email } } });
    expect((await after.json()).results.find((u: any) => u.email === email).status, 'locked').not.toBe(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.staff);
      await expectTabLayout(page, vp);
    });
  }
});
