# API coverage (owner: api- specs)

Status: `Covered`, `Partial (why)` or `Gap (why)`. Kept by hand, one row changed in the same change as its spec.
Sources: `docs/en/01-business/business-rules.md` (br sN = section N), `roles-permissions.md`, `docs/en/03-technical/api-spec.md`, `AGENTS.md`.
Rule ids (`BR-*`) are the tags used in `{ tag: ['@BR-...'] }`; `API-*` ids group the controller actions.

## Business rules (docs/en/01-business/business-rules.md)

| Id | Item | Source | Spec | Status |
|---|---|---|---|---|
| BR-SEAT-01 | Advisory seat lock is process-local | br s1 | api-seat-hub | Partial (locks observed through GetSeats/booking; process-locality itself is architectural) |
| BR-SEAT-02 | Lock duration 5 min, lazy expiry | br s1 | api-seat-hub | Partial (fresh lock live; the 5-min expiry is not waited for, unit tests cover it) |
| BR-SEAT-03 | Pending-invoice hold 15 min (reaper) | br s1 | api-booking-lifecycle; `BookingIntegrityIntegrationTests` (real SQL Server) | Covered (the reaper is a timer with no endpoint, so the integration test ages the invoice in the DB and calls `ExpireStalePendingBookingsAsync`: held at 14 min, released at 16, extra 15 min once payment started; e2e proves the admin-cancel side effect) |
| BR-SEAT-04 | DB unique index prevents double booking | br s1 | api-booking-lifecycle; `BookingIntegrityIntegrationTests` | Covered (the index itself is exercised by writing a second active ticket straight into the table) |
| BR-SEAT-05 | In-process booking gate, all-or-nothing seat sets | br s1 | api-booking-lifecycle | Covered |
| BR-SEAT-06 | Double (paired) seats booked together | br s1 | api-booking-lifecycle | Covered |
| BR-SEAT-07 | Aisle cells are not bookable | br s1 | api-booking-lifecycle, api-operations | Partial (booking an aisle needs a room with aisles: skipped with a reason when none exists; BlockSeat on an aisle not driven) |
| BR-SEAT-08 | Advisory lock checked on every booking | br s1 | api-seat-hub | Covered |
| BR-SEAT-09 | Seat lock lifetime, owner-only unlock, 20 locks per user across all connections | br s1 | api-seat-hub | Covered |
| BR-SEAT-11 | Reaching checkout extends the caller's live seat locks to 15 minutes total (hub `ExtendHold`, signed-in owner only) | br s1 | api-seat-hub | Partial (the call and the hold staying are tested; the 15-minute length is not waited for, unit tests cover it) |
| BR-SEAT-10 | Guests may watch the room (hub open) but only a signed-in customer may lock/unlock; 30 lock requests a minute per user | br s1 | api-seat-hub, user-guest-seat-hold | Covered |
| BR-BOOK-01 | Seat state machine Available/Reserved/Occupied/Used | br s2 | api-booking-lifecycle, api-seat-hub, api-gate | Covered |
| BR-BOOK-02 | Online booking starts Pending | br s2 | api-booking-lifecycle | Covered |
| BR-BOOK-03 | Online checks: sale window, max seats, age gate, ID-check category | br s2 | api-booking-lifecycle, api-operations | Partial (OnlineSalesCloseMinutesAfterStart config not changeable at runtime) |
| BR-BOOK-04 | Counter sale is Paid at creation | br s2 | api-operations | Covered |
| BR-BOOK-05 | Only Pending can be paid; customers cannot cancel | br s2 | api-payment-flow | Covered |
| BR-BOOK-06 | Stale-Pending auto-expiry (reaper) | br s2 | api-payment-flow; `BookingIntegrityIntegrationTests` | Covered (same as BR-SEAT-03) |
| BR-BOOK-07 | Expiry side effects (seats, points, promo use, stock) | br s2 | api-booking-lifecycle, api-promotions, api-loyalty-points | Partial (side effects proven via admin cancel; food stock restore not driven) |
| BR-BOOK-08 | Paid side effects (payment row, loyalty, e-ticket) | br s2 | api-payment-flow, api-loyalty-points | Partial (payment row and e-ticket mail are not observable through the API) |
| BR-BOOK-09 | Gate age check, guardian and ID-check flags | br s2 | api-gate | Partial (K guardian flag and ID-check flag on scan not driven) |
| BR-BOOK-10 | Gate check-in atomic admit; ValidateTicket Admin-only no window | br s2 | api-gate | Covered |
| BR-BOOK-11 | Refunds are not supported | br s2 | api-payment-flow | Covered |
| BR-BOOK-12 | InvoiceStatus.Failed is never set by flows | br s2 | api-payment-flow | Covered |
| BR-BOOK-13 | Admin status override is constrained | br s2 | api-payment-flow | Covered |
| BR-PAY-01 | Callback-authoritative, not redirect-authoritative (Sandbox vs VNPay) | br s3 | api-payment-flow | Covered |
| BR-PAY-02 | VNPay IPN response contract (RspCode mapping) | br s3 | api-payment-flow, api-payment-callback | Covered (including a failure IPN that arrives after the success: answered 02, invoice stays Paid) |
| BR-PAY-03 | VNPay amount is x100, HMAC-SHA512 signing | br s3 | api-payment-flow | Covered |
| BR-PAY-04 | Callback idempotency (replay, concurrent deliveries) | br s3 | api-payment-flow | Covered |
| BR-PAY-05 | Amount cross-check before status checks | br s3 | api-payment-flow | Covered |
| BR-PAY-06 | PaymentCallback is AllowAnonymous, signature is the trust | br s3 | api-payment-flow, api-payment-callback | Covered |
| BR-PAY-07 | Zero-amount checkout skips the gateway | br s3 | api-loyalty-points | Covered |
| BR-PRICE-01 | Pricing formula (category price x factor + 3D + base price) | br s4 | api-booking-lifecycle | Covered |
| BR-PRICE-02 | Category has no fallback price | br s4 | api-booking-lifecycle | Covered |
| BR-PRICE-03 | Seeded time-of-day factors; late-night guidance | br s4 | - | Gap (seed data only; existing DBs keep their own multipliers) |
| BR-PRICE-04 | Holiday overrides weekday matrix, never stacks | br s4 | api-booking-lifecycle | Covered |
| BR-PRICE-05 | Holiday factor per time slot, default as fallback | br s4 | api-booking-lifecycle | Partial (default multiplier proven; per-slot HolidayTimeSlotPrice rows are covered by BookingServiceTests) |
| BR-PRICE-06 | 3D surcharge and showtime BasePrice are flat adds | br s4 | api-booking-lifecycle | Partial (BasePrice proven under a holiday; 3D surcharge runs when a 3D-capable room type exists) |
| BR-PRICE-07 | Seat-kind gating (category x seat type, room type x category) | br s4 | api-booking-lifecycle | Partial (double vs standard category mismatch proven; theater seat-type/category structure is admin UI data) |
| BR-PRICE-08 | ShowTime scheduling validation chain | br s4 | - | Gap (showtime scheduling chain belongs to the admin showtime spec) |
| BR-PROMO-01 | Single promotion mechanism, Code xor AutoApply | br s5 | api-promotions | Covered |
| BR-PROMO-02 | AutoApply restrictions (eligibility, Info mechanic) | br s5 | api-promotions | Partial (Members tier gating not driven) |
| BR-PROMO-03 | One program per invoice, no tier percentage discount | br s5 | api-promotions, api-booking-lifecycle | Covered |
| BR-PROMO-04 | Loyalty points earned (integer division, on Paid) | br s5 | api-loyalty-points, api-payment-flow | Covered |
| BR-PROMO-05 | Loyalty points redeemed (min of request, balance, amount) | br s5 | api-loyalty-points | Covered |
| BR-PROMO-06 | Points/value rates independent, per theater | br s5 | api-loyalty-points | Covered |
| BR-AUTH-01 | Account lockout 5 failures / 15 min | br s6 | api-identity-auth | Covered |
| BR-AUTH-02 | Only Active accounts sign in | br s6 | api-identity-auth | Covered |
| BR-AUTH-03 | Last active Admin is protected | br s6 | - | Gap (a regression would deactivate the only admin of the shared DB) |
| BR-AUTH-04 | Password hashing and wrong-password message | br s6 | api-identity-auth | Covered |
| BR-AUTH-05 | Email confirmation gates password login only | br s6 | api-identity-auth | Partial (the emailed confirm/reset tokens are not observable) |
| BR-AUTH-06 | Social login bypasses 2FA | br s6 | api-identity-auth | Gap (needs a real Google/Facebook token; only input validation is driven) |
| BR-AUTH-07 | Account linking by email (Google/Facebook) | br s6 | api-identity-auth | Gap (needs a real provider token) |
| BR-AUTH-08 | 2FA code rules | br s6 | api-identity-auth | Partial (the emailed code is not observable: format and refusals only) |
| BR-AUTH-09 | JWT claims and per-request revalidation | br s6 | api-identity-auth | Covered |
| BR-AUTH-10 | 403 for role mismatch, 401 only for no token | br s6 | api-roles-matrix | Covered |
| BR-SCHEMA-01 | Enums are append-only | br s7 | - | Gap (source/unit-test rule, not an e2e behaviour) |
| BR-SCHEMA-02 | Reserved ordinals never reused | br s7 | api-payment-flow | Partial (status 4 is refused; AuditAction 4/16 not driven) |
| BR-SCHEMA-03 | Single shared AuditLog table | br s7 | api-gate, api-operations | Covered |
| BR-SCHEMA-04 | datetime not datetime2 | br s7 | - | Gap (database column type, not visible through the API) |
| BR-SCHEMA-05 | Schema via hand-edited SQL, not EF migrations | br s7 | - | Gap (repository process rule) |
| BR-OPS-01 | Block seat/room requires Approvers (Admin) | br s8 | api-operations, api-roles-matrix | Covered |
| BR-OPS-02 | Staff reports capped at 92 days, theater-scoped | br s8 | api-operations, api-roles-matrix | Partial (92-day cap and Admin-only proven; cross-theater 403 needs a theater-scoped report caller, reports are Admin-only) |
| BR-OPS-03 | CSV export is client-side only | br s8 | - | Gap (client side only: no endpoint) |
| BR-OPS-04 | Promotional-email consent record | br s8 | api-identity-auth | Partial (default false and preference toggle proven; the ConsentChanged audit row is not asserted) |
| BR-OPS-05 | Age attestation record | br s8 | api-booking-lifecycle | Partial (the age gate is proven; the AgeConfirmed audit row is read only by action filter in api-operations) |
| BR-OPS-06 | Templates vs notification preferences are distinct | br s8 | api-catalog-reference-data, api-identity-auth | Covered |
| BR-OPS-07 | Splash banner active computation and validation | br s8 | api-operations | Covered |
| BR-REV-01 | Reviews are watch-gated | br s8b | api-reviews | Covered |
| BR-REV-02 | Score range 1-10, one rating per movie and user | br s8b | api-reviews | Covered |
| BR-REV-03 | Private review text | br s8b | api-reviews | Covered |
| BR-REV-04 | Comment text 1-2000 chars | br s8b | api-reviews | Covered |
| BR-REV-05 | Replies one level deep | br s8b | api-reviews | Covered |
| BR-REV-06 | Own comments edit/delete | br s8b | api-reviews | Covered |
| BR-REV-07 | Liked threshold >= 7 | br s8b | api-reviews | Gap (needs GetRecommendedMovies ranking on real history) |
| BR-DISC-01 | ValidateTicket Admin-only vs Gate.Scan staff (discrepancy) | br s9 | api-gate, api-roles-matrix | Covered |
| BR-DISC-02 | BackOffice/StockApprovers constants unused by any [Authorize] | br s9 | - | Gap (a code-level observation, no endpoint) |

