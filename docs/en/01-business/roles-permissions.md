# Roles & Permissions

> 🌐 Language: English | [Tiếng Việt](../../vi/01-business/roles-permissions.md)

> Purpose: Describe the current role model, capability composites, and how each is enforced in code.
> Sources: `cinemabe/Cinema/2-Business/Cinema.Business.DTO/Auth/RoleNames.cs`; `cinemabe/Cinema/2-Business/Cinema.Business/Managers/Auth/AuthManager.cs`; `cinemabe/Cinema/3-Data/Cinema.Data/Services/JwtTokenService.cs`; controller `[Authorize]` attributes in `CinemaController.cs`/`IdentityController.cs`/`PaymentController.cs`; `cinemafe/projects/CinemaLib/src/lib/models/roles.models.ts`
> Last reviewed: 2026-12-21

## 1. The role model

Exactly **3 roles** exist, each a `UserType.Name` value and the sole JWT role claim (`ClaimTypes.Role`):

| Role | Meaning | Theater-scoped? |
|---|---|---|
| `Admin` | Full access to everything; no theater scoping. | No |
| `TheaterStaff` | Single consolidated staff role. Box office, gate and operations are capability composites in code, not distinct UserTypes/roles. | Yes — requires a `theaterId` JWT claim |
| `Customer` | Default role for self-registered / social-login users. | No |

There is **no permission table in the database** — `[Authorize(Roles=...)]` composites are hard-coded string constants in `RoleNames.cs`. A future reintroduction of finer-grained staff roles would only require editing that file, not every controller action.

## 2. RoleNames.cs capability composites (verified against code)

| Composite | Resolves to | Gates |
|---|---|---|
| `RoleNames.Admin` | `Admin` | Same as `Admin` literal |
| `RoleNames.Customer` | `Customer` | Not used in any `[Authorize]` attribute seen — customer-only actions use plain `[Authorize]` + ownership checks by user id instead |
| `RoleNames.TheaterStaff` | `TheaterStaff` | — |
| `RoleNames.StaffApp` | `Admin,TheaterStaff` | Login to CinemaStaff app; general staff endpoints (seat-map admin read, schedule board, incidents read/report). There are no workforce endpoints |
| `RoleNames.Sellers` | `Admin,TheaterStaff` | `BoxOffice` region: `Quote`, `Sell`, `GetShowtimesToday`, `FindCustomer` |
| `RoleNames.GateKeepers` | `Admin,TheaterStaff` | `Gate` region: `Scan`, `Lookup` |
| `RoleNames.BackOffice` | `Admin,TheaterStaff` | No controller `[Authorize]` uses it. It is read by `ClaimsPrincipalExtensions._backOfficeRoles` (`TryGetBackOfficeScope`, which pins a non-Admin caller to their own theater; covered by `StaffScopeTests`, but no controller action calls it — every scoped endpoint uses `TryGetStaffScope`). Its doc comment mentions warehouse/inventory access, which no endpoint offers |
| `RoleNames.StockApprovers` | `Admin` only | Documented intent: approve/reject storage plans, change inventory tracking — there is no storage-plan management in the controller or the staff sidebar, and no live endpoint uses this constant. The basic stock count (`GetFoodStock`/`SetFoodStock`) is gated on plain `RoleNames.Admin`, not on this constant |
| `RoleNames.Approvers` | `Admin` only | `Operations` region: `BlockSeat`/`BlockRoom` require this role outright (there is no PIN-based alternate path); incident resolve-with-unblock: `ResolveIncident` is gated `StaffApp` and `IncidentManager.ResolveAsync` enforces the approver check via `isApprover` (= `User.IsAdmin()`); POS price overrides (`Sell`) also require it when any line carries an `OverrideUnitPrice` (manager-level check: `BoxOfficeManager.SellAsync` throws `AccessDeniedException` when `isApprover` is false) |
| `RoleNames.Reporting` | `Admin` only | `StaffReport` region: `GetAuditLog`, `GetSales`, `GetOccupancy`, `GetKpis` |
| `RoleNames.TheaterScopedRoles` | `TheaterStaff` | Not an authz filter — used by `AuthManager.ResolveTheaterIdAsync` to decide which `UserType`s *require* a non-null `TheaterId` on create/update |

