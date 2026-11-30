import { test, expect } from './fixtures';
import { ADMIN_URL, SESSION, expectRouteRenders } from './helpers';

test.use({ baseURL: ADMIN_URL });

/** Every routed admin screen, grouped as in the three lazy modules of app.routes.ts. */
const SCREENS: Record<string, string[]> = {
  overview: ['/dashboard', '/reports', '/movies', '/theaters', '/showtimes', '/users', '/profile'],
  catalog: [
    '/age-restrictions', '/movie-types', '/memberships', '/user-types',
    '/holidays', '/news', '/templates', '/promotion-campaigns',
  ],
  operations: [
    '/invoices', '/comments', '/audit-log',
    '/promotion-programs', '/splash-banners',
  ],
};

test.describe('CinemaAdmin: every screen loads for an admin', () => {
  test.use({ storageState: SESSION.admin });

  for (const [group, routes] of Object.entries(SCREENS)) {
    for (const route of routes) {
      test(`${group}: ${route}`, async ({ page }) => {
        await expectRouteRenders(page, route);
      });
    }
  }
});

test.describe('CinemaAdmin: theater management', () => {
  test.use({ storageState: SESSION.admin });

  test('theater list opens a detail page with tabs', async ({ page }) => {
    await page.goto('/theaters');
    // The row's detail button (chevron), not a link: the list navigates in code.
    const link = page.locator('button').filter({ has: page.locator('mat-icon:text-is("chevron_right")') }).first();
    await expect(link, 'the seeded theaters are listed').toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/theaters\/[^/]+/);
    await expect(page.locator('[role="tab"]').first()).toBeVisible();
  });

  test('movie list opens the cast page with a save bar', async ({ page }) => {
    await page.goto('/movies');
    const link = page.locator('a[href^="/movies/"][href$="/cast"]').first();
    await expect(link, 'the seeded movies are listed').toBeAttached({ timeout: 10_000 });
    const href = await link.getAttribute('href');
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator('.cast-savebar')).toBeVisible();
  });
});
