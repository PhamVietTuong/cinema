# Database Schema

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/database-schema.md)

> Purpose: Every EF Core entity/table — fields, types, constraints, relationships, indexes, and business meaning of non-obvious fields.
> Sources: `cinemabe/sql/create_db.sql` (the authoritative DDL, incl. its guarded `ALTER TABLE` blocks), `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/*.cs`, `.../Enums/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Configurations/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Contexts/CinemaContext.cs`, `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/AuditLog.cs`
> Last reviewed: 2026-12-29

Sections 1–8 list every table in one uniform shape: `Field | Type | Null | Key | Notes`, where **Type** is the SQL column type from `create_db.sql`, **Null** says whether the column accepts `NULL`, and **Key** marks `PK`, `FK → Target` and `U` (covered by a unique index). Each table is followed by its relationships (with the delete behaviour), its indexes, its check constraints and any behaviour note. Diagrams of the same tables are pages 12-18 of [`drawio/cinema.drawio`](drawio/cinema.drawio) — a map of the six table groups, then one ERD page per group — and pages 19-27 are the table specification (page 19 all 42 tables on one sheet, pages 20-27 one group per page); all of them are generated from the same `create_db.sql`.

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

Schema changes are hand-written into `cinemabe/sql/create_db.sql` / `upgrade_db.sql` (see root `CLAUDE.md`), not generated via `dotnet ef migrations add` (the single `3-Data/Cinema.Data/Migrations/20260726064153_InitialBaseline` migration and its snapshot exist only as the history-table baseline that `create_db.sql` stamps into `__EFMigrationsHistory`; do not add more) — the Fluent `Configurations/` below still describe the model EF expects, kept in sync by hand. Known drift (2026-11-29 audit): `IX_ShowTime_StartTime`, `IX_Invoice_CreationTime` (`create_db.sql:718`), `IX_AuditLog_CreationTime` (`create_db.sql:776`) and `IX_Invoice_ExchangedFromInvoiceId` (`upgrade_db.sql:315`) exist in the SQL scripts but are not declared in the EF configurations; the `create_db.sql` header DROP list omits `PromotionCampaign` and `Template`, so re-running it on an existing DB fails at the unguarded `CREATE TABLE [PromotionCampaign]` (the `Template` table is created behind an `IF OBJECT_ID(...) IS NULL` guard, so it is simply kept, with its rows).

`upgrade_db.sql` also holds two guarded, destructive purge blocks, the child-ticket one a one-shot (marker `purge_child_ticket_done`) and the gift-card one idempotent (guarded by `COL_LENGTH`/`OBJECT_ID`); they delete invoices together with their tickets, payments, food lines and `StockMovement` rows). Their scope, guards and what they do not reverse are recorded in [`../05-process/history.md`](../05-process/history.md). Apply `upgrade_db.sql` to the local dev database only; any other environment needs the owner's fresh confirmation and a verified backup first.

## 1. Identity / Users

### User
Every account — customer, staff and admin — with its credentials, loyalty balance, e-mail opt-ins and the security state used by login, lockout, e-mail verification and 2FA.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Phone | `nvarchar(20)` | NO | U | login identifier |
| Email | `nvarchar(200)` | NO | U | login identifier |
| Name | `nvarchar(200)` | NO |  |  |
| Avatar | `nvarchar(max)` | YES |  |  |
| PasswordHash | `varbinary(max)` | NO |  |  |
| PasswordSalt | `varbinary(max)` | NO |  |  |
| Status | `int` | NO |  | `UserStatus`: Active=0 / Inactive=1 / Banned=2 |
| UserTypeId | `uniqueidentifier` | NO | FK → `UserType` | `Restrict`; role of the account |
| TheaterId | `uniqueidentifier` | YES | FK → `Theater` | `SetNull`; shadow FK, no inverse nav; set only for `TheaterStaff` |
| MemberShipId | `uniqueidentifier` | YES | FK → `MemberShip` | `SetNull`; current loyalty tier |
| Points | `int` | NO |  | loyalty balance |
| NotifyBookingEmails | `bit` | NO |  | default `1`; booking e-mails, opt-out |
| NotifyPromotionEmails | `bit` | NO |  | default `0`; promotion e-mails, **opt-in**; column default constraint `DF_User_NotifyPromotionEmails` = 0. Users created before 2026-11-14 keep their stored value |
| NotifyReminderEmails | `bit` | NO |  | default `1`; showtime reminders, opt-out |
| PasswordResetTokenHash | `nvarchar(max)` | YES |  | SHA-256 of the emailed token |
| PasswordResetExpiresAt | `datetime` | YES |  |  |
| FailedLoginCount | `int` | NO |  | default `0`; feeds account lockout |
| LockoutEndUtc | `datetime` | YES |  | account locked until this UTC instant |
| EmailConfirmed | `bit` | NO |  | default `0`; default false comes from the C# initializer only; true for Admin-created, Google and Facebook accounts |
| EmailVerificationTokenHash | `nvarchar(max)` | YES |  |  |
| EmailVerificationExpiresAt | `datetime` | YES |  |  |
| TwoFactorEnabled | `bit` | NO |  | default `0` |
| TwoFactorCodeHash | `nvarchar(max)` | YES |  | emailed OTP |
| TwoFactorCodeExpiresAt | `datetime` | YES |  | emailed OTP expiry |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `MemberShipId` → `MemberShip` (`SetNull`), `UserTypeId` → `UserType` (`Restrict`), `TheaterId` → `Theater` (`SetNull`)

**Indexes:** `IX_User_Email` (Email) — unique; `IX_User_MemberShipId` (MemberShipId); `IX_User_Phone` (Phone) — unique; `IX_User_UserTypeId` (UserTypeId); `IX_User_TheaterId` (TheaterId)

`Id` is redeclared `new Guid Id` (same type and semantics, it only hides `BaseEntity.Id`). `TheaterId` is a shadow FK with no inverse navigation and is set only for `TheaterStaff`. Nav collections: `Invoices`, `Comments`, `Evaluations`.

