import { test, expect } from './fixtures';
import { ANONYMOUS, SESSION, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser polish: membership tier comparison + progress toward the next tier, theater map + directions, and the
// shared illustrated empty state (cl-empty-state) on the discover lists.
// Rules proved: tiers are points ranges only (BR "no tier percentage"), so the comparison table lists the points range
// and the same perks per tier and never a discount; progress is computed from the tiers' MinPoints and the profile's
// points; the map iframe is created only when the user opens it (page stays light) and is always a Google Maps
// embed; "Chỉ đường" opens maps in a new tab with rel=noopener.
// Data: read-only (the profile and the lists are stubbed with route fulfilment). Leaves nothing behind.
test.use({ baseURL: USER_URL });

const TIERS = [
  { id: 't1', name: 'Silver', minPoints: 0, maxPoints: 999 },
  { id: 't2', name: 'Gold', minPoints: 1000, maxPoints: 4999 },
  { id: 't3', name: 'Platinum', minPoints: 5000 },
];
const THEATERS = [
  { id: 'th1', name: 'E2E Theater A', address: '1 Le Loi', city: 'HCM', latitude: 10.77, longitude: 106.7, roomCount: 3, isActive: true },
  { id: 'th2', name: 'E2E Theater B', address: '2 Nguyen Hue', city: 'HCM', roomCount: 2, isActive: true },
];

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: membership comparison and progress', () => {
  test.use({ storageState: SESSION.user });

  test('compares the tiers and shows "points to next tier" for a logged-in user', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (r) => r.fulfill({ json: { results: TIERS, totalCount: 3 } }));
    await page.route('**/api/Identity/GetProfile', (r) => r.fulfill({ json: { id: 'u', name: 'E2E', points: 400 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.mem-table')).toBeVisible({ timeout: 15_000 });
    // Why: one column per tier, so a customer can compare ranges side by side.
    await expect(page.locator('.mem-table thead th')).toHaveCount(TIERS.length + 1);
    // Why: 400 of the 1000 needed for Gold => 600 left, 40% of the way from Silver (0) to Gold (1000).
    await expect(page.locator('.mem-progress-text')).toContainText(/600/);
    await expect(page.locator('.mem-progress-text')).toContainText('Gold');
    await expect(page.locator('.mem-progress-bar')).toHaveAttribute('aria-valuenow', '40');
    // Why: no tier percentage discount exists; the table must not advertise one.
    expect(await page.locator('.mem-table').innerText()).not.toMatch(/\d+\s?%|giảm|discount/i);
  });

  test('top tier: no "points to next", progress is full', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (r) => r.fulfill({ json: { results: TIERS, totalCount: 3 } }));
    await page.route('**/api/Identity/GetProfile', (r) => r.fulfill({ json: { id: 'u', name: 'E2E', points: 9000 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.mem-progress-bar')).toHaveAttribute('aria-valuenow', '100', { timeout: 15_000 });
  });

  test('responsive: phones get the card list instead of the table, no horizontal scroll', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (r) => r.fulfill({ json: { results: TIERS, totalCount: 3 } }));
    await page.route('**/api/Identity/GetProfile', (r) => r.fulfill({ json: { id: 'u', name: 'E2E', points: 400 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.mem-progress')).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `membership polish at ${vp.width}`);
      if (vp.width <= 768) {
        await expect(page.locator('.mem-table')).toBeHidden();
        await expect(page.locator('.mem-mcard').first()).toBeVisible();
      } else {
        await expect(page.locator('.mem-table')).toBeVisible();
      }
    });
  });
});

test.describe('CinemaUser: membership anonymous', () => {
  test.use({ storageState: ANONYMOUS });

  test('anonymous visitors see the comparison but no progress bar', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (r) => r.fulfill({ json: { results: TIERS, totalCount: 3 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.mem-table')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.mem-progress')).toHaveCount(0);
  });

  test('empty state: illustration, hint and a call to action to the movies', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (r) => r.fulfill({ json: { results: [], totalCount: 0 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state .es-svg')).toBeVisible({ timeout: 15_000 });
    await page.locator('cl-empty-state a.es-cta').click();
    await expect(page).toHaveURL(/\/movies/);
  });
});

test.describe('CinemaUser: theaters map and directions', () => {
  test.use({ storageState: ANONYMOUS });

  test('the map iframe only exists after the user opens it', async ({ page }) => {
    await page.route('**/api/Cinema/GetTheaters', (r) => r.fulfill({ json: { results: THEATERS, totalCount: 2 } }));
    await page.route('https://maps.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>map</p>' }));
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    const card = page.locator('.theater-card').first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    // Why: an iframe per theater would make the page heavy; none until requested.
    await expect(page.locator('iframe.theater-map')).toHaveCount(0);
    await card.locator('button.map-btn').click();
    const frame = card.locator('iframe.theater-map');
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('src', /^https:\/\/maps\.google\.com\/maps\?q=10\.77%2C106\.7/);
    await expect(frame).toHaveAttribute('loading', 'lazy');
    await card.locator('button.map-btn').click();
    await expect(page.locator('iframe.theater-map')).toHaveCount(0);
  });

  test('"Chỉ đường" opens Google Maps directions in a new tab with rel=noopener; falls back to the address', async ({ page }) => {
    await page.route('**/api/Cinema/GetTheaters', (r) => r.fulfill({ json: { results: THEATERS, totalCount: 2 } }));
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
    const withCoords = page.locator('.theater-card').nth(0).locator('a.map-btn');
    await expect(withCoords).toHaveAttribute('target', '_blank');
    await expect(withCoords).toHaveAttribute('rel', /noopener/);
    await expect(withCoords).toHaveAttribute('href', /destination=10\.77%2C106\.7/);
    // Why: a theater without coordinates must still be routable from its address.
    const byAddress = page.locator('.theater-card').nth(1).locator('a.map-btn');
    await expect(byAddress).toHaveAttribute('href', /destination=.*Nguyen%20Hue/);
  });

  test('empty state: illustration and call to action', async ({ page }) => {
    await page.route('**/api/Cinema/GetTheaters', (r) => r.fulfill({ json: { results: [], totalCount: 0 } }));
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state .es-svg')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('cl-empty-state a.es-cta')).toHaveAttribute('href', '/movies');
  });

  test('responsive: map and buttons fit, 44px touch targets, no horizontal scroll', async ({ page, request }) => {
    const real = await postList<{ name: string }>(request, 'GetTheaters');
    test.skip(real.length === 0, 'No theaters seeded');
    await page.goto('/theaters');
    await dismissSplashBanner(page);
    await expect(page.locator('.theater-card').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.theater-card').first().locator('button.map-btn').click();
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `theaters map at ${vp.width}`);
      if (vp.width <= 768) {
        const box = await page.locator('.theater-card').first().locator('a.map-btn').boundingBox();
        expect(box?.height ?? 0, `directions button at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
