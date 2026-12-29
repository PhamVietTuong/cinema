# Testing

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/testing.md)

> Purpose: Test frameworks, how to run them, and what the existing suites cover.
> Sources: E:\cinema\AGENTS.md, E:\cinema\.github\workflows\ci.yml, E:\cinema\cinemabe\Cinema\2-Business\Cinema.Business.Tests\*.cs, E:\cinema\e2e\
> Last reviewed: 2026-12-30

## Backend — `Cinema.Business.Tests`

- Frameworks: **xUnit + Moq + FluentAssertions**.
- The project is **dual-purpose**: `<OutputType>Exe</OutputType>` with a `Program.cs` that seeds
  `admin@cinema.vn / Admin@123` and `user@cinema.vn / User@123` accounts when run directly, and a
  normal xUnit test suite when run via `dotnet test`.

```powershell
# From cinemabe/
dotnet test  Cinema/2-Business/Cinema.Business.Tests                # run all xUnit tests
dotnet run   --project Cinema/2-Business/Cinema.Business.Tests      # seed admin + user accounts instead

# Run a single test class or test
dotnet test Cinema/2-Business/Cinema.Business.Tests --filter "FullyQualifiedName~AuthServiceTests"
dotnet test Cinema/2-Business/Cinema.Business.Tests --filter "FullyQualifiedName=Cinema.Business.Tests.AuthServiceTests.Login_ValidCredentials_ReturnsAuthResponse"
```

### Test files present (as of this review)

As of 2026-11-14 the business suite had 660 passing tests and the WebApiHost suite 46 (a static count on 2026-12-12 found 762 `[Fact]`/`[Theory]` methods in Business.Tests and 55 in WebApiHost.Tests before theory-row expansion, so re-run `dotnet test` for current numbers). The integration project adds 18 `RequiresSqlServerFact` tests.

Listed from `cinemabe/Cinema/2-Business/Cinema.Business.Tests/*.cs` (re-list when adding a file; `Program.cs` there is the account seeder, see above):