**Since `TheaterStaff` is the only non-Admin staff value today, every composite other than the three Admin-only ones (`StockApprovers`, `Approvers`, `Reporting`) is behaviorally identical to `StaffApp` (`Admin,TheaterStaff`)** — there is no way today to grant a staff account gate-scanning access without also granting it box-office access.

## 3. What each role can / cannot do

### Admin
- Everything: all catalog/theater/pricing/promotion CRUD, user management, invoice admin (list/status-override/delete), all staff-area actions (reporting, approvers), audit log.
- Only role that can access `RoleNames.StockApprovers`/`Approvers`/`Reporting`-gated actions.
- Not theater-scoped — can act across all theaters.

### TheaterStaff
- Box office counter sale (`Quote`/`Sell`), gate ticket scan/lookup, schedule board, incident reporting (not resolving with unblock, which `IncidentManager` restricts to approvers), seat-map read (`GetRoomSeatMap`).
- Cannot: block/unblock a seat or room, apply a POS price override, run staff reports (`StaffReport` region is `Admin`-only despite the staff-sounding name), write any catalog/pricing/theater/movie data (all gated `[Authorize(Roles = RoleNames.Admin)]`, not `RoleNames.TheaterStaff`).
- Always theater-scoped — JWT carries exactly one `theaterId` claim (re-checked against the account on every request: reassigning the theater, demoting, deactivating or deleting the user, or changing their password (credential-stamp claim), invalidates the token immediately and the user must sign in again); `TryGetStaffScope` pins the caller to that theater, 403 if attempting cross-theater access.

### Customer
- Browse movies/theaters/showtimes (all public/anonymous reads), book seats, pay, manage own profile/notification prefs/2FA, rate/comment on watched movies, view own invoices/tickets.
- Plain `[Authorize]` (any authenticated role, no role list) in `CinemaController`: `AddComment`, `RateMovie`, `UpdateOwnComment`, `DeleteOwnComment` (movie comments/ratings; ownership is enforced in the manager). In `IdentityController`, any authenticated user can call `GetProfile`, `UpdateProfile`, `UpdateNotificationPreferences`, `ChangePassword`, `SetTwoFactor`; only `GetUsers`/`CreateUser`/`UpdateUser`/`DeleteUser` are `[Authorize(Roles = RoleNames.Admin)]`.
- Cannot access any Admin- or staff-gated action. No ownership bypass — `InitiatePayment`/`ConfirmPayment`/`GetMyInvoices` all filter by the caller's own `userId` from the JWT.

## 4. Enforcement mechanics

