import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser /membership: the loyalty tiers (name + points range), the perks list and the register CTA.
// Business rule proved (BR "One program per invoice, no tier percentage", US-06 AC-06.3): tiers are about points and
// status only; the page must never promise a percentage discount for a tier. Perks listed are earn points, birthday,
// early booking.
// Data: read-only. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

interface Tier { name: string; minPoints: number; maxPoints?: number }

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: membership tiers', () => {
  test('shows one card per tier of the API, with its points range', async ({ page, request }) => {
    const tiers = await postList<Tier>(request, 'GetMemberShips', { pageIndex: 1, pageSize: 50 });
    test.skip(tiers.length === 0, 'No membership tiers seeded');
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.tier-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tier-card')).toHaveCount(tiers.length);
    const names = (await page.locator('.tier-name').allTextContents()).map((n) => n.trim());
    for (const t of tiers) {
      expect(names, `tier ${t.name} is listed`).toContain(t.name);
    }
    // Why: every card states a points threshold, the only thing that decides a tier.
    for (const points of await page.locator('.tier-points').allTextContents()) {
      expect(points).toMatch(/\d/);
    }
  });

  test('exactly one card is featured as "popular"', async ({ page, request }) => {
    const tiers = await postList<Tier>(request, 'GetMemberShips', { pageIndex: 1, pageSize: 50 });
    test.skip(tiers.length < 2, 'Need 2+ tiers');
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.tier-card').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tier-card.featured')).toHaveCount(1);
  });

  test('perks never promise a percentage discount', { tag: ['@BR-PROMO-02'] }, async ({ page, request }) => {
    const tiers = await postList<Tier>(request, 'GetMemberShips', { pageIndex: 1, pageSize: 50 });
    test.skip(tiers.length === 0, 'No membership tiers seeded');
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.tier-card').first()).toBeVisible({ timeout: 15_000 });
    const perks = (await page.locator('.tier-perks li').allTextContents()).join(' | ');
    expect(perks, 'tier perks are earn-points / birthday / early booking').toMatch(/\S/);
    // Why: there is no membership-tier percentage discount in the pricing formula, so the page must not advertise one.
    expect(perks).not.toMatch(/\d+\s?%|giảm|discount|off\b/i);
  });

  test('the register CTA of a tier leads to /auth/register', async ({ page, request }) => {
    const tiers = await postList<Tier>(request, 'GetMemberShips', { pageIndex: 1, pageSize: 50 });
    test.skip(tiers.length === 0, 'No membership tiers seeded');
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await page.locator('.join-btn').first().click();
    await expect(page).toHaveURL(/\/auth\/register/);
  });

  test('no tiers: the empty state is shown', async ({ page }) => {
    await page.route('**/api/Cinema/GetMemberShips', (route) => route.fulfill({ json: { results: [], totalCount: 0 } }));
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tier-card')).toHaveCount(0);
  });

  test('responsive: no horizontal scroll and 44px register buttons on <=768px', async ({ page, request }) => {
    const tiers = await postList<Tier>(request, 'GetMemberShips', { pageIndex: 1, pageSize: 50 });
    test.skip(tiers.length === 0, 'No membership tiers seeded');
    await page.goto('/membership');
    await dismissSplashBanner(page);
    await expect(page.locator('.tier-card').first()).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `membership at ${vp.width}`);
      if (vp.width <= 768) {
        const box = await page.locator('.join-btn').first().boundingBox();
        expect(box?.height ?? 0, `register button at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});
