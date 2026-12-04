import { test, expect } from './fixtures';
import { ANONYMOUS, USER_URL, blockExternalMedia, dismissSplashBanner } from './helpers';
import { atEachViewport, expectNoHorizontalScroll } from './user-support';

// CinemaUser footer + static pages: /terms, /privacy, /faq, /contact reached from the footer support column, the
// payments strip, and the social icons (config-driven, hidden when their URL is empty).
// Business rules proved (BR "Refunds are not supported", "Pending-invoice hold = 15 min", callback-authoritative
// payments): the legal pages must not promise a customer refund and must state the 15-minute hold.
// Data: read-only. Leaves nothing behind.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
});

const PAGES = [
  { label: 'faq', path: '/faq' },
  { label: 'contact', path: '/contact' },
  { label: 'privacy', path: '/privacy' },
  { label: 'terms', path: '/terms' },
];

test.describe('CinemaUser: footer and static pages', () => {
  test('the four support links go to real pages, none is a dead "#" link', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const footer = page.locator('app-site-footer');
    await expect(footer).toBeVisible({ timeout: 15_000 });
    // Why: the footer used to ship 8 href="#" links; every anchor must now lead somewhere or be absent.
    await expect(footer.locator('a[href="#"]')).toHaveCount(0);
    for (const p of PAGES) {
      await expect(footer.locator(`a[href="${p.path}"]`), `${p.label} link`).toHaveCount(1);
    }
  });

  for (const p of PAGES) {
    test(`/${p.label} renders a title and content and does not scroll sideways`, async ({ page }) => {
      await page.goto(p.path);
      await dismissSplashBanner(page);
      await expect(page.getByTestId('info-title')).not.toBeEmpty({ timeout: 15_000 });
      await expect(page.getByTestId('info-body')).not.toBeEmpty();
      await atEachViewport(page, async (vp) => {
        await expectNoHorizontalScroll(page, `${p.label} @${vp.width}`);
      });
    });
  }

  test('FAQ answers open and close', async ({ page }) => {
    await page.goto('/faq');
    await dismissSplashBanner(page);
    const first = page.locator('details.faq-item').first();
    await expect(first).toBeVisible({ timeout: 15_000 });
    await first.locator('summary').click();
    await expect(first).toHaveAttribute('open', '');
    await first.locator('summary').click();
    await expect(first).not.toHaveAttribute('open', '');
  });

  test('terms state the 15-minute hold and no self-service refund', { tag: ['@BR-BOOK-05'] }, async ({ page }) => {
    await page.goto('/terms');
    await dismissSplashBanner(page);
    const body = page.getByTestId('info-body');
    await expect(body).toContainText(/15/, { timeout: 15_000 });
    // Why: the platform has no refund path (no Refunded status, no gateway refund call): the page may not promise one.
    await expect(body).toContainText(/không thể tự hủy|cannot be cancelled/i);
  });

  test('the contact page lists hotline and email as tel:/mailto: links', async ({ page }) => {
    await page.goto('/contact');
    await dismissSplashBanner(page);
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  });

  test('the footer shows the VNPay payments strip and no empty social links', async ({ page }) => {
    await page.goto('/');
    await dismissSplashBanner(page);
    const footer = page.locator('app-site-footer');
    await expect(footer.locator('.sf-pay')).toContainText('VNPay', { timeout: 15_000 });
    // Why: an icon whose configured URL is empty is hidden; any shown icon opens a new tab safely and is labelled.
    for (const a of await footer.locator('.sf-social a').all()) {
      await expect(a).toHaveAttribute('target', '_blank');
      await expect(a).toHaveAttribute('rel', /noopener/);
      await expect(a).toHaveAttribute('aria-label', /.+/);
      expect(await a.getAttribute('href')).toMatch(/^https?:\/\//);
    }
  });
});