### UserType
Role label of an account (`Customer`, `TheaterStaff`, `Admin`); referenced by `User.UserTypeId`.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(max)` | NO |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

### MemberShip (loyalty tier)
A loyalty tier defined by a points range. Tiers carry no percentage discount of their own.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(max)` | NO |  |  |
| MinPoints | `int` | NO |  | points range of the tier |
| MaxPoints | `int` | NO |  | points range of the tier |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

Also referenced by `PromotionProgram.MinMemberShipId` as a minimum-tier gate.

## 2. Catalog — Movies, Cast/Crew, Theaters, Rooms, Seats, Showtimes

### Movie
A film in the catalogue, its metadata and the age restriction that gates ticket sales.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Title | `nvarchar(300)` | NO |  |  |
| Description | `nvarchar(2000)` | NO |  |  |
| Duration | `int` | NO |  | minutes |
| ReleaseDate | `date` | NO |  |  |
| EndDate | `date` | YES |  |  |
| PosterUrl | `nvarchar(max)` | YES |  |  |
| TrailerUrl | `nvarchar(max)` | YES |  |  |
| Director | `nvarchar(200)` | YES |  |  |
| Cast | `nvarchar(1000)` | YES |  | legacy free text; cast is also modelled relationally through `MovieCredit` |
| Language | `nvarchar(100)` | YES |  |  |
| Subtitle | `nvarchar(max)` | YES |  |  |
| ImdbId | `nvarchar(20)` | YES |  | matches OMDb ratings, falling back to title + year; admins can auto-fill it from the movie dialog's "Find IMDb ID" button |
| IsActive | `bit` | NO |  |  |
| AgeRestrictionId | `uniqueidentifier` | NO | FK → `AgeRestriction` | `Restrict`; gates ticket sales |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |
| Slug | `nvarchar(320)` | NO | U | URL slug |

**Relationships:** `AgeRestrictionId` → `AgeRestriction` (`Restrict`)

**Indexes:** `IX_Movie_AgeRestrictionId` (AgeRestrictionId); `IX_Movie_IsActive_ReleaseDate` (IsActive, ReleaseDate); `IX_Movie_Slug` (Slug) — unique

Nav: `MovieTypeDetails` (genres), `ShowTimes` (Cascade), `Comments` (Cascade), `Evaluations` (Cascade), `MovieCredits` (Cascade).

### AgeRestriction
Age-rating code (P, C13, C16, C18…) and the minimum age it requires.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Code | `nvarchar(max)` | NO |  | e.g. `P`, `C13`, `C16`, `C18` |
| Description | `nvarchar(max)` | NO |  |  |
| MinAge | `int` | NO |  | years |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

`Restrict` on `Movie.AgeRestrictionId` — a restriction still in use cannot be deleted.

### Person (cast/crew)
A director or actor, shared across movies.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(200)` | NO | U |  |
| PhotoUrl | `nvarchar(500)` | YES |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_Person_Name` (Name) — unique

### MovieCredit
Relational cast/crew link between a movie and a person.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| MovieId | `uniqueidentifier` | NO | FK → `Movie`, U | `Cascade` |
| PersonId | `uniqueidentifier` | NO | FK → `Person`, U | `Restrict` |
| CreditType | `int` | NO | U | `CreditType`: Director=1 / Actor=2 |
| CharacterName | `nvarchar(200)` | YES |  | actor rows only |
| DisplayOrder | `int` | NO |  | default `0`; ordering on the movie page |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `MovieId` → `Movie` (`Cascade`), `PersonId` → `Person` (`Restrict`)

**Indexes:** `IX_MovieCredit_MovieId_PersonId_CreditType` (MovieId, PersonId, CreditType) — unique; `IX_MovieCredit_PersonId` (PersonId)

One credit per role per movie, enforced by the unique index.

### MovieType
A genre label.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(max)` | NO |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

### MovieTypeDetail
Pure join: movie ↔ genre.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| MovieId | `uniqueidentifier` | NO | PK, FK → `Movie` | `Cascade` |
| MovieTypeId | `uniqueidentifier` | NO | PK, FK → `MovieType` | `Cascade` |

**Relationships:** `MovieTypeId` → `MovieType` (`Cascade`), `MovieId` → `Movie` (`Cascade`)

**Indexes:** `IX_MovieTypeDetail_MovieTypeId` (MovieTypeId)

Composite PK, default EF cascade through the two required FKs.

### Comment
A customer comment on a movie, optionally a reply to another comment.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| MovieId | `uniqueidentifier` | NO | FK → `Movie` | `Cascade` |
| UserId | `uniqueidentifier` | NO | FK → `User` | `Restrict` |
| Content | `nvarchar(2000)` | NO |  |  |
| ParentId | `uniqueidentifier` | YES | FK → `Comment` | `Restrict`; self-FK — threads are read through the `Replies` nav |
| IsApproved | `bit` | NO |  | moderation flag |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `ParentId` → `Comment` (`Restrict`), `MovieId` → `Movie` (`Cascade`), `UserId` → `User` (`Restrict`)

**Indexes:** `IX_Comment_MovieId` (MovieId); `IX_Comment_ParentId` (ParentId); `IX_Comment_UserId` (UserId)

### Evaluation (rating/review)
One customer's rating and review of a movie — at most one per (movie, user).

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| MovieId | `uniqueidentifier` | NO | FK → `Movie`, U | `Cascade` |
| UserId | `uniqueidentifier` | NO | FK → `User`, U | `Restrict` |
| Score | `int` | NO |  | 1–5 |
| Review | `nvarchar(1000)` | YES |  | optional free text |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `MovieId` → `Movie` (`Cascade`), `UserId` → `User` (`Restrict`)

**Indexes:** `IX_Evaluation_MovieId_UserId` (MovieId, UserId) — unique; `IX_Evaluation_UserId` (UserId)

### Theater
A cinema location: address, contact, map coordinates and its online booking cap.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(200)` | NO |  |  |
| Address | `nvarchar(500)` | NO |  |  |
| City | `nvarchar(100)` | NO |  |  |
| Phone | `nvarchar(max)` | YES |  |  |
| Email | `nvarchar(max)` | YES |  |  |
| ImageUrl | `nvarchar(max)` | YES |  |  |
| IsActive | `bit` | NO |  |  |
| Latitude | `float` | YES |  | WGS84 decimal degrees, entered by hand; used by "nearest theater" search |
| Longitude | `float` | YES |  | WGS84 decimal degrees, entered by hand; used by "nearest theater" search |
| MaxSeatsPerBooking | `int` | NO |  | default `10`; most seats one **online** booking may hold at this theater (valid 1–50); counter sales are not capped |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