## API action groups: IdentityController

| Id | Item | Source | Spec | Status |
|---|---|---|---|---|
| API-ID-AUTH | Login, Register, ForgotPassword, ResetPassword, ConfirmEmail, ResendVerification, VerifyTwoFactor | api-spec s1 | api-identity-auth | Partial (emailed tokens and 2FA codes are not observable; an admin-created user signs in at once: fixed, verified) |
| API-ID-SOCIAL | GoogleLogin, FacebookLogin input validation | api-spec s1 | api-identity-auth | Partial (input validation only; real provider tokens unavailable) |
| API-ID-PROFILE | GetProfile, UpdateProfile, UpdateNotificationPreferences, ChangePassword, SetTwoFactor | api-spec s1 | api-identity-auth | Covered (an admin-created throwaway signs in; UpdateProfile answers 400 for a taken phone: fixed, verified) |
| API-ID-ADMIN | GetUsers, CreateUser, UpdateUser, DeleteUser | api-spec s1 | api-identity-auth | Covered |
| API-ID-RATE | Rate-limit policies auth / auth-email | api-spec s1 | api-identity-auth, api-roles-matrix | Partial (policies not exhausted: would lock the shared suite out; 429 accepted for auth-email) |

## API action groups: PaymentController

| Id | Item | Source | Spec | Status |
|---|---|---|---|---|
| API-PAY-SEATS | GetSeats, GetShowTimePrices (anonymous reads) | api-spec s2 | api-booking-lifecycle | Covered |
| API-PAY-BOOK | CreateBooking | api-spec s2 | api-booking-lifecycle | Covered |
| API-PAY-PAY | InitiatePayment, ConfirmPayment, PaymentCallback | api-spec s2 | api-payment-flow | Covered |
| API-PAY-DISC | ValidateDiscountCode | api-spec s2 | api-promotions | Covered |
| API-PAY-VALIDATE | ValidateTicket (Admin) | api-spec s2 | api-gate | Covered |
| API-PAY-INV | GetMyInvoices, GetInvoice (owner scope) | api-spec s2 | api-payment-flow | Covered |
| API-PAY-ADMIN | GetInvoices, GetRevenue, GetRevenueByDay/Movie/Theater (Admin) | api-spec s2 | api-roles-matrix | Partial (role gate only; revenue figures not asserted) |