| File | Area |
|---|---|
| `AuthServiceTests.cs` | Login/auth flows |
| `AuthUserTheaterTests.cs` | Staff-theater scoping on auth |
| `BookingServiceTests.cs` | Booking / seat-lock logic, including that tiers give no percentage discount (`TierMemberWithoutProgram_PaysListPrice_NoTierPercentage`, `TierMemberWithProgram_PaysProgramPriceAlone`) |
| `BookingConfirmationTemplateTests.cs` | Booking confirmation template rendering |
| `BoxOfficeTests.cs` | Box office / counter sale flow |
| `ComboServiceTests.cs` | Food & drink combo logic |
| `DtoValidationTests.cs` | DTO validation rules |
| `EntityTests.cs` | Entity-level behavior |
| `GateManagerTests.cs` | Gate admission / ticket scanning |
| `LoyaltySettingServiceTests.cs` | Loyalty points conversion settings |
| `MovieCreditModelTests.cs` | Movie cast/crew credit model |
| `MovieServiceTests.cs` | Movie catalog logic |
| `OmdbRatingsProviderTests.cs` | External OMDb rating lookups and IMDb-id title search (`SearchImdbAsync`) |
| `OperationsBoardAndIncidentTests.cs` | Incident/operations board |
| `PatronCategoryServiceTests.cs` | Patron category pricing/eligibility |
| `PaymentCallbackTests.cs` | Payment callback handling: idempotency and concurrent IPN delivery, expiry refunds (points, seats), `InitiatePaymentAsync` ownership/status/zero-amount cases (`ZeroAmountDue_FinalizesWithoutAnyGateway`) |
| `PersonManagerTests.cs` | Cast/crew person management |
| `PromotionProgramServiceTests.cs` | Promotion program logic |
| `RoleNamesTests.cs` | Role-group → role mapping |
| `RoomSeatMapTests.cs` | Seat map editing |
| `SeatNumberingTests.cs` | Seat numbering/labeling |
| `ShowTimeServiceTests.cs` | Showtime scheduling validation |
| `SlugHelperTests.cs` | Slug generation |
| `SplashBannerServiceTests.cs` | Splash banner "active" computation |
| `StaffReportTests.cs` | Staff reporting |
| `TemplateManagerTests.cs` / `TemplateRendererTests.cs` | Notification template CRUD/rendering |
| `TicketPriceManagerTests.cs` | Ticket price multiplier logic |
| `TimeSlotManagerTests.cs` | Time slot management |
| `VnPayGatewayTests.cs` (+ `VnPayTestHelper.cs`) | VNPay gateway signature/parsing |
| `ConsentRecordTests.cs` | Consent records |
| `FacebookTokenValidatorTests.cs` | Facebook token validation (carries a `BR-AUTH-*` trait) |
| `HolidayTimeSlotPriceTests.cs` | Holiday time-slot pricing |
| `InvoiceAdminManagerTests.cs` | Admin invoice operations |
| `LogSanitizerTests.cs` | Log sanitising |
| `NewsManagerTests.cs` | News management |
| `NotificationTests.cs` | Notifications |
| `TheaterManagerTests.cs` | Theater management |
| `AgeRestrictionManagerTests.cs` | Age-restriction CRUD (exists, get, create, update, delete) against a mocked store |
| `AuthProfileTests.cs` | `UpdateProfile` phone-uniqueness: a phone used by another account is rejected before the database, keeping your own or a free phone succeeds |
| `InvoiceManagerTests.cs` | Invoice reads: paging defaults, status/date filters, ownership (non-admin cannot read another user's invoice), DTO flattening of tickets and foods |
| `MemberShipManagerTests.cs` | Membership tier CRUD plus filter and sort behaviour |
| `MovieTypeManagerTests.cs` | Movie type CRUD plus name filter and sort |
| `NewsManagerCrudTests.cs` | News CRUD plus filter (including `IsPublished`) and sort |
| `PagingHelperSearchTests.cs` | `PagingHelper` search: null request defaults, one-based page to zero-based store page, filter/sort passthrough |
| `PaymentAmountsTests.cs` | Gateway amount rounding to whole dong, and that the amount sent to VNPay equals the amount the callback is checked against |
| `QueryablePagingExtensionsTests.cs` | One-based and zero-based `IQueryable` page extensions |
| `RoomTypeManagerTests.cs` | Room type CRUD, keyword/theater filters, sort, turnover-buffer range validation |
| `SeatTypeManagerTests.cs` | Seat type get/update and `EnsureDefaultsAsync` (creates the missing Standard/Double rows, idempotent) |
| `UserTypeManagerTests.cs` | User type CRUD plus name filter and sort |
| `FixedClock.cs` | Test helper (not a test class) |

`AGENTS.md` (imported by `CLAUDE.md`) does not list test files, so the table above is the reference.

### Web API host tests — `Cinema.Service.WebApiHost.Tests`

| File | Area |
|---|---|
| `ControllerArchitectureTests.cs` | Exactly three controllers, each in its own Swagger group |
| `ControllerAuthorizationCoverageTests.cs` | Every HTTP action has `[Authorize]` (action or controller) or is on the explicit `AnonymousAllowList`; a new unguarded action fails the test by name, a stale allow-list entry fails too |
| `StaffToolsetAuthorizationTests.cs` | Role matrix for the staff endpoints (403, never 401) |
| `BookingHubTests.cs` | Seat-lock hub: lock refused when held, unlock broadcasts only a real release, disconnect broadcasts every held seat |
| `PaymentControllerCallbackTests.cs` | The exact VNPay IPN `{RspCode, Message}` per outcome |
| `GateControllerTests.cs`, `StaffScopeTests.cs` | Gate scan and theater scoping |
| `ImageSignatureTests.cs` | Uploaded image signature checks |
| `RateLimitConfigurationTests.cs` | Rate-limit configuration (`RateLimiting:AuthPermitLimit`) |
| `TokenRevalidatorTests.cs` | Token revalidation |
| `ExceptionMiddlewareTests.cs` | Backstop middleware status mapping (`AccessDeniedException` is 403, unknown exceptions 500 with a generic message) |

Adding a public endpoint that is meant to be anonymous: add its `Controller.Action` to `AnonymousAllowList` in
`ControllerAuthorizationCoverageTests.cs` in the same change, and say why in the review.

## Traceability — rule to tests

Every test that proves a business rule carries `[Trait("Req", "BR-xx-nn")]` (xUnit, class or method level) or a
Playwright `tag: ['@BR-xx-nn']`. The IDs are defined in the table below; the rule text is in
`docs/en/01-business/business-rules.md`. Class-level traits are coarse: a filter selects the whole class, not only the
tests that prove that rule. Filter by rule: `dotnet test --filter "Req=BR-PAY-03"`,
`npx playwright test --grep @BR-PAY-02`.

| ID | Rule | Section | Tests |
|---|---|---|---|
| `BR-PAY-01` | Payments are callback-authoritative; the callback's gateway must match the invoice's | business-rules s3 | `PaymentCallbackTests` |
| `BR-PAY-02` | The IPN answers 200 with the exact `{RspCode, Message}` per outcome (97 bad signature, 01 unknown order) | s3 | `VnPayGatewayTests`, `PaymentControllerCallbackTests`, e2e `api-payment-callback.spec.ts` |
| `BR-PAY-03` | Callback idempotency, including two concurrent deliveries: one payment row, points accrued once | s3 | `PaymentCallbackTests` (`..._TwoConcurrentDeliveries_...`). The claim atomicity (`InvoiceStore.TryTransitionStatusAsync`) is exercised only through mocks; there is no real-database test (tracked in `_bmad-output/implementation-artifacts/deferred-work.md`) |
| `BR-PAY-04` | Amount cross-check (VNPay amount x100) | s3 | `VnPayGatewayTests` |
| `BR-PAY-05` | Only a Pending invoice can be paid; expiry gives back points, seats | s2 | `PaymentCallbackTests`, `BookingServiceTests` |
| `BR-SEAT-01` | Advisory seat lock: refused while held, only the owner unlocks, disconnect releases | s1 | `BookingHubTests`, `BookingServiceTests`, e2e `user-profile-booking.spec.ts` (seat map opens only) |
| `BR-SEAT-02` | DB anti-double-booking: a lost insert race rolls back as "just booked"; spent points roll back. Two parallel bookings of one seat, or of overlapping seat sets, leave exactly one winner and no partial booking (in-process gate with a mocked store, and against a real SQL Server: the unique filtered index, 20 concurrent bookings of one seat, overlapping seat sets, the hold expiry, one confirmation of concurrent payments) | s1, s5 | `BookingServiceTests` (`..._TwoConcurrentBookingsForSameSeat_OnlyOneSucceeds`, `..._ConcurrentBookingsWithOverlappingSeatSets_AreAllOrNothing`); `BookingIntegrityIntegrationTests` (real DB) |
| `BR-SEAT-10` | Guests may watch the seat map (hub open) but only a signed-in customer may lock/unlock; the lock cap is per user across connections; 30 lock requests a minute per user; hold lasts 5 minutes | s1 | `BookingHubTests`, `BookingServiceTests`, `ControllerAuthorizationCoverageTests`, e2e `api-seat-hub.spec.ts`, `user-guest-seat-hold.spec.ts` |
| `BR-AUTH-01` | Every endpoint is guarded or deliberately anonymous; role mismatch is 403 | s6 | `ControllerAuthorizationCoverageTests`, `StaffToolsetAuthorizationTests` |
| `BR-AUTH-02` | Login lockout, account status, 2FA | s6 | `AuthServiceTests` |

Add a row (and the trait) when a new rule gets a test; do not reuse an ID for a different rule.

## Defect tracking

- Defects are **GitHub Issues**, not text files (`bugs.txt` / `tasks/bugs-to-fix.txt` are not used).
- Labels: one severity (`sev:blocker` money or data loss or security, `sev:major` a core flow broken,
  `sev:minor` workaround exists, `sev:trivial` cosmetic) plus an area (`area:payment`, `area:booking`, `area:auth`,
  `area:admin`, `area:staff`, `area:user`).
- Every fix lands with a regression test that fails without it, tagged with the rule ID it protects, and the commit
  or PR names the issue (`fixes #123`). A fix with no test says why in the PR.

## Frontend

- Framework: **vitest**, run through Angular's `@angular/build:unit-test` builder via `ng test`.

```powershell
# From cinemafe/
ng test CinemaLib
ng test CinemaUser
ng test CinemaAdmin
ng test CinemaStaff
```

- CI (`.github/workflows/ci.yml`) runs `ng test CinemaLib` with coverage (`lcovonly` +
  `text-summary` reporters), then `ng test CinemaUser`, `ng test CinemaAdmin` and `ng test CinemaStaff`
  without coverage; `CinemaUser`, `CinemaAdmin` and `CinemaStaff` are all production-built.
  `CinemaLib` also has a coverage ratchet: `coverageThresholds` in `cinemafe/angular.json` (statements 52, branches 47,
  functions 56, lines 49 — just under the measured 54/49/58/51) fails `ng test CinemaLib --coverage` when coverage drops; raise it as coverage grows, never lower it.
- Backend CI runs three test projects: `Cinema.Business.Tests` (with coverage),
  `Cinema.Service.WebApiHost.IntegrationTests` (against SQL Server, see below) and
  `Cinema.Service.WebApiHost.Tests` (controller architecture, role authorization, the endpoint-guard coverage
  check, the SignalR seat-lock hub contract, IPN contract). A coverage
  ratchet, `.github/scripts/check-coverage.py 73 Cinema.Business <report.xml>...`, fails the build when the line coverage of
  the `Cinema.Business` package drops below 73% (it was 63.4% when the gate was added; 75.6% on 2026-12-06 — raise the number as
  coverage grows, never lower it).

## Local QA harness (not part of the repository)

`QA-tests/` is **git-ignored** (`.gitignore` line 21 `QA-tests/` and line 27 `/QA-tests/`): local scratch, never committed and never run by CI. Do not rely on it or cite it as test coverage. The tracked suite is `e2e/` (below); CI does not run it. There is no committed `/test-flow` command:
`.claude/commands/` contains only `update-docs.md`.

## E2E in CI (removed)

The `e2e` job was removed from `.github/workflows/ci.yml` on 2026-12-02; CI runs only `backend`, `secrets`, `docker`, `frontend` and `db-upgrade`. Run the suite locally before pushing (`cd e2e && npm test`, prerequisites in `e2e/README.md`). The removed job (which was never the `/test-flow` flow-test system) spun up SQL Server in a container, built and seeded the database, started the Web API and the
`CinemaUser`/`CinemaAdmin`/`CinemaStaff` dev servers, then ran the committed `e2e/` suite
(`npm ci && npx playwright install --with-deps chromium && npx playwright test --reporter=list,html,github`),
uploading `e2e/playwright-report` and `e2e/test-results` as a build artifact. The git-ignored
`QA-tests/playwright/` harness is local only.

## Committed E2E suite — `e2e/`

`e2e/` is the tracked Playwright suite: **1,110 tests in 94 files** in `e2e/tests/` as of 2026-12-30 (counted with `npx playwright test --list`
from `e2e/`; the number changes whenever a spec is added). The last full local run on that date was **1,072 passed, 0 failed, 38 skipped** in 40.6 minutes. One chromium project (plus Firefox/WebKit/mobile when `E2E_COMPAT=1`), one
feature per file, file prefix = area: `api-` (18 files), `user-` (24), `admin-` (35), `staff-` (12), plus `smoke` and `a11y-axe`. It runs the
real stack, no mocks, serially against one database, and every spec that needs data creates it through the real API or UI and removes
it again (`tests/data.ts`). The contract for writing a spec is `e2e/AUTHORING.md`; prerequisites and the commands are in `e2e/README.md`.

A spec may **skip with a reason** where the seeded data cannot host its fixture — it must never pass silently instead. The seeded
grid fills every room all day, so a three-room theater sometimes cannot host another showtime inside the gate's 30-minute admit
window; those assertions call `test.skip(cond, reason)` naming the cause, and `e2e/coverage/staff.md` records it against the rule
(`BR-GATE-01`). A skip is reported as a skip, so a day the data *can* host the fixture still proves the rule.

Two classes of fixture defect have cost enough time to be worth naming. First, **a fixture must land inside the window the page
under test reads**: `createShowTime` with no `dayOffset` is free to fall back to day 15-17 when the nearer day is full, while every
public page reads only today + 3 days (see `business-rules.md`, "Public schedule window") — the page is then right to show nothing
and the spec fails on its own fixture. `createShowTimeInWindow` in `tests/data.ts` exists for exactly this. Second, **a date in a
spec must be computed, never a literal**: a holiday hard-coded to a date that has since passed stops exercising a screen that only
lists upcoming ones, and the spec goes green without testing anything.

Traceability is kept by hand, one table per area (`e2e/coverage/{api,user,admin,staff}.md`: feature, business rule or user story ->
spec -> `Covered` / `Partial` / `Gap` with the reason), and mechanically: `npm run coverage` lists the API actions and app routes that no
run touched. `scripts/run-locked.mjs` takes a machine-wide lock so parallel authors never run the suite on the shared database at once.
History: the former CI e2e job started from a database with no showtimes (it deletes the seeded grid, which fills every room all day), and the specs create their own; the first CI run failed on exactly that, plus a `staff-theater.json` session file that only existed on machines that had run the suite before (`global-setup.ts` now creates it). The e2e config pins the test process and the browser to `Asia/Ho_Chi_Minh`, the zone the API reads showtimes in, so a UTC CI runner and a developer laptop build the same "today at 20:00" (found when the first CI run failed with "A showtime cannot be scheduled in the past").

Defects the suite found are fixed with a red/green pair (the failing test is shown first) and are listed in the commits of
`fix/e2e-found-bugs`: admin-created users could not sign in, `GetMovieBySlug` served deactivated movies, `GetMyInvoices` tickets had no
theater or room, the campaign name filter did nothing, `UpdateProfile` answered 500 for a taken phone, the checkout summary showed a
price different from what VNPay charges (now the server's `QuoteBooking`), the incident list did not update live, plus several UI
details (reports day count, percent validation, gate-scan date, POS accessible names, touch targets).
The customer account `khach01@cinema.vn` comes from `sql/insert_db.sql`.

Two specs cannot pass by skipping:

- `api-payment-callback.spec.ts` needs the API to run with `Payments:VnPay:TmnCode` and `HashSecret` set, and
  `E2E_VNPAY_HASH_SECRET` to hold the same secret (it signs its own IPNs with HMAC-SHA512 over the sorted,
  URL-encoded params). Bad signature must answer 200 + `97`; a signed IPN for an unknown order must answer 200 + `01`.
  Locally it is skipped when the variable is absent; with `CI` set it fails instead. The local e2e setup (`e2e/README.md`) sets a
  throw-away merchant for both sides.
- Specs that need a showtime create their own through the real admin API (`e2e/tests/data.ts`: `createShowTime`, `buyTicketsViaApi`)
  and remove it afterwards, so no seed script is needed and no upcoming showtime has to exist beforehand (the old
  `seed-future-showtime.sql`, which rewrote showtime history, is gone).

## What's not covered (only stated where verifiable)

- No architecture test checks the direction of backend project references (`1-Service` to `2-Business` to `3-Data` to `4-Foundation`, `AGENTS.md`), unlike the controller count (`ControllerArchitectureTests`). The only upward reference is `Cinema.Data` to `Cinema.Business.Contracts` (ADR-0001). Also tracked in `_bmad-output/implementation-artifacts/deferred-work.md`.
- The CI `db-upgrade` job (`cinemabe/sql/tests/`: `run-upgrade-harness.sh`, `seed-old-schema.sql`, `assert-after-upgrade.sql`) upgrades a database built from the old `create_db.sql` (commit `3656d73`) with the current `upgrade_db.sql`, twice, and asserts the purges, drops and defaults. Run it locally with `SQL_PASSWORD` (and `SQL_SERVER`, `SQL_USER`) set; it uses the scratch database `CinemaUpgradeHarness`.
- Business and WebApiHost unit tests use Moq and need no database; database-dependent behavior is covered by `Cinema.Service.WebApiHost.IntegrationTests` (18 `RequiresSqlServerFact` tests, run in CI, including the double-sale, hold-expiry and payment-consistency checks of `BookingIntegrityIntegrationTests`) and the locally run Playwright suite (`e2e/`; no longer a CI job). Not every table or flow has an integration test.

## Integration tests against a real SQL Server

`cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost.IntegrationTests` hosts the real Web API in-process
(`WebApplicationFactory<Program>`) on a throw-away database built from `sql/create_db.sql` + `sql/insert_db.sql`, and drops it
afterwards. It proves what the Moq suites cannot: EF queries translate to SQL on the committed schema, the seed data is
queryable, the JWT/authorization pipeline works end to end, and VNPay callbacks never mark anything paid.

```powershell
# Needs a SQL Server login that can CREATE/DROP DATABASE. Without the variable every test is skipped, not failed.
$env:CINEMA_IT_SERVER_CONNECTION = "Server=.;Integrated Security=True;TrustServerCertificate=True"
dotnet test Cinema/1-Service/Cinema.Service.WebApiHost.IntegrationTests
```

CI runs it in the `backend` job against a SQL Server service container. Findings the first run surfaced: registration
requires a seeded `Customer` user type, and a new account cannot sign in until its email is verified (both now asserted).
The dev database is never touched. Adding a business flow (booking, payment) to this suite is the next step.

## Security and accessibility tests (e2e)

| Type | Where | Run |
|---|---|---|
| Security: fuzz, access control (IDOR), forged tokens, garbage IPN | `e2e/tests/api-security-fuzz.spec.ts` | `cd e2e && npm run test:security` |
| Usability / accessibility (axe-core WCAG 2.1 A/AA) | `e2e/tests/a11y-axe.spec.ts` (`@a11y`) | `npm run test:a11y` |

Accessibility is a ratchet: serious/critical axe violations fail the test except the rule ids in `KNOWN_BACKLOG`
(`link-name`, `button-name`, `label-content-name-mismatch`, found 2026-11-16). Fix them and shrink the list; never grow it.
Colour contrast is excluded until the design tokens are audited. Penetration testing (e.g. OWASP ZAP) is not automated.

Fuzz finding (2026-11-16, low severity, open): ASP.NET's stock 400 body for an unparsable number names a CLR type
(`... could not be converted to System.Int32. Path: $.pageIndex`). No stack trace or SQL text leaks, so the fuzz suite
does not gate on it; fix by returning a custom `ProblemDetails` for model-binding errors if this matters.


## Test types — coverage against the standard taxonomy

| Type | Where | Run |
|---|---|---|
| Unit | `Cinema.Business.Tests`, Angular `*.spec.ts` | `dotnet test`, `ng test` |
| Smoke | `e2e/tests/smoke.spec.ts` (`@smoke`) | `cd e2e && npm run test:smoke` |
| Sanity | any e2e spec tagged `@sanity` | `npm run test:sanity` |
| Compatibility (cross-browser / cross-platform) | `e2e/playwright.config.ts`: Firefox, WebKit, Pixel 7, iPhone 14 when `E2E_COMPAT=1` | `npm run test:compat` (needs `npx playwright install firefox webkit`) |

The default `npm test` stays chromium-only so CI is not slowed; compat runs are opt-in.
