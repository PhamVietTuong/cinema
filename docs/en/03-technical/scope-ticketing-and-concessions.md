# Core scope — ticketing, concessions and booking integrity

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/scope-ticketing-and-concessions.md)

> Purpose: One dossier for the scope this iteration is focused on — "online and counter ticket sales with seat selection, payment and gate scan; popcorn, drinks and souvenirs sold on the same transaction; testing booking-data consistency, concurrent booking and prevention of re-using a scanned ticket" — with its use cases, sequences, ERD and table specification in one place. The rest of the product is documented feature-by-feature in [`../02-product/features.md`](../02-product/features.md); this file deliberately covers only the scope above.
> Sources: `BookingManager.cs`, `GateManager.cs`, `InvoiceLifecycle.cs`, `FoodStockRestorer.cs`, `InvoiceStore.cs`, `FoodAndDrinkStore.cs`, `cinemabe/sql/create_db.sql`, `e2e/tests/*`, `e2e/coverage/*`
> Last reviewed: 2026-12-29
> Diagrams: [`drawio/cinema.drawio`](drawio/cinema.drawio) mirrors sections 2-5 below — page 3 the use cases of exactly this scope (page 1 places them in the whole system), pages 5, 6, 8 and 9 the four sequences one per page (page 4 has all of them as frames on a single timeline), pages 12-18 the ERD, pages 19-27 the table specification.

## 1. Scope

| In scope | Out of scope (documented elsewhere) |
|---|---|
| Online sale: seat selection, hold, booking, VNPay payment, confirmation | Movie catalogue / cast and crew management |
| Counter sale (box office): quote, tenders, immediate receipt | Showtime scheduling, pricing matrix and promotion authoring |
| Gate scan: admit once, every outcome audited | Incidents, reports, loyalty tiers, notifications |
| Food, drinks and combos bought on the same invoice, with the stock ledger | Admin CRUD screens for the catalogue behind those items |
| The three integrity properties: booking-data consistency, concurrent booking, no ticket re-use | Everything else in [`../02-product/features.md`](../02-product/features.md) |

**Two gaps against the scope statement — see section 7 before planning work.** Souvenirs are not modelled at all, and an online order that contains food has no hand-over step.

## 2. Use cases

Actors: **Customer** (CinemaUser), **TheaterStaff** (CinemaStaff, bound to one theater by the JWT), **Admin**, and two non-human actors: **VNPay** (server-to-server IPN) and **PendingBookingReaper** (background job). Draw.io page 3 draws exactly this set; page 1 places it inside the wider set of actors for the whole system.

| UC | Name | Actor | Covered by |
|---|---|---|---|
| UC-01 | Book and pay online | Customer | [requirements-spec.md](../01-business/requirements-spec.md) §4 |
| UC-03 | Box-office sale | TheaterStaff | requirements-spec.md §4 |
| UC-04 | Scan tickets at the gate | TheaterStaff | requirements-spec.md §4 |
| UC-05 | Release seats when payment is abandoned | PendingBookingReaper | requirements-spec.md §4 |
| **UC-09** | **Buy food, drinks or a combo on the ticket transaction** | Customer / TheaterStaff | **new, below** |

### UC-09 Buy food, drinks or a combo on the ticket transaction

| Item | Content |
|---|---|
| Primary actor | Customer (online) or TheaterStaff (counter) |
| Preconditions | The item belongs to the theater of the sale and `IsAvailable = 1`. A tracked item needs `QuantityOnHand >= quantity`; a combo needs every component in stock |
| Main flow | 1. Pick items with their quantities; a combo is one line. 2. The server merges duplicate lines on `FoodAndDrinkId` (the `(InvoiceId, FoodAndDrinkId)` key would collide otherwise). 3. A combo is expanded through `ComboItem` into its components; demand is summed per component. 4. Demand is applied in ascending `FoodAndDrinkId` order — a fixed order so two concurrent orders for the same items cannot deadlock — each through the conditional update `WHERE QuantityOnHand + delta >= 0`. 5. The invoice is created with `FoodStatus = Pending`, and one `StockMovement` of type `Sale` with a **negative** quantity is written per component inside the same transaction |
| Alternative flows | A quote (`QuoteCounter`, `QuoteBooking`) is a dry run: it checks the stock but reserves nothing. Insufficient stock, an unavailable item, an item of another theater, or a combo whose component disappeared → 400 and nothing is booked. An unknown item → 404 |
| Postconditions | Online: the invoice is `Pending` and the stock is already taken; if it is cancelled or expires, `FoodStockRestorer` puts the stock back from the ledger (idempotent). Counter: the invoice is `Paid` and `FoodStatus` goes straight to `HandedOver`, stamped with the staff member and the time |
| Not implemented | There is no hand-over step for an **online** order with food — see section 7 |

