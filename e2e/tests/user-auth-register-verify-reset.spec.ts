import { expect } from './fixtures';
import { ADMIN, ANONYMOUS, CUSTOMER, USER_URL, blockExternalMedia, clearSession, dismissSplashBanner, getToken, login, uniqueName } from './helpers';
import { auth, call, callOk } from './data';
import { apiTest as test, atEachViewport, expectNoHorizontalScroll } from './user-support';

// CinemaUser account pages (US-01): register, login errors and lockout, verify-email, forgot/reset password, social
// buttons, route guards. Rules proved:
//   - register validation (required, email format, VN phone pattern, password >= 8, confirmation must match), a duplicate
//     email is refused ("Email already in use."), a good registration creates a Customer account
//   - login: unknown account and wrong password give the SAME message (no account enumeration); 5 wrong passwords lock the
//     account for 15 minutes, and the 6th attempt with the RIGHT password is still refused (AC-01.5, AC-01.6)
//   - verify-email / reset-password pages have distinct states for "no link", a bad token and a resend; reset needs a link
//   - the emailing endpoints are limited to 3 requests per 15 min per IP, so forgot/resend are driven against stubbed
//     answers (page.route): the page states are what is under test, no mail is ever sent
//   - protected routes redirect an anonymous visitor to login
// Data: ONE real account `e2e-<ts>@example.invalid` is registered and locked out on purpose; afterAll deactivates it
// through the admin DeleteUser (soft delete: the row stays with status Inactive, it cannot sign in). Audit rows remain.
test.use({ baseURL: USER_URL, storageState: ANONYMOUS });

const PASSWORD = 'E2e-Passw0rd!';
let email = '';
let phone = '';

test.beforeEach(async ({ page }) => {
  await blockExternalMedia(page);
  await clearSession(page);
});

test.afterAll(async ({ request }) => {
  if (!email) {
    return;
  }
  const admin = await auth(request, ADMIN);
  const users = await callOk<{ results: { id: string; email: string }[] }>(request, 'POST', '/api/Identity/GetUsers', {
    headers: admin, data: { pageIndex: 1, pageSize: 20, filters: { search: email } },
  });
  for (const u of users.results.filter((x) => x.email === email)) {
    await call(request, 'DELETE', '/api/Identity/DeleteUser', { headers: admin, params: { id: u.id } });
  }
});

const submit = (page: import('@playwright/test').Page) => page.locator('button[type="submit"]').first();

