# API Specification

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/api-spec.md)

> Purpose: Enumerate every endpoint on the three backend controllers, with route, auth, request/response shape, and notable error cases.
> Sources: `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Controllers/{CinemaController,IdentityController,PaymentController,ApiControllerBase}.cs`, `.../Hubs/StaffHub.cs`, `.../Helpers/RateLimitPolicies.cs`, `cinemafe/projects/{CinemaAdmin,CinemaStaff}` (consumer check), `cinemabe/Cinema/2-Business/Cinema.Business/Managers/BookingManager.cs`, `cinemabe/Cinema/2-Business/Cinema.Business/Managers/Auth/AuthManager.cs`, `cinemabe/Cinema/2-Business/Cinema.Business.DTO/Auth/RoleNames.cs`
> Last reviewed: 2026-12-30

## Conventions (verified against code)

- Every controller is `[ApiController]`, `[Route("api/[controller]/[action]")]`. All three controllers (`CinemaController`, `IdentityController`, `PaymentController`) still exist — no 4th controller (`ControllerArchitectureTests.OnlyThreeControllersExist`).
- List/search endpoints are `[HttpPost]` taking `PagingSearchDTO { PageIndex, PageSize, Filters: Dictionary<string,string>, Sort: SortDTO{Field,Ascending} }` in the body, returning `DefaultSearchResults<T>`, even though they're reads.
- `PaymentController` has a **class-level `[Authorize]`** — any action without its own `[AllowAnonymous]`/`[Authorize(Roles=...)]` still requires a valid JWT. `IdentityController` and `CinemaController` have no class-level auth attribute — an action with no attribute is public.
- Standard error mapping (`ApiControllerBase.HandleException`): `KeyNotFoundException`→404, `AccessDeniedException`→**403** (never 401 — the frontend force-logs-out on 401), `UnauthorizedAccessException`→401, `InvalidOperationException`→400, anything else→500. Body shape: `{ error, statusCode }`. A plain `[Authorize(Roles=...)]` pipeline rejection (no controller code reached) returns ASP.NET's framework default (401 no token / 403 wrong role) with an empty body.
- `CinemaController`'s one-line CRUD actions use `Run`/`RunNoContent`/`EnsureExistsAsync` helpers (`#region Catalog helpers`) that wrap the same try/catch + `LogProvider` + 404 pattern as the more verbose hand-written actions.
- Admin-only endpoints (most catalog/admin writes) use `[Authorize(Roles = RoleNames.Admin)]` (e.g. `CinemaController.cs:137`, `IdentityController.cs:272`, `PaymentController.cs:216`); there is no local `_adminRole` constant. `RoleNames.*` composites are used for staff-area endpoints only (Gate/BoxOffice/Operations/StaffReport).

---

## 1. IdentityController (`/swagger/identity`) — `api/Identity/*`

No class-level `[Authorize]`; actions default to anonymous unless tagged.

### Auth (`#region`-less, banner `// ── Auth ──`)