## API action groups: CinemaController

| Id | Item | Source | Spec | Status |
|---|---|---|---|---|
| API-CIN-MOVIE | Movies: GetMovies, GetNowShowing, GetComingSoon, GetMovie, GetMovieBySlug, Create/Update/Delete, GetRecommendedMovies, SearchImdbMatches, UploadImage | api-spec s3 | api-reviews, api-roles-matrix | Partial (CreateMovie/DeleteMovie used as set-up; list/search in api-public-catalog; UploadImage gate only) |
| API-CIN-REVIEW | Reviews: AddComment, RateMovie, GetMovieComments, UpdateOwnComment, DeleteOwnComment, moderation | api-spec s3 | api-reviews | Covered |
| API-CIN-THEATER | Theaters: GetTheaters, GetTheater, GetTheatersByMovie, Create/Update/Delete | api-spec s3 | api-roles-matrix | Partial (reads/gates; CRUD belongs to admin specs) |
| API-CIN-SHOWTIME | ShowTimes: GetShowTimes, GetShowTimeList, GetShowTime, GetShowTimeCalendar, SearchShowTimes, GetMovieLanguages, Create/Update/Delete | api-spec s3 | api-booking-lifecycle, api-roles-matrix | Partial (create/update/delete used and sale window proven; validation chain Gap) |
| API-CIN-AGE | AgeRestriction CRUD | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-MTYPE | MovieType CRUD and MovieTypeDetail | api-spec s3 | api-catalog-reference-data | Partial (MovieType CRUD; MovieTypeDetail gate only) |
| API-CIN-TEMPLATE | Template CRUD (Admin-only reads) | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-SEATTYPE | SeatType reads/Update | api-spec s3 | api-roles-matrix | Partial (gate only) |
| API-CIN-PATRON | PatronCategory CRUD | api-spec s3 | api-roles-matrix | Partial (gate only; prices used by booking specs) |
| API-CIN-TIMESLOT | TimeSlot CRUD | api-spec s3 | api-roles-matrix | Partial (gate only) |
| API-CIN-TICKETPRICE | TicketPrice CRUD, UpsertTicketPrices | api-spec s3 | api-roles-matrix | Partial (gate only) |
| API-CIN-USERTYPE | UserType CRUD | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-MEMBER | MemberShip CRUD | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-HOLIDAY | Holiday CRUD, Get/UpsertHolidayTimeSlotPrices | api-spec s3 | api-catalog-reference-data, api-booking-lifecycle | Partial (CRUD and price effect; per-slot upsert gate only) |
| API-CIN-NEWS | News CRUD, published-only visibility | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-PERSON | Person CRUD, GetPeopleByNames | api-spec s3 | api-roles-matrix | Partial (gate only) |
| API-CIN-PROGRAM | PromotionProgram CRUD, GetPublishedPromotionPrograms | api-spec s3 | api-promotions | Covered |
| API-CIN-CAMPAIGN | PromotionCampaign CRUD | api-spec s3 | api-catalog-reference-data | Covered |
| API-CIN-BANNER | SplashBanner CRUD, GetActiveSplashBanner | api-spec s3 | api-operations | Covered |
| API-CIN-FOOD | FoodAndDrink CRUD, Combo (GetComboComponents, SaveComboComposition) | api-spec s3 | api-roles-matrix, api-booking-lifecycle | Partial (gate and stock refusal; CRUD/combo Gap) |
| API-CIN-ROOM | Room, RoomType, RoomType price matrix, Room seat map | api-spec s3 | api-roles-matrix, api-operations | Partial (gate; BlockRoom effect; seat-map editing Gap) |
| API-CIN-INVOICE | Invoice admin: GetInvoices, UpdateInvoiceStatus, DeleteInvoice | api-spec s3 | api-payment-flow | Covered |
| API-CIN-LOYALTY | Loyalty: GetEffectiveLoyaltyRate, SaveLoyaltySetting, ResetTheaterLoyaltyToDefault | api-spec s3 | api-loyalty-points | Covered |
| API-CIN-GATE | Gate: Scan, Lookup | api-spec s3 | api-gate | Covered |
| API-CIN-BOX | BoxOffice: Quote, Sell, GetShowtimesToday, FindCustomer | api-spec s3 | api-operations | Covered |
| API-CIN-REPORT | StaffReport: GetAuditLog, GetSales, GetOccupancy, GetKpis | api-spec s3 | api-operations | Covered |
| API-CIN-OPS | Operations: GetScheduleBoard, incidents, BlockSeat, BlockRoom | api-spec s3 | api-operations | Covered |

