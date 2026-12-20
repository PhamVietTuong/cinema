# Writing e2e specs for this repo

Read this before adding or changing a spec. It is the contract that keeps the suite repeatable for the next person.
Style reference: `E:\augure\augure-fe\e2e\tests` (`aug-38-champion-challenger.spec.ts`, `aug-25-wizard-full-flow.spec.ts`).

## 1. One feature = one file

- File name: `<app>-<feature>.spec.ts` with the app prefix `user-`, `admin-`, `staff-` or `api-` (the `npm run test:<app>`
  scripts match on that prefix). Example: `user-booking-checkout.spec.ts`.
- One `test.describe('<App>: <feature>')` per file, tests inside in the order a person would do the feature.
- A feature already covered by a thin spec (`user-discover`, `admin-screens`, ...) keeps that file; the new, detailed
  spec is a separate file. Do not delete existing specs.

## 2. How a spec reads (detail is the point)

- Open the file with a comment block: what the feature is, which business rules (`docs/en/01-business/business-rules.md`)
  it proves, what data it needs and what it leaves behind.
- Walk a real flow with banner comments, like augure: `// ── Step 1 · Choose seats ──────`. Every assertion that is
  not obvious gets a one-line **why** (the rule, the bug it guards, the finding that made it necessary).
- Assert the outcome a user or the business cares about (a ticket exists, the seat is gone for the next person, a
  forbidden role is refused), not only "the page rendered". Cover the unhappy paths of the same feature too:
  validation errors, empty states, wrong role, expired or taken resources.
- Tag business-rule tests: `test('...', { tag: ['@BR-SEAT-01'] }, ...)`. Use `@smoke` / `@sanity` / `@a11y` only as
  `package.json` defines them.

## 3. Imports and fixtures

```ts
import { test, expect } from './fixtures';   // NOT '@playwright/test': fixtures.ts also records API + route coverage
import { USER_URL, SESSION, ... } from './helpers';
test.use({ baseURL: USER_URL });                  // each file picks its app
test.use({ storageState: SESSION.user });         // signed-in specs reuse the session saved by global-setup
```

- Anonymous specs use `storageState: ANONYMOUS`. Never log in through the form in a loop: the login endpoint allows
  10 requests per minute per IP.
- Third-party images stall `networkidle`: call `blockExternalMedia(page)` in `beforeEach` for UI specs.
- Shared helpers go in `tests/helpers.ts` (UI/session) or `tests/data.ts` (data set-up through the API). Add to them
  rather than copy-pasting; keep a helper app-agnostic.
- Prefer stable selectors in this order: role/label, `formcontrolname`, `data-testid`, a component selector such as
  `cl-seat-map`, then a class. Never depend on translated text alone (the apps are vi/en); if you must match text, use
  a regex covering both languages.

## 4. Data rules (the suite shares one dev database)

- **No raw SQL injection of fixtures.** Create data the way a user would, through the UI, or through the real API
  (`tests/data.ts`). Read-only SQL is not needed either.
- Every created name carries a unique marker: `uniqueName('e2e-movie')` => `e2e-movie-<timestamp>-<rand>`.
- **Clean up what you create** in `test.afterAll` / `finally` through the real delete/deactivate API or UI. If a thing
  cannot be deleted (invoices, audit rows), say so in the file header and keep it to the minimum.
- Never mutate seeded data other specs rely on (seeded movies, the `khach01` / `admin` / `staff` accounts, existing
  showtimes). Create your own and remove it.
- The suite never needs an upcoming showtime to exist beforehand: `tests/data.ts` creates one through the admin API
  (`createShowTime`) and removes it (`deleteShowTime`).
- Payments: the UI offers VNPay only, which redirects to a VNPay page we cannot drive. The honest flow is: click Pay,
  assert the redirect URL (host `sandbox.vnpayment.vn`, `vnp_Amount`, `vnp_TxnRef`), then deliver a **signed** IPN to
  `/api/Payment/PaymentCallback` (see `api-payment-callback.spec.ts` for the signing), then assert the return page.
  A browser redirect alone must never mark an invoice paid (callback-authoritative rule).

## 5. Code conventions (same as the app code)

- Every `if` / `for` / `while` / `try` body uses braces, even for one line.
- No `waitForTimeout` sleeps: wait on a condition (`expect(...).toBeVisible()`, `waitForResponse`, `expect.poll`).
- Dates and times are theater time: `playwright.config.ts` sets `TZ` and the browser `timezoneId` to `Asia/Ho_Chi_Minh` (the API's `BusinessCalendar`). Use the local `Date` getters for "today / tomorrow / 20:00"; `toISOString().slice(0, 10)` is the UTC day and can differ from the theater day, so avoid it for anything the API compares to a business date.
- Timeouts: default 30 s per test. Long flows call `test.setTimeout(...)` with a comment saying why.
- Responsive checks use `page.setViewportSize` at 360, 768 and 1024 px and assert no page-level horizontal scroll.
- Save screenshots to `E:\cinema\.local\tasks`, logs to `E:\cinema\.local\logs`. Never write into tracked folders.
- TypeScript must pass `npx tsc --noEmit` from `e2e/`.

## 6. Running your spec

Always through the lock wrapper so two people never run the suite on the shared DB at once:

```bash
cd e2e
export PATH="$APPDATA/nvm/v22.12.0:$PATH"        # Node 22; never run `nvm use` (UAC dialog)
node scripts/run-locked.mjs tests/user-booking-checkout.spec.ts
```

The wrapper also reads `E2E_VNPAY_HASH_SECRET` from the git-ignored dev config for the signed-IPN specs. Run a spec
twice in a row before calling it done: it must pass the second time on the data the first run left behind.

## 7. Coverage

- `npm run coverage` (`scripts/coverage.mjs`) compares the API actions and app routes recorded during runs with the
  controllers and route tables, so an untested endpoint or screen shows up as a gap.
- Features, business rules and user stories are tracked by hand, one file per area: `coverage/user.md`,
  `coverage/admin.md`, `coverage/staff.md`, `coverage/api.md`. Each is a table `| Item | Source | Spec | Status |`
  where Status is `Covered`, `Partial (why)` or `Gap (why)`. The agent or person who owns an area creates its file
  first (rows from `docs/en/02-product/features.md`, `docs/en/01-business/business-rules.md`, `docs/en/01-business/user-stories.md`
  and the app's route table) and keeps it current: change a row in the same change as its spec.
