# Cinema E2E tests

Playwright tests against a **real** stack — API + DB + the three Angular apps, no mocks. One feature = one spec file
(see [`AUTHORING.md`](AUTHORING.md)), same skeleton as `augure-fe/e2e`: flat `tests/` folder, one shared
`tests/helpers.ts`, a `global-setup.ts` that fails fast when something is down, one chromium project (plus
Firefox/WebKit/mobile when `E2E_COMPAT=1`).

**CI does not run this suite.** The `E2E (Playwright)` job was removed from `.github/workflows/ci.yml` on 2026-12-02 at the owner's
request (its failures, including flaky ones, sent a notification e-mail on every push). Run the suite locally before pushing a
change that touches booking, payment, staff or admin screens. The steps below are the set-up the removed job used. Run
`npx playwright test --list` for the current count (84 spec files and about 1,040 tests when this was written).

## Prerequisites (the CI e2e job was removed; this is the local setup)

All four services must run on the **same** dev DB. Node 22.12.0 is required for the apps; never run `nvm use` on
Windows (UAC dialog) — put it on `PATH` instead: `$env:PATH = "$env:APPDATA\nvm\v22.12.0;$env:PATH"`.

**1. Database** — apply the scripts in this order (`-I` quoted identifiers, `-b` fail on error, `-f 65001` for the
Vietnamese `N'...'` literals), then seed the accounts:

```bash
cd cinemabe
for s in create_db upgrade_db insert_db; do sqlcmd -C -I -b -S <server> -d Cinema -f 65001 -i sql/$s.sql; done
dotnet run --project Cinema/2-Business/Cinema.Business.Tests      # seeds admin@ / user@ / staff@ accounts
```

No showtime has to exist beforehand: every spec that needs one creates its own through the real admin API
(`tests/data.ts`: `createShowTime`, `buyTicketsViaApi`, ...) and removes it again.

On a freshly seeded database also clear the seeded showtime grid (the removed CI e2e job used to do this in a "Clear the seeded showtime grid" step):
`insert_db.sql` puts five screenings a day in every room for about three weeks and a room refuses two screenings closer than its
turnover time, so specs that need "a showtime in a free room right now" (gate, counter, reports) would find none. Use a
throw-away database for this (`DELETE FROM [ShowTime];` also removes the showtimes of any tickets sold on it); a dev database that
already has no future showtimes needs nothing. `tests/data.ts` (`createShowTime`, `moveShowTimeIntoPast`) reads what a room has
before it picks a time, so it also works next to existing showtimes, but only a room that is free at that time can be used.

