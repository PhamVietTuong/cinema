import { test, expect } from './fixtures';
import { ADMIN, ANONYMOUS, CUSTOMER, SESSION, STAFF, STAFF_URL, blockExternalMedia, clearSession, getToken, login } from './helpers';
import { STAFF_THEATER_SESSION, ensureStaffTheaterSession, forceEnglish, forgetTheater, staffUser, theaterPicker } from './staff-helpers';

// CinemaStaff: sign-in, home and profile (features.md "Login", "Home"; routes /auth/login, /login, /home, /profile, **).
//
// Business rules proven here:
//  · Only Admin and TheaterStaff may use the staff app (roles-permissions s3/s4): a customer who signs in with the
//    right password is still turned away and never keeps a session.
//  · A theater-staff account is pinned to ONE theater (JWT theaterId) and has no theater picker; an Admin has no theater
//    of his own and must pick one in the topbar (TheaterContextService), the choice survives a reload.
//  · A failed login is the same message for unknown account and wrong password (AC-01.5) and stores no token.
//
// Data: none created. Logins through the real form: 5 per run (limit 10 per minute per IP), the saved admin session is
// reused everywhere else. Leaves nothing behind.

test.use({ baseURL: STAFF_URL });

test.beforeAll(async () => {
  await ensureStaffTheaterSession();
});

test.describe('CinemaStaff: login', () => {
  test.use({ storageState: ANONYMOUS });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('the login screen renders the staff brand and the form', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.locator('cl-login-form')).toBeVisible();
    await expect(page.locator('[formcontrolname="emailOrPhone"]')).toBeVisible();
    await expect(page.locator('[formcontrolname="password"]')).toHaveAttribute('type', 'password');
    await expect(page.getByRole('heading', { name: /staff login/i })).toBeVisible();
  });

  test('the password can be revealed and hidden again', async ({ page }) => {
    await page.goto('/auth/login');
    const password = page.locator('[formcontrolname="password"]');
    await password.fill('Secret@123');
    await page.getByRole('button', { name: /show password/i }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: /hide password/i }).click();
    await expect(password).toHaveAttribute('type', 'password');
  });

  test('an anonymous visitor is sent to login from every guarded route', async ({ page }) => {
    for (const route of ['/home', '/gate', '/pos', '/schedule', '/incidents', '/reports', '/audit-log', '/profile']) {
      await page.goto(route);
      await expect(page, `${route} must not be reachable without a session`).toHaveURL(/\/auth\/login/);
    }
  });

  test('an unknown URL falls back to login (anonymous)', async ({ page }) => {
    await page.goto('/this-route-does-not-exist');
    await expect(page).toHaveURL(/\/auth\/login/);
  });

  test('/login is an alias of /auth/login', async ({ page }) => {
    await page.goto('/login');
    await expect(page).toHaveURL(/\/auth\/login$/);
  });

  test('a wrong password shows an error and stores no token', { tag: ['@BR-AUTH-01'] }, async ({ page }) => {
    await page.goto('/auth/login');
    await page.locator('[formcontrolname="emailOrPhone"]').fill(ADMIN.email);
    await page.locator('[formcontrolname="password"]').fill('Definitely-Wrong-1');
    await page.locator('button[type="submit"]').first().click();
    // Same message for an unknown account and a wrong password (AC-01.5): nothing tells an attacker which one it was.
    await expect(page.locator('.login-error')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);
    expect(await getToken(page), 'a failed login must not store a JWT').toBeNull();
  });

  test('an empty form cannot be submitted into a session', async ({ page }) => {
    await page.goto('/auth/login');
    await page.locator('button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/auth\/login/);
    expect(await getToken(page)).toBeNull();
  });

  test('a customer account is rejected by the staff app even with the right password', { tag: ['@BR-STAFF-06'] }, async ({ page }) => {
    await page.goto('/auth/login');
    await page.locator('[formcontrolname="emailOrPhone"]').fill(CUSTOMER.email);
    await page.locator('[formcontrolname="password"]').fill(CUSTOMER.password);
    await page.locator('button[type="submit"]').first().click();
    // The shell shows the "not a staff account" notice instead of entering the app.
    await expect(page.locator('.login-notice')).toBeVisible();
    await expect(page.locator('.login-notice')).toContainText(/not a theater staff account/i);
    // And the guard agrees if the customer types a staff URL by hand.
    await page.goto('/home');
    await expect(page).toHaveURL(/\/(forbidden|auth\/login)/);
  });

  test('an Admin signs in and lands on /home with a theater picker', async ({ page }) => {
    await login(page, ADMIN);
    await expect(page).toHaveURL(/\/home/);
    await expect(theaterPicker(page)).toBeVisible();
  });

  test('a theater-staff account signs in, lands on /home and has NO theater picker', { tag: ['@BR-STAFF-05'] }, async ({ page }) => {
    await login(page, STAFF);
    await expect(page).toHaveURL(/\/home/);
    await expect(page.locator('select.ad-input')).toHaveCount(0);
  });
});