The two promotion-cap columns that existed briefly (`MaxPromotionDiscountPercent`, `MaxHolidayPromotionDiscountPercent`) were dropped on 2026-11-16 by `upgrade_db.sql`. Nav `Rooms` (Cascade).

### Room
An auditorium inside a theater, with its seat-grid size and operating status.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(100)` | NO |  |  |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater` | `Cascade` |
| RoomTypeId | `uniqueidentifier` | NO | FK → `RoomType` | `Restrict` |
| TotalRows | `int` | NO |  | seat-grid size |
| TotalColumns | `int` | NO |  | seat-grid size |
| Status | `int` | NO |  | `RoomStatus`: Active=0 / Maintenance=1 / Inactive=2 |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`), `RoomTypeId` → `RoomType` (`Restrict`)

**Indexes:** `IX_Room_TheaterId` (TheaterId); `IX_Room_RoomTypeId` (RoomTypeId)

### RoomType (per-theater commercial class: Standard/IMAX/4DX/…)
The commercial class of a room within one theater, carrying its 3D capability, 3D surcharge and turnover buffer.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater` | `Cascade` |
| Name | `nvarchar(100)` | NO |  |  |
| Description | `nvarchar(max)` | YES |  |  |
| SupportsThreeD | `bit` | NO |  | default `0`; projection capability of the class — not derivable from `Name`: a premium class such as `Lagom` is an interior brand that may or may not have a 3D projector |
| ThreeDSurcharge | `float` | NO |  | default `0`; flat per-ticket amount a 3D screening adds on top of the base price |
| TurnoverBufferMinutes | `int` | NO |  | default `0`; minutes of exclusive room time reserved between screenings for seating and cleanup; 0 = none |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`)

**Indexes:** `IX_RoomType_TheaterId` (TheaterId)

### Seat
One cell of a room's seat grid — a bookable seat or a non-bookable aisle gap.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| RoomId | `uniqueidentifier` | NO | FK → `Room`, U | `Cascade` |
| RowName | `nvarchar(5)` | NO | U | row label, e.g. `A` |
| ColIndex | `int` | NO | U | 1-based column |
| IsActive | `bit` | NO |  |  |
| Kind | `int` | NO |  | default `0`; `SeatKind`, but only `Standard` (0) or `Aisle` (2) is ever stored here |
| SeatGroupId | `uniqueidentifier` | YES |  | **sole source of truth for Standard vs Double** — non-null links the two seats of a couple pair, so `Double` is never stored in `Kind`. Read the effective kind through `SeatKinds.EffectiveKind` (`cinemabe/Cinema/2-Business/Cinema.Business/Helpers/SeatKinds.cs:17`). There is no `SeatTypeId` on `Seat` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `RoomId` → `Room` (`Cascade`)

**Indexes:** `IX_Seat_RoomId_RowName_ColIndex` (RoomId, RowName, ColIndex) — unique; `IX_Seat_SeatGroupId` (SeatGroupId)

Nav from `Room` (Cascade). An aisle is a non-bookable gap cell: `Kind = Aisle`, `SeatGroupId` null, `IsActive` true.

### SeatType (per-theater: exactly Single + Double)
The seat classes a theater sells (exactly Single and Double); matched by `Kind`, never by `Name`.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater`, U | `Cascade` |
| Kind | `int` | NO | U | default `0`; `SeatKind` — rows are matched by `Kind`, never by `Name` |
| Name | `nvarchar(100)` | NO |  | display only |
| Description | `nvarchar(max)` | YES |  |  |
| Color | `nvarchar(max)` | NO |  | hex, default `#808080` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`)

**Indexes:** `IX_SeatType_TheaterId_Kind` (TheaterId, Kind) — unique

Nav `PatronCategories`.

### ShowTime
A screening of a movie at a wall-clock start time, with its projection format.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| MovieId | `uniqueidentifier` | NO | FK → `Movie` | `Cascade` |
| StartTime | `datetime` | NO |  | theater-local GMT+7 wall-clock time, **not UTC** |
| EndTime | `datetime` | NO |  | theater-local GMT+7 wall-clock time, **not UTC** |
| ProjectionForm | `int` | NO |  | `ProjectionForm`: TwoD=1 / ThreeD=2 — a property of the screening, not of the room |
| ShowTimeType | `int` | NO |  | `ShowTimeType`: Normal=0 / Premiere=1 / Special=2 |
| IsActive | `bit` | NO |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `MovieId` → `Movie` (`Cascade`)

**Indexes:** `IX_ShowTime_MovieId_StartTime` (MovieId, StartTime); `IX_ShowTime_StartTime` (StartTime)

`StartTime`/`EndTime` are theater-local GMT+7 wall-clock values, not UTC — they are compared against `BusinessCalendar.LocalNow()`, which is GMT+7 whatever the server time zone (the Dockerfile still sets `TZ=Asia/Ho_Chi_Minh`).

### ShowTimeRoom (join: a showtime assigned to a room)
Assigns a showtime to a room and carries its flat per-showtime add-on price.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| ShowTimeId | `uniqueidentifier` | NO | PK, FK → `ShowTime` | `Cascade` |
| RoomId | `uniqueidentifier` | NO | PK, FK → `Room` | `Cascade` |
| BasePrice | `float` | NO |  | `int` in C#, stored as SQL `float` — a flat per-showtime manual add-on, not the seat's base price |

**Relationships:** `RoomId` → `Room` (`Cascade`), `ShowTimeId` → `ShowTime` (`Cascade`)

**Indexes:** `IX_ShowTimeRoom_RoomId` (RoomId)

## 3. Pricing

### PatronCategory (pricing + eligibility engine)
One row per (theater, seat kind, category name). **Omitting a row for a seat kind IS the eligibility rule** — no row, nothing sellable for that kind.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater`, U | `Cascade` |
| SeatTypeId | `uniqueidentifier` | NO | FK → `SeatType`, U | `Restrict`; determines the seat kind this category prices |
| Name | `nvarchar(100)` | NO | U |  |
| Description | `nvarchar(max)` | YES |  |  |
| Price | `float` | NO |  | default `0`; absolute VND, independent per row |
| IsActive | `bit` | NO |  | default `1` |
| RequiresIdCheck | `bit` | NO |  | default `0`; counter-only category: `BookingManager.ComposeInvoiceAsync` rejects it online ("requires an ID check and can only be bought at the counter"), CinemaUser hides it, counter sales allow it |
| IdCheckMessage | `nvarchar(1000)` | YES |  | editable in the CinemaAdmin patron-category dialog and returned with the showtime prices, but no app displays it: an ID-check category cannot be bought online and the counter shows no notice |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`), `SeatTypeId` → `SeatType` (`Restrict`)

**Indexes:** `IX_PatronCategory_TheaterId` (TheaterId); `IX_PatronCategory_SeatTypeId` (SeatTypeId); `IX_PatronCategory_TheaterId_Name_SeatTypeId` (TheaterId, Name, SeatTypeId) — unique

Nav `RoomTypePrices`.

### RoomTypePatronCategoryPrice (per-RoomType override / allow-list)
Per-RoomType price override and allow-list for a patron category. Zero rows = nothing bookable for that RoomType.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| RoomTypeId | `uniqueidentifier` | NO | FK → `RoomType`, U | `Restrict` |
| PatronCategoryId | `uniqueidentifier` | NO | FK → `PatronCategory`, U | `Cascade` |
| Price | `float` | NO |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `RoomTypeId` → `RoomType` (`Restrict`), `PatronCategoryId` → `PatronCategory` (`Cascade`)

**Indexes:** `IX_RoomTypePatronCategoryPrice_PatronCategoryId` (PatronCategoryId); `IX_RoomTypePatronCategoryPrice_RoomTypeId_PatronCategoryId` (RoomTypeId, PatronCategoryId) — unique

### TicketPrice (time-of-day / day-of-week multiplier)
Multiplier applied to the base price for a (theater, room type, time slot, weekday) combination.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater`, U | `Cascade` |
| RoomTypeId | `uniqueidentifier` | NO | FK → `RoomType`, U | `Restrict` |
| TimeSlotId | `uniqueidentifier` | NO | FK → `TimeSlot`, U | `Restrict` |
| DayOfWeek | `int` | NO | U | 0 = Sunday … 6 = Saturday |
| PriceMultiplier | `float` | NO |  | default `1`; applied to the base price |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`), `RoomTypeId` → `RoomType` (`Restrict`), `TimeSlotId` → `TimeSlot` (`Restrict`)

**Indexes:** `IX_TicketPrice_RoomTypeId` (RoomTypeId); `IX_TicketPrice_TimeSlotId` (TimeSlotId); `IX_TicketPrice_TheaterId_RoomTypeId_TimeSlotId_DayOfWeek` (TheaterId, RoomTypeId, TimeSlotId, DayOfWeek) — unique

### TimeSlot
A named part of the day (`"HH:mm"` strings), per theater, used by `TicketPrice` and holiday overrides.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater` | `Cascade` |
| Name | `nvarchar(100)` | NO |  |  |
| StartTime | `nvarchar(5)` | NO |  | `"HH:mm"` string |
| EndTime | `nvarchar(5)` | NO |  | `"HH:mm"` string |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`)

**Indexes:** `IX_TimeSlot_TheaterId` (TheaterId)

### Holiday
A global holiday date and its default price multiplier.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(max)` | NO |  |  |
| Date | `date` | NO |  |  |
| PriceMultiplier | `float` | NO |  | the holiday's **default** factor; per-slot overrides live in `HolidayTimeSlotPrice` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