**2. API** (http://localhost:5102), with the settings the suite relies on:

```bash
# from cinemabe/
export RateLimiting__AuthPermitLimit=1000            # the suite signs in many times; the default is 10/min per IP
export Payments__EnableSandbox=true                  # Sandbox gateway is off outside Development by default
export Payments__VnPay__TmnCode=CIE2ETMN             # throw-away merchant for the IPN contract specs
export Payments__VnPay__HashSecret=ci-only-vnpay-hash-secret-0123456789
# NO real e-mail: the suite creates many accounts and bookings and every payment sends a "payment successful" mail. Against a dev
# config with Smtp:Host set that is hundreds of REAL mails (and bounces into the sender's inbox). A single space blanks a key
# (the host then falls back to the dev-log sender); all four must be blank, because startup refuses Host empty with User/Password/From set.
# In PowerShell an EMPTY value deletes the variable and changes nothing: use ' ', e.g.  $env:Smtp__Host = ' '
export Smtp__Host=" " Smtp__User=" " Smtp__Password=" " Smtp__From=" "
# Check before running: a "[Notification] To=..." line in the API log means the dev-log sender is active; any SmtpNotificationService line means real mail.
dotnet run --project Cinema/1-Service/Cinema.Service.WebApiHost
```

**3. Apps** (from `cinemafe/`) — all three, because `global-setup.ts` checks and signs in to each. `--live-reload=false` (which also
turns HMR off) matters: with live reload on, the dev server's websocket occasionally drops under a long run and the Vite client reloads the
page again and again (about twice a second, seen in the browser console), so a click never finds a stable element and unrelated tests
fail at random:

```bash
npx ng build CinemaLib
npx ng serve CinemaAdmin --port 4201 --live-reload=false
npx ng serve CinemaUser  --port 4202 --live-reload=false
npx ng serve CinemaStaff --port 4203 --live-reload=false
```

**4. Environment for the suite** — export the same VNPay secret the API runs with (the local wrapper
`scripts/run-locked.mjs` reads it from the git-ignored dev config for you):

```bash
export E2E_VNPAY_HASH_SECRET=ci-only-vnpay-hash-secret-0123456789
```

Without it the signed-IPN specs skip locally and **fail** when `CI` is set.

Accounts (override with `E2E_{ADMIN,USER,STAFF}_{EMAIL,PASSWORD}`):

| Role | Default | Source / used by |
|---|---|---|
| Admin | `admin@cinema.vn` / `Admin@123` | `dotnet run --project Cinema/2-Business/Cinema.Business.Tests`; also the saved session for the CinemaStaff screens (`STAFF_APP_ROLES` includes Admin) |
| Customer | `khach01@cinema.vn` / `Khach01@123` | `cinemabe/sql/insert_db.sql` |
| Theater staff | `staff@cinema.vn` / `Staff@123` | the seed above (needs a theater); the staff specs run as this account |

## Run

```bash
cd e2e
npm install
npx playwright install chromium
node scripts/run-locked.mjs tests/user-booking-checkout.spec.ts    # one spec, holding the shared-DB lock
npm test                  # everything (list reporter)
npm run test:api          # one area: api- / user- / admin- / staff- spec prefix
npm run test:smoke        # @smoke   — stack is alive
npm run test:sanity       # @sanity  — narrow re-check after a fix
npm run test:a11y         # @a11y    — axe-core WCAG 2.1 A/AA
npm run test:security     # api-security-fuzz
npm run test:compat       # E2E_COMPAT=1, @smoke on Firefox/WebKit/mobile (npx playwright install firefox webkit)
npm run coverage          # API actions and app routes no run has touched (after a run)
# HTML report (there is no `report` script; add the html reporter explicitly):
npx playwright test --reporter=list,html && npx playwright show-report
```

`scripts/run-locked.mjs <playwright args>` takes a machine-wide lock before running, so two people (or agents) can
write specs in parallel but only one suite run touches the shared DB and the login rate limit at a time. Give each
parallel author their own `--output=<dir>`; Playwright otherwise wipes the shared `test-results` folder.

Point at other hosts with `CINEMA_API_URL`, `CINEMA_USER_URL`, `CINEMA_ADMIN_URL`, `CINEMA_STAFF_URL`.

## Layout

| Area (file prefix) | Files | What it proves |
|---|---|---|
| `api-` | 18 | Every controller action group over HTTP: booking lifecycle (validation, pricing, seat races), SignalR seat hub, payment flow (signed IPN, idempotency), roles matrix over **every** action with a completeness check against the controller sources, identity, reference-data CRUD, gate, operations, promotions, loyalty, reviews, my invoices, the campaign name filter, fuzzing and the VNPay callback contract |
| `user-` | 24 | CinemaUser: home and discovery, splash banner, browse and filters, movie detail and reviews, theaters, promotions, membership, seat selection (two browsers), the full booking checkout (VNPay redirect, signed IPN, QR tickets), discount and points, history, notification preferences, auth, chatbot, responsive and reduced motion |
| `admin-` | 35 | CinemaAdmin: dashboard, movies, showtimes, users, reports and CSV, invoices, promotion programs, splash banners, comment moderation, audit log, templates, dark mode and responsive, permissions, the 12 theater tabs and the 7 reference-data screens |
| `staff-` | 12 | CinemaStaff: login/home/profile, gate scan and lookup (scans the real QR of a ticket bought through the API), counter sale, schedule board, incidents (live list through StaffHub), sales reports, audit log, theater scoping, responsive |
| `smoke`, `a11y-axe` | 2 | stack liveness; axe-core on key pages |

Shared code: `tests/helpers.ts` (URLs, accounts, `login`, sessions, `expectRouteRenders`, `uniqueName`),
`tests/fixtures.ts` (the `test` every spec imports: it also records API and route coverage),
`tests/data.ts` (data set-up through the real API with cleanup), `tests/{admin,staff,user}-*.ts` helpers,
`global-setup.ts` (reachability checks + one saved login per app in `.auth/`, reused for 30 minutes).

Coverage: `npm run coverage` lists the API actions and routes no run touched; `coverage/{api,user,admin,staff}.md`
track every feature, business rule and user story by hand with a `Covered` / `Partial` / `Gap` status and the reason.

## Notes

- Serial (`workers: 1`): specs share one dev DB.
- Clock: `playwright.config.ts` pins the test process and the browser to `Asia/Ho_Chi_Minh`, the zone the API uses for showtimes (`BusinessCalendar`). Without it, a UTC runner (or a laptop in another zone) builds "today 20:00" on a different clock than the API and showtime creation fails with "cannot be scheduled in the past" late in the Vietnamese evening. Build dates with `new Date()` local getters; do not hard-code the zone in a spec.
- `/api/Identity/Login` allows 10 requests/min per IP unless `RateLimiting__AuthPermitLimit` is raised (above), so
  specs that only need "a signed-in user" reuse the sessions saved by `global-setup.ts` and `data.ts` caches API tokens.
- Specs create their own data with an `e2e-` prefix and remove it. What the API cannot delete (invoices' audit rows,
  incidents, theaters, movies, accounts) stays as inactive or resolved `e2e-*` rows; see each spec's header.
- A few specs skip when the room they need does not exist in the database (rooms with no aisle or double seats, a category that can book every
  seat kind) and the rate-limit specs skip when the limit is raised. The seeded catalog (movies, theaters) is a precondition, not a skip: a
  list that shows nothing fails. The booking and VNPay specs fail instead of skipping, so a broken flow is never hidden.
- A spec asserts documented behaviour. A confirmed product bug is kept as `test.fixme` with the finding in a comment
  and in the area's `coverage/*.md`; it is un-fixme'd in the same change that fixes the product.
- Out of scope: real payment-gateway round trips (VNPay needs a public callback URL); the browser is never driven
  through the VNPay page, the spec checks the redirect URL and delivers a signed IPN instead.