test.describe('CinemaStaff: home as an Admin', () => {
  test.use({ storageState: SESSION.staff });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('"/" redirects to /home and the sidebar lists every staff tool', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/home$/);
    const nav = page.locator('nav.nav');
    for (const route of ['/home', '/gate', '/reports', '/audit-log', '/schedule', '/incidents', '/pos']) {
      await expect(nav.locator(`a[href="${route}"]`), `sidebar link ${route}`).toBeVisible();
    }
  });

  test('an Admin with no theater chosen is asked to pick one, then the greeting names it', async ({ page }) => {
    await forgetTheater(page);
    await page.goto('/home');
    await expect(page.getByRole('heading', { name: /hello, admin/i })).toBeVisible();
    await expect(page.getByText(/pick a theater in the top bar/i)).toBeVisible();

    const picker = theaterPicker(page);
    const options = picker.locator('option:not([value=""])');
    await expect(options.first()).toBeAttached();
    const firstValue = (await options.first().getAttribute('value')) as string;
    const firstName = ((await options.first().getAttribute('title')) as string).trim();
    await picker.selectOption(firstValue);
    await expect(page.getByText(`You are working at ${firstName}.`)).toBeVisible();

    // The pick is remembered (localStorage), so a reload does not ask again.
    await page.reload();
    await expect(page.getByText(`You are working at ${firstName}.`)).toBeVisible();
    await expect(theaterPicker(page)).toHaveValue(firstValue);
  });

  test('the sidebar profile link opens /profile with the account card', async ({ page }) => {
    await page.goto('/home');
    await page.locator('a.profile').click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.locator('h1.ad-h1')).toHaveText(/my profile/i);
    const main = page.getByRole('main');
    await expect(main.getByText(ADMIN.email)).toBeVisible();
    await expect(main.locator('p.muted').filter({ hasText: /^Admin$/ })).toBeVisible();
  });

  test('logout clears the session and returns to login', async ({ page }) => {
    await page.goto('/home');
    await page.locator('button.logout').click();
    await expect(page).toHaveURL(/\/auth\/login/);
    expect(await getToken(page), 'logout must drop the JWT').toBeNull();
    // A guarded route is closed again.
    await page.goto('/home');
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});

test.describe('CinemaStaff: home and profile as theater staff', () => {
  test.use({ storageState: STAFF_THEATER_SESSION });

  test.beforeEach(async ({ page }) => {
    await blockExternalMedia(page);
    await forceEnglish(page);
  });

  test('home greets the staff member and names the pinned theater', { tag: ['@BR-STAFF-05'] }, async ({ page }) => {
    await page.goto('/home');
    await expect(page.getByRole('heading', { name: /hello, theater staff/i })).toBeVisible();
    await expect(page.getByText(/you are working at .+\./i)).toBeVisible();
    // The theater is not chosen, it is the account's: the picker does not exist.
    await expect(page.locator('select.ad-input')).toHaveCount(0);
  });

  test('profile shows the account and the theater card (name, address)', async ({ page }) => {
    await page.goto('/profile');
    const main = page.getByRole('main');
    await expect(main.getByText(STAFF.email)).toBeVisible();
    await expect(main.locator('p.muted').filter({ hasText: /^TheaterStaff$/ })).toBeVisible();
    await expect(main.getByText(/^Cinema:\s+.+/)).toBeVisible();
  });

  test('the sidebar hides reports and the audit log for theater staff', { tag: ['@BR-STAFF-04'] }, async ({ page }) => {
    await page.goto('/home');
    const nav = page.locator('nav.nav');
    for (const route of ['/home', '/gate', '/schedule', '/incidents', '/pos']) {
      await expect(nav.locator(`a[href="${route}"]`), `sidebar link ${route}`).toBeVisible();
    }
    for (const route of ['/reports', '/audit-log']) {
      await expect(nav.locator(`a[href="${route}"]`), `${route} is Admin only`).toHaveCount(0);
    }
  });

  test('the account really belongs to a theater (JWT claim visible in the session)', async () => {
    expect(staffUser().theaterId, 'theater staff must be assigned to a theater').toBeTruthy();
    expect(staffUser().userTypeName).toBe('TheaterStaff');
  });

  test('clearSession then guarded route sends the staff member back to login', async ({ page }) => {
    await clearSession(page);
    await page.goto('/home');
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});