No `TheaterId` — holidays are global. `Date` is not unique, so two holidays can share a date and booking takes the first match.

### HolidayTimeSlotPrice
Per-time-slot override of `Holiday.PriceMultiplier`.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| HolidayId | `uniqueidentifier` | NO | FK → `Holiday`, U | `Cascade` |
| TimeSlotId | `uniqueidentifier` | NO | FK → `TimeSlot`, U | `Cascade` |
| PriceMultiplier | `float` | NO |  | default `1`; overrides `Holiday.PriceMultiplier` for showtimes starting inside that slot on the holiday's date |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `HolidayId` → `Holiday` (`Cascade`), `TimeSlotId` → `TimeSlot` (`Cascade`)

**Indexes:** `IX_HolidayTimeSlotPrice_TimeSlotId` (TimeSlotId); `IX_HolidayTimeSlotPrice_HolidayId_TimeSlotId` (HolidayId, TimeSlotId) — unique

`TimeSlot` is per theater, so a row is implicitly scoped to that slot's theater. Deleting the holiday or the slot removes its rows. No room-type dimension: one factor per slot for every room type.

## 4. Promotions / Loyalty

### PromotionProgram (the single promotion/pricing entity)
The only promotion/pricing entity: campaign-card display plus code or auto-apply pricing. A program is triggered by exactly one of `Code` (customer-entered) **xor** `AutoApply = true`, enforced in `PromotionProgramManager.ValidateAsync`.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Title | `nvarchar(200)` | NO |  |  |
| Summary | `nvarchar(500)` | YES |  |  |
| BannerUrl | `nvarchar(max)` | YES |  |  |
| CampaignId | `uniqueidentifier` | YES | FK → `PromotionCampaign` | `SetNull`; optional customer-facing grouping / filter |
| Mechanic | `int` | NO |  | default `0`; `PromotionMechanic`: Info=0 / FixedPrice=1 / PercentOff=2 |
| PercentOff | `float` | YES |  | required iff `Mechanic = PercentOff`, in (0, 100] |
| Eligibility | `int` | NO |  | default `0`; `PromotionEligibility`: Everyone=0 / Members=1 / StudentOrTeacher=2 / AgeLimit=3 |
| MinMemberShipId | `uniqueidentifier` | YES | FK → `MemberShip` | `Restrict`; required iff `Eligibility = Members` |
| MaxAge | `int` | YES |  | required iff `Eligibility = AgeLimit` |
| StartDate | `datetime` | NO |  |  |
| EndDate | `datetime` | NO |  |  |
| ExcludeHolidays | `bit` | NO |  | default `0`; skip dates listed in `Holiday` |
| AllowedChannelsMask | `int` | YES |  | bitmask of `SalesChannel`; null = every channel |
| MaxTicketsPerTransaction | `int` | YES |  |  |
| TermsText | `nvarchar(2000)` | YES |  |  |
| DisplayOrder | `int` | NO |  | default `0` |
| IsPublished | `bit` | NO |  | default `0` |
| AutoApply | `bit` | NO |  | default `0`; requires `Mechanic != Info`, `Eligibility` in (Everyone, Members) and `Code` null |
| Code | `nvarchar(50)` | YES | U | customer-entered code, unique when present (filtered unique index `WHERE [Code] IS NOT NULL`) — mutually exclusive with `AutoApply` |
| MaxUsage | `int` | YES |  | cap on uses; null = unlimited |
| UsedCount | `int` | NO |  | default `0`; a use is reserved by an atomic conditional UPDATE, only while below `MaxUsage`, when an invoice pointing here is created — whatever the trigger — and given back when that invoice is cancelled, expires, or is deleted while Pending |
| MaxDiscountAmount | `float` | YES |  | caps the *summed* per-unit saving (post-`ComputeProgramSaving`, after the program is resolved) |
| MovieId | `uniqueidentifier` | YES | FK → `Movie` | `SetNull`; optional movie scope |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `MinMemberShipId` → `MemberShip` (`Restrict`), `MovieId` → `Movie` (`SetNull`), `CampaignId` → `PromotionCampaign` (`SetNull`)

