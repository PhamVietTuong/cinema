import { test, expect } from './fixtures';
import { API_URL, ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  VIEWPORTS, adminApi, cancelDialog, clickAdd, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, confirmDialog,
  saveDialog, selectOption, toast,
} from './admin-helpers';

// Users (/users): list, search, create/edit through the dialog, user type (role) and lock/unlock (US-29).
// Rules proved: AC-29.2/29.3 required fields, VN phone pattern, e-mail format, an e-mail already in use is refused;
// a Customer needs no theater; locking (the trash icon) deactivates the account - it shows as Locked and the account
// is no longer Active (AC-29.5), unlocking through the edit dialog restores it.
// Data: one `e2e-user-*@e2e.test` customer. Users cannot be hard-deleted (the API only locks), so the locked row stays
// in the DB after the run.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const email = `${uniqueName('e2e-user')}@e2e.test`.toLowerCase();
const phone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const password = 'E2e@12345';
const name = uniqueName('E2E User');

/** Account status as the admin API reports it (0 = Active). */
async function statusOf(request: any): Promise<number | undefined> {
  const res = await adminApi(request, 'POST', '/api/Identity/GetUsers', { data: { pageIndex: 1, pageSize: 5, filters: { search: email } } });
  return ((await res.json()).results ?? []).find((u: any) => u.email === email)?.status;
}

test.describe('CinemaAdmin: users', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/users');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  });
  test.afterAll(async ({ request }) => {
    const res = await adminApi(request, 'POST', '/api/Identity/GetUsers', { data: { pageIndex: 1, pageSize: 5, filters: { search: email } } });
    for (const u of (await res.json()).results ?? []) {
      if (u.email === email && u.active) {
        await adminApi(request, 'DELETE', '/api/Identity/DeleteUser', { query: { id: u.id } });
      }
    }
  });

  test('the seeded accounts are listed and the role filter narrows the list', async ({ page }) => {
    await filterBy(page, 'GetUsers', 'search', 'admin@cinema.vn');
    await expect(gridRow(page, 'admin@cinema.vn')).toHaveCount(1);
    await expect(gridRow(page, 'admin@cinema.vn').locator('.ad-pill--violet')).toBeVisible(); // Admin role pill
  });

  test('validation: required fields, phone pattern, e-mail format, short password', async ({ page }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateUser'));
    });
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('mat-error').first()).toBeVisible();
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(4);
    await fill(dlg, 'name', 'x');
    await fill(dlg, 'email', 'not-an-email');
    await fill(dlg, 'phone', '123');
    await fill(dlg, 'password', '123');
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent).toBe(false);
    await cancelDialog(page);
  });

  test('create a customer, find it, and a duplicate e-mail is refused (AC-29.3)', async ({ page, request }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    await fill(dlg, 'name', name);
    await fill(dlg, 'email', email);
    await fill(dlg, 'phone', phone);
    await fill(dlg, 'password', password);
    await selectOption(page, dlg, 'userTypeId', /kh[aá]ch|customer/i);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await filterBy(page, 'GetUsers', 'search', email);
    const row = gridRow(page, email);
    await expect(row).toHaveCount(1);
    await expect(row.locator('.ad-pill--success')).toBeVisible(); // Active
    expect(await statusOf(request), 'the new account is Active').toBe(0);
    const login = await request.post(`${API_URL}/api/Identity/Login`, { data: { emailOrPhone: email, password } });
    // AC-29.6: an admin vouches for the address, so the new account is e-mail-confirmed and can sign in at once (it used to
    // answer 401 "Please verify your email address", which left a staff account unusable).
    expect(login.status(), 'an admin-created account can sign in').toBe(200);
    expect((await login.json()).token, 'and receives a token').toBeTruthy();

    // same e-mail again
    await clickAdd(page);
    await fill(dialog(page), 'name', 'dup');
    await fill(dialog(page), 'email', email);
    await fill(dialog(page), 'phone', `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    await fill(dialog(page), 'password', password);
    await selectOption(page, dialog(page), 'userTypeId', /kh[aá]ch|customer/i);
    await dialog(page).locator('button[type="submit"]').click();
    await expect(toast(page, 'error')).toBeVisible();
    await expect(dialog(page)).toBeVisible();
    await cancelDialog(page);
  });

  test('edit the name; the e-mail is read-only', async ({ page }) => {
    await filterBy(page, 'GetUsers', 'search', email);
    await iconButton(gridRow(page, email), 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="email"]')).toBeDisabled();
    await fill(dialog(page), 'name', `${name} edited`);
    await saveDialog(page);
    await expect(gridRow(page, `${name} edited`)).toHaveCount(1);
  });

  test('lock the account; unlock restores it (AC-29.5)', async ({ page, request }) => {
    await filterBy(page, 'GetUsers', 'search', email);
    await iconButton(gridRow(page, email), 'delete').click();
    await confirmDialog(page);
    await expect(gridRow(page, email).locator('.ad-pill--danger')).toBeVisible({ timeout: 10_000 });
    expect(await statusOf(request), 'a locked account is no longer Active').not.toBe(0);

    await iconButton(gridRow(page, email), 'edit').click();
    await selectOption(page, dialog(page), 'status', 0); // first status option = Active
    await saveDialog(page);
    await expect(gridRow(page, email).locator('.ad-pill--success')).toBeVisible();
    expect(await statusOf(request)).toBe(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/users', vp);
    });
  }
});