## 3. Sequences

Draw.io pages 5, 6, 8 and 9 draw these four sequences one per page; page 4 repeats them as frames A, A2, D and E of a single timeline.

### 3.1 Online booking with concessions (draw.io page 5; frame A of page 4)

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (CinemaUser)
    participant H as BookingHub (SignalR)
    participant B as BookingManager
    participant F as FoodAndDrinkStore
    participant DB as SQL Server
    participant V as VNPay

    C->>H: JoinRoom, LockSeat (advisory hold, 5 min)
    H-->>C: SeatLocked broadcast (everyone in the room)
    C->>B: CreateBooking(seats, foods, promo code, points)
    Note over B: BookingGate(ShowTimeId, RoomId) — one booking at a time per room
    B->>DB: BEGIN TRANSACTION
    B->>B: expand combos through ComboItem, sum demand per component
    loop every tracked item, ascending FoodAndDrinkId
        B->>F: TryApplyStockDelta(id, -qty) WHERE QuantityOnHand + delta >= 0
        F-->>B: false → 400 "out of stock", ROLLBACK
    end
    B->>DB: INSERT Invoice (Pending, FoodStatus = Pending) + InvoiceTicket rows
    B->>DB: INSERT StockMovement (Sale, quantity negative, InvoiceId)
    B->>DB: COMMIT
    B-->>H: SeatBooked broadcast
    C->>B: InitiatePayment → signed VNPay URL (HMAC-SHA512, 15 min)
    V->>B: IPN (server to server, signed)
    B->>DB: atomic claim Pending → Paid, InvoicePayment, points, promotion use
    B-->>V: RspCode 00
    C->>B: GetInvoice polling (2 s) → Paid
```

### 3.2 Two customers, one seat (draw.io page 6; frame A2 of page 4)

```mermaid
sequenceDiagram
    autonumber
    actor A as Customer A
    actor B as Customer B
    participant M as BookingManager
    participant DB as SQL Server

    par simultaneous requests
        A->>M: CreateBooking(seat S)
    and
        B->>M: CreateBooking(seat S)
    end
    Note over M: BookingGate — a per (ShowTimeId, RoomId) semaphore serialises the pair
    M->>DB: A: check seat free → INSERT InvoiceTicket (IsActive = 1)
    DB-->>M: ok (unique filtered index accepts it)
    M-->>A: 200, invoice Pending
    M->>DB: B: check seat free → already taken
    M-->>B: 400 "seats were just booked by someone else"
    Note over DB: backstop if the gate is bypassed (several processes):<br/>IX_InvoiceTicket_ActiveSeat UNIQUE (ShowTimeId, RoomId, SeatId) WHERE IsActive = 1