**Indexes:** `IX_PromotionProgram_IsPublished_EndDate` (IsPublished, EndDate); `IX_PromotionProgram_MinMemberShipId` (MinMemberShipId); `IX_PromotionProgram_Code` (Code) — unique, filtered `WHERE [Code] IS NOT NULL`; `IX_PromotionProgram_MovieId` (MovieId); `IX_PromotionProgram_CampaignId` (CampaignId)

`Invoice.PromotionProgramId` is the only pricing-source column code writes (`Invoice.DiscountId` is unused — see `Invoice`). Theater/day/time scope is expressed through `Schedules`, not through fields here. Nav `Prices`, `Schedules`.

### PromotionCampaign (admin-managed named grouping, e.g. "C'Student", "Happy Hour")
A customer-facing grouping of programs; drives the filter tabs on the Promotions page.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Name | `nvarchar(100)` | NO | U |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_PromotionCampaign_Name` (Name) — unique

The entity, its configuration and its table exist, but `CinemaContext` has **no `DbSet`** for it (41 `DbSet`s vs 42 entities); EF reaches it only through `PromotionProgramConfiguration`'s `HasOne(Campaign)`. Managed from its own CRUD screen (Catalog ▸ Promotion Campaigns) rather than a fixed enum, so new campaign families need no code change.

### PromotionProgramPrice
The all-in price a program charges for a (projection form, seat kind) combination; `NULL` = any.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| PromotionProgramId | `uniqueidentifier` | NO | FK → `PromotionProgram`, U | `Cascade` |
| ProjectionForm | `int` | YES | U | null = any |
| SeatKind | `int` | YES | U | null = any |
| Price | `float` | NO |  | default `0`; all-in price |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `PromotionProgramId` → `PromotionProgram` (`Cascade`)

**Indexes:** `IX_PromotionProgramPrice_PromotionProgramId_ProjectionForm_SeatKind` (PromotionProgramId, ProjectionForm, SeatKind) — unique

### PromotionProgramSchedule
Where and when a program applies. Zero rows = everywhere, always.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| PromotionProgramId | `uniqueidentifier` | NO | FK → `PromotionProgram` | `Cascade` |
| TheaterId | `uniqueidentifier` | YES | FK → `Theater` | `Restrict`; null = all theaters |
| DaysOfWeekMask | `int` | YES |  | bitmask of weekdays; null = any day |
| StartTimeOfDay | `time` | YES |  | null = any time |
| EndTimeOfDay | `time` | YES |  | null = any time |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `PromotionProgramId` → `PromotionProgram` (`Cascade`), `TheaterId` → `Theater` (`Restrict`)

**Indexes:** `IX_PromotionProgramSchedule_PromotionProgramId` (PromotionProgramId); `IX_PromotionProgramSchedule_TheaterId` (TheaterId)

### SplashBanner
A full-screen promotional banner shown on the customer app between two dates.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Title | `nvarchar(200)` | NO |  |  |
| ImageUrl | `nvarchar(500)` | NO |  |  |
| LinkUrl | `nvarchar(500)` | YES |  |  |
| StartDate | `datetime` | NO |  | date-only, inclusive |
| EndDate | `datetime` | NO |  | date-only, inclusive |
| IsPublished | `bit` | NO |  | default `0` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_SplashBanner_IsPublished_EndDate` (IsPublished, EndDate)

No FKs, no navigation. "Active" is computed against the Vietnam local date, never stored.

