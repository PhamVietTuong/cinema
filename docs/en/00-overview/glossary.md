# Glossary

> 🌐 Language: English | [Tiếng Việt](../../vi/00-overview/glossary.md)

> Purpose: Domain and technical terms mapped to their meaning and corresponding code location.
> Sources: E:\cinema\cinemabe\Cinema\3-Data\Cinema.Data.Entities, E:\cinema\cinemabe\Cinema\1-Service\Cinema.Service.WebApiHost\Services\PendingBookingReaper.cs, E:\cinema\CLAUDE.md
> Last reviewed: 2026-12-21

## Business / domain terms

| Term | Meaning | Code |
|---|---|---|
| Invoice | The order/booking header; one row per transaction (online booking or counter sale). Status lifecycle: Pending → Paid/Cancelled/Failed. | `Cinema.Data.Entities/Entities/Invoice.cs`; DTOs `InvoiceDTO`, `InvoiceAdminDTO` |
| InvoiceTicket | One sold seat on an invoice; composite key `(InvoiceId, ShowTimeId, RoomId, SeatId)`, no own `Id`. `IsActive=false` on cancel/expire (soft delete). Unique filtered index on active rows is the DB-level anti-double-booking guard. | `Cinema.Data.Entities/Entities/InvoiceTicket.cs` |
| InvoicePayment | One tender line on an invoice (cash/card/QR/points/online), via `PaymentTender` enum. | `Cinema.Data.Entities/Entities/InvoicePayment.cs` |
| SeatLock | In-memory, process-local, 5-minute advisory hold on a seat during checkout. Lives in a `static ConcurrentDictionary` inside `SeatLockRegistry` (called through `BookingManager`); does not survive a restart and is not shared across instances. Not the actual anti-double-booking mechanism — see InvoiceTicket's unique filtered index. | `Cinema.Business/Managers/BookingManager.cs`; `BookingHub` (`/hubs/booking`) |
| PatronCategory | The pricing + eligibility engine: one row per (Theater, SeatKind-via-SeatType, category name), e.g. Adult/Single. Omitting a row for a seat kind is the entire eligibility rule. | `Cinema.Data.Entities/Entities/PatronCategory.cs` |
| SeatType | Per-theater, exactly `Single` + `Double`, keyed by `SeatKind` enum (matched by Kind, never by Name). | `Cinema.Data.Entities/Entities/SeatType.cs` |
| SeatKind | Enum: `Standard=0`, `Double=1`, `Aisle=2` (a non-bookable gap cell, valid only on `Seat.Kind`, never on a SeatType/PatronCategory). The file sits in `Enums/` but the namespace is `Cinema.Data.Entities` (its sibling enums use `Cinema.Data.Enums`). | `Cinema.Data.Entities/Enums/SeatKind.cs` |
| MemberShip | Loyalty tier: `Name`, `MinPoints`/`MaxPoints` (a points range; no percentage discount). Also referenced by `PromotionProgram.MinMemberShipId` as a minimum-tier gate. | `Cinema.Data.Entities/Entities/MemberShip.cs` |
| PromotionProgram | Single promotion/pricing entity ("campaign card", Cinestar-style). Drives CinemaUser's promotions page and lowers checkout price when triggered by exactly one of `Code` (customer-entered) or `AutoApply`. It is the only promotion/pricing entity. | `Cinema.Data.Entities/Entities/PromotionProgram.cs` |
| Holiday | Global (no TheaterId) calendar-date price multiplier (default 1.5) that overrides `TicketPrice`'s day-of-week multiplier for that date. The multiplier is the holiday's default; a `HolidayTimeSlotPrice` row can set a different factor for one time slot. | `Cinema.Data.Entities/Entities/Holiday.cs` |
| TicketPrice | Time-of-day/day-of-week price multiplier keyed by (TheaterId, RoomTypeId, TimeSlotId, DayOfWeek). | `Cinema.Data.Entities/Entities/TicketPrice.cs` |
| ShowTimeRoom | Join of a ShowTime to the Room it's screened in; carries `BasePrice` (flat per-showtime manual adjustment, not the seat's base price). | `Cinema.Data.Entities/Entities/ShowTimeRoom.cs` |
| ComboItem | A component line of a food/drink combo (join between a `Combo` FoodAndDrink row and a `Component` FoodAndDrink row). Combos hold no stock themselves — they deduct component stock. | `Cinema.Data.Entities/Entities/ComboItem.cs` |
| ProductKind | What a `FoodAndDrink` row is sold as: Food (0), Drink (1), Combo (2) or Merchandise (3, souvenirs). One stored discriminator, replacing the former `IsCombo`+`IsDrink` flags. Combo is set only through `SaveComboComposition`. | `Cinema.Data.Entities/Enums/ProductKind.cs` |
| StockMovement | Insert-only signed-quantity ledger for food/drink inventory; `FoodAndDrink.QuantityOnHand` is only ever changed together with a StockMovement row (app-level invariant). | `Cinema.Data.Entities/Entities/StockMovement.cs` |
| AuditLog | Single shared log table for every audit/log need, discriminated by `AuditAction` enum. No FKs by design — survives deletion of what it references. | `Cinema.Data.Entities/Entities/AuditLog.cs` |
| Incident | Operational incident report (seat/room/projection/sound/safety/etc.), no FKs by design (like AuditLog). Can flag a seat or room out of sale (`BlocksSeat`/`BlocksRoom`). | `Cinema.Data.Entities/Entities/Incident.cs` |
| ReminderLog | Dedup table (`Unique(UserId, ShowTimeId)`) so a showtime reminder job doesn't resend after a process restart. | `Cinema.Data.Entities/Entities/ReminderLog.cs` |
| Template | Email/SMS notification template, looked up by an immutable `Code`, rendered via `{{Token}}` placeholders. | `Cinema.Data.Entities/Entities/Template.cs`; `TemplateRenderer` |
| RoomType | Per-theater commercial screening class (Standard/IMAX/4DX/etc.), carries 3D surcharge and turnover buffer. | `Cinema.Data.Entities/Entities/RoomType.cs` |
| PendingBookingReaper | The separate background job that expires unpaid (Pending) invoices and releases their seats at the DB level — distinct from the 5-minute in-memory SeatLock timer. Hard-coded 15-minute hold window (`_holdWindow`), runs every 1 minute (`_interval`), calling `IBookingManager.ExpireStalePendingBookingsAsync(15m)` to cancel stale Pending invoices, deactivate tickets, and restore points/food stock. | `Cinema.Service.WebApiHost/Services/PendingBookingReaper.cs` |

