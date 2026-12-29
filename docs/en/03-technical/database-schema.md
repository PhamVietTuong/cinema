# Database Schema

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/database-schema.md)

> Purpose: Every EF Core entity/table — fields, types, constraints, relationships, indexes, and business meaning of non-obvious fields.
> Sources: `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/*.cs`, `.../Enums/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Configurations/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Contexts/CinemaContext.cs`, `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/AuditLog.cs`
> Last reviewed: 2026-11-29

## EF Core quirk — `datetime`, not `datetime2`

`CinemaContext.OnModelCreating` (after `ApplyConfigurationsFromAssembly`) iterates every entity property and forces every `DateTime`/`DateTime?` column to SQL `datetime` instead of EF Core's default `datetime2`:

```csharp
foreach (var entity in mb.Model.GetEntityTypes())
    foreach (var prop in entity.GetProperties())
        if (prop.ClrType == typeof(DateTime) || prop.ClrType == typeof(DateTime?))
            prop.SetColumnType("datetime");
```

This applies automatically to new entities — do not override unless intentional. All `DateTime` columns listed below are `datetime`, not `datetime2`.

Every entity inherits `BaseEntity`: `Id` (`Guid`, client-generated, not DB-identity), `CreationTime` (`DateTime`), `LastUpdatedTime` (`DateTime?`). `Invoice` and `User` redeclare `Id` with `new Guid Id` — same type/semantics, just hides the base property.

**Database option — `READ_COMMITTED_SNAPSHOT ON`.** Both `create_db.sql` and `upgrade_db.sql` contain a guarded `ALTER DATABASE ... SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE` (it disconnects other sessions once, so apply it outside peak hours). Without it, the booked-seat read (`SELECT DISTINCT SeatId FROM InvoiceTicket JOIN Invoice ... Status IN (0,1)`) takes shared locks that deadlocked (SQL error 1205) with `DeleteInvoice` (cascade into `InvoiceTicket`) and invoice inserts under concurrent booking (found by `performance/k6`: 224 deadlocks in one run, 0 after). Readers now use row versions and never block on writers. Double-booking is still prevented by the in-process per-showtime/room booking gate plus the `InvoiceTicket` unique filtered index, neither of which relies on reader locks; a request that loses at the index is answered 400 "seats were just booked by someone else".

Schema changes are hand-written into `cinemabe/sql/create_db.sql` / `upgrade_db.sql` (see root `CLAUDE.md`), not generated via `dotnet ef migrations add` (the single `3-Data/Cinema.Data/Migrations/20260726064153_InitialBaseline` migration and its snapshot exist only as the history-table baseline that `create_db.sql` stamps into `__EFMigrationsHistory`; do not add more) — the Fluent `Configurations/` below still describe the model EF expects, kept in sync by hand. Known drift (2026-11-29 audit): `IX_ShowTime_StartTime`, `IX_Invoice_CreationTime` (`create_db.sql:718`), `IX_AuditLog_CreationTime` (`create_db.sql:776`) and `IX_Invoice_ExchangedFromInvoiceId` (`upgrade_db.sql:315`) exist in the SQL scripts but are not declared in the EF configurations; the `create_db.sql` header DROP list omits `PromotionCampaign` and `Template`, so re-running it on an existing DB fails at the unguarded `CREATE TABLE [PromotionCampaign]` (the `Template` table is created behind an `IF OBJECT_ID(...) IS NULL` guard, so it is simply kept, with its rows). Plain FK-helper indexes on `StockMovement`, `InvoicePayment`, `ComboItem`, `MovieCredit` and `RoomTypePatronCategoryPrice` are defined in `create_db.sql` and not listed per table.

`upgrade_db.sql` also holds two guarded, destructive purge blocks, the child-ticket one a one-shot (marker `purge_child_ticket_done`) and the gift-card one idempotent (guarded by `COL_LENGTH`/`OBJECT_ID`); they delete invoices together with their tickets, payments, food lines and `StockMovement` rows). Their scope, guards and what they do not reverse are recorded in [`../05-process/history.md`](../05-process/history.md). Apply `upgrade_db.sql` to the local dev database only; any other environment needs the owner's fresh confirmation and a verified backup first.