### LoyaltySetting
Per-theater points earn/redeem rates. A theater with no row uses the built-in default 1000 / 10 (1,000 VND = 1 point; 100 points = 1,000 VND).

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | U | one row per theater; there is no global row |
| PointsPerUnit | `int` | NO |  | VND spent per 1 point earned |
| PointValueVnd | `int` | NO |  | VND value of 1 point redeemed |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_LoyaltySetting_TheaterId` (TheaterId) — unique

## 5. Booking / Invoicing / Payments

### Invoice (order / booking header)
The header of one order — online booking or counter sale — with its amounts, payment state, promotion source and food-pickup state.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; redeclared `new Guid Id` |
| Code | `nvarchar(50)` | NO | U |  |
| UserId | `uniqueidentifier` | YES | FK → `User` | `Restrict`; null = walk-in counter sale (see `SoldByUserId`) |
| TotalAmount | `float` | NO |  | column type `float` |
| DiscountAmount | `float` | NO |  | column type `float` |
| FinalAmount | `float` | NO |  | column type `float` |
| Status | `int` | NO |  | `InvoiceStatus`: Pending=0 / Paid=1 / Cancelled=2 / Failed=3 (4 is reserved, never reused) |
| PaymentMethod | `nvarchar(max)` | YES |  |  |
| PaymentReference | `nvarchar(max)` | YES |  |  |
| PaidAt | `datetime` | YES |  |  |
| PointsRedeemed | `int` | NO |  | default `0`; reserved at creation, restored on cancel or expiry |
| DiscountId | `uniqueidentifier` | YES |  | **unused column**: it exists in `create_db.sql` and on the entity, but EF ignores it (`InvoiceConfiguration` `b.Ignore`), it has no FK and no code writes it |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |
| TheaterId | `uniqueidentifier` | YES | FK → `Theater` | `Restrict`; shadow FK; null only on rows predating the column |
| Channel | `int` | NO |  | default `0`; `SalesChannel`: Online=0 / Counter=1 |
| SoldByUserId | `uniqueidentifier` | YES |  | staff member who rang up a counter sale; no FK |
| CashDrawerSessionId | `uniqueidentifier` | YES |  | no FK. **Unused**: no code reads or writes it (there is no cash drawer or daily close) |
| PromotionProgramId | `uniqueidentifier` | YES | FK → `PromotionProgram` | `SetNull`; the pricing source for any invoice that used a program (code or auto-apply) |
| FoodHandedOverAt | `datetime` | YES |  | stamped on the counter-sale HandedOver transition only |
| FoodHandedOverByUserId | `uniqueidentifier` | YES |  | stamped on the counter-sale HandedOver transition only; no FK |
| FoodStatus | `int` | NO |  | default `0`; `FoodOrderStatus`: None=0 / Pending=1 / Preparing=2 / Ready=3 / HandedOver=4 / Cancelled=5. Code sets `Pending` at creation when the order has food (`None` otherwise), `HandedOver` on a counter sale and `Cancelled` on cancel or expiry; `Preparing` and `Ready` are never set |
| ExchangedFromInvoiceId | `uniqueidentifier` | YES |  | the invoice this one replaced in a counter exchange; no FK |

**Relationships:** `UserId` → `User` (`Restrict`), `TheaterId` → `Theater` (`Restrict`), `PromotionProgramId` → `PromotionProgram` (`SetNull`)

**Indexes:** `IX_Invoice_Code` (Code) — unique; `IX_Invoice_UserId` (UserId, CreationTime DESC); `IX_Invoice_Status_CreationTime` (Status, CreationTime); `IX_Invoice_CreationTime` (CreationTime DESC, Id); `IX_Invoice_Status_PaidAt` (Status, PaidAt) — `INCLUDE ([FinalAmount])`; `IX_Invoice_PromotionProgramId` (PromotionProgramId); `IX_Invoice_TheaterId_PaidAt` (TheaterId, PaidAt); `IX_Invoice_ExchangedFromInvoiceId` (ExchangedFromInvoiceId) — filtered `WHERE [ExchangedFromInvoiceId] IS NOT NULL`

**No refund entity exists.** A cancelled or expired invoice only reverses points and food stock through `InvoiceStatus.Cancelled`, never a dedicated refund row. `InvoiceStatus` value 4 and `AuditAction` value 4 are reserved gaps (section 9). See [`../01-business/business-rules.md`](../01-business/business-rules.md). Nav `InvoiceTickets`, `InvoiceFoodAndDrinks`, `Payments`.

### InvoiceTicket (one sold seat; no own `Id`)
One sold seat, with its price and patron category frozen at sale time, plus its QR code and gate-scan state.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| InvoiceId | `uniqueidentifier` | NO | PK, FK → `Invoice` | `Cascade` |
| ShowTimeId | `uniqueidentifier` | NO | PK, FK → `ShowTimeRoom`, U | `Restrict` |
| RoomId | `uniqueidentifier` | NO | PK, FK → `ShowTimeRoom`, U | `Restrict` |
| SeatId | `uniqueidentifier` | NO | PK, FK → `Seat`, U | `Restrict` |
| Price | `float` | NO |  |  |
| PatronCategoryId | `uniqueidentifier` | YES |  | **no FK** — snapshot of the category sold |
| PatronCategoryName | `nvarchar(100)` | YES |  | snapshot, frozen at sale time |
| PatronDiscountPercent | `float` | NO |  | default `0`; snapshot, frozen at sale time |
| QrCode | `nvarchar(64)` | YES |  | a 32-char GUID; the index is filtered and **not** unique, because legacy rows are not guaranteed distinct |
| IsUsed | `bit` | NO |  | set by the gate scan |
| IsActive | `bit` | NO |  | default `1`; false = voided/exchanged; the double-booking index counts only active rows |
| UsedAt | `datetime` | YES |  |  |
| UsedByUserId | `uniqueidentifier` | YES |  | staff member who scanned it; no FK |
| SeatLabel | `nvarchar(16)` | YES |  | frozen at sale time, never recomputed |

**Relationships:** `InvoiceId` → `Invoice` (`Cascade`), `SeatId` → `Seat` (`Restrict`), `ShowTimeId` → `ShowTimeRoom` (`Restrict`), `RoomId` → `ShowTimeRoom` (`Restrict`)

**Indexes:** `IX_InvoiceTicket_SeatId` (SeatId); `IX_InvoiceTicket_ShowTimeId_RoomId` (ShowTimeId, RoomId); `IX_InvoiceTicket_ActiveSeat` (ShowTimeId, RoomId, SeatId) — unique, filtered `WHERE [IsActive] = 1`; `IX_InvoiceTicket_QrCode` (QrCode) — filtered `WHERE [QrCode] IS NOT NULL`

**Key invariant:** the filtered unique index on (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` is the sole DB-level guard against double-booking across instances.