| Action | Route verb | Auth | Rate limit | Request (key fields) | Response | Notable errors |
|---|---|---|---|---|---|---|
| `Login` | POST | anonymous | `Auth` (10/min/IP by default, `RateLimiting:AuthPermitLimit`) | `LoginRequest{EmailOrPhone, Password}` | `AuthResponse{Token, ExpiresAt, RequiresTwoFactor, User}` — `Token=""` if 2FA required | 401 invalid credentials / locked out / unconfirmed email / `"This account is disabled."` (also for `GoogleLogin`/`FacebookLogin`); model validation: `EmailOrPhone` 3-256 chars, `Password` max 100 |
| `Register` | POST | anonymous | `Auth` | `RegisterRequest{Name, Email, Phone, Password, ConfirmPassword}` | `AuthResponse` with `User` only and an empty `Token` — no session until the email is confirmed | 400 email/phone in use, missing `Customer` UserType; model validation: `Name` 2-200, `Email` max 256, `Phone` 8-20, `Password` 8-100, `ConfirmPassword` must match (`[Compare]`); `ConfirmEmail`/`ResetPassword` `Email` max 256 and `Token` max 512; `IdToken`/`AccessToken` max 4096 |
| `ForgotPassword` | POST | anonymous | `AuthEmail` (3/15min/IP) | `ForgotPasswordRequest{Email}` | 204 always (no enumeration) | — |
| `ResetPassword` | POST | anonymous | `Auth` | `ResetPasswordRequest{Email, Token, NewPassword}` | 204 | 400 invalid/expired token |
| `ConfirmEmail` | POST | anonymous | `Auth` | `ConfirmEmailRequest{Email, Token}` | 204 | 400 invalid/expired token |
| `ResendVerification` | POST | anonymous | `AuthEmail` | `ResendVerificationRequest{Email}` | 204 always (no enumeration) | — |
| `GoogleLogin` | POST | anonymous | `Auth` | `GoogleLoginRequest{IdToken}` | `AuthResponse` (2FA always bypassed) | 401 invalid token / email not verified; 400 not configured |
| `FacebookLogin` | POST | anonymous | `Auth` | `FacebookLoginRequest{AccessToken}` | `AuthResponse` (2FA always bypassed) | 401 invalid token (same message whether bad token or missing email permission); 400 `"Facebook login is not configured (Facebook:AppId is missing)."` / `(Facebook:AppSecret is missing).` |
| `VerifyTwoFactor` | POST | anonymous | `Auth` | `VerifyTwoFactorRequest{EmailOrPhone, Code}` (`Code` must match `^\d{6}$`) | `AuthResponse` with full JWT | 401 invalid/expired code |

### Profile (banner `// ── Profile ──`)

| Action | Verb | Auth | Request | Response | Notes |
|---|---|---|---|---|---|
| `GetProfile` | GET | `[Authorize]` | — | `UserDTO` | any authenticated role |
| `UpdateProfile` | PUT | `[Authorize]` | `UpdateProfileRequest` | 204 | 400 `"Phone already in use."` when another account owns the phone (keeping my own phone is fine); it used to surface as a 500 from the unique index |
| `UpdateNotificationPreferences` | POST | `[Authorize]` | `UpdateNotificationPreferencesRequest` | 204 | per-channel opt in/out (distinct from admin `Template` CRUD) |
| `ChangePassword` | POST | `[Authorize]` | `ChangePasswordRequest` | 204 | |
| `SetTwoFactor` | POST | `[Authorize]` | `SetTwoFactorRequest{Enabled}` | 204 | disabling clears any outstanding code |

### Admin (banner `// ── Admin ──`, `[Authorize(Roles = RoleNames.Admin)]`)

