import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, blockExternalMedia } from './helpers';
import { VIEWPORTS, adminApi, ensureFixtureTheater, openTheaterTab, THEATER_TAB,
} from './admin-helpers';

// Theater tab "Loyalty" (/theaters/:id, tab "Loyalty"): per-theater loyalty point rates (US-22).
// Rules proved: AC-22.1 a theater without an override shows the built-in defaults (1,000 VND earns 1 point, 1 point is worth
// 10 VND) and the "clear" button is disabled; AC-22.2 saving creates the override and "clear" deletes it so the defaults
// return; AC-22.3 zero / empty rates are refused client-side (and a non-positive rate by the API); the override is
// per theater (another theater keeps the defaults).
// Data: the override lives on the stable `e2e-fixture-theater` and is reset in afterAll.

test.use({ baseURL: ADMIN_URL, storageState: SESSION.admin });

let theater: { id: string; name: string };

const rateOf = async (request: any, id: string) =>
  (await adminApi(request, 'GET', 'GetEffectiveLoyaltyRate', { query: { theaterId: id } })).json();

test.describe('CinemaAdmin: theater loyalty rates', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    theater = await ensureFixtureTheater(request);
    await adminApi(request, 'DELETE', 'ResetTheaterLoyaltyToDefault', { query: { theaterId: theater.id } });
  });
  test.afterAll(async ({ request }) => {
    await adminApi(request, 'DELETE', 'ResetTheaterLoyaltyToDefault', { query: { theaterId: theater.id } });
  });
  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
  });

  test('a theater without an override shows the defaults and nothing to clear (AC-22.1)', async ({ page }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.loyalty);
    await expect(body.locator('.loy-switch-track')).not.toHaveClass(/\bon\b/);
    await expect(body.locator('#theaterEarnRate')).toHaveValue(/^1[.,]?000$/); // 1,000 VND earns 1 point (thousands-formatted)
    await expect(body.locator('#theaterRedeemRate')).toHaveValue('10');
    await expect(body.locator('.loy-actions .ad-btn--ghost')).toBeDisabled();
  });

  test('zero or empty rates are refused (AC-22.3)', async ({ page, request }) => {
    const body = await openTheaterTab(page, theater.id, THEATER_TAB.loyalty);
    let sent = false;
    page.on('request', (r) => {
      sent = sent || (r.method() === 'POST' && r.url().includes('/SaveLoyaltySetting'));
    });
    await body.locator('#theaterEarnRate').fill('0');
    await body.locator('.loy-actions .ad-btn--primary').click();
    await expect(body.locator('.ad-field-err').first()).toBeVisible();
    await body.locator('#theaterRedeemRate').fill('');
    await body.locator('.loy-actions .ad-btn--primary').click();
    await expect(body.locator('.ad-field-err')).toHaveCount(2);
    expect(sent, 'nothing is sent for an invalid form').toBe(false);
    // and the API refuses a non-positive rate by itself
    const direct = await adminApi(request, 'POST', 'SaveLoyaltySetting', { data: { theaterId: theater.id, pointsPerUnit: 0, pointValueVnd: 10 } });
    expect(direct.status()).toBe(400);
  });

  test('saving creates the override for this theater only; clearing restores the defaults (AC-22.2)', async ({ page, request }) => {
    const seeded = (await (await adminApi(request, 'POST', 'GetTheaters', { data: { pageIndex: 1, pageSize: 50, filters: {} } })).json())
      .results.find((t: any) => t.id !== theater.id);
    const otherBefore = await rateOf(request, seeded.id);

    const body = await openTheaterTab(page, theater.id, THEATER_TAB.loyalty);
    await body.locator('#theaterEarnRate').fill('2000');
    await body.locator('#theaterRedeemRate').fill('20');
    const saved = page.waitForResponse((r) => r.url().includes('/api/Cinema/SaveLoyaltySetting'));
    await body.locator('.loy-actions .ad-btn--primary').click();
    expect((await saved).status()).toBe(200);
    await expect(body.locator('.loy-switch-track')).toHaveClass(/\bon\b/);
    await expect(body.locator('.loy-actions .ad-btn--ghost')).toBeEnabled();

    expect(await rateOf(request, theater.id)).toMatchObject({ pointsPerUnit: 2000, pointValueVnd: 20, isCustom: true });
    expect(await rateOf(request, seeded.id), 'another theater keeps its own rate').toEqual(otherBefore);

    // reload: the saved rate is what the tab shows
    await page.reload();
    await page.locator('[role="tab"]').nth(THEATER_TAB.loyalty).click();
    await expect(page.locator('.mat-mdc-tab-body-active #theaterRedeemRate')).toHaveValue('20');

    const reset = page.waitForResponse((r) => r.url().includes('/api/Cinema/ResetTheaterLoyaltyToDefault'));
    await page.locator('.mat-mdc-tab-body-active .loy-actions .ad-btn--ghost').click();
    expect((await reset).status()).toBe(204);
    await expect(page.locator('.mat-mdc-tab-body-active .loy-switch-track')).not.toHaveClass(/\bon\b/);
    expect(await rateOf(request, theater.id)).toMatchObject({ pointsPerUnit: 1000, pointValueVnd: 10, isCustom: false });
  });

  for (const vp of VIEWPORTS) {
    test(`responsive ${vp.name}: the loyalty card fits without page scroll`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await openTheaterTab(page, theater.id, THEATER_TAB.loyalty);
      await expect(page.locator('.loy-card')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `page-level horizontal scroll at ${vp.width}px`).toBe(false);
    });
  }
});
