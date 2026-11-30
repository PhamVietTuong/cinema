import { test, expect } from './fixtures';
import { ADMIN_URL, API_URL, SESSION, blockExternalMedia, uniqueName } from './helpers';
import {
  PNG_1PX, VIEWPORTS, cancelDialog, clickAdd, confirmDialog, dialog, expectListLayout, fill, filterBy, gridRow, iconButton, purge,
  saveDialog, toast,
} from './admin-helpers';

// Splash banners (/splash-banners): the CinemaUser popup banner (US-28).
// Rules proved: AC-28.1 a banner is saved with title + image + date range; AC-28.2 a missing image, an end before the start
// and a non-http(s) link such as `javascript:` are refused; the "active" banner computation - only a PUBLISHED banner whose
// start..end range contains today is served by GetActiveSplashBanner (an unpublished or future banner never is).
// Data: `e2e-splash-*` banners, deleted in the test / afterAll. The test briefly makes ONE banner publicly active; it is
// deleted before the spec ends. The uploaded 1px image stays on the server disk.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

const PREFIX = 'e2e-splash';
const iso = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function activeTitles(request: any): Promise<string[]> {
  const res = await request.get(`${API_URL}/api/Cinema/GetActiveSplashBanner`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  return (Array.isArray(body) ? body : [body]).filter(Boolean).map((b: any) => b.title);
}

test.describe('CinemaAdmin: splash banners', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await page.goto('/splash-banners');
    await expect(page.locator('.ad-page-header h1')).toBeVisible({ timeout: 20_000 });
  });
  test.afterAll(async ({ request }) => {
    await purge(request, 'GetSplashBanners', 'DeleteSplashBanner', 'title', PREFIX, 'keyword');
  });

  test('validation: image required, bad link, end before start (AC-28.2)', async ({ page }) => {
    await clickAdd(page);
    const dlg = dialog(page);
    let sent = 0;
    page.on('request', (r) => {
      sent += r.method() === 'POST' && r.url().includes('/CreateSplashBanner') ? 1 : 0;
    });
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg.locator('[formcontrolname="title"]')).toHaveClass(/ng-invalid/); // title + image are required
    await expect(dlg.locator('[formcontrolname="imageUrl"]')).toHaveClass(/ng-invalid/);
    await fill(dlg, 'title', uniqueName(PREFIX));
    await fill(dlg, 'imageUrl', 'https://example.com/x.png');
    await fill(dlg, 'startDate', iso(0));
    await fill(dlg, 'endDate', iso(5));
    await fill(dlg, 'linkUrl', 'javascript:alert(1)');
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible();
    expect(sent, 'a javascript: link never reaches the server').toBe(0);

    await fill(dlg, 'linkUrl', '/promotions');
    await fill(dlg, 'startDate', iso(5));
    await fill(dlg, 'endDate', iso(0));
    await dlg.locator('button[type="submit"]').click();
    await expect(dlg).toBeVisible(); // end before start is refused (form validator and/or server): the dialog stays open
    expect(sent, 'no banner was created').toBe(0);
    await cancelDialog(page);
  });

  test('only a published banner whose range contains today is active', async ({ page, request }) => {
    const future = uniqueName(PREFIX);
    const draft = uniqueName(PREFIX);
    const live = uniqueName(PREFIX);

    const create = async (title: string, start: number, end: number, published: boolean, upload = false) => {
      await clickAdd(page);
      const dlg = dialog(page);
      await fill(dlg, 'title', title);
      if (upload) {
        const up = page.waitForResponse((r) => r.url().includes('/api/Cinema/UploadImage'));
        await dlg.locator('input[type="file"]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: PNG_1PX });
        expect((await up).status()).toBe(200);
        // The response is only the API's answer: the form field is filled when the app applies it a moment later. Saving before
        // that left imageUrl empty (required), the dialog stayed open and the test failed intermittently.
        await expect(dlg.locator('[formcontrolname="imageUrl"]')).toHaveValue(/uploads/);
      } else {
        await fill(dlg, 'imageUrl', 'https://example.com/banner.png');
      }
      await fill(dlg, 'startDate', iso(start));
      await fill(dlg, 'endDate', iso(end));
      if (published) {
        await dlg.locator('mat-slide-toggle[formcontrolname="isPublished"] button').click();
      }
      await saveDialog(page);
      await expect(toast(page, 'success')).toBeVisible();
    };

    await create(future, 10, 20, true); // published but not started
    await create(draft, -1, 5, false); // in range but unpublished
    expect(await activeTitles(request)).not.toContain(future);
    expect(await activeTitles(request)).not.toContain(draft);

    await create(live, -1, 5, true, true); // published, today in range, uploaded image
    expect(await activeTitles(request), 'published + in range = served to customers').toContain(live);

    // list shows the three with the right published pill and date range
    await filterBy(page, 'GetSplashBanners', 'keyword', PREFIX);
    await expect(gridRow(page, live).locator('.ad-pill--success')).toBeVisible();
    await expect(gridRow(page, draft).locator('.ad-pill--neutral')).toBeVisible();

    // unpublishing through the edit dialog removes it from the active computation
    await iconButton(gridRow(page, live), 'edit').click();
    await dialog(page).locator('mat-slide-toggle[formcontrolname="isPublished"] button').click();
    await saveDialog(page);
    expect(await activeTitles(request)).not.toContain(live);

    for (const t of [live, draft, future]) {
      await iconButton(gridRow(page, t), 'delete').click();
      await confirmDialog(page);
      await expect(gridRow(page, t)).toHaveCount(0);
    }
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}`, async ({ page }) => {
      await expectListLayout(page, '/splash-banners', vp);
    });
  }
});