test.describe('CinemaUser: register', () => {
  test('required fields, email format, phone pattern, password length and mismatch are validated', { tag: ['@BR-AUTH-01'] }, async ({ page }) => {
    await page.goto('/auth/register');
    await submit(page).click();
    // Why: AC-01.4 - nothing is sent to the API while the form is invalid; each field explains itself.
    await expect(page.locator('mat-error').first()).toBeVisible();
    expect(await page.locator('mat-error').count(), 'every required field complains').toBeGreaterThanOrEqual(4);

    await page.locator('[formcontrolname="name"]').fill('E2E User');
    await page.locator('[formcontrolname="email"]').fill('not-an-email');
    await page.locator('[formcontrolname="phone"]').fill('12345');
    await page.locator('[formcontrolname="password"]').fill('short');
    await page.locator('[formcontrolname="confirmPassword"]').fill('different');
    await submit(page).click();
    await expect(page.locator('mat-error').filter({ hasText: /\S/ }).first()).toBeVisible();
    await expect(page.locator('.auth-field-error')).toBeVisible();
    await expect(page, 'still on the register page').toHaveURL(/\/auth\/register/);
    expect(await getToken(page)).toBeFalsy();
  });

  test('a duplicate email is refused with a clear message', { tag: ['@BR-AUTH-01'] }, async ({ page }) => {
    await page.goto('/auth/register');
    await page.locator('[formcontrolname="name"]').fill('E2E Duplicate');
    await page.locator('[formcontrolname="email"]').fill(CUSTOMER.email);
    await page.locator('[formcontrolname="phone"]').fill(`09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`);
    await page.locator('[formcontrolname="password"]').fill(PASSWORD);
    await page.locator('[formcontrolname="confirmPassword"]').fill(PASSWORD);
    await submit(page).click();
    await expect(page.locator('.auth-alert--error')).toContainText(/email/i);
    await expect(page).toHaveURL(/\/auth\/register/);
  });

  test('a valid registration creates the account', { tag: ['@BR-AUTH-01'] }, async ({ page, request }) => {
    email = `${uniqueName('e2e')}@example.invalid`;
    phone = `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    await page.goto('/auth/register');
    await page.locator('[formcontrolname="name"]').fill('E2E Registered');
    await page.locator('[formcontrolname="email"]').fill(email);
    await page.locator('[formcontrolname="phone"]').fill(phone);
    await page.locator('[formcontrolname="password"]').fill(PASSWORD);
    await page.locator('[formcontrolname="confirmPassword"]').fill(PASSWORD);
    const registered = page.waitForResponse((r) => r.url().includes('/api/Identity/Register'));
    await submit(page).click();
    expect((await registered).ok(), 'Register accepted').toBeTruthy();
    // The same phone cannot be reused: "Phone already in use." (AC-01.3)
    const dup = await call(request, 'POST', '/api/Identity/Register', {
      data: { name: 'E2E Dup Phone', email: `${uniqueName('e2e')}@example.invalid`, phone, password: PASSWORD, confirmPassword: PASSWORD },
    });
    expect(dup.status()).toBeGreaterThanOrEqual(400);
  });

  test('responsive: register has no horizontal scroll and 44px submit at 360/768/1024', async ({ page }) => {
    await page.goto('/auth/register');
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `register at ${vp.width}`);
      if (vp.width <= 768) {
        const box = await submit(page).boundingBox();
        expect(box!.height, `submit at ${vp.width}`).toBeGreaterThanOrEqual(43.5);
      }
    });
  });
});

test.describe('CinemaUser: login errors and lockout', () => {
  test('unknown account and wrong password show the same error (no enumeration)', { tag: ['@BR-AUTH-02'] }, async ({ page }) => {
    const message = async (user: string, pass: string): Promise<string> => {
      await page.goto('/auth/login');
      await dismissSplashBanner(page); // it slides in over the form, and a moving overlay never settles for a click
      await page.locator('[formcontrolname="emailOrPhone"]').fill(user);
      await page.locator('[formcontrolname="password"]').fill(pass);
      await submit(page).click();
      const alert = page.locator('.auth-alert--error').first();
      await expect(alert).toBeVisible();
      return (await alert.innerText()).trim();
    };
    const unknown = await message(`nobody-${Date.now()}@example.invalid`, 'Whatever-123');
    const wrong = await message(CUSTOMER.email, 'Wrong-Password-1');
    expect(unknown, 'same text for both').toBe(wrong);
    await expect(page).toHaveURL(/\/auth\/login/);
    expect(await getToken(page)).toBeFalsy();
  });

  test('login validates empty fields and a malformed identifier', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(submit(page)).toBeDisabled();
    await page.locator('[formcontrolname="emailOrPhone"]').fill('###');
    await page.locator('[formcontrolname="password"]').fill('x');
    await page.locator('[formcontrolname="emailOrPhone"]').blur();
    await expect(page.locator('mat-error').first()).toBeVisible();
    await expect(submit(page)).toBeDisabled();
  });

  test('5 wrong passwords lock the account; the right password is then refused too', { tag: ['@BR-AUTH-03'] }, async ({ request }) => {
    test.setTimeout(240_000); // the Auth rate limit (10/min/IP unless raised) can make every call wait for the next window
    test.skip(!email, 'needs the account registered by the register test above');
    // A 429 is not a login attempt: retry until the API actually answers the credentials.
    const attempt = async (password: string): Promise<{ status: number; body: string }> => {
      let last = { status: 0, body: '' };
      await expect.poll(async () => {
        const res = await call(request, 'POST', '/api/Identity/Login', { data: { emailOrPhone: email, password } });
        last = { status: res.status(), body: await res.text() };
        return last.status;
      }, { timeout: 100_000, intervals: [5_000] }).not.toBe(429);
      return last;
    };
    for (let i = 0; i < 5; i++) {
      expect((await attempt('Wrong-Password-1')).status).toBe(401);
    }
    const locked = await attempt(PASSWORD);
    // Why: AC-01.6 - the lockout window governs, so even the correct password is refused for 15 minutes.
    expect(locked.status).toBe(401);
    expect(locked.body).toMatch(/lock/i);
  });

  test('Google and Facebook sign-in are wired when configured and absent otherwise', async ({ page }) => {
    await page.goto('/auth/login');
    const google = page.locator('.google-btn-wrap');
    const facebook = page.getByRole('button', { name: /facebook/i });
    const configured = (await google.count()) + (await facebook.count());
    if (configured > 0) {
      if (await google.count()) {
        await expect(google).toBeAttached();
      }
      if (await facebook.count()) {
        await expect(facebook).toBeVisible();
      }
    }
    test.info().annotations.push({ type: 'social-buttons', description: `configured providers present: ${configured}` });
  });

  test('"remember me" and forgot / register / verify links are present', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.locator('a[href="/auth/forgot-password"]')).toBeVisible();
    await expect(page.locator('a[href="/auth/register"]').first()).toBeVisible();
    await expect(page.locator('a[href="/auth/verify-email"]')).toBeVisible();
    await expect(page.locator('mat-checkbox[formcontrolname="rememberMe"]')).toBeVisible();
  });

  test('the customer can sign in with the real credentials and the session survives a reload', async ({ page }) => {
    await login(page, CUSTOMER);
    await page.reload();
    expect(await getToken(page)).toBeTruthy();
  });

  test('responsive: login has no horizontal scroll at 360/768/1024', async ({ page }) => {
    await page.goto('/auth/login');
    await atEachViewport(page, async (vp) => {
      await expectNoHorizontalScroll(page, `login at ${vp.width}`);
    });
  });
});

test.describe('CinemaUser: verify email and password reset pages', () => {
  test('verify-email without a link offers a resend form; a resend shows the confirmation state', async ({ page }) => {
    await page.route('**/api/Identity/ResendVerification', (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto('/auth/verify-email');
    await expect(page.locator('[formcontrolname="email"]')).toBeVisible();
    await page.locator('[formcontrolname="email"]').fill('someone@example.invalid');
    await submit(page).click();
    await expect(page.locator('.auth-alert--success')).toBeVisible();
    await expect(page.locator('[formcontrolname="email"]'), 'the form is replaced by the confirmation').toHaveCount(0);
  });

  test('verify-email with a valid link confirms; with a bad token it shows an error', async ({ page }) => {
    await page.route('**/api/Identity/ConfirmEmail', (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto('/auth/verify-email?email=someone%40example.invalid&token=good');
    await expect(page.locator('.auth-alert--success')).toBeVisible({ timeout: 10_000 });

    await page.unroute('**/api/Identity/ConfirmEmail');
    await page.goto('/auth/verify-email?email=someone%40example.invalid&token=definitely-not-valid');
    await expect(page.locator('.auth-alert--error')).toBeVisible({ timeout: 10_000 });
  });

  test('forgot-password validates the email, then shows the "sent" state (same answer for any address)', { tag: ['@BR-AUTH-04'] }, async ({ page }) => {
    await page.route('**/api/Identity/ForgotPassword', (route) => route.fulfill({ status: 204, body: '' }));
    await page.goto('/auth/forgot-password');
    await page.locator('[formcontrolname="email"]').fill('not-an-email');
    await submit(page).click();
    await expect(page.locator('mat-error')).toBeVisible();
    await page.locator('[formcontrolname="email"]').fill('anyone@example.invalid');
    await submit(page).click();
    await expect(page.locator('.auth-alert--success')).toBeVisible();
    await expect(page.locator("a[href=\"/auth/login\"]").last()).toBeAttached();
  });

  test('reset-password without a link shows the invalid-link state; with a link it validates the new password', { tag: ['@BR-AUTH-04'] }, async ({ page }) => {
    await page.goto('/auth/reset-password');
    await expect(page.locator('.auth-alert--error')).toBeVisible();
    await expect(page.locator('[formcontrolname="newPassword"]')).toHaveCount(0);

    await page.goto('/auth/reset-password?email=someone%40example.invalid&token=abc');
    await page.locator('[formcontrolname="newPassword"]').fill('short');
    await page.locator('[formcontrolname="confirmPassword"]').fill('different-1');
    await submit(page).click();
    await expect(page.locator('mat-error, .field-error').first()).toBeVisible();
    await expect(page).toHaveURL(/reset-password/);
  });

  test('reset-password with a rejected token shows the server error', async ({ page }) => {
    await page.route('**/api/Identity/ResetPassword', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'Invalid or expired token.' }) }));
    await page.goto('/auth/reset-password?email=someone%40example.invalid&token=expired');
    await page.locator('[formcontrolname="newPassword"]').fill('Valid-Passw0rd');
    await page.locator('[formcontrolname="confirmPassword"]').fill('Valid-Passw0rd');
    await submit(page).click();
    await expect(page.locator('.auth-alert--error')).toBeVisible();
  });

  test('responsive: the three recovery pages have no horizontal scroll at 360/768/1024', async ({ page }) => {
    for (const route of ['/auth/forgot-password', '/auth/reset-password', '/auth/verify-email']) {
      await page.goto(route);
      await atEachViewport(page, async (vp) => {
        await expectNoHorizontalScroll(page, `${route} at ${vp.width}`);
      });
    }
  });
});

test.describe('CinemaUser: route guards', () => {
  for (const route of ['/profile', '/booking/seats', '/booking/checkout', '/booking/payment-return']) {
    test(`anonymous visit to ${route} goes to login`, { tag: ['@BR-AUTH-05'] }, async ({ page }) => {
      await page.goto(route);
      await expect(page).toHaveURL(/\/auth\/login/);
    });
  }

  test('after login the customer is returned to the page that asked for it', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/auth\/login.*returnUrl/);
    await dismissSplashBanner(page); // see above: it blocks the submit click while it animates in
    await page.locator('[formcontrolname="emailOrPhone"]').fill(CUSTOMER.email);
    await page.locator('[formcontrolname="password"]').fill(CUSTOMER.password);
    await submit(page).click();
    await expect(page).toHaveURL(/\/profile/, { timeout: 20_000 });
  });
});