## 1. Identity / Users

### User
| Field | Type | Constraints / notes |
|---|---|---|
| Id | Guid | PK |
| Phone | string | required, max 20, **unique** |
| Email | string | required, max 200, **unique** |
| Name | string | required, max 200 |
| Avatar | string? | |
| PasswordHash, PasswordSalt | byte[] | required |
| Status | UserStatus | Active=0/Inactive=1/Banned=2 |
| UserTypeId | Guid | FK → UserType, `Restrict` |
| TheaterId | Guid? | FK → Theater (shadow, no inverse nav), `SetNull`; set only for `TheaterStaff` |
| MemberShipId | Guid? | FK → MemberShip, `SetNull` |
| Points | int | loyalty balance, default 0 |
| NotifyBookingEmails / NotifyReminderEmails | bool | default true (opt-out) |
| NotifyPromotionEmails | bool | default **false** (opt-in); column default constraint `DF_User_NotifyPromotionEmails` = 0; users created before 2026-11-14 keep their stored value |
| PasswordResetTokenHash | string? | SHA-256 of emailed token |
| PasswordResetExpiresAt | DateTime? | |
| FailedLoginCount | int | default 0 |
| LockoutEndUtc | DateTime? | account lockout until |
| EmailConfirmed | bool | default false (C# initializer only); true for Admin-created, Google and Facebook accounts |
| EmailVerificationTokenHash / EmailVerificationExpiresAt | string? / DateTime? | |
| TwoFactorEnabled | bool | default false |
| TwoFactorCodeHash / TwoFactorCodeExpiresAt | string? / DateTime? | emailed OTP |

Relationships: `UserType` (Restrict), `MemberShip` (SetNull), `Theater` (SetNull). Nav collections: `Invoices`, `Comments`, `Evaluations`.

### UserType
| Field | Type |
|---|---|
| Name | string |

Nav: `Users` (1:many).

### MemberShip (loyalty tier)
| Field | Type | Notes |
|---|---|---|
| Name | string | |
| MinPoints, MaxPoints | int | points range of the tier; tiers carry no percentage discount |

Nav: `Users`. Also referenced by `PromotionProgram.MinMemberShipId` as a minimum-tier gate.

## 2. Catalog — Movies, Cast/Crew, Theaters, Rooms, Seats, Showtimes

### Movie
| Field | Type | Notes |
|---|---|---|
| Title | string | max 300 |
| Slug | string | max 320, **unique** (`IX_Movie_Slug`; also `IX_Movie_IsActive_ReleaseDate` (IsActive, ReleaseDate — now-showing/coming-soon filters)) |
| Description | string | max 2000 |
| Duration | int | minutes |
| ReleaseDate | DateOnly | |
| EndDate | DateOnly? | |
| PosterUrl, TrailerUrl | string? | |
| Director | string? | max 200 |
| Cast | string? | max 1000, legacy free-text; cast is also modeled relationally via `MovieCredit` |
| Language | string? | max 100 |
| Subtitle | string? | |
| ImdbId | string? | max 20, used to match OMDb ratings; falls back to title+year. Admin can auto-fill it via the movie dialog's "Find IMDb ID" button (OMDb title search) |
| IsActive | bool | |
| AgeRestrictionId | Guid | FK → AgeRestriction, `Restrict` |

Relationships: `MovieTypeDetails` (genres join), `ShowTimes` (Cascade), `Comments` (Cascade), `Evaluations` (Cascade), `MovieCredits` (Cascade).

### AgeRestriction
`Code`, `Description`, `MinAge` (int). Nav `Movies` — `Restrict` (can't delete a restriction in use).

### Person (cast/crew)
`Name` (max 200, **unique**, `IX_Person_Name`), `PhotoUrl` (max 500).

### MovieCredit
| Field | Notes |
|---|---|
| MovieId | FK → Movie, Cascade |
| PersonId | FK → Person, Restrict |
| CreditType | enum (Director=1, Actor=2) |
| CharacterName | max 200, actor only |
| DisplayOrder | int |

**Unique** (MovieId, PersonId, CreditType) — one credit per role per movie.

### MovieType / MovieTypeDetail
`MovieType.Name` = genre label. `MovieTypeDetail` is a pure join (composite PK MovieId+MovieTypeId), default EF cascade via required FKs.

### Comment
| Field | Notes |
|---|---|
| MovieId | Cascade |
| UserId | Restrict |
| Content | max 2000 |
| ParentId | self-FK, Restrict — threaded via `Replies` nav |
| IsApproved | bool, default true |

### Evaluation (rating/review)
MovieId (Cascade), UserId (Restrict), Score (int), Review (max 1000). **Unique** (MovieId, UserId).

### Theater
Name (200), Address (500), City (100), Phone, Email, ImageUrl, IsActive, Latitude/Longitude (double?), MaxSeatsPerBooking (int, NOT NULL, default 10, valid 1-50 — most seats one **online** booking may hold at this theater; counter sales are not capped; added by the idempotent `COL_LENGTH` block in `upgrade_db.sql`). The two promotion-cap columns that existed briefly (`MaxPromotionDiscountPercent`, `MaxHolidayPromotionDiscountPercent`) were dropped (2026-11-16) by `upgrade_db.sql`. Nav `Rooms` (Cascade).

### Room
Name (100), TheaterId (Cascade), RoomTypeId (Restrict), TotalRows/TotalColumns (int), Status (RoomStatus: Active=0/Maintenance=1/Inactive=2). Nav `Seats` (Cascade), `ShowTimeRooms`.

### RoomType (per-theater commercial class: Standard/IMAX/4DX/etc.)
TheaterId (Cascade), Name (100), Description, SupportsThreeD (bool), ThreeDSurcharge (double), TurnoverBufferMinutes (int, default 0). Nav `Rooms`, `PatronCategoryPrices`.

### Seat
RoomId (Cascade), RowName (max 5), ColIndex (int), IsActive, Kind (`SeatKind`, int, default 0 — stores only `Standard` (0) or `Aisle` (2); an aisle is a non-bookable gap cell with `SeatGroupId` null and `IsActive` true; `Seat.cs:14`, `create_db.sql` `[Seat].[Kind]`), SeatGroupId (Guid?, **sole source of truth for Standard vs Double** — non-null links the two seats of a double/couple pair, so `Double` is never stored in `Kind`; read the effective kind via `SeatKinds.EffectiveKind` (`cinemabe/Cinema/2-Business/Cinema.Business/Helpers/SeatKinds.cs:17`); no SeatTypeId on Seat). **Unique** (RoomId, RowName, ColIndex). Index on SeatGroupId.

### SeatType (per-theater: exactly Single + Double)
TheaterId (Cascade), Kind (SeatKind enum — matched by Kind, never Name), Name (display only), Description (string?, `nvarchar(max)` NULL), Color (hex, default `#808080`). **Unique** (TheaterId, Kind). Nav `PatronCategories`.

### ShowTime
MovieId (Cascade), StartTime/EndTime (DateTime, **theater-local GMT+7 wall-clock time**, not UTC — compared against `BusinessCalendar.LocalNow()`, which is GMT+7 regardless of the server time zone; the Dockerfile still sets `TZ=Asia/Ho_Chi_Minh`), ProjectionForm (TwoD=1/ThreeD=2 — property of the screening, not the room), ShowTimeType (Normal=0/Premiere=1/Special=2), IsActive. Nav `ShowTimeRooms`. Indexes: `IX_ShowTime_MovieId_StartTime` (replaces the MovieId-only index; the movie's showtimes by date), `IX_ShowTime_StartTime` (serves the admin week calendar's `StartTime` range filter + ordering).

### ShowTimeRoom (join: a showtime assigned to a room)
Composite PK (ShowTimeId, RoomId). BasePrice (`int` in C#, stored as SQL `float` — flat per-showtime manual add-on, not the seat's base price). Nav `InvoiceTickets`.

## 3. Pricing

### PatronCategory (pricing + eligibility engine)
One row per (Theater, SeatKind-via-SeatType, category name). **Omitting a row for a seat kind IS the eligibility rule.**

| Field | Notes |
|---|---|
| TheaterId | Cascade |
| SeatTypeId | FK → SeatType, Restrict (determines SeatKind) |
| Name (100), Description | |
| Price | double, absolute VND — independent per row |
| IsActive | |
| RequiresIdCheck | bool, default false. Counter-only category: `BookingManager.ComposeInvoiceAsync` rejects it for online bookings ("requires an ID check and can only be bought at the counter"), CinemaUser hides it, counter sales allow it |
| IdCheckMessage | max 1000. Editable in the CinemaAdmin patron-category dialog and returned with the showtime prices, but no app displays it: an ID-check category cannot be bought online and the counter shows no notice |

**Unique** (TheaterId, Name, SeatTypeId). Nav `RoomTypePrices`.

### RoomTypePatronCategoryPrice (per-RoomType override/allow-list)
RoomTypeId (Restrict), PatronCategoryId (Cascade), Price (double). **Unique** (RoomTypeId, PatronCategoryId). Zero rows = nothing bookable for that RoomType.

### TicketPrice (time-of-day/day-of-week multiplier)
(TheaterId Cascade, RoomTypeId Restrict, TimeSlotId Restrict, DayOfWeek) → PriceMultiplier (double, default 1). **Unique** on the 4-tuple.

### TimeSlot
TheaterId (Cascade), Name, StartTime/EndTime (string "HH:mm"). Nav `TicketPrices`.

### Holiday
Name, Date (DateOnly), PriceMultiplier (double, default 1.5). No TheaterId — global. `PriceMultiplier` is the holiday's **default** factor; per-time-slot overrides live in `HolidayTimeSlotPrice`. `Date` is not unique, so two holidays can share a date (booking takes the first match).

### HolidayTimeSlotPrice
HolidayId (Cascade), TimeSlotId (Cascade), PriceMultiplier (double, default 1). Unique `(HolidayId, TimeSlotId)`. Overrides `Holiday.PriceMultiplier` for showtimes that start inside that `TimeSlot` on the holiday's date. `TimeSlot` is per theater, so a row is implicitly scoped to that slot's theater. Deleting the holiday or the slot removes its rows. No room-type dimension: one factor per slot for every room type. Created by the idempotent block in `upgrade_db.sql`.

## 4. Promotions / Loyalty

### PromotionProgram (single promotion/pricing entity — campaign-card display + code/auto-apply pricing)
It is the only promotion/pricing entity: one pricing path and one admin screen. A program is triggered by
exactly one of `Code` (customer-entered) **xor** `AutoApply=true`, enforced in
`PromotionProgramManager.ValidateAsync`.

| Field | Notes |
|---|---|
| Title (200), Summary (500)?, BannerUrl? | |
| CampaignId? | FK → PromotionCampaign, SetNull — optional customer-facing grouping/filter |
| Mechanic | enum: Info=0/FixedPrice=1/PercentOff=2 |
| PercentOff? | double, required iff Mechanic=PercentOff, (0,100] |
| Eligibility | enum: Everyone=0/Members=1/StudentOrTeacher=2/AgeLimit=3 |
| MinMemberShipId? | FK → MemberShip, **Restrict**, required iff Eligibility=Members |
| MaxAge? | int, required iff Eligibility=AgeLimit |
| StartDate/EndDate | DateTime |
| ExcludeHolidays | bool |
| AllowedChannelsMask? | int bitmask of SalesChannel; null = all |
| MaxTicketsPerTransaction? | int |
| TermsText (2000)?, DisplayOrder, IsPublished | |
| AutoApply | bool; requires Mechanic != Info, Eligibility in (Everyone, Members), Code null |
| Code? | string, max 50, unique when present (filtered unique index `WHERE [Code] IS NOT NULL`) — mutually exclusive with AutoApply |
| MaxUsage? / UsedCount | int, UsedCount default 0 — a use is reserved (atomic conditional UPDATE, only while below `MaxUsage`) when an invoice whose `PromotionProgramId` points here is created, regardless of trigger (code or auto-apply), and given back when that invoice is cancelled, expires or is deleted while Pending |
| MaxDiscountAmount? | double — caps the *summed* per-unit saving (post-`ComputeProgramSaving`, after the program is resolved) |
| MovieId? | FK → Movie, **SetNull** — optional movie scope. Theater/day/time scope is expressed via `Schedules` instead (no separate fields here) |

Index: (IsPublished, EndDate), MinMemberShipId, Code (filtered unique), MovieId, `IX_PromotionProgram_CampaignId` (CampaignId). `PromotionProgramSchedule` also has non-unique indexes on (PromotionProgramId) and (TheaterId). Nav `Prices`, `Schedules`.

`Invoice.PromotionProgramId` is the only pricing-source column code writes (`Invoice.DiscountId` is an unused column, see the Invoice table).

### PromotionCampaign (admin-managed named grouping, e.g. "C'Student", "Happy Hour")
Name (100, unique), referenced by `PromotionProgram.CampaignId`. The entity, its configuration and table exist, but `CinemaContext` has **no `DbSet`** for it (41 `DbSet`s vs 42 entities); EF reaches it only through `PromotionProgramConfiguration`'s `HasOne(Campaign)`. Managed via its own CRUD screen (Catalog > Promotion Campaigns) rather than being a fixed enum, so new campaign families can be added without a code change. Drives the dynamically-built filter tabs on the customer Promotions page.

### PromotionProgramPrice
PromotionProgramId (Cascade), ProjectionForm?/SeatKind? (null = "any"). Price (double, all-in). **Unique** (PromotionProgramId, ProjectionForm, SeatKind).

### PromotionProgramSchedule
PromotionProgramId (Cascade), TheaterId (Guid?, **Restrict**, null = all theaters), DaysOfWeekMask?, StartTimeOfDay/EndTimeOfDay?. Zero rows = applies everywhere/always.

### SplashBanner
Title, ImageUrl (required), LinkUrl (optional), StartDate/EndDate (DateTime, date-only, inclusive), IsPublished (bool). Index `IX_SplashBanner_IsPublished_EndDate` (IsPublished, EndDate). No FKs, no nav. "Active" is computed against Vietnam local date, not stored.

### LoyaltySetting
TheaterId (Guid, required, **unique** — one row per theater; no global row), PointsPerUnit (int, VND spent per 1 point earned), PointValueVnd (int, VND value of 1 point redeemed). A theater with no row uses the built-in default 1000 / 10 (1,000 VND = 1 point; 100 points = 1,000 VND).

## 5. Booking / Invoicing / Payments

### Invoice (order/booking header)
| Field | Type | Notes |
|---|---|---|
| Id | Guid | redeclared `new` |
| Code | string | max 50, **unique** |
| UserId | Guid? | FK → User, Restrict; null = walk-in counter sale |
| TotalAmount, DiscountAmount, FinalAmount | double | column type `float`; DiscountAmount default 0 |
| DiscountId | Guid? | Unused column: exists in `create_db.sql` and on the entity, but EF ignores it (`InvoiceConfiguration` `b.Ignore`), it has no FK and no code writes it |
| PromotionProgramId | Guid? | FK → PromotionProgram, SetNull; the pricing source for any invoice that used a program (code or auto-apply) |
| Status | InvoiceStatus | Pending=0/Paid=1/Cancelled=2/Failed=3 (4 is reserved, never reused) |
| PaymentMethod?, PaymentReference? | string | |
| PaidAt | DateTime? | |
| PointsRedeemed | int | reserved at creation, restored on cancel/expire |
| TheaterId | Guid? | FK (shadow), Restrict; null only on rows predating the column |
| Channel | SalesChannel | Online=0/Counter=1 |
| SoldByUserId | Guid? | no FK |
| CashDrawerSessionId | Guid? | no FK. Unused: no code reads or writes it (there is no cash drawer or daily close). |
| FoodStatus | FoodOrderStatus | None=0/Pending=1/Preparing=2/Ready=3/HandedOver=4/Cancelled=5. Code sets `Pending` on creation when the order has food (`None` otherwise), `HandedOver` on a counter sale, and `Cancelled` when an invoice is cancelled or expires; `Preparing` and `Ready` are never set. |
| FoodHandedOverAt / FoodHandedOverByUserId | | Stamped on the counter-sale HandedOver transition only. |
| ExchangedFromInvoiceId | Guid? | no FK |

Indexes: (TheaterId, PaidAt); `IX_Invoice_UserId` (UserId, CreationTime DESC — "my invoices"); `IX_Invoice_Status_CreationTime` (Status, CreationTime — reaper/admin list); `IX_Invoice_CreationTime` (CreationTime DESC, Id — unfiltered admin invoice list, newest first without sorting the table); `IX_Invoice_Status_PaidAt` (Status, PaidAt) INCLUDE (FinalAmount) — revenue reports; `IX_Invoice_PromotionProgramId` (PromotionProgramId); `IX_Invoice_ExchangedFromInvoiceId` (ExchangedFromInvoiceId, filtered `IS NOT NULL`). Nav `InvoiceTickets`, `InvoiceFoodAndDrinks`, `Payments`.

**No refund entity exists.** A cancelled/expired invoice only reverses points/food-stock via `InvoiceStatus.Cancelled`, never a dedicated refund row. `InvoiceStatus` value 4 and `AuditAction` value 4 are reserved gaps (section 9). See `01-business/business-rules.md`.

### InvoiceTicket (one sold seat; no own Id)
PK: composite (InvoiceId, ShowTimeId, RoomId, SeatId). Price (double), PatronCategoryId (Guid?, **no FK**, snapshot), PatronCategoryName (max 100, snapshot), PatronDiscountPercent (double), QrCode? (nvarchar(64), a 32-char GUID; non-unique filtered index `IX_InvoiceTicket_QrCode` WHERE QrCode IS NOT NULL, because legacy rows are not guaranteed distinct), IsUsed (bool, default false) + UsedAt (DateTime?) + UsedByUserId (Guid?, no FK), IsActive (bool, default true), SeatLabel (max 16, frozen at sale time, never recomputed).

**Key invariant**: filtered unique index on (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` — the sole DB-level guard against double-booking across instances. Relationships: Invoice (Cascade), ShowTimeRoom (composite FK, Restrict), Seat (Restrict).

### InvoiceFoodAndDrink (join, no own Id)
PK (InvoiceId, FoodAndDrinkId). Quantity (int), UnitPrice/TotalPrice (double). Invoice (Cascade), FoodAndDrink (Restrict).

### InvoicePayment (one tender line)
InvoiceId (Cascade), Method (PaymentTender: Cash=0/Card=1/QrWallet=2/Points=4/Online=5; 3 is reserved, never reuse), Amount (double), TenderedAmount/ChangeAmount (double?, cash only), Reference (string?, max 100).

## 6. Catalog / Inventory

### FoodAndDrink
TheaterId (Cascade), Name (200), Price (double), ImageUrl?, Description?, IsAvailable (bool, default true), TrackInventory (bool), QuantityOnHand (int, **check constraint `>= 0`**), LowStockThreshold (int), TargetStockLevel (int, 0=unset), Kind (int, default 0 = `ProductKind`: 0 Food, 1 Drink, 2 Combo, 3 Merchandise; one discriminator, replacing the former `IsCombo`+`IsDrink` pair, which could not express a fourth group and allowed the meaningless both-true state. Combo is written only by `SaveComboComposition`: the catalog create/update endpoints refuse it. The counter and the customer booking page group the catalog by this column). `LowStockThreshold`/`TargetStockLevel` are unused: no endpoint reads them (there are no low-stock alerts). Nav `InvoiceFoodAndDrinks`, `ComboItems`.

### ComboItem
ComboId (Cascade, FK → FoodAndDrink "Combo"), ComponentId (NoAction, FK → FoodAndDrink "Component"), Quantity (int, default 1). **Unique** (ComboId, ComponentId). Check constraints: `Quantity > 0`, `ComboId <> ComponentId`.

### StockMovement (insert-only ledger)
FoodAndDrinkId (NoAction), TheaterId (denormalized, no FK object), Type (StockMovementType: Receive=0/Sale=1/SaleReversal=2/Adjust=3/Waste=4), Quantity (int, **signed**), ReasonCode (StockReasonCode?, Adjust/Waste only), Reason (500)?, InvoiceId (Guid?, no FK), StoragePlanId (Guid?), UserId (Guid?, null = system/expiry reaper). Written today by: `Sale` (booking), `SaleReversal` (`FoodStockRestorer`) and `Adjust` (`FoodAndDrinkManager.SetStockAsync`, the admin stock count; `ReasonCode` = `OpeningBalance` / `StockCountCorrection`). `upgrade_db.sql` also writes one `Adjust`/`OpeningBalance` row of +50 for every existing single item (tracked, `QuantityOnHand` = 50; skips combos, items with any ledger row and items created on/after 2026-12-22). `Receive`, `Waste` and `StoragePlanId` have no writer yet.

## 7. Staff / Operations

### Incident
TheaterId (Guid, plain), RoomId/SeatId/ShowTimeId (Guid?, plain), Category (IncidentCategory), Severity (IncidentSeverity, default Medium), Status (IncidentStatus, default Open), Title (200), Description (2000)?, ReportedByUserId (Guid), ResolvedByUserId (Guid?), ResolvedAt (DateTime?), ResolutionNote (1000)?, BlocksSeat (bool), BlocksRoom (bool). Index (TheaterId, Status, CreationTime). No FKs by design (survives deletion of referenced rows).

## 8. Audit / Notifications / Misc

### AuditLog (insert-only, no FKs by design)
TheaterId (Guid?), ActorUserId (Guid), ApproverUserId (Guid?), Action (AuditAction), EntityType (100, required), EntityId (Guid?), Amount (double?), ReasonCode (StaffReasonCode?), Reason (500)?, DataJson (string?). Index (TheaterId, CreationTime), (ActorUserId, CreationTime), `IX_AuditLog_CreationTime` (CreationTime DESC, Id DESC — unfiltered admin audit-log page, same order as the query).

### ReminderLog
UserId, ShowTimeId, SentAt (DateTime). **Unique** (UserId, ShowTimeId) — dedup across process restarts.

### Template (email/SMS)
Code (100, **unique**, immutable), Name (200), Channel (TemplateChannel: Email=1/Sms=2), Subject (500?, email only), Body (required), IsActive. Resolved via `{{Token}}` placeholders.

### News
Title, Content, ThumbnailUrl?, Author?, IsPublished (default false), PublishedAt (DateTime?). EF conventions only, no explicit `Configurations/` file.

## 9. Enums reference

All enums below are stored as `int`. Several are append-only with reserved gaps that must never be renumbered or reused.

| Enum | Values | Notes |
|---|---|---|
| `AuditAction` | Other=0, OverrideFailed=1, OverridePinChanged=2, PriceOverride=3, (4 reserved), Exchange=5, Reprint=6, VoidSale=7, CashPayOut=8, DrawerReconcile=9, Compensation=10, PointsAdjust=11, ResendTicket=12, BlockSeat=13, BlockRoom=14, TicketAdmitOverride=15, (16 reserved), GateScan=17, ConsentChanged=18 (DataJson: Channel, Value, Source), AgeConfirmed=19 (DataJson: RatingCode, MinAge, InvoiceId) | Append-only; never renumber; gaps are intentional |
| `CreditType` | Director=1, Actor=2 | role on a MovieCredit |
| `FoodOrderStatus` | None=0, Pending=1, Preparing=2, Ready=3, HandedOver=4, Cancelled=5 | set by code: None/Pending (creation), HandedOver (counter sale), Cancelled (cancel/expiry); Preparing and Ready are never set |
| `IncidentCategory` | Other=0, Seat=1, Room=2, Projection=3, Sound=4, Safety=5, Customer=6, Cleanliness=7 | |
| `IncidentSeverity` | Low=0, Medium=1, High=2, Critical=3 | |
| `IncidentStatus` | Open=0, Resolved=1 | |
| `InvoiceStatus` | Pending=0, Paid=1, Cancelled=2, Failed=3 | 4 reserved |
| `PaymentTender` | Cash=0, Card=1, QrWallet=2, Points=4, Online=5 | never renumber; 3 is reserved and must not be reused |
| `ProjectionForm` | TwoD=1, ThreeD=2 | property of screening, not room |
| `PromotionEligibility` | Everyone=0, Members=1, StudentOrTeacher=2, AgeLimit=3 | only Everyone/Members are safe to AutoApply (system can't verify the other two online) |
| `PromotionMechanic` | Info=0, FixedPrice=1, PercentOff=2 | Info never affects price |
| `RoomStatus` | Active=0, Maintenance=1, Inactive=2 | |
| `SalesChannel` | Online=0, Counter=1 | |
| `SalesGroupBy` | Day=0, Movie=1, Theater=2, PaymentMethod=3, Staff=4, Channel=5 | staff report API contract; never renumber |
| `ScanOutcome` | Admitted=0, NotFound=1, NotPaid=2, AlreadyUsed=3, WrongTheater=4, WrongShowTime=5, TooEarly=6, Expired=7, AgeCheckRequired=8 | every value != Admitted means deny entry; AgeCheckRequired does NOT mark the ticket used |
| `SeatKind` | Standard=0, Double=1, Aisle=2 | `Aisle` is valid only on `Seat.Kind` (never a SeatType, PatronCategory or promotion-program seat kind); namespace is `Cinema.Data.Entities`, not `...Enums` (inconsistent with sibling enums) |
| `SeatStatus` | Available=0, Reserved=1, Occupied=2 | |
| `ShowTimeType` | Normal=0, Premiere=1, Special=2 | |
| `StaffReasonCode` | Other=0, CustomerRequest=1, WrongShowtime=2, DuplicateSale=3, ServiceFailure=4, TechnicalIssue=5, PriceMatch=6, Compensation=7 | |
| `StockMovementType` | Receive=0, Sale=1, SaleReversal=2, Adjust=3, Waste=4 | direction carried by signed Quantity |
| `StockReasonCode` | Other=0, Expired=1, Damaged=2, Spilled=3, TheftOrLoss=4, StockCountCorrection=5, OpeningBalance=6 | |
| `TemplateChannel` | Email=1, Sms=2 | |
| `UserStatus` | Active=0, Inactive=1, Banned=2 | |

## 10. Composite-key entities (no own `Id`)

`InvoiceTicket` (4-part PK), `InvoiceFoodAndDrink` (2-part PK), `MovieTypeDetail` (2-part PK), `ShowTimeRoom` (2-part PK) — pure relational join rows, breaking the `BaseEntity.Id` convention.

## 11. Multi-cascade-path avoidance

SQL Server rejects multiple cascade paths to the same table. Wherever two FKs on a join/child row could both cascade from a common ancestor, exactly one leg is `Restrict`/`NoAction` by design: `PromotionProgramSchedule.TheaterId` (Restrict), `RoomTypePatronCategoryPrice.RoomTypeId` (Restrict). Do not "fix" these to Cascade.

AgeRestriction, Holiday, MemberShip, MovieType, News and UserType have no dedicated `Configurations/*.cs` file and rely on EF conventions (verified against `3-Data/Cinema.Data/Configurations/`). Owner input needed: whether this is intentional.