- **JWT claim**: `ClaimTypes.Role` = `user.UserType?.Name ?? "Customer"` — exactly one role per token (`JwtTokenService.GenerateToken`).
- **`theaterId` claim**: present only when `user.TheaterId` is set (i.e. `TheaterStaff` accounts). Absent for `Admin`/`Customer`. The token also carries `sub`, `email`, `name`, `jti` and a credential-stamp claim (`TokenStamp.ClaimType`); `TokenRevalidator` rejects it when the account no longer exists, is not Active, or its role, theater or credential stamp changed ("Credentials changed. Sign in again.").
- **Scope helpers** (`ClaimsPrincipalExtensions`): `TryGetStaffScope` (used by every theater-scoped action) and `TryGetBackOfficeScope` (exists, exercised only by `StaffScopeTests`, no endpoint calls it) — Admin gets `isAdmin:true` (unrestricted); a theater-scoped role gets pinned to its `theaterId` claim(s), failing (403, not 401) if the claim is missing or the role doesn't qualify.
- **403 vs 401 convention (deliberate)**: an authenticated user hitting an endpoint outside their role/theater scope gets **403** (`AccessDeniedException` → `ApiControllerBase.HandleException`, or the framework's own 403 for a plain `[Authorize(Roles=...)]` mismatch). **401 is reserved for "no valid token at all."** This matters because the frontend's `errorInterceptor` force-logs-out the user on any 401 — a role/scope mismatch must not trigger that.
- **User creation/update** (`AuthManager.ResolveTheaterIdAsync`): any `UserType` in `RoleNames.TheaterScopedRoles` (today, only `TheaterStaff`) requires a valid, existing `TheaterId` → 400 otherwise. Non-scoped roles (`Admin`, `Customer`) force `TheaterId = null` regardless of what the request supplied.
- **SignalR hubs**: `StaffHub` (`/hubs/staff`) is `[Authorize(Roles = RoleNames.StaffApp)]` and scopes by theater: `OnConnectedAsync` joins the groups of the caller's theater claims; `JoinTheater` lets Admin join any theater, others only their own (else `HubException`). `BookingHub` has no class-level `[Authorize]`: a guest may connect, `JoinRoom` and receive the room's seat events, while `LockSeat` and `UnlockSeat` each carry a plain `[Authorize]` (any signed-in user). The JWT arrives via the `access_token` query string for `/hubs/*`.
- **Anonymous surface**: public reads in `CinemaController` (`[AllowAnonymous]` on `GetComboComponents`, `GetPeopleByNames`, `GetPublishedPromotionPrograms`, `GetActiveSplashBanner`; many other reads carry no attribute at all and are therefore public too, e.g. `GetMemberShips`, `GetTicketPrices`, `GetPatronCategories`, `GetEffectiveLoyaltyRate`, `GetPromotionCampaigns`; `GetNewsList`/`GetNews` are public but return only published items to non-Admins. Some reads are Admin-only instead: `GetUserTypes`/`GetUserType` (since 2026-12-13), `GetPeople`, `GetPerson`, `GetTemplates`, `GetShowTimeCalendar`, `GetRoomTypePatronCategoryPrices`) and in `PaymentController` (`GetSeats`, `GetShowTimePrices`, and `PaymentCallback` — the signed gateway IPN, anonymous by design). The authoritative list of deliberately public actions is `AnonymousAllowList` in `ControllerAuthorizationCoverageTests.cs`. Every SignalR hub is guarded: `StaffHub` by a class-level `[Authorize]`, `BookingHub` by `[Authorize]` on every method except `JoinRoom`, which is on `AnonymousHubMethodAllowList` in `ControllerAuthorizationCoverageTests.cs` on purpose. `IdentityController` has no class-level `[Authorize]`, so login/register are anonymous. Only `PaymentController` has a class-level `[Authorize]`.
- **Frontend route gating per app**: CinemaAdmin — whole tree behind `authGuard` + `adminGuard`, login accepts `[Admin]` only, `homeRedirectGuard` sends Admin to `/dashboard` and everyone else to `/forbidden`. CinemaStaff — root behind `authGuard` + `roleGuard(STAFF_APP_ROLES)`; `/gate` uses `GATE_KEEPER_ROLES`, `/reports` and audit-log use `REPORTING_ROLES`, `/pos` uses `SELLER_ROLES`; `/home`, `/profile`, `/schedule`, `/incidents` have no extra guard; landing via `homeRedirectByRole`. CinemaUser — `authGuard` only (booking and profile), no role restriction.
- **FE-only role helpers**: `selectIsBackOffice` / `selectIsStockApprover` (`auth.selectors.ts`, using `BACK_OFFICE_ROLES` / `STOCK_APPROVER_ROLES`) and `THEATER_SCOPED_ROLES` (Admin user dialog).
- **Frontend mirror** (`cinemafe/projects/CinemaLib/src/lib/models/roles.models.ts`): mirrors `RoleNames.cs` — `UserRoles.{Admin,Customer,TheaterStaff}` plus the same named composite arrays — with one exception: `COMPLAINT_ROLES` (= `SELLER_ROLES`, `roles.models.ts:37`) exists only in the frontend; `RoleNames.cs` has no counterpart and no backend `CustomerServiceController` exists. It has no consumer outside `roles.models.ts` in `cinemafe/projects`. Guards: `authGuard` (any authenticated user), `adminGuard` (Admin only, redirects to `/forbidden`, deliberately outside the guarded route tree to avoid redirect loops), `roleGuard(roles)` (factory for arbitrary role lists).

## 5. Verified discrepancy

`PaymentController.ValidateTicket` is gated `[Authorize(Roles = RoleNames.Admin)]` (Admin-only), **not** `RoleNames.GateKeepers` — meaning a `TheaterStaff` account cannot call it, even though `CinemaController`'s `Scan` action (`api/Cinema/Scan`, `#region Gate`) (apparently the staff-facing gate-scan flow) is gated `RoleNames.GateKeepers` (`Admin,TheaterStaff`). No frontend app calls `ValidateTicket` (only the generated `payment-http.service.ts` exposes it); CinemaStaff uses `Scan`. Owner input needed: whether `ValidateTicket` is an intended admin manual override or an unused endpoint to retire.