```

The seat set is all-or-nothing: when two overlapping sets race, the loser keeps none of its seats.

### 3.3 Counter sale with food hand-over (draw.io page 8; frame D of page 4)

```mermaid
sequenceDiagram
    autonumber
    actor S as TheaterStaff (CinemaStaff)
    participant B as BookingManager
    participant DB as SQL Server

    S->>B: QuoteCounter(seats, foods, member phone, points)
    Note over B: dry run — prices and stock checked, nothing written
    B-->>S: lines, total, points value
    S->>B: SellAtCounter(tenders: cash / card / QR wallet / points)
    Note over B: same BookingGate as online when the cart has seats —<br/>a food-only sale takes no gate
    B->>DB: BEGIN TRANSACTION
    B->>B: TenderSettlement.Settle — a shortfall is refused (400)
    B->>DB: INSERT Invoice (Paid at once, Channel = Counter, SoldByUserId)
    B->>DB: FoodStatus Pending → HandedOver + FoodHandedOverAt / ByUserId
    B->>DB: INSERT InvoicePayment per tender (+ a Points line when points are spent)
    B->>DB: INSERT StockMovement (Sale) + ApplyPaidSideEffects (points, promotion use)
    opt price override
        B->>DB: AuditLog(PriceOverride) — Approvers only, TheaterStaff gets 403
    end
    B->>DB: COMMIT
    B-->>S: receipt (invoice code, a ticket card per seat)
```

A walk-in sale has no `UserId`, so no points are earned; attaching a member by phone makes the sale award points like an online one.

### 3.4 Gate scan and re-use prevention (draw.io page 9; frame E of page 4)

```mermaid
sequenceDiagram
    autonumber
    actor K as Gate keeper (TheaterStaff)
    participant G as GateManager
    participant DB as SQL Server

    K->>G: Scan(QR code, theaterId)
    G->>DB: GetGateTicketByQr(code)
    alt not found / invoice not Paid / ticket not active
        G-->>K: NotFound · NotPaid
    else ticket of another theater
        G-->>K: WrongTheater (checked before IsUsed, so it leaks nothing)
    else IsUsed already true
        G-->>K: AlreadyUsed (+ UsedAt, UsedBy)
    else outside the admit window
        G-->>K: TooEarly · Expired · WrongShowTime
    else film rated 13+ and the keeper has not confirmed
        G-->>K: AgeCheckRequired (the ticket stays unused)
    else
        G->>DB: UPDATE InvoiceTicket SET IsUsed = 1, UsedAt, UsedByUserId<br/>WHERE IsUsed = 0 AND IsActive = 1
        alt 1 row updated
            G-->>K: Admitted
        else 0 rows — a concurrent scan won
            G->>DB: re-read for UsedAt / UsedBy
            G-->>K: AlreadyUsed
        end
    end
    G->>DB: AuditLog(GateScan) — every attempt, whatever the outcome (best effort)