| Action | Verb | Auth | Request | Response |
|---|---|---|---|---|
| `GetUsers` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<UserDTO>` — `UserDTO.TheaterName` is batch-resolved from `TheaterId` (null if unset or stale); `Filters["theaterId"]` scopes results to one theater (e.g. a cinema's Staff tab) |
| `CreateUser` | POST | Admin | `CreateUserRequest` | `UserDTO` — theater-scoped roles require valid `TheaterId` (400 otherwise); the account is created e-mail-confirmed, so it can sign in at once |
| `UpdateUser` | POST | Admin | `UpdateUserRequest` | `UserDTO` — 400 `"Cannot remove, demote or deactivate the last active administrator."` (last-active-admin guard, also on `DeleteUser`); `CreateUser`/`UpdateUser` 400 `"Email already in use."` / `"Phone already in use."` |
| `DeleteUser` | POST | Admin | `[FromQuery] Guid id` | 204 |

---

## 2. PaymentController (`/swagger/payment`) — `api/Payment/*`

Class-level `[Authorize]` — every action requires a JWT unless marked `[AllowAnonymous]`.

### Booking (banner `// ── Booking ──`)

| Action | Verb | Auth | Request (key fields) | Response | Notable errors |
|---|---|---|---|---|---|
| `GetSeats` | POST | `[AllowAnonymous]` (overrides the class-level `[Authorize]`) | `PagingSearchDTO` (filters: showTimeId, roomId) | `DefaultSearchResults<SeatDTO>` — `Status` Available/Reserved/Occupied | |
| `GetShowTimePrices` | POST | `[AllowAnonymous]` | `showTimeId`, `roomId` (query) | per-PatronCategory resolved price list | |
| `CreateBooking` | POST | `[Authorize]` (owner = caller) | `CreateBookingRequest{ShowTimeId, RoomId, Seats[], ConnectionId?, DiscountCode?, PointsToRedeem (int, default 0), Foods[], AgeConfirmed, PaymentMethod}`; `PaymentMethod` is a non-nullable `string` defaulting to empty; model validation (400 before the manager runs): `PaymentMethod` `[Required]` max 50 (empty is rejected), `Seats` `[Required]` at least 1, `ShowTimeId`/`RoomId` non-empty GUID, `PointsToRedeem` 0..int.MaxValue, `DiscountCode` max 64, `ConnectionId` max 128 | invoice/pricing result | 400 with strings that include (not exhaustive; also `"ShowTime/Room combination not found."`, `"This room is not open for booking."`, `"Seat {row}{col} does not belong to this room."`, `"Seat {row}{col} is blocked and cannot be booked."`, `"Seat {row}{col} is an aisle and cannot be booked."`, `"Selected patron category is invalid or unavailable."`, `"Not enough loyalty points."`, food errors such as `"'{name}' is out of stock or has insufficient quantity."`, and `KeyNotFoundException` for `"Seat {id} not found."` / `"Food item {id} not found."`): `"Seat {id} is already booked."`, `"Seat {id} is being held by another user."` (checked unconditionally; without a `ConnectionId` any live lock blocks the booking), `"A double seat must be booked together with its partner."`, `"A patron category is required for every seat."` / `"Seat {id} is not available for the selected patron category."`, `"This showtime is not open for sale."` (inactive showtime/movie/theater, or now >= start + `Booking:OnlineSalesCloseMinutesAfterStart`), `"You can book at most {n} seats per order at this theater."` (`Theater.MaxSeatsPerBooking`, checked on the requested seat count before dedupe), `"Please confirm that every viewer meets this film's age rating ({n}+) before booking."` (film MinAge >= 13, `AgeConfirmed=false`), `"The '{category}' ticket requires an ID check and can only be bought at the counter."`, `"Discount code is invalid or no longer available."`; a DB unique-index race surfaces as `"One or more selected seats were just booked by someone else."` |
| `QuoteBooking` | POST | `[Authorize]` | `CreateBookingRequest` (same as `CreateBooking`; `ageConfirmed` is not required) | `BookingQuoteDTO{TotalAmount, DiscountAmount (promotion or code, without points), PointsValue, PointsRedeemed, FinalAmount, AppliedPromotionTitle?}` | The price `CreateBooking` would commit, from the same `ComposeInvoiceAsync` in dry-run mode: every check and price (seat free, age, auto-apply program or code, points) but **no** invoice, stock, promotion use or points are written. Same errors as `CreateBooking` (e.g. a seat taken). The checkout screen shows this number so it equals the VNPay `vnp_Amount` |
| `ConfirmPayment` | POST | `[Authorize]` (owner) | `ConfirmPaymentRequest{InvoiceId, PaymentReference}` | 200 `{message:"Payment confirmed."}` or 400 `{error:"Failed to confirm payment."}` | only succeeds for Sandbox gateway — VNPay always returns false (callback-authoritative) |
| `InitiatePayment` | POST | `[Authorize]` (owner) | `InitiatePaymentRequest{InvoiceId, Provider?, ReturnUrl?}` | `PaymentInitiationDTO{Provider, PaymentReference, RedirectUrl?}` | `FinalAmount<=0` (reachable with a 100% promotion or when points cover the whole remainder) finalizes immediately, no gateway call, `Provider="None"`, `PaymentReference` defaults to `ZERO-AMOUNT` (`invoice.PaymentReference ?? "ZERO-AMOUNT"`), `AlreadyPaid=true`; a missing/unowned/non-Pending invoice returns 400 `{error:"Cannot start payment for this invoice."}` |
| `PaymentCallback` | GET/POST | `[AllowAnonymous]` | `provider` query + gateway-specific query/form/raw-body fields | VNPay: `{"RspCode","Message"}`; others: generic `{message:"Payment processed."}` on Confirmed/AlreadyConfirmed or `{error}` | signature-verified per gateway; idempotent; amount cross-checked; `[AllowAnonymous]` by design (called by the gateway's servers); a rejected non-VNPay callback returns 400 `{error:"Callback rejected."}`; a VNPay exception still returns HTTP 200 with an error `RspCode` body (so VNPay does not retry) |
| `ValidateDiscountCode` | POST | `[Authorize]` | `ValidateDiscountCodeRequest{Code, RoomId, ShowTimeId, Total (double), Seats[]}` (wire name kept for FE compat; resolves a `PromotionProgram` by `Code`) | non-throwing usability/amount result (`Valid`, `DiscountAmount`, limited by the program's `MaxDiscountAmount` and the order total) | `Seats[]` lets the server compute the per-ticket-unit saving the same way booking does; empty for a food-only quote (saving is 0, but the code's existence/window/usage is still validated) |
| `ValidateTicket` | POST | Admin | `ValidateTicketRequest{QrCode}` | ticket validation result | requires `Invoice.Status==Paid`; 404 `"Ticket not found."`, 400 `"Ticket is no longer valid."` (deactivated ticket) and rejects an already-used ticket; unlike `Gate/Scan` it applies no theater or time-window check; this is the gate check-in endpoint but gated plain `Admin`, not `RoleNames.GateKeepers` — cross-check against `Gate/Scan` in `CinemaController` which IS staff-accessible (see discrepancy note below). No frontend app calls it (only the generated `payment-http.service.ts` exposes it) |

### Invoices (banner `// ── Invoices ──`)

| Action | Verb | Auth | Request | Response |
|---|---|---|---|---|
| `GetMyInvoices` | POST | `[Authorize]` (self) | `PagingSearchDTO` | `DefaultSearchResults<InvoiceDTO>` scoped to caller; every ticket carries movie, theater, room, show time, seat and QR token (the same as `GetInvoice`) |
| `GetInvoice` | GET | `[Authorize]` (self) | `[FromQuery] Guid id` | `InvoiceDTO` |
| `GetInvoices` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<InvoiceAdminDTO>` — admin-wide list (separate from `CinemaController`'s `Invoice (admin)` region, which also exposes status update/delete) |
| `GetRevenue` | GET | Admin | `from`, `to` (query) | revenue summary |
| `GetRevenueByDay` | GET | Admin | `days` (query, default 7) | |
| `GetRevenueByMovie` | GET | Admin | `from`, `to` | |
| `GetRevenueByTheater` | GET | Admin | `from`, `to` | |

Overlap: `PaymentController`'s `GetRevenue*`/`GetInvoices` family overlaps in purpose with `CinemaController`'s `StaffReport` and `Invoice (admin)` regions. Consumers differ: the `GetRevenue*` family is called by CinemaAdmin's `dashboard` and `reports` components, `StaffReport.GetSales` by CinemaStaff's `sales-reports`. Owner input needed: whether the two surfaces should be consolidated.

---

## 3. CinemaController (`/swagger/cinema`) — `api/Cinema/*`

~2370 lines (as of 2026-11-29), organized by `#region`. Reads are public unless noted; writes are `[Authorize(Roles = RoleNames.Admin)]` unless a `RoleNames.*` composite is shown.

### Movies / Theaters / ShowTimes (top of file; comments are in `#region Reviews`, `SearchShowTimes`/`GetMovieLanguages` in `#region Search`)

| Action | Verb | Auth | Request | Response | Notes |
|---|---|---|---|---|---|
| `UploadImage` | POST | Admin | `IFormFile` (jpg/png/webp/gif, ≤5MB) | `UploadResultDTO{Url}` | 400 when the extension/Content-Type is not an allowed image **or the file's leading bytes are not that image format** (`ImageSignature`; a renamed HTML/script/SVG file is refused) |
| `GetRecommendedMovies` | POST | anonymous | `count` query (default 8) | `List<MovieDTO>` — personalized if signed in | |
| `GetMovies` | POST | anonymous | `PagingSearchDTO` (filters `search`, `director`, `movieTypeId`, `language`, `theaterId`, `date`, `status` = `now`/`coming`) | `DefaultSearchResults<MovieDTO>` | |
| `GetNowShowingMovies` | POST | anonymous | `PagingSearchDTO` | same — `IsNowShowing` filter | |
| `GetComingSoonMovies` | POST | anonymous | `PagingSearchDTO` | same — `IsComingSoon` filter | |
| `GetMovie` | GET | anonymous | `id` query | `MovieDetailDTO` (personalized `CanReview` if signed in) | |
| `GetMovieBySlug` | GET | anonymous | `slug` query | `MovieDetailDTO` | 404 for an unknown slug **and for a deactivated (deleted) movie**, matching the listing, which only shows active movies. `ShowTimes` is **bounded**: `[LocalNow(), today + ScheduleWindowDays)` with `ScheduleWindowDays = 4` (today + the next 3 days), lower bound `now` so an already-started screening is not returned. Every public surface slices this one payload client-side — detail-page date tabs, `?showTimeId=` deep links, the home quick-booking bar — so a showtime outside the window is invisible to all of them (see `business-rules.md`, "Public schedule window") |
| `SearchImdbMatches` | POST | Admin | `PagingSearchDTO` (filters `title` required, `year` optional) | `DefaultSearchResults<ImdbMatchDTO>` — up to 10 OMDb title matches (`imdbId`, `title`, `year`, `posterUrl`); empty when OMDb key is blank/unreachable | Powers the movie dialog's "Find IMDb ID" button |
| `CreateMovie` | POST | Admin | `CreateMovieRequest` | `MovieDetailDTO` | |
| `UpdateMovie` | PUT | Admin | `UpdateMovieRequest` | `MovieDetailDTO` (slug never regenerated) | |
| `DeleteMovie` | DELETE | Admin | `id` query | 204 — soft delete (`IsActive=false`) | |
| `AddComment` | POST | `[Authorize]` | `movieId` query + `AddCommentRequest{Content, ParentId?}` | `CommentDTO` | gated by `EnsureCanReviewAsync` (must have watched the movie, else 403); content 1-2000 chars (400); `ParentId` must be an approved top-level comment of the same movie (400) |
| `RateMovie` | POST | `[Authorize]` | `movieId` query + `RateMovieRequest{Score, Review?}` | 204 | same watch-gate (403); `Score` must be 1-10 (400); `Review` max 1000, `null` keeps the saved review, blank clears it; one row per (movie, user) |
| `GetMovieComments` | POST | anonymous | `movieId` query + `PagingSearchDTO` | `DefaultSearchResults<CommentDTO>` | approved top-level comments newest first, each with replies; `isMine` set for a signed-in caller |
| `UpdateOwnComment` | PUT | `[Authorize]` | `commentId` query + `UpdateCommentRequest{Content}` | `CommentDTO` | author only (403 otherwise), same length rules |
| `DeleteOwnComment` | DELETE | `[Authorize]` | `commentId` query | 204 | author only (403 otherwise); its replies are removed too |
| `SearchShowTimes` | POST | anonymous | `PagingSearchDTO` (filters `movieId`, `theaterId`, `movieTypeId`, `language`, `date` yyyy-MM-dd, `timeFrom`/`timeTo` HH:mm) | `DefaultSearchResults<ShowTimeSearchResultDTO>` | upcoming showtime x room rows ordered by start; page size capped at 100 (default 20); `timeFrom` after `timeTo` is 400 |
| `GetMovieLanguages` | GET | anonymous | - | `string[]` | distinct languages of active movies |
| `GetTheaters` | POST | anonymous | `PagingSearchDTO` | `DefaultSearchResults<TheaterDTO>` | |
| `GetTheater` | GET | anonymous | `id` query | `TheaterDTO` | |
| `GetTheatersByMovie` | POST | anonymous | `PagingSearchDTO` | theaters currently screening a movie | |
| `CreateTheater` / `UpdateTheater` / `DeleteTheater` | POST/PUT/DELETE | Admin | `Create/UpdateTheaterRequest` / `id` | `TheaterDTO` / 204 — requests carry `MaxSeatsPerBooking` (1-50, default 10, 400 otherwise) | |
| `GetShowTimes` | POST | anonymous | `PagingSearchDTO` | `DefaultSearchResults<ShowTimeListDTO>` | |

### Comment moderation (admin, inline before numbered regions)

| Action | Verb | Auth | Request | Response |
|---|---|---|---|---|
| `GetCommentsForModeration` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<CommentModerationDTO>` |
| `ModerateComment` | POST | Admin | `ModerateCommentRequest{CommentId, Approved}` | `{message}` / 404 |
| `DeleteComment` | POST | Admin | `DeleteCommentRequest{CommentId}` | `{message}` / 404 — cascades to direct replies |

### Catalog lookup CRUD regions (list is anonymous, Get-by-id anonymous, Create/Update/Delete Admin — unless noted)

| Region | List/Get | Write | Notable actions beyond basic CRUD |
|---|---|---|---|
| `AgeRestriction` | anonymous | Admin | — |
| `MovieType` | anonymous | Admin | — |
| `Template` | **Admin-only even to list/get** | Admin | notification-template CRUD (booking-confirmation content) |
| `SeatType` | anonymous | Admin (Update only) | no Create/Delete — seeded 2 rows/theater (Standard+Double) at theater creation |
| `PatronCategory` | anonymous (+`GetPatronCategoriesByTheater`) | Admin | |
| `TimeSlot` | anonymous | Admin | |
| `TicketPrice` | anonymous | Admin | + `UpsertTicketPrices` (batch, one multiplier across several days) |
| `UserType` | `GetUserTypes` / `GetUserType` / `Create` / `Update` / `Delete` | Admin (all, reads included) | The reads were anonymous until 2026-12-13 and exposed the role list; only CinemaAdmin (user-types screen, user dialog) calls them, so they are now `[Authorize(Roles = RoleNames.Admin)]` and off the `AnonymousAllowList` |
| `MemberShip` | anonymous | Admin | |
| `Holiday` | anonymous | Admin | + `GetHolidayTimeSlotPrices` (`[HttpPost]` `PagingSearchDTO`, filters `holidayId` / `theaterId`) and `UpsertHolidayTimeSlotPrices` (batch for one holiday + theater; an item with a `null` `priceMultiplier` removes that slot's override). **Both Admin-only**, including the read. Rejects non-positive factors, duplicate slots in one request, and slots of another theater |
| `News` | anonymous (`GetNewsList`, `GetNews`) — **published articles only**: a caller who is not an Admin never receives drafts, whatever `isPublished` filter they send (`GetNews` of a draft is 404); an Admin sees drafts too | Admin | |
| `Person` | **Admin-only** for CRUD; `GetPeopleByNames` is `[AllowAnonymous]` | Admin | |
| `PromotionCampaign` | `GetPromotionCampaigns` / `GetPromotionCampaign` (list is `[HttpPost]`) | List/Get anonymous (in `AnonymousAllowList`); Admin (`Create`/`Update`/`Delete`) | Campaign grouping for promotions; the list filters by name text via `filters.name` (the admin screen's key) or the older `filters.keyword` (`#region PromotionCampaign`); standard CRUD, no extra actions |
| `PromotionProgram` | `GetPublishedPromotionPrograms` `[AllowAnonymous]`; `GetPromotionPrograms`/`GetPromotionProgram` Admin | Admin | Single promotion/pricing entity; triggered by `Code` xor `AutoApply` |
| `SplashBanner` | `GetActiveSplashBanner` `[AllowAnonymous]` (returns `List<SplashBannerDTO>`, 0 or 1 items); rest Admin | Admin | |
| `FoodAndDrink` | anonymous | Admin | + `GetFoodStock` (`[HttpGet]`, `id` query → `FoodStockDTO{FoodAndDrinkId, TrackInventory, QuantityOnHand}`) and `SetFoodStock` (`[HttpPut]`, `SetFoodStockRequest{FoodAndDrinkId, TrackInventory, Quantity 0..1000000}` → `FoodStockDTO`). **Both Admin-only**: the exact quantity is never on the public `FoodAndDrinkDTO` (it shows `AvailableQuantity` capped at 10). `SetFoodStock` writes one `Adjust` row in `StockMovement` in the same transaction; a combo or a negative quantity is refused (400), an unknown id is 404. `CreateFoodAndDrink`/`UpdateFoodAndDrink` cannot write stock, and both refuse `Kind = Combo` (400, "Combo cannot be set here") — combo-ness is written only by `SaveComboComposition`, so updating an existing combo keeps its kind whatever the request says. `GetFoodAndDrinks` accepts a `kind` filter (enum name or number). `DeleteFoodAndDrink` is refused (400) for an item used in a combo or with any `StockMovement` row |
| `Room` | anonymous | Admin | |
| `RoomType` | anonymous | Admin | + `GetRoomTypePatronCategoryPrices` / `SaveRoomTypePatronCategoryPrices` (Admin) |
| `ShowTime` | anonymous list (`GetShowTimeList`) and anonymous `GetShowTime` (bare `[HttpGet]`, no `[Authorize]`); `CreateShowTime` (`[HttpPost]`), `UpdateShowTime` and `DeleteShowTime` are Admin-only. `GetShowTimeCalendar` (Admin, `[HttpPost]`, `PagingSearchDTO`) backs the admin week timetable: filters `movieId`, `theaterId`, `projectionForm`, `from`, `to` (StartTime, half-open) are applied in SQL and it returns slim `ShowTimeCalendarItemDTO` rows (no room/price names; open a block with `GetShowTime`). Page size is capped by `PagingSearchDTO`'s `[Range(0, 200)]`; the UI pulls pages 2..N in parallel. `GetShowTime` is anonymous, and `ControllerAuthorizationCoverageTests.AnonymousAllowList` (`:59`) records it as deliberately public. Owner input needed: confirm `GetShowTime` is meant to be public | Admin | |
| `MovieTypeDetail` | anonymous list | Admin (Create/Delete) | Movie↔MovieType join |
| `Room seat map` | `GetRoomSeatMap` = `RoleNames.StaffApp` | Admin | `SaveRoomSeatMap`, `ResizeRoomSeatGrid`, `RemoveRoomSeat` |
| `Invoice (admin)` | Admin | Admin | `GetInvoices` (`PagingSearchDTO.Filters`: `status` = `InvoiceStatus`, `theaterId` = Guid → only that theater's invoices; no `theaterId` lists every theater, including legacy rows with a null theater; each `InvoiceAdminDTO` carries `TheaterId` + `TheaterName`, both null on legacy rows), `UpdateInvoiceStatus` (undefined enum values rejected; transitions constrained, see business-rules), `DeleteInvoice` (restores food stock, redeemed points if was Pending) |
| `Loyalty` | `GetEffectiveLoyaltyRate` anonymous; rest Admin | Admin | `SaveLoyaltySetting` (requires `TheaterId`), `ResetTheaterLoyaltyToDefault` (`[HttpDelete]`, `theaterId` query); `GetEffectiveLoyaltyRate?theaterId=` (required) returns `{pointsPerUnit, pointValueVnd, isCustom}`. No global-setting endpoints |
| `Combo` | `GetComboComponents` `[AllowAnonymous]` | `RoleNames.Admin` | `SaveComboComposition` |

### Staff-area regions (gated by `RoleNames.*` composites, not plain Admin)

| Region | Role gate | Actions |
|---|---|---|
| `Gate` | `RoleNames.GateKeepers` (`Admin,TheaterStaff`) | `Scan` (QR scan — a refused scan is still HTTP 200 with `Outcome` field; only auth failures are 403; an admitted K-rated ticket returns `GuardianRequired=true`; a ticket of an ID-check patron category returns `RequiresIdCheck=true` on every outcome that shows ticket details, i.e. not `NotFound`, `NotPaid` or `WrongTheater`), `Lookup` (find today's paid tickets by invoice code/phone) |
| `BoxOffice` | `RoleNames.Sellers` (`Admin,TheaterStaff`) | `Quote` (dry-run price), `Sell` (creates `Paid` invoice directly), `GetShowtimesToday`, `FindCustomer` (by exact phone) |
| `StaffReport` | `RoleNames.Reporting` (`Admin` only) | `GetAuditLog` (paged `PagingSearchDTO`, no 92-day cap; filters `from`, `to`, `action` (`AuditAction` enum), `actorId`, `theaterId` (a theater outside the caller's scope is 403); the `from`/`to` filters take a bare date `yyyy-MM-dd` as a day on the THEATER's clock, Asia/Ho_Chi_Minh 00:00 to 23:59:59.997, converted to UTC before comparing with the UTC `CreationTime`, so an action at 03:00 local belongs to that local date; a value with a time of day is used as sent. This is the calendar day, unlike the sales reports whose business day starts at the 06:00 cut-off), `GetSales`, `GetOccupancy`, `GetKpis` (`StaffReportRequest`: date range capped at 92 days, theater-scoped) |
| `Operations` | `RoleNames.StaffApp` (`Admin,TheaterStaff`); `BlockSeat`/`BlockRoom` are `RoleNames.Approvers` (`Admin`) only | `GetScheduleBoard`, `ReportIncident`, `GetIncidents`, `GetIncident`, `ResolveIncident`, `BlockSeat`, `BlockRoom` (`BlockSeat`/`BlockRoom` require the `Approvers` role outright — 403 otherwise, no PIN-based alternate path; they set `Incident.BlocksSeat`/`BlocksRoom`, and `ResolveIncident`'s optional `Unblock` flag, which also needs `Approvers`, reopens the seat/room) |

---

## 4. SignalR hubs (not controllers, but part of the API surface)

| Hub | Route | Auth | Notes |
|---|---|---|---|
| `BookingHub` | `/hubs/booking` | open to guests (no token needed to connect, `JoinRoom` and receive events); `[Authorize]` on `LockSeat` and `UnlockSeat` | `JoinRoom`, `LockSeat`, `UnlockSeat`, `ExtendHold` (client→hub, `[Authorize]`: extends the caller's own live locks to 15 minutes in total when checkout is reached; an unauthenticated `LockSeat`/`UnlockSeat` is rejected with a hub error); a user holds at most 20 locks across all connections and may send 30 `LockSeat` requests per minute, beyond which the caller gets `SeatLockFailed`; `SeatLockFailed` (caller-only), `SeatLocked` (room broadcast to everyone except the locker, payload = seat id only)/`SeatUnlocked`/`SeatBooked` (group broadcast). On disconnect (`OnDisconnectedAsync`) the seats the dropped connection held are released with a `SeatUnlocked` broadcast |
| `StaffHub` | `/hubs/staff` | `[Authorize(Roles=RoleNames.StaffApp)]` | `IncidentRaised` is the only server-to-client event (`StaffHub.IncidentRaisedEvent`); `JoinTheater(theaterId)` / `LeaveTheater(theaterId)` (client-to-hub). It has no food-order or stock events |

JWT for both is read from the `access_token` query string for any path starting with `/hubs` (configured in `Program.cs`), not the `Authorization` header.

---

## Discrepancies / things to verify further

- `PaymentController.ValidateTicket` is gated `[Authorize(Roles = RoleNames.Admin)]` (Admin-only), while `CinemaController`'s `Gate/Scan` region (the apparent gate-scan flow used by staff) is gated `RoleNames.GateKeepers` (`Admin,TheaterStaff`). If `TheaterStaff` is meant to do gate check-in in practice (the CinemaStaff app's gate-scan UI calls `Gate/Scan`, not `PaymentController.ValidateTicket`), confirm whether the two are the same logical operation exposed twice with different role gates, or two distinct code paths (admin manual override vs. staff gate terminal). Owner input needed: whether `ValidateTicket` is an intended admin manual override or an unused endpoint to retire.
- `PaymentController` has its own `GetInvoices`(Admin)/`GetRevenue*` family that overlaps in purpose with `CinemaController`'s `Invoice (admin)` region and `StaffReport.GetSales`. Not necessarily a bug (different DTOs/scopes), but consumers differ (see the Invoices section note). Owner input needed: which surface is canonical.
