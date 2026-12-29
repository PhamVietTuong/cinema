import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, adminApi, adminList, clickAdd, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge, saveDialog, toast,
} from './admin-helpers';

// Theaters (/theaters) and the information block of the detail page (/theaters/:id): name, city, address, phone, e-mail,
// coordinates, MaxSeatsPerBooking (whole number 1-50) and image upload.
// Proves: create through the dialog, the validation rules of both forms (required, VN phone pattern, e-mail, latitude
// -90..90, longitude -180..180, max seats 1-50 integer), the detail page edit + image upload, the eleven management tabs,
// and that a deactivated theater disappears from the list (the API only deactivates; there is no delete button).
// Data: one `e2e-theater-*` theater. It is deactivated in afterAll (DeleteTheater), which hides it from every list;
// the inactive row and its default seat types remain in the DB.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-theater';
const name = uniqueName(PREFIX);
let theaterId = '';

test.describe('CinemaAdmin: theaters - information', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test.afterAll(async ({ request }) => {
    await purge(request, 'GetTheaters', 'DeleteTheater', 'name', PREFIX);
  });

  test('create dialog: validation of every field', async ({ page }) => {
    await page.goto('/theaters');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
    await clickAdd(page);
    const dlg = dialog(page);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/CreateTheater'));
    });

    // required: name, city, address
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(await dlg.locator('mat-error').count()).toBeGreaterThanOrEqual(3);

    await fill(dlg, 'name', 'x');
    await fill(dlg, 'city', 'x');
    await fill(dlg, 'address', 'x');
    // each bad value must keep the dialog open and nothing may be sent
    for (const [control, bad] of [['phone', 'abc'], ['email', 'not-an-email'], ['latitude', '95'], ['longitude', '200'],
      ['maxSeatsPerBooking', '0'], ['maxSeatsPerBooking', '51'], ['maxSeatsPerBooking', '2.5']] as const) {
      await fill(dlg, control, bad);
      await dlg.locator('button[type="submit"]').click();
      await expect(dlg, `${control}=${bad} is refused`).toBeVisible();
      await fill(dlg, control, control === 'maxSeatsPerBooking' ? '10' : '');
    }
    expect(sent).toBe(false);
  });

  test('create a theater through the dialog and find it in the list', async ({ page, request }) => {
    await page.goto('/theaters');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
    await clickAdd(page);
    const dlg = dialog(page);
    await fill(dlg, 'name', name);
    await fill(dlg, 'city', 'E2E City');
    await fill(dlg, 'address', '1 E2E Street');
    await fill(dlg, 'phone', '0901234567');
    await fill(dlg, 'maxSeatsPerBooking', 8);
    await saveDialog(page);
    await expect(toast(page, 'success')).toBeVisible();

    await filterBy(page, 'GetTheaters', 'name', name);
    const row = gridRow(page, name);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('E2E City');

    const [saved] = await adminList<any>(request, 'GetTheaters', { name });
    theaterId = saved.id;
    expect(saved.maxSeatsPerBooking).toBe(8);

    // the edit dialog of the list is pre-filled
    await iconButton(row, 'edit').click();
    await expect(dialog(page).locator('[formcontrolname="maxSeatsPerBooking"]')).toHaveValue('8');
    await dialog(page).locator('button').filter({ hasText: /cancel|hủy/i }).first().click();
  });

  test('detail page: edit the information, upload an image, validation', async ({ page, request }) => {
    await page.goto('/theaters');
    await filterBy(page, 'GetTheaters', 'name', name);
    await iconButton(gridRow(page, name), 'chevron_right').click();
    await expect(page).toHaveURL(new RegExp(`/theaters/${theaterId}$`));
    await expect(page.locator('.ad-page-header h1')).toContainText(name);

    const form = page.locator('.theater-form');
    // ── validation on the detail form: an invalid value shows the inline error and blocks the save ──
    let puts = 0;
    page.on('request', (r) => {
      puts += r.method() === 'PUT' && r.url().includes('/UpdateTheater') ? 1 : 0;
    });
    await fill(form, 'maxSeatsPerBooking', 99);
    await form.locator('button[type="submit"]').click();
    await expect(form.locator('.ad-field-err').first()).toBeVisible();
    await fill(form, 'latitude', 123);
    await form.locator('[formcontrolname="latitude"]').blur();
    await expect(form.locator('.ad-field-err')).toHaveCount(2);
    expect(puts, 'invalid form is not sent').toBe(0);

    // ── valid edit + image upload ──
    await fill(form, 'maxSeatsPerBooking', 12);
    await fill(form, 'latitude', 10.7743);
    await fill(form, 'longitude', 106.7038);
    await fill(form, 'email', 'e2e@cinema.vn');
    const upload = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
    await form.locator('input[type="file"]').setInputFiles({ name: 'theater.png', mimeType: 'image/png', buffer: PNG_1PX });
    expect((await upload).status()).toBe(200);
    await expect(form.locator('.img-preview img')).toBeVisible();
    const saved = page.waitForResponse((r) => r.url().includes('/api/Cinema/UpdateTheater'));
    await form.locator('button[type="submit"]').click();
    expect((await saved).status()).toBe(200);
    // NOTE: the detail form gives no success toast (theater-detail.component save() has no feedback): a UX gap, not asserted
    const t = await (await adminApi(request, 'GET', 'GetTheater', { query: { id: theaterId } })).json();
    expect(t.maxSeatsPerBooking).toBe(12);
    expect(t.latitude).toBeCloseTo(10.7743, 3);
    expect(t.imageUrl).toBeTruthy();
  });

  test('the detail page offers the eleven management tabs', async ({ page }) => {
    await page.goto(`/theaters/${theaterId}`);
    await expect(page.locator('[role="tab"]')).toHaveCount(11);
    // each tab opens without a console/page error and shows its body
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (let i = 0; i < 11; i++) {
      await page.locator('[role="tab"]').nth(i).click();
      await expect(page.locator('.mat-mdc-tab-body-active')).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('a deactivated theater disappears from the list', async ({ page, request }) => {
    const res = await adminApi(request, 'DELETE', 'DeleteTheater', { query: { id: theaterId } });
    expect(res.status()).toBe(204);
    await page.goto('/theaters');
    await filterBy(page, 'GetTheaters', 'name', name);
    await expect(gridRow(page, name)).toHaveCount(0);
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/theaters', vp);
    });
  }
});