### InvoiceFoodAndDrink (join, no own `Id`)
One food/drink line of an order.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| InvoiceId | `uniqueidentifier` | NO | PK, FK → `Invoice` | `Cascade` |
| FoodAndDrinkId | `uniqueidentifier` | NO | PK, FK → `FoodAndDrink` | `Restrict` |
| Quantity | `int` | NO |  |  |
| UnitPrice | `float` | NO |  |  |
| TotalPrice | `float` | NO |  |  |

**Relationships:** `FoodAndDrinkId` → `FoodAndDrink` (`Restrict`), `InvoiceId` → `Invoice` (`Cascade`)

**Indexes:** `IX_InvoiceFoodAndDrink_FoodAndDrinkId` (FoodAndDrinkId)

### InvoicePayment (one tender line)
One tender line of an order; an order may be settled by several.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| InvoiceId | `uniqueidentifier` | NO | FK → `Invoice` | `Cascade` |
| Method | `int` | NO |  | `PaymentTender`: Cash=0 / Card=1 / QrWallet=2 / Points=4 / Online=5 (3 is reserved, never reuse) |
| Amount | `float` | NO |  |  |
| TenderedAmount | `float` | YES |  | cash only |
| ChangeAmount | `float` | YES |  | cash only |
| Reference | `nvarchar(100)` | YES |  |  |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `InvoiceId` → `Invoice` (`Cascade`)

**Indexes:** `IX_InvoicePayment_InvoiceId` (InvoiceId)

## 6. Catalog / Inventory

### FoodAndDrink
A sellable item or combo at one theater, with its optional stock tracking.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO | FK → `Theater` | `Cascade` |
| Name | `nvarchar(200)` | NO |  |  |
| Price | `float` | NO |  |  |
| ImageUrl | `nvarchar(max)` | YES |  |  |
| Description | `nvarchar(max)` | YES |  |  |
| IsAvailable | `bit` | NO |  |  |
| TrackInventory | `bit` | NO |  | default `0`; false = sold without stock control |
| QuantityOnHand | `int` | NO |  | default `0`; running total of `StockMovement`; check constraint `>= 0` |
| LowStockThreshold | `int` | NO |  | default `0`; **unused** — no endpoint reads it |
| TargetStockLevel | `int` | NO |  | default `0`; **unused**; 0 = unset |
| Kind | `int` | NO |  | default `0` — `ProductKind`: 0 Food, 1 Drink, 2 Combo, 3 Merchandise (souvenirs). One discriminator, replacing the former `IsCombo` + `IsDrink` pair, which could not express a fourth group and allowed the meaningless both-true state. `Combo` is written only by `SaveComboComposition`; the catalog create/update endpoints refuse it. The counter and the customer booking page group the catalog by this column. |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `TheaterId` → `Theater` (`Cascade`)

**Indexes:** `IX_FoodAndDrink_TheaterId` (TheaterId)

**Check constraints:** `CK_FoodAndDrink_QuantityOnHand: ([QuantityOnHand] >= 0)`

`LowStockThreshold` and `TargetStockLevel` are unused — no endpoint reads them (there are no low-stock alerts). Nav `InvoiceFoodAndDrinks`, `ComboItems`.

### ComboItem
A component line of a combo item.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| ComboId | `uniqueidentifier` | NO | FK → `FoodAndDrink`, U | `Cascade`; the combo |
| ComponentId | `uniqueidentifier` | NO | FK → `FoodAndDrink`, U | `Restrict`; the item it contains |
| Quantity | `int` | NO |  | check constraint `> 0` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `ComboId` → `FoodAndDrink` (`Cascade`), `ComponentId` → `FoodAndDrink` (`Restrict`)

**Indexes:** `IX_ComboItem_ComboId_ComponentId` (ComboId, ComponentId) — unique; `IX_ComboItem_ComponentId` (ComponentId)

**Check constraints:** `CK_ComboItem_Quantity: ([Quantity] > 0)`; `CK_ComboItem_NotSelf: ([ComboId] <> [ComponentId])`

### StockMovement (insert-only ledger)
Insert-only stock ledger; `QuantityOnHand` is the running total it explains.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| FoodAndDrinkId | `uniqueidentifier` | NO | FK → `FoodAndDrink` | `Restrict` |
| TheaterId | `uniqueidentifier` | NO |  | denormalized, no FK object |
| Type | `int` | NO |  | `StockMovementType`: Receive=0 / Sale=1 / SaleReversal=2 / Adjust=3 / Waste=4 |
| Quantity | `int` | NO |  | **signed** — the direction is carried here, not by `Type` |
| ReasonCode | `int` | YES |  | `StockReasonCode`; Adjust and Waste only |
| Reason | `nvarchar(500)` | YES |  |  |
| InvoiceId | `uniqueidentifier` | YES |  | no FK |
| StoragePlanId | `uniqueidentifier` | YES |  | no FK; no writer yet |
| UserId | `uniqueidentifier` | YES |  | null = system or expiry reaper |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Relationships:** `FoodAndDrinkId` → `FoodAndDrink` (`Restrict`)

**Indexes:** `IX_StockMovement_FoodAndDrinkId_CreationTime` (FoodAndDrinkId, CreationTime); `IX_StockMovement_TheaterId_CreationTime` (TheaterId, CreationTime); `IX_StockMovement_InvoiceId` (InvoiceId)

Written today by `Sale` (booking), `SaleReversal` (`FoodStockRestorer`) and `Adjust` (`FoodAndDrinkManager.SetStockAsync`, the admin stock count, `ReasonCode` = `OpeningBalance` / `StockCountCorrection`). `upgrade_db.sql` also writes one `Adjust`/`OpeningBalance` row of +50 for every existing tracked single item (skipping combos, items with any ledger row, and items created on or after 2026-12-22). `Receive`, `Waste` and `StoragePlanId` have no writer yet.

## 7. Staff / Operations