## API action groups: SignalR hubs and cross-cutting

| Id | Item | Source | Spec | Status |
|---|---|---|---|---|
| API-HUB-BOOKING | /hubs/booking: JoinRoom (open to guests), LockSeat, UnlockSeat (signed-in only), disconnect | api-spec s4 | api-seat-hub | Covered |
| API-HUB-STAFF | /hubs/staff: auth and JoinTheater scoping | api-spec s4 | api-seat-hub | Partial (access gate; JoinTheater scoping runs when staff@ is seeded) |
| API-ROLES | Role matrix: anonymous 401, Customer 403, TheaterStaff vs Admin on every gated action | roles-permissions | api-roles-matrix | Covered |
| API-PAGING | PagingSearchDTO in, DefaultSearchResults out; PageSize range | api-spec conventions | api-catalog-reference-data | Covered |

## Endpoints no run touched (`npm run coverage`, 2026-11-29: 164 of 197 actions touched, 29 of 30 routes visited)

This list is generated, not hand-written; the reason column is the author's reading of it and is a `Gap`, not a claim of coverage.

| Group | Actions | Why not covered yet |
|---|---|---|
| Read-by-id of reference data | `GetAgeRestriction`, `GetMovieType`, `GetSeatType`, `GetPatronCategory`, `GetTimeSlot`, `GetTicketPrice`, `GetUserType`, `GetMemberShip`, `GetHoliday`, `GetPromotionCampaign`, `GetSplashBanner`, `GetFoodAndDrink`, `GetRoomType` | The list endpoints and the create/update/delete round trips are covered; the screens never call the single-record read. Cheap to add to `api-catalog-reference-data`. |
| Person management | `GetPerson`, `CreatePerson`, `UpdatePerson`, `DeletePerson` | The cast page creates people through the movie dialog; no spec drives the person endpoints directly. |
| Ticket price writes | `CreateTicketPrice`, `UpdateTicketPrice` | The admin ticket-prices tab is covered through the UI's own save endpoint; these two are not called by any screen. |
| Movie type details | `GetMovieTypeDetails`, `CreateMovieTypeDetail`, `DeleteMovieTypeDetail` | Genres are set through `CreateMovie`/`UpdateMovie`; the detail endpoints look unused by the apps. |
| Lists with no screen | `GetShowTimes`, `GetShowTimeList`, `GetTheatersByMovie` | Superseded by `SearchShowTimes` and the schedule endpoints; confirm they are still needed before testing them. |
| Writes that cannot be undone | `DeleteTheater` | The API has no way to restore a theater and the shared database must keep its theaters. |
| External services | `SearchImdbMatches`, `GoogleLogin`, `FacebookLogin` | Need the OMDb service or a real provider token; only input validation is driven elsewhere. |
| Other | `UpdatePromotionProgram`, `UpdateRoomType`, `SaveRoomTypePatronCategoryPrices` | The UI dialogs that call them are covered but their save step stayed open in the dev run (see `admin.md`); the endpoint itself is untested. |
| Route | `CinemaAdmin /forbidden` | The page a signed-in non-admin is sent to; not visited by a spec. |
