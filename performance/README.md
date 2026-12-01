# Performance tests (k6)

Install k6 (`winget install k6`), start the API (prefer `-c Release`), then run from the repo root `E:\cinema`.
Run against a dev/staging DB only, never production. Override the target with `-e CINEMA_API_URL=http://host:5102`.
Each script writes `logs/k6-<name>-summary.json` (git-ignored); redirect console output to `E:\cinema\logs` too.

## Read path (anonymous, no setup)

Targets `GetNowShowingMovies`, `GetComingSoonMovies`, `GetTheaters`, `GetShowTimes`. These are not behind the auth
rate limiter, so load does not trip 429s.

| Type | Command | Question it answers |
|---|---|---|
| Smoke | `k6 run performance/k6/smoke.js` | Do the scripts and the API work at all? (1 VU, 30 s) |
| Load | `k6 run performance/k6/load.js` | Does expected peak traffic stay within p95 < 500 ms? |
| Stress | `k6 run performance/k6/stress.js` | How does it behave as VUs climb past peak? |
| Spike | `k6 run performance/k6/spike-endurance.js` | Does it survive and recover from a sudden surge? |
| Endurance (soak) | `k6 run -e SCENARIO=soak performance/k6/spike-endurance.js` | Does it degrade or leak over time? |
| Breakpoint | `k6 run performance/k6/breakpoint.js` | At what request rate does it break? (ends on a failed threshold by design) |

## Write path (booking)

These create data. `setup()` makes throwaway customers through the admin API; `teardown()` deletes every invoice they
own and deactivates the users. Needs one existing future, active showtime with free seats.

Prerequisites:

1. API started with the auth rate limit raised, or logins in `setup()` fail with 429 (default is 10/min per IP):
   `$env:RateLimiting__AuthPermitLimit = '1000'` before `dotnet run`.
2. Env vars (nothing is committed): `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SHOWTIME_ID`, `ROOM_ID`; optional `USERS`
   (default 20) and `USER_PASSWORD`.

| Type | Command | Question it answers |
|---|---|---|
| Contention | `k6 run -e ADMIN_EMAIL=… -e ADMIN_PASSWORD=… -e SHOWTIME_ID=… -e ROOM_ID=… -e USERS=50 performance/k6/booking-contention.js` | 50 buyers fire at one seat at the same instant: exactly one 200, the rest 400 "already booked", no 5xx, one invoice holds the seat |
| Booking flow | same env, `performance/k6/booking-flow.js` | Latency of GetSeats, QuoteBooking, CreateBooking, GetInvoice with every VU on its own seat; any non-200 is a failure |

Notes:

- A seat conflict returns **400** (`InvalidOperationException` mapped by `ApiControllerBase.HandleException`), not 409, so the
  contention script marks 200 and 400 as expected and counts 5xx separately.
- Seat *locking* (hold while choosing) is a SignalR hub, not HTTP, so k6 does not exercise it; the contention test goes
  through `CreateBooking`, which is where the seat is finally won. Locks are a process-local `ConcurrentDictionary`, so
  these results describe a single API instance, not a scaled-out deployment.
- Payment initiation and the VNPay IPN are not load tested: they depend on an external gateway.
- Run the contention test with a burst (it does), not a ramp: a ramp barely overlaps requests and hides races.
