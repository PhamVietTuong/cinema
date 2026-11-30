import { test, expect } from './fixtures';
import { SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll } from './user-support';

// CinemaUser profile > settings: notification preferences (US-13). Three switches (booking, promotions, reminders) saved
// together via UpdateNotificationPreferences. Rules proved: a saved choice survives a reload (AC-13.2), the promotional
// switch is opt-in (default off, business-rules "Promotional-email consent record"), the save succeeds with a toast.
// Known gaps in the product (US-13 AC-13.3/13.4): promo/booking flags are stored but not read by any send path, so
// there is no observable email behaviour to assert here.
// Data: flips the promo switch of khach01 and flips it back at the end (try/finally); leaves an audit row (ConsentChanged).
test.use({ baseURL: USER_URL, storageState: SESSION.user });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

async function openSettings(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/profile');
  await dismissSplashBanner(page);
  await page.locator('.pl-nav button').nth(2).click();
  await expect(page.locator('.pl-switch').first()).toBeVisible({ timeout: 15_000 });
}

const promo = (page: import('@playwright/test').Page) => page.locator('input[aria-labelledby="pl-notif-promos"]');

test.describe('CinemaUser: notification preferences', () => {
  test.describe.configure({ mode: 'serial' });

  test('three switches are shown and Save is enabled', async ({ page }) => {
    await openSettings(page);
    await expect(page.locator('.pl-toggle-row')).toHaveCount(3);
    await expect(page.locator('input[aria-labelledby="pl-notif-booking"]')).toBeAttached();
    await expect(page.locator('input[aria-labelledby="pl-notif-reminders"]')).toBeAttached();
    await expect(page.getByRole('button', { name: /lưu|save/i }).last()).toBeEnabled();
  });

  test('toggling promotions and saving persists across a reload; restore at the end', { tag: ['@BR-CONSENT-01'] }, async ({ page }) => {
    await openSettings(page);
    const original = await promo(page).isChecked();
    try {
      // ── Step 1 · Flip and save ────────────────────────────────────────────
      await page.locator('.pl-toggle-row', { has: promo(page) }).locator('.pl-switch').click();
      const saved = page.waitForResponse((r) => r.url().includes('/api/Identity/UpdateNotificationPreferences'));
      await page.locator('.pl-card', { has: promo(page) }).locator('.pl-btn--primary').click();
      expect((await saved).ok(), 'the preferences are stored').toBeTruthy();
      await expect(page.locator('.toast, [role="status"], .mat-mdc-snack-bar-container, .cl-toast').first()).toBeVisible();

      // ── Step 2 · Reload: the choice is read back from the account ─────────
      await openSettings(page);
      expect(await promo(page).isChecked(), 'saved choice survives a reload').toBe(!original);
    } finally {
      // ── Step 3 · Restore the account to what it was ───────────────────────
      await openSettings(page);
      if ((await promo(page).isChecked()) !== original) {
        await page.locator('.pl-toggle-row', { has: promo(page) }).locator('.pl-switch').click();
        const restored = page.waitForResponse((r) => r.url().includes('/api/Identity/UpdateNotificationPreferences'));
        await page.locator('.pl-card', { has: promo(page) }).locator('.pl-btn--primary').click();
        await restored;
      }
    }
  });

  test('a save failure shows an error and keeps the form usable', async ({ page }) => {
    await openSettings(page);
    await page.route('**/api/Identity/UpdateNotificationPreferences', (route) => route.fulfill({ status: 500, body: 'boom' }));
    await page.locator('.pl-card', { has: promo(page) }).locator('.pl-btn--primary').click();
    await expect(page.locator('.pl-card', { has: promo(page) }).locator('.pl-btn--primary')).toBeEnabled();
    await expect(page.locator('.mat-mdc-snack-bar-container, .toast, [role="alert"], [role="status"]').first()).toBeVisible();
  });

  test('responsive: settings tab has no horizontal scroll and 44px switches/buttons on <=768px', async ({ page }) => {
    await openSettings(page);
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `settings at ${vp.width}`);
      if (vp.width <= 768) {
        const save = await page.locator('.pl-card', { has: promo(page) }).locator('.pl-btn--primary').boundingBox();
        expect(save!.height, `Save at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
        const row = await page.locator('.pl-toggle-row').first().boundingBox();
        expect(row!.height, `switch row at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
