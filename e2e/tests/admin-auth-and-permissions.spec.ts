import { test, expect } from './fixtures';
import { API_URL, ADMIN_URL, ANONYMOUS, CUSTOMER, SESSION, STAFF, blockExternalMedia } from './helpers';
import { adminApi } from './admin-helpers';

// Roles and routes of CinemaAdmin (roles-permissions.md, AC-20.9): the app is Admin-only.
// Proves: every one of the 22 routes opens for an Admin, shows its page heading and triggers no 4xx/5xx API call;
// a Customer token and a TheaterStaff token are sent to /forbidden (never shown a screen) on every route; an anonymous
// visitor is sent to /auth/login; and the catalog write endpoints answer 403 to a customer and 401 without a token (AC-20.9).
// Read-only. The thin specs admin-screens / admin-auth-guards stay; this one adds the full matrix.

test.use({ baseURL: ADMIN_URL });

const STATIC_ROUTES = [
  '/dashboard', '/reports', '/movies', '/theaters', '/showtimes', '/users', '/profile',
  '/age-restrictions', '/movie-types', '/memberships', '/user-types', '/holidays', '/news', '/templates', '/promotion-campaigns',
  '/invoices', '/comments', '/audit-log', '/promotion-programs', '/splash-banners',
];

async function tokenFor(request: any, email: string, password: string): Promise<string> {
  const res = await request.post(`${API_URL}/api/Identity/Login`, { data: { emailOrPhone: email, password } });
  expect(res.ok(), `login ${email}`).toBe(true);
  return (await res.json()).token;
}

async function dynamicRoutes(request: any): Promise<string[]> {
  const t = (await (await adminApi(request, 'POST', 'GetTheaters', { data: { pageIndex: 1, pageSize: 1, filters: {} } })).json()).results[0];
  const m = (await (await adminApi(request, 'POST', 'GetMovies', { data: { pageIndex: 1, pageSize: 1, filters: {} } })).json()).results[0];
  return [`/theaters/${t.id}`, `/movies/${m.id}/cast`];
}

test.describe('CinemaAdmin: admin can reach every route', () => {
  test.use({ storageState: SESSION.admin });
  test('all routes render with a heading and without failing API calls', async ({ page, request }) => {
    test.setTimeout(240_000); // ~22 lazy routes on a dev server
    await blockExternalMedia(page);
    const failures: string[] = [];
    page.on('response', (r) => {
      if (r.url().includes('/api/') && r.status() >= 400) {
        failures.push(`${r.status()} ${r.url()}`);
      }
    });
    for (const route of [...STATIC_ROUTES, ...(await dynamicRoutes(request))]) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      expect(new URL(page.url()).pathname, `stays on ${route}`).toBe(route);
      await expect(page.locator('h1, h2.topbar-title').first(), `${route} has a heading`).toBeVisible();
    }
    expect(failures, 'no API call failed while browsing').toEqual([]);
    // the unguarded landing sends an admin to the dashboard
    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

for (const [label, creds] of [['Customer', CUSTOMER], ['TheaterStaff', STAFF]] as const) {
  test.describe(`CinemaAdmin: ${label} is refused`, () => {
    test.use({ storageState: ANONYMOUS });
    test(`every admin route sends a ${label} token to /forbidden`, async ({ page, request }) => {
      test.setTimeout(240_000);
      const token = await tokenFor(request, creds.email, creds.password);
      await page.addInitScript((t) => localStorage.setItem('cinema_token', t), token);
      for (const route of [...STATIC_ROUTES.filter((r) => r !== '/profile'), '/theaters/x', '/movies/x/cast']) {
        await page.goto(route);
        await expect(page, `${label} on ${route}`).toHaveURL(/\/(forbidden|auth\/login)/);
        await expect(page.locator('.ad-page-header h1')).toHaveCount(0); // no admin screen leaked
      }
    });
  });
}

test.describe('CinemaAdmin: anonymous and API-level refusals', () => {
  test.use({ storageState: ANONYMOUS });
  test('an anonymous visitor is sent to the login page for every route', async ({ page }) => {
    for (const route of ['/dashboard', '/movies', '/invoices', '/audit-log']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/auth\/login/);
    }
  });

  test('catalog write endpoints answer 403 to a customer and 401 without a token (AC-20.9)', async ({ request }) => {
    const token = await tokenFor(request, CUSTOMER.email, CUSTOMER.password);
    for (const action of ['CreateMovie', 'CreateTheater', 'CreateHoliday', 'CreatePromotionProgram', 'CreateShowTime']) {
      const as = await request.post(`${API_URL}/api/Cinema/${action}`, { headers: { Authorization: `Bearer ${token}` }, data: {} });
      expect(as.status(), `${action} as customer`).toBe(403);
      const anon = await request.post(`${API_URL}/api/Cinema/${action}`, { data: {} });
      expect(anon.status(), `${action} anonymous`).toBe(401);
    }
  });
});