```

The single conditional `UPDATE … WHERE IsUsed = 0` is what makes a ticket admissible exactly once: two simultaneous scans of the same ticket always end as one `Admitted` and one `AlreadyUsed`.

## 4. ERD for this scope (the in-scope part of draw.io pages 12-18)

```mermaid
erDiagram
    Invoice ||--o{ InvoiceTicket : "tickets (Cascade)"
    Invoice ||--o{ InvoiceFoodAndDrink : "food lines (Cascade)"
    Invoice ||--o{ InvoicePayment : "tenders (Cascade)"
    Invoice }o--|| Theater : "TheaterId (Restrict)"
    Invoice }o--o| User : "UserId, null = walk-in (Restrict)"
    InvoiceTicket }o--|| ShowTimeRoom : "ShowTimeId + RoomId (Restrict)"
    InvoiceTicket }o--|| Seat : "SeatId (Restrict)"
    ShowTimeRoom }o--|| ShowTime : "Cascade"
    ShowTimeRoom }o--|| Room : "Cascade"
    Seat }o--|| Room : "Cascade"
    Room }o--|| Theater : "Cascade"
    InvoiceFoodAndDrink }o--|| FoodAndDrink : "Restrict"
    FoodAndDrink ||--o{ ComboItem : "ComboId (Cascade)"
    FoodAndDrink ||--o{ ComboItem : "ComponentId (Restrict)"
    FoodAndDrink ||--o{ StockMovement : "Restrict"
    PatronCategory ||..o{ InvoiceTicket : "snapshot, no FK"
    AuditLog }o..o| Invoice : "EntityId, no FK by design"

    Invoice {
        guid Id PK
        string Code UK
        guid UserId FK "null = walk-in"
        guid TheaterId FK
        int Status "Pending/Paid/Cancelled/Failed"
        int Channel "Online/Counter"
        int FoodStatus "None/Pending/.../HandedOver/Cancelled"
        float FinalAmount
    }
    InvoiceTicket {
        guid InvoiceId PK
        guid ShowTimeId PK
        guid RoomId PK
        guid SeatId PK
        bit IsActive "unique index counts only active rows"
        bit IsUsed "atomic admit flag"
        string QrCode
        string SeatLabel "frozen at sale time"
    }
    FoodAndDrink {
        guid Id PK
        guid TheaterId FK
        bit TrackInventory
        int QuantityOnHand "CHECK >= 0"
        bit IsCombo
        bit IsDrink "no souvenir kind — see section 7"
    }
    StockMovement {
        guid Id PK
        guid FoodAndDrinkId FK
        int Type "Sale / SaleReversal / Adjust / ..."
        int Quantity "signed"
        guid InvoiceId "no FK"
    }
```

Draw.io pages 12-18 draw all 42 tables, one group per page; the subset above is the thirteen that carry this scope, with `ComboItem`, `StockMovement` and `AuditLog` — the concession and audit side of the same transaction — kept in view.

## 5. Table specification for this scope

Thirteen tables carry the scope. Every column, type, nullability and key is in [`database-schema.md`](database-schema.md) (and draw.io pages 19-27); the table below is the index plus the invariant that matters here.

| Table | Section in database-schema.md | Invariant that matters for this scope |
|---|---|---|
| `Invoice` | 5 | `Status` moves only forward; a closed invoice is never reopened |
| `InvoiceTicket` | 5 | `IX_InvoiceTicket_ActiveSeat` UNIQUE (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` — the DB-level anti-double-booking guard |
| `InvoiceFoodAndDrink` | 5 | PK (InvoiceId, FoodAndDrinkId) — duplicate lines must be merged before the insert |
| `InvoicePayment` | 5 | One row per tender; `Points` (4) is a tender like any other |
| `Seat` | 2 | `SeatGroupId` not null = one half of a double seat; both halves are sold together |
| `ShowTime`, `ShowTimeRoom` | 2 | `StartTime`/`EndTime` are theater-local GMT+7 wall-clock, compared against `BusinessCalendar.LocalNow()` |
| `PatronCategory` | 3 | A missing row for a seat kind is the eligibility rule; `RequiresIdCheck` is counter-only |
| `FoodAndDrink` | 6 | `CHECK (QuantityOnHand >= 0)` plus the conditional update is the stock guard |
| `ComboItem` | 6 | `CHECK (Quantity > 0)`, `CHECK (ComboId <> ComponentId)`; a combo holds no stock itself |
| `StockMovement` | 6 | Insert-only, signed `Quantity`; the ledger is what `FoodStockRestorer` replays |
| `AuditLog` | 8 | One shared table; `GateScan` (17) is written for every scan attempt |
| `Theater` | 2 | `MaxSeatsPerBooking` caps an **online** order only; counter sales are uncapped |

## 6. Integrity, concurrency and re-use — mechanism and proof

| Property | Mechanism | Where | Proven by |
|---|---|---|---|
| Booking data is consistent | Invoice, tickets, food lines, payments and the stock ledger are written in one transaction; any failure rolls the whole thing back | `BookingManager.CreateBookingAsync`, `SellAtCounterAsync` | `api-booking-lifecycle` (`@BR-BOOK-02`), `staff-counter-sale` (`@BR-POS-01`) |
| A seat is never sold twice | In-process `BookingGate` semaphore per (ShowTimeId, RoomId) + `IX_InvoiceTicket_ActiveSeat` as the cross-process backstop | `BookingManager`, `create_db.sql` | `api-booking-lifecycle` "two customers racing for the same seat" (`@BR-SEAT-04`, `@BR-SEAT-05`), `BookingIntegrityIntegrationTests` |
| A seat set is all-or-nothing | The gate serialises the whole set inside one transaction | `BookingManager.CreateBookingAsync` | `api-booking-lifecycle` "overlapping seat sets" (`@BR-SEAT-05`) |
| Stock never goes negative | `UPDATE … WHERE QuantityOnHand + delta >= 0` + `CHECK (QuantityOnHand >= 0)`; demand applied in ascending id order to avoid deadlock | `FoodAndDrinkStore.TryApplyStockDeltaAsync` | `api-booking-lifecycle` "food: a quantity above the tracked stock is refused", `user-booking-checkout` (`@BR-FOOD-01`) |
| Abandoned orders give the stock and points back | `PendingBookingReaper` after 15 min (30 if payment started) → `FoodStockRestorer` replays the ledger, idempotently | `InvoiceLifecycle`, `FoodStockRestorer` | `api-booking-lifecycle`, `api-payment-flow` |
| A payment is applied exactly once | Atomic claim `Pending → Paid`; replays and concurrent IPNs answer 02 | `InvoiceStore.TryTransitionStatusAsync` | `api-payment-flow` "concurrent IPN deliveries" (`@BR-PAY-04`) |
| A ticket is admitted exactly once | `UPDATE InvoiceTicket SET IsUsed = 1 WHERE IsUsed = 0 AND IsActive = 1`, row count checked | `InvoiceStore.TryAdmitTicketAsync` | `api-gate` "admitted once; the second scan is AlreadyUsed" + the two-simultaneous-scans race (`@BR-BOOK-10`) |
| Every scan is traceable | `AuditLog(GateScan)` written for every outcome, best effort so it can never fail the scan | `GateManager.LogScanAttemptAsync` | `api-gate` (`@BR-SCHEMA-03`) |

## 7. Gaps against the scope statement

| # | Gap | Evidence | Suggested decision |
|---|---|---|---|
| 1 | **Souvenirs are not modelled.** The scope asks for souvenirs alongside popcorn and drinks, but `FoodAndDrink` only distinguishes `IsDrink` and `IsCombo`; nothing in the backend, frontend or docs mentions a souvenir or merchandise kind. A souvenir can only be sold today by entering it as a non-drink "food" item | `FoodAndDrink.cs`; no match for `souvenir` / `merchandise` anywhere in the repository | Either accept "food item with `IsDrink = 0`" as the souvenir representation and say so in the docs, or add an item-kind column (`FoodAndDrink.Kind`: Food / Drink / Souvenir / Combo) and replace `IsDrink`. Owner input |
| 2 | **An online order with food has no hand-over step.** `FoodStatus` goes to `Pending` at booking and is only ever moved to `HandedOver` inside the counter-sale path; `Preparing` and `Ready` are never written, no endpoint sets `HandedOver`, and no frontend reads `FoodStatus`. An online customer's food order therefore stays `Pending` forever | `BookingManager.cs:361-366`, `InvoiceLifecycle.cs:47-49`; no `FoodStatus` reference under `cinemafe/projects` | Add a staff "hand over food" action on the counter screen that stamps `HandedOver` for an online invoice, or drop the unused enum values. Owner input |
| 3 | **The concession rule cannot be traced from its tag to the matrix.** The rows exist (`user.md` "Out-of-stock item or combo is hidden from the booking page", `admin.md` "Food and drink stock count") but name the rule in prose, while the specs tag it `@BR-FOOD-01`. `api.md` uses BR ids, the app matrices do not — 11 of the 99 `@BR-*` tags in `e2e/tests` appear in no matrix by id: `BR-AGE-01`, `BR-BROWSE-01/02`, `BR-CONSENT-01`, `BR-FOOD-01`, `BR-POINTS-01`, `BR-REVIEW-01/02/03`, `BR-SPLASH-01`, `BR-TICKET-01` | `e2e/tests/admin-food-stock.spec.ts`, `e2e/tests/user-booking-checkout.spec.ts`, `e2e/coverage/*.md` | The two concession rows now carry `(BR-FOOD-01)`. The other nine tags are outside this scope and still need their ids added to `e2e/coverage/user.md` |