## Technical / infrastructure terms

| Term | Meaning | Code |
|---|---|---|
| `PagingSearchDTO` | Standard request shape for every list/search endpoint (POST body); carries paging + a generic `Filters` bag read via extension methods like `GetGuid("key")`. | `Cinema.Business.DTO/Requests/PagingSearchDTO.cs`; `Cinema.Business/Extensions/FilterExtensions.cs` |
| `DefaultSearchResults<T>` | Standard paged-list response shape returned by every search endpoint, paired with `PagingSearchDTO`. | `Cinema.Data.Entities/Entities/DefaultSearchResults.cs` |
| `IApplicationUnitOfWork` | The one interface exposing every typed store (repository) plus transaction methods; the seam through which business managers touch the database. | `Cinema.Data.Contracts/IApplicationUnitOfWork.cs` |
| `BaseEntity` | Base class every entity inherits: Guid `Id` (client-generated), `CreationTime`, `LastUpdatedTime`. `Invoice` and `User` redeclare `Id` via `new` (same semantics). | `Cinema.Data.Entities/Entities/BaseEntity.cs` |
| `CatalogManager<T>` (does **not** exist) | Despite being mentioned in older notes, there is **no** generic `CatalogManager<T>` base class — each catalog manager hand-implements the same `GetQuery`/`FilterQuery`/`OrderQuery` + `PagingHelper` convention independently. | `Cinema.Business/Managers/*.cs` |
| `ILog` / `LogProvider` | Serilog-backed logging abstraction, accessed globally via `LogProvider.Current.Information(...)` and registered with `services.AddFoundationLogging()`. Every message passes through `LogSanitizer.Neutralize` first (CR/LF and control characters become visible escapes, braces are doubled), so request values interpolated into a message cannot forge log lines. | `Cinema.Foundation/Logging/` |
| `ClaimsPrincipalExtensions.GetUserId()` | Canonical way controllers read the authenticated user's GUID from JWT claims. | `Cinema.Service.WebApiHost` (extension method) |
| `RoleNames` | Static class mapping coarse roles (`Admin`, `Customer`, `TheaterStaff`) to capability-composite "role groups" (e.g. `Sellers`, `GateKeepers`, `Approvers`) that all resolve back to `Admin` or `Admin,TheaterStaff` — there is no finer-grained staff permission system. | `Cinema.Business.DTO/Auth/RoleNames.cs` |
| `API_BASE_URL` / `HUB_BASE_URL` | Angular DI tokens exported from `CinemaLib`'s `public-api.ts` for the Web API base URL and SignalR hub base URL. | `cinemafe/projects/CinemaLib/src/public-api.ts` |
| `authGuard` / `adminGuard` | Angular route guards exported from `CinemaLib`, used by `CinemaUser`/`CinemaAdmin` route configs. | `cinemafe/projects/CinemaLib` |
| `*ServiceAgent` | Post-processed NSwag output class wrapping the generated namespace for each API group (Cinema/Identity/Payment) so Angular apps can import a single class. | `cinemafe/projects/CinemaLib/src/lib/services/*-http.service.ts` (generated — do not hand-edit) |

