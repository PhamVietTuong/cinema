import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser /theaters (US-04): the cinema list, city filter, "find nearest" (geolocation) and the link to showtimes.
// Rules proved: only the theaters the API returns are listed, the city filter narrows client-side, a denied
// geolocation shows an error instead of reordering, a granted one adds distance chips.
// Data: read-only. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

interface Theater { name: string; city?: string; isActive?: boolean }

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: theaters', () => {
  test('lists every theater of the API with name, address and a showtimes link', async ({ page, request }) => {
    const theaters = await postList<Theater>(request, 'GetTheaters');
    test.skip(theaters.length === 0, 'No theaters seeded');
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
    // Why: the page and the API must agree, otherwise a theater is silently hidden from customers.
    await expect(page.locator('.theater-card')).toHaveCount(theaters.length);
    await expect(page.locator('.theater-card .theater-name').first()).toHaveText(/\S/);
    await expect(page.locator('.theater-card .theater-addr').first()).toHaveText(/\S/);
    await page.locator('.theater-cta').first().click();
    await expect(page).toHaveURL(/\/movies$/);
  });

  test('city filter narrows the list and "all cities" restores it', async ({ page, request }) => {
    const theaters = await postList<Theater>(request, 'GetTheaters');
    const cities = [...new Set(theaters.map((t) => t.city).filter(Boolean))] as string[];
    test.skip(cities.length < 2, 'Need theaters in 2+ cities');
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.filter-row mat-select').click();
    await page.locator('mat-option', { hasText: cities[0] }).click();
    await expect(page.locator('mat-option')).toHaveCount(0);
    const expected = theaters.filter((t) => t.city === cities[0]).length;
    await expect(page.locator('.theater-card')).toHaveCount(expected);
    for (const chip of await page.locator('.theater-card .city-chip').allTextContents()) {
      expect(chip.trim()).toBe(cities[0]);
    }
    await page.locator('.filter-row mat-select').click();
    await expect(page.locator('mat-option').first()).toBeVisible();
    await page.locator('mat-option').first().click();
    await expect(page.locator('.theater-card')).toHaveCount(theaters.length);
  });

  test('an API failure shows the empty state, not a crash', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/Cinema/GetTheaters', (route) => route.fulfill({ status: 500, body: 'boom' }));
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.theater-card')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test.describe('geolocation', () => {
    test.use({ geolocation: { latitude: 10.98, longitude: 106.65 }, permissions: ['geolocation'] });

    test('"find nearest" with permission shows distance chips and sorts nearest first', async ({ page, request }) => {
      const theaters = await postList<Theater & { latitude?: number; longitude?: number }>(request, 'GetTheaters');
      test.skip(!theaters.some((t) => t.latitude != null), 'No theater has coordinates');
      await page.goto('/theaters');
      await dismissSplashBanner(page);
      await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
      await page.locator('.near-btn').click();
      await expect(page.locator('.dist-chip').first()).toBeVisible({ timeout: 10_000 });
      // Why: compare with the haversine order computed here from the API coordinates, not with the displayed text
      // (the vi locale prints 1096 km as "1.096", which cannot be parsed back unambiguously).
      const here = { lat: 10.98, lng: 106.65 };
      const dist = (t: { latitude?: number; longitude?: number }): number => {
        if (t.latitude == null || t.longitude == null) {
          return Number.POSITIVE_INFINITY;
        }
        const r = Math.PI / 180;
        const a = Math.sin(((t.latitude - here.lat) * r) / 2) ** 2 + Math.cos(here.lat * r) * Math.cos(t.latitude * r) * Math.sin(((t.longitude - here.lng) * r) / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      };
      const expected = [...theaters].sort((x, y) => dist(x) - dist(y)).map((t) => t.name);
      const shown = (await page.locator('.theater-card .theater-name').allTextContents()).map((n) => n.trim());
      expect(shown, 'nearest first').toEqual(expected);
    });
  });

  test.describe('geolocation denied', () => {
    test.use({ permissions: [] });

    test('"find nearest" without permission shows an error and keeps the list', async ({ page, context, request }) => {
      const theaters = await postList<Theater>(request, 'GetTheaters');
      test.skip(theaters.length === 0, 'No theaters seeded');
      await context.clearPermissions();
      await page.addInitScript(() => {
        navigator.geolocation.getCurrentPosition = (_ok, err) => {
          err?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
        };
      });
      await page.goto('/theaters');
      await dismissSplashBanner(page);
      await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
      await page.locator('.near-btn').click();
      await expect(page.locator('.geo-error')).toBeVisible();
      await expect(page.locator('.dist-chip')).toHaveCount(0);
      await expect(page.locator('.theater-card')).toHaveCount(theaters.length);
    });
  });

  test('responsive: no horizontal scroll, cards stack on phones, CTA is a 44px target', async ({ page }) => {
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `theaters at ${vp.width}`);
      const cta = await page.locator('.theater-cta').first().boundingBox();
      if (vp.width <= 768) {
        expect(cta!.height, 'touch target').toBeGreaterThanOrEqual(43.5);
      }
      if (vp.width === 360) {
        const xs = await page.locator('.theater-card').evaluateAll((els) => els.slice(0, 3).map((e) => Math.round(e.getBoundingClientRect().left)));
        expect(new Set(xs).size, 'one column on a phone').toBe(1);
      }
    });
  });
});
