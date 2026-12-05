import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll, postList } from './user-support';

// CinemaUser /promotions: published promotion programs as ticket cards, filter tabs per admin-managed campaign,
// copy-code, expandable details, "book now" CTA. Rules proved: the page lists exactly the PUBLISHED programs of the API
// (business-rules "single promotion mechanism"), a campaign tab narrows the list, a failed load shows the empty state.
// Data: read-only. Leaves nothing behind (copying a code only touches the clipboard).
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

interface Program { id: string; title: string; campaignName?: string; code?: string }

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

test.describe('CinemaUser: promotions', () => {
  test('lists the published programs with their eligibility, period and CTA', async ({ page, request }) => {
    const programs = await postList<Program>(request, 'GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 50 });
    test.skip(programs.length === 0, 'No published promotion programs');
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    await expect(page.locator('.ticket').first()).toBeVisible({ timeout: 15_000 });
    // Why: the page must show every published program (the API already filters unpublished ones out).
    await expect(page.locator('.ticket')).toHaveCount(programs.length);
    const first = page.locator('.ticket').first();
    await expect(first.locator('.ticket-title')).toHaveText(/\S/);
    await expect(first.locator('.ledger-row')).not.toHaveCount(0);
    await expect(first.locator('a.ticket-cta')).toHaveAttribute('href', '/movies');
  });

  test('"details" expands the terms and collapses again', async ({ page, request }) => {
    const programs = await postList<Program>(request, 'GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 50 });
    test.skip(programs.length === 0, 'No published promotion programs');
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    const toggle = page.locator('.promo-toggle').first();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.promo-details').first()).toBeVisible();
    await expect(page.locator('.promo-terms').first()).toBeVisible();
    await toggle.click();
    await expect(page.locator('.promo-details')).toHaveCount(0);
  });

  test('a campaign tab narrows the list and "all" restores it', async ({ page, request }) => {
    const programs = await postList<Program>(request, 'GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 50 });
    const campaigns = [...new Set(programs.map((p) => p.campaignName).filter(Boolean))] as string[];
    test.skip(campaigns.length === 0, 'No program belongs to a campaign');
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    await expect(page.locator('.promo-tab').first()).toBeVisible({ timeout: 15_000 });
    await page.locator('.promo-tab', { hasText: campaigns[0] }).click();
    await expect(page.locator('.promo-tab.is-active')).toContainText(campaigns[0]);
    await expect(page.locator('.ticket')).toHaveCount(programs.filter((p) => p.campaignName === campaigns[0]).length);
    await page.locator('.promo-tab').first().click(); // "All" is always the first tab
    await expect(page.locator('.ticket')).toHaveCount(programs.length);
  });

  test('a code program shows its code and the copy button gives feedback', async ({ page, context, request }) => {
    const programs = await postList<Program>(request, 'GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 50 });
    const withCode = programs.find((p) => p.code);
    test.skip(!withCode, 'No published program has a customer-entered code');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    const card = page.locator('.ticket', { hasText: withCode!.code! }).first();
    await expect(card.locator('.code-val')).toHaveText(withCode!.code!);
    await card.locator('.ticket-code button').click();
    // Why: the customer must be able to paste the exact code at checkout.
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(withCode!.code);
  });

  test('an API failure shows the empty state, not a crash', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/Cinema/GetPublishedPromotionPrograms', (route) => route.fulfill({ status: 500, body: 'boom' }));
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.ticket')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('no published program: the empty state replaces the list', async ({ page }) => {
    await page.route('**/api/Cinema/GetPublishedPromotionPrograms', (route) => route.fulfill({ json: { results: [], totalCount: 0 } }));
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    await expect(page.locator('cl-empty-state')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.promo-tab')).toHaveCount(0);
  });

  test('responsive: no horizontal scroll, 44px targets for CTA and toggle on <=768px', async ({ page, request }) => {
    const programs = await postList<Program>(request, 'GetPublishedPromotionPrograms', { pageIndex: 1, pageSize: 50 });
    test.skip(programs.length === 0, 'No published promotion programs');
    await page.goto('/promotions');
    await dismissSplashBanner(page);
    await expect(page.locator('.ticket').first()).toBeVisible({ timeout: 15_000 });
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `promotions at ${vp.width}`);
      if (vp.width <= 768) {
        for (const sel of ['.ticket-cta', '.promo-toggle', '.promo-tab']) {
          const box = await page.locator(sel).first().boundingBox();
          expect(box?.height ?? 0, `${sel} touch target at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
        }
      }
    });
  });
});