### Incident
An operational incident reported by staff, optionally blocking a seat or a room.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | NO |  | plain column, no FK |
| RoomId | `uniqueidentifier` | YES |  | plain column, no FK |
| SeatId | `uniqueidentifier` | YES |  | plain column, no FK |
| ShowTimeId | `uniqueidentifier` | YES |  | plain column, no FK |
| Category | `int` | NO |  | `IncidentCategory` |
| Severity | `int` | NO |  | `IncidentSeverity`, Medium by default |
| Status | `int` | NO |  | `IncidentStatus`, Open by default |
| Title | `nvarchar(200)` | NO |  |  |
| Description | `nvarchar(2000)` | YES |  |  |
| ReportedByUserId | `uniqueidentifier` | NO |  |  |
| ResolvedByUserId | `uniqueidentifier` | YES |  |  |
| ResolvedAt | `datetime` | YES |  |  |
| ResolutionNote | `nvarchar(1000)` | YES |  |  |
| BlocksSeat | `bit` | NO |  | default `0`; the seat stops being sellable while the incident is open |
| BlocksRoom | `bit` | NO |  | default `0`; the room stops being sellable while the incident is open |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_Incident_TheaterId_Status_CreationTime` (TheaterId, Status, CreationTime)

No FKs by design — the row survives deletion of the rows it references.

## 8. Audit / Notifications / Misc

### AuditLog (insert-only, no FKs by design)
Insert-only trail of sensitive staff/admin actions. One table for every feature (type/action discriminator), never a table per feature.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| TheaterId | `uniqueidentifier` | YES |  |  |
| ActorUserId | `uniqueidentifier` | NO |  |  |
| ApproverUserId | `uniqueidentifier` | YES |  |  |
| Action | `int` | NO |  | `AuditAction` — append-only, never renumber (section 9) |
| EntityType | `nvarchar(100)` | NO |  | discriminator, written with `nameof(X)` |
| EntityId | `uniqueidentifier` | YES |  |  |
| Amount | `float` | YES |  |  |
| ReasonCode | `int` | YES |  | `StaffReasonCode` |
| Reason | `nvarchar(500)` | YES |  |  |
| DataJson | `nvarchar(max)` | YES |  | free-form payload; the shape per action is listed in section 9 |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_AuditLog_TheaterId_CreationTime` (TheaterId, CreationTime); `IX_AuditLog_ActorUserId_CreationTime` (ActorUserId, CreationTime); `IX_AuditLog_CreationTime` (CreationTime DESC, Id DESC)

No FKs by design.

### ReminderLog
One row per showtime reminder sent to a user — the dedup key across process restarts.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| UserId | `uniqueidentifier` | NO | U | dedup key with `ShowTimeId` |
| ShowTimeId | `uniqueidentifier` | NO | U | dedup key with `UserId` |
| SentAt | `datetime` | NO |  | when the reminder went out |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_ReminderLog_UserId_ShowTimeId` (UserId, ShowTimeId) — unique

### Template (email / SMS)
An e-mail or SMS template resolved through `{{Token}}` placeholders.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Code | `nvarchar(100)` | NO | U | immutable lookup key |
| Name | `nvarchar(200)` | NO |  |  |
| Channel | `int` | NO |  | `TemplateChannel`: Email=1 / Sms=2 |
| Subject | `nvarchar(500)` | YES |  | e-mail only |
| Body | `nvarchar(max)` | NO |  | resolved through `{{Token}}` placeholders |
| IsActive | `bit` | NO |  | default `1` |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

**Indexes:** `IX_Template_Code` (Code) — unique

### News
A news/blog post on the customer site.

| Field | Type | Null | Key | Notes |
|---|---|---|---|---|
| Id | `uniqueidentifier` | NO | PK | default `NEWID()`; surrogate key (`BaseEntity.Id`, client-generated) |
| Title | `nvarchar(max)` | NO |  |  |
| Content | `nvarchar(max)` | NO |  |  |
| ThumbnailUrl | `nvarchar(max)` | YES |  |  |
| Author | `nvarchar(max)` | YES |  |  |
| IsPublished | `bit` | NO |  |  |
| PublishedAt | `datetime` | YES |  | set when `IsPublished` flips to true |
| CreationTime | `datetime` | NO |  | audit stamp (`BaseEntity`) |
| LastUpdatedTime | `datetime` | YES |  | audit stamp (`BaseEntity`) |

EF conventions only, no explicit `Configurations/` file.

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

## 11. SQL scripts in `cinemabe/sql/`

| Script | What it does |
|---|---|
| `create_db.sql` | The full schema of a fresh database. |
| `upgrade_db.sql` | Idempotent blocks that bring an existing database to the same schema. Both must describe the same final shape (see `AGENTS.md`). |
| `insert_db.sql` | The demo catalog: theaters, rooms, seats, movies, showtimes, concessions, prices. |
| `seed_merchandise.sql` | Gives every theater the three souvenirs (`ProductKind.Merchandise`) with stock tracking on and an opening balance of 50 per item (`@OpeningStock`, `@ActiveTheatersOnly` at the top). Re-runnable: it never re-inserts a `(theater, name)` pair, never overwrites a count an operator already manages, and only switches on a row left untracked. Every quantity it writes gets its own `Adjust` movement — `OpeningBalance` for an item with no ledger, `StockCountCorrection` once it has one — so `QuantityOnHand` never moves without a `StockMovement` row. |
| `tests/run-upgrade-harness.sh` | Builds an old-schema database, runs `upgrade_db.sql` twice and asserts the result (CI job `db-upgrade`). |

Run them with `sqlcmd -f 65001`, or the Vietnamese `N'...'` literals are mangled.

## 12. Multi-cascade-path avoidance

SQL Server rejects multiple cascade paths to the same table. Wherever two FKs on a join/child row could both cascade from a common ancestor, exactly one leg is `Restrict`/`NoAction` by design: `PromotionProgramSchedule.TheaterId` (Restrict), `RoomTypePatronCategoryPrice.RoomTypeId` (Restrict). Do not "fix" these to Cascade.

AgeRestriction, Holiday, MemberShip, MovieType, News and UserType have no dedicated `Configurations/*.cs` file and rely on EF conventions (verified against `3-Data/Cinema.Data/Configurations/`). Owner input needed: whether this is intentional.
