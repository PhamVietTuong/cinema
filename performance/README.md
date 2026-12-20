# Performance tests (k6)

Install k6 (`winget install k6`), start the API (prefer `-c Release`), then run from the repo root `E:\cinema`.
Run against a dev/staging DB only, never production. Override the target with `-e CINEMA_API_URL=http://host:5102`.
Each script writes `.local/logs/k6-<name>-summary.json` (git-ignored); redirect console output to `E:\cinema\.local\logs` too.

Run everything with one command and get a pass/fail table:

```powershell
pwsh performance/run-all.ps1 -AdminEmail admin@cinema.vn -AdminPassword '...' -Users 30
#   -Only smoke,booking-flow   a subset      -Heavy   also stress, spike and breakpoint
#   -VnPayHashSecret '...'     also vnpay-ipn (see below)
```

## API start-up for the write-path scripts

```powershell
$env:RateLimiting__AuthPermitLimit = '1000'      # k6 is ONE IP; the default is 10 sign-ins/min per IP
$env:Payments__EnableSandbox = 'true'            # payment-flow uses the Sandbox gateway
# MANDATORY: switch real e-mail and SMS off. The write scripts create hundreds of users and bookings; with Smtp:Host set (the
# dev appsettings point at a real mailbox) every one of them sends a REAL e-mail to a perf-...@perf.test address and burns the
# account's daily sending quota ("5.4.5 Daily user sending limit exceeded"). An empty value falls back to the dev-log sender.
# All four, with a SINGLE SPACE: in PowerShell '' deletes the variable (so the dev appsettings stay in force and mail IS sent), and
# startup refuses Host blank while User/Password/From are still set. Verify: the API log must show "[Notification] To=..." lines
# (dev-log sender) and no SmtpNotificationService line.
foreach ($k in 'Smtp__Host','Smtp__User','Smtp__Password','Smtp__From') { Set-Item -Path "Env:$k" -Value ' ' }
# only for vnpay-ipn: a THROWAWAY merchant, never real credentials; pass the same secret to k6
$env:Payments__VnPay__TmnCode = 'PERFTMN'
$env:Payments__VnPay__HashSecret = 'perf-only-vnpay-hash-secret-0123456789'
dotnet run -c Release --project Cinema/1-Service/Cinema.Service.WebApiHost
```

## Read path (anonymous, no setup)

| Script | Question it answers |
|---|---|
| `smoke.js` | Do the scripts and the API work at all? (1 VU, 30 s) |
| `load.js` | Does expected peak traffic on the four catalog lists stay within p95 < 500 ms? |
| `catalog-browse.js` | Same for the full public journey: movie page, comments, showtime search, theaters by movie, news, promotions, food |
| `stress.js` | How does it behave as VUs climb past peak? |
| `spike-endurance.js` (`-e SCENARIO=soak` for endurance) | Does it survive a surge, or degrade over time? |
| `breakpoint.js` | At what request rate does it break? Ends on a failed threshold by design |

## Write path (creates data, removes it again)

Needs `ADMIN_EMAIL` and `ADMIN_PASSWORD` (never committed; the dev seed admin works). Optional: `USERS` (default 20),
`USER_PASSWORD`, `SHOWTIME_ID` + `ROOM_ID` (+ `THEATER_ID`) to use an existing showtime. Without them `setup()` creates a
throwaway showtime on a free slot a few days ahead, plus `USERS` customers through the admin API; `teardown()` deletes
every invoice those customers own, the users, and the showtime it created.

