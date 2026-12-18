import { defineConfig, devices } from '@playwright/test';

// The API reads every showtime date as theater time (BusinessCalendar: Asia/Ho_Chi_Minh), whatever zone the server is in. The specs build
// "today at 20:00" with the JavaScript Date of the machine running them, so that machine must use the same clock: on a UTC CI runner a
// slot meant as 20:00 was 03:00 the next day for the API ("A showtime cannot be scheduled in the past", and the board showing another day).
// Set before any spec loads, in the main process and in every worker; the browser gets the same zone through `timezoneId` below.
export const THEATER_TIME_ZONE = 'Asia/Ho_Chi_Minh';
process.env.TZ = THEATER_TIME_ZONE;

// Real stack, no mocks. Prereqs (see e2e/README.md): SQL Server DB, cinema API on :5102,
// CinemaUser :4202, CinemaAdmin :4201, CinemaStaff :4203, all on the same dev DB.
//
// One chromium project (plus the compat projects when E2E_COMPAT=1); each spec file picks its app with `test.use({ baseURL })` (USER_URL /
// ADMIN_URL / STAFF_URL / API_URL from tests/helpers.ts). Override the targets via CINEMA_*_URL.
// Compatibility (cross-browser / cross-platform): the default run is chromium only so CI stays fast. Set
// E2E_COMPAT=1 (npm run test:compat) to also run on Firefox, WebKit (Safari engine) and mobile emulations.
const compat = process.env.E2E_COMPAT === '1';
// Demo helper: E2E_SLOWMO=<ms> inserts a delay between every Playwright action (clicks, fills, ...) so a live
// presentation is easy to follow. Not used by CI. The test timeout is widened to match, since a slowed-down run
// of a multi-step spec would otherwise exceed the default 30s.
const slowMo = process.env.E2E_SLOWMO ? Number(process.env.E2E_SLOWMO) : undefined;
const projects = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ...(compat
    ? [
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
        { name: 'mobile-safari', use: { ...devices['iPhone 14'] } },
      ]
    : []),
];

export default defineConfig({
  testDir: './tests',
  timeout: slowMo ? 120_000 : 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false, // shared dev DB — parallel runs would race on the same rows.
  workers: 1,
  // Locally a failure is a failure. On CI a test may be retried twice: the dev servers and the shared database occasionally hiccup in a
  // 15-minute run (a page that does not render in time), and the report then marks such a test `flaky` instead of failing the build.
  retries: process.env.CI ? 2 : 0,
  // The local dev API redirects http://localhost:5102 to its self-signed https endpoint; CI serves plain http.

  reporter: [['list']],
  globalSetup: require.resolve('./global-setup.ts'),
  use: {
    ignoreHTTPSErrors: true,
    timezoneId: THEATER_TIME_ZONE,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: slowMo ? { slowMo } : undefined,
  },
  projects,
});
