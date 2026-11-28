# Cinema E2E tests

Playwright tests against a **real** stack — API + DB + the three Angular apps, no mocks. Same layout as
`augure-fe/e2e`: flat `tests/` folder, one shared `tests/helpers.ts`, a `global-setup.ts` that fails fast
when something is down, one chromium project (plus Firefox/WebKit/mobile when `E2E_COMPAT=1`).

CI runs exactly this suite in the `E2E (Playwright)` job of `.github/workflows/ci.yml`. The steps below mirror that
job; if the two ever disagree, the workflow is the truth.

## Prerequisites (mirror of the CI job)

All four services must run on the **same** dev DB. Node 22.12.0 is required for the apps; never run `nvm use` on
Windows (UAC dialog) — put it on `PATH` instead: `$env:PATH = "$env:APPDATA\nvm\v22.12.0;$env:PATH"`.

**1. Database** — apply the scripts in this order (`-I` quoted identifiers, `-b` fail on error, `-f 65001` for the
Vietnamese `N'...'` literals):

```bash
cd cinemabe
for s in create_db upgrade_db insert_db; do sqlcmd -C -I -b -S <server> -d Cinema -f 65001 -i sql/$s.sql; done
sqlcmd -C -I -b -S <server> -d Cinema -f 65001 -i ../e2e/sql/seed-future-showtime.sql   # see below
dotnet run --project Cinema/2-Business/Cinema.Business.Tests                            # seeds admin@/user@ accounts
```

`seed-future-showtime.sql` moves every showtime that has already started to the same time tomorrow. `insert_db.sql`
builds its showtime grid relative to the day it was written, and the booking spec **fails** (never skips) without an
upcoming showtime, so re-run it whenever the suite starts failing there. It rewrites showtime history: use it on a
throw-away e2e database only.

**2. API** (http://localhost:5102), with the settings the suite relies on:

```bash
# from cinemabe/
export RateLimiting__AuthPermitLimit=1000            # the suite signs in ~16 times; the default is 10/min per IP
export Payments__EnableSandbox=true                  # Sandbox gateway is off outside Development by default
export Payments__VnPay__TmnCode=CIE2ETMN             # throw-away merchant for the IPN contract specs
export Payments__VnPay__HashSecret=ci-only-vnpay-hash-secret-0123456789
dotnet run --project Cinema/1-Service/Cinema.Service.WebApiHost
```

**3. Apps** (from `cinemafe/`) — all three, because `global-setup.ts` checks and signs in to each:

```bash
npx ng build CinemaLib
npx ng serve CinemaAdmin --port 4201
npx ng serve CinemaUser  --port 4202
npx ng serve CinemaStaff --port 4203
```

**4. Environment for the suite** — export the same VNPay secret the API runs with:

```bash
export E2E_VNPAY_HASH_SECRET=ci-only-vnpay-hash-secret-0123456789
```

Without it `api-payment-callback.spec.ts` skips locally and **fails** when `CI` is set.

Accounts (override with `E2E_{ADMIN,USER,STAFF}_{EMAIL,PASSWORD}`):

| Role | Default | Source / used by |
|---|---|---|
| Admin | `admin@cinema.vn` / `Admin@123` | `dotnet run --project Cinema/2-Business/Cinema.Business.Tests`; also the saved session for **all CinemaStaff screens** (`STAFF_APP_ROLES` includes Admin) |
| Customer | `khach01@cinema.vn` / `Khach01@123` | `cinemabe/sql/insert_db.sql` |
| Theater staff | `staff@cinema.vn` / `Staff@123` | seed (needs a theater); only the CinemaStaff login test uses it |

## Run

```bash
cd e2e
npm install
npx playwright install chromium
npm test                  # everything (list reporter)
npm run test:api          # one area: api- / user- / admin- / staff- spec prefix
npm run test:smoke        # @smoke   — stack is alive
npm run test:sanity       # @sanity  — narrow re-check after a fix
npm run test:a11y         # @a11y    — axe-core WCAG 2.1 A/AA
npm run test:security     # api-security-fuzz
npm run test:compat       # E2E_COMPAT=1, @smoke on Firefox/WebKit/mobile (npx playwright install firefox webkit)
npx playwright test -g "gate"
# HTML report (there is no `report` script; CI adds the html + github reporters):
npx playwright test --reporter=list,html && npx playwright show-report
```

Point at other hosts with `CINEMA_API_URL`, `CINEMA_USER_URL`, `CINEMA_ADMIN_URL`, `CINEMA_STAFF_URL`.

## Layout

| File | Covers |
|---|---|
| `tests/smoke.spec.ts` | `@smoke`: API liveness, each app boots, customer login form, no horizontal scroll |
| `tests/a11y-axe.spec.ts` | `@a11y`: axe-core on key pages; serious/critical violations fail except `KNOWN_BACKLOG` |
| `tests/api-public-catalog.spec.ts` | health, `GetMovies` / `GetTheaters` paging, validation |
| `tests/api-auth.spec.ts` | login, 401 / 403 on admin endpoints |
| `tests/api-payment-callback.spec.ts` | VNPay IPN contract: bad signature gives 200 + `97`, signed unknown order gives 200 + `01` (needs `E2E_VNPAY_HASH_SECRET` = the API's `Payments:VnPay:HashSecret`) |
| `tests/api-security-fuzz.spec.ts` | fuzzing of public endpoints and the IPN, access control (IDOR / privilege), forged tokens |
| `tests/user-auth.spec.ts` | CinemaUser login/register/reset pages, route guards |
| `tests/user-discover.spec.ts` | home, movies, theaters, promotions, membership, chatbot |
| `tests/user-profile-booking.spec.ts` | profile, session persistence, showtime → seat map (needs an upcoming showtime) |
| `tests/admin-auth-guards.spec.ts` | CinemaAdmin login, guards, non-admin refusal |
| `tests/admin-screens.spec.ts` | every routed admin screen + theater detail |
| `tests/staff-auth-screens.spec.ts` | CinemaStaff login, guards, every screen |
| `tests/helpers.ts` | URLs, accounts, `login`, session helpers, `expectRouteRenders`, `bearer` |
| `global-setup.ts` | reachability checks + one saved login per app (`.auth/`, git-ignored) |
| `sql/seed-future-showtime.sql` | moves past showtimes to tomorrow (idempotent; throw-away DB only) |

Run `npx playwright test --list` for the current test count.

## Notes

- Serial (`workers: 1`): specs share one dev DB.
- `/api/Identity/Login` allows 10 requests/min per IP unless `RateLimiting__AuthPermitLimit` is raised (above), so specs
  that only need "a signed-in user" reuse the session saved by `global-setup.ts`
  (`test.use({ storageState: SESSION.admin })`) instead of logging in per test.
- A few specs skip when the data they browse is not seeded (admin theater/movie detail, user movie detail). The booking
  spec and the VNPay spec (in CI) deliberately fail instead of skipping, so a broken flow is never hidden.
- Out of scope: real payment-gateway round trips (VNPay needs a public callback URL), and any spec that pays through
  the Sandbox gateway (the switch is on in CI but no spec uses it yet).