| Script | Question it answers |
|---|---|
| `booking-contention.js` | N buyers fire at ONE seat at the same instant: exactly one 200, the rest 400 "already booked", no 5xx, one invoice left holding the seat |
| `booking-contention-multi.js` | Overlapping pairs ([0,1] [1,2] [2,3]): winners are disjoint and a loser keeps no seat (all-or-nothing) |
| `booking-flow.js` | Latency of GetSeats, QuoteBooking, CreateBooking, GetInvoice, every VU on its own seat |
| `payment-flow.js` | Book, InitiatePayment, ConfirmPayment (Sandbox), Paid |
| `vnpay-ipn.js` | Signed server-to-server IPN: 90% valid (RspCode 00), 5% bad signature (97), 5% replay; needs `-e VNPAY_HASH_SECRET=...` |
| `counter-sale.js` | Box office Quote and cash Sell, then gate Lookup and Scan |
| `customer-account.js` | My tickets, rate and comment (see note), loyalty rate |
| `auth.js` | Sign-in latency at a steady rate plus wrong passwords (`-e RATE=10`, keep `RATE*60` below the permit limit) |
| `seat-hub.js` | SignalR seat locks: `MODE=spread` (own seat per VU, latency) or `MODE=contend` (everyone on one seat: exactly one lock may win) |
| `staff-ops.js` | Incident log (report, list, open, resolve), schedule board, room seat map, staff hub negotiate |
| `admin-reports.js` | KPIs, occupancy, sales by all 6 groupings, invoices, audit log; use a DB with realistic volume |
| `admin-lists.js` | Every admin list and reference-data read in one sweep |
| `admin-crud.js` | Create, update, delete cycles for news, person, movie type, holiday, food and drink, age restriction, splash banner, user type, membership, promotion campaign, time slot, notification template (`perf-`/`pf` rows, swept in teardown) |
| `admin-users-showtimes.js` | The two heaviest admin writes: showtime create/update/delete (overlap, turnover and price checks) and user create/update/deactivate |

Notes:

- A seat conflict returns **400** (`InvalidOperationException` mapped by `ApiControllerBase.HandleException`), not 409, so the
  contention scripts mark 200 and 400 as expected and count 5xx separately.
- Run contention tests as a burst (they do), not a ramp: a ramp barely overlaps requests and hides races.
- Seat locks are a process-local `ConcurrentDictionary`, so results describe a single API instance, not a scaled-out deployment.
- `customer-account.js`: only a customer who has watched the movie may rate or comment, so a fresh throwaway user gets 403
  (the script measures that refusal). Pass `-e WATCHER_EMAIL=... -e WATCHER_PASSWORD=...` (an account with a watched ticket for the
  first catalog movie) to run the add, edit and delete path.
- Deliberately not run: `BlockSeat` and `BlockRoom` (they take real inventory out of sale) and the 15-minute
  `PendingBookingReaper` (a timer, not an endpoint). Incidents have no delete endpoint: `staff-ops.js` leaves resolved
  `perf-incident-*` rows; remove them in SQL when they get noisy.

## Front-end performance (the three sites in a real browser)

k6 measures the API. `performance/web/measure.mjs` measures what a visitor feels on CinemaUser, CinemaAdmin and CinemaStaff,
using the Playwright already in `e2e/` (no new dependency):

```powershell
$env:PATH = "$env:APPDATA\nvm\v22.12.0;$env:PATH"
cd cinemafe; npx ng build CinemaUser; npx ng build CinemaAdmin; npx ng build CinemaStaff; cd ..   # production builds
# API running as in "API start-up" above, then:
node performance/web/measure.mjs --admin-email admin@cinema.vn --admin-password '...'
#   --apps user,admin,staff   --profiles desktop,mobile   --runs 3 (median of cold loads)   --strict (exit 1 on a budget miss)
```

It serves each production build with `serve-dist.mjs` (gzip, cache headers, SPA fallback, `/api` and `/hubs` proxied to the API),
creates a throwaway customer and showtime, and removes them afterwards. For every page, on desktop (1280x800) and mobile
(360x740, 4x CPU slowdown, Slow 4G): TTFB, FCP, LCP, CLS, TBT, JS/total kB, request count, JS heap, console errors and failed API
calls, plus on the seat map the time until the map is drawn and until a click shows the seat as selected. Output:
`.local/logs/web-perf.md` and `.local/logs/web-perf.json`. Budgets (Web Vitals "good": LCP 2.5 s desktop / 4 s mobile, CLS 0.1, TBT 200 / 600 ms,
JS 800 kB) are the `BUDGET` constant at the top of the script; a page redirected away by an auth guard is flagged, not judged.

## What these tests found (and the fixes)

| Finding | Fix |
|---|---|
| SignalR seat lock was check-then-take, so 2 to 8 of 100 viewers all "won" one seat (`seat-hub.js` contend) | `SeatLockRegistry.LockSeat` is now one atomic `TryAdd`/`TryUpdate` step; unit tests added |
| SQL deadlocks (error 1205, 224 in one run) between the booked-seat read and `DeleteInvoice`/invoice inserts, 4% 500s on Quote and CreateBooking | `READ_COMMITTED_SNAPSHOT ON` in `create_db.sql` and `upgrade_db.sql` |
| Duplicate `Invoice.Code` (4 random digits per second) reported to the customer as "seats were just booked by someone else" | 6 random digits; `InvoiceStore` no longer maps a code collision to a seat conflict |
