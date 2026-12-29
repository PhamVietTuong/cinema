# Diagrams

> 🌐 Language: English | [Tiếng Việt](../../vi/03-technical/diagrams.md)

> Purpose: Five views of the system as Mermaid diagrams: system context, data model (ERD), the booking-to-VNPay-IPN sequence, concurrent booking (two customers, one seat), and deployment.
> Sources: `docker-compose.yml`, `.github/workflows/ci.yml`, `cinemabe/sql/create_db.sql`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/{Program.cs,Controllers/PaymentController.cs,Hubs/BookingHub.cs,Services/PendingBookingReaper.cs}`, `cinemabe/Cinema/2-Business/Cinema.Business/{Managers/BookingManager.cs,Payments/VnPayGateway.cs}`, `cinemabe/Cinema/3-Data/Cinema.Data/Stores/InvoiceStore.cs`, `docs/en/03-technical/{architecture,integrations,database-schema}.md`
> Last reviewed: 2026-12-29

A draw.io set (19 pages) for Word or slides is in [`drawio/cinema.drawio`](drawio/cinema.drawio); open it in app.diagrams.net, or take the ready-made PNG exports (2x) from [`drawio/png/`](drawio/png/), one file per page, named `NN-<page>.png`. Pages 1-10 are the report sheets, one artefact after another for the whole system: page 1 the use case diagram (8 bands, 34 use cases, 8 actors, plus a band for what the system does not have), page 2 the sequence diagram (9 lifelines on one timeline, with a labelled frame per flow: online booking with concessions, concurrent booking, VNPay payment, expiry, counter sale, gate scan, admin override, seat incident), pages 3-9 the ERD (page 3 maps the six table groups and the foreign keys that cross between them; pages 4-9 give one group each with every column, and show the tables of other groups it points at as grey dashed boxes — each relationship is drawn exactly once, on the page of the table that holds the foreign key), and page 10 the table specification (every column of all 42 tables, grouped by domain). Pages 3-10 are generated from `cinemabe/sql/create_db.sql`, so they cannot drift from the schema by hand. Pages 11-19 are the supporting views that the report sheets do not replace: architecture, the booking swimlane, the seat and invoice state machines, ticket pricing, promotions and loyalty, counter sale and gate scan as flowcharts, showtime scheduling, sign-in and 2FA, and the business model canvas. The canvas marks the cells the docs cannot fill (revenue model, costs, market size) as owner input.

The layer dependency graph (a fifth view) is in [`architecture.md`](architecture.md) section 2. Each diagram below lists what it was checked against, so a reader can re-verify it.

## PNG exports

Every page is also committed as a PNG at 2x in [`drawio/png/`](drawio/png/), so a report can use it without opening diagrams.net. Regenerate all of them after editing the source with `node docs/en/03-technical/drawio/export-png.js` (it renders each page through the diagrams.net static viewer in headless Chromium, so a PNG can never show a page the source does not have).

| File | Page |
| --- | --- |
| [`01-use-case-toan-he-thong.png`](drawio/png/01-use-case-toan-he-thong.png) | 1. Use case — toàn hệ thống |
| [`02-sequence-toan-bo-vong-doi-mot-giao-dich.png`](drawio/png/02-sequence-toan-bo-vong-doi-mot-giao-dich.png) | 2. Sequence — toàn bộ vòng đời một giao dịch |
| [`03-erd-ban-do-nhom-bang.png`](drawio/png/03-erd-ban-do-nhom-bang.png) | 3. ERD — bản đồ nhóm bảng |
| [`04-erd-a-danh-tinh-rap-phong-ghe-suat-chieu.png`](drawio/png/04-erd-a-danh-tinh-rap-phong-ghe-suat-chieu.png) | 4. ERD A — Danh tính, rạp, phòng, ghế & suất chiếu |
| [`05-erd-b-phim-nguoi-lam-phim-danh-gia.png`](drawio/png/05-erd-b-phim-nguoi-lam-phim-danh-gia.png) | 5. ERD B — Phim, người làm phim & đánh giá |
| [`06-erd-c-dinh-gia-ve.png`](drawio/png/06-erd-c-dinh-gia-ve.png) | 6. ERD C — Định giá vé |
| [`07-erd-d-khuyen-mai-tich-diem.png`](drawio/png/07-erd-d-khuyen-mai-tich-diem.png) | 7. ERD D — Khuyến mãi & tích điểm |
| [`08-erd-e-dat-ve-hoa-don-thanh-toan-kho-hang.png`](drawio/png/08-erd-e-dat-ve-hoa-don-thanh-toan-kho-hang.png) | 8. ERD E — Đặt vé, hóa đơn, thanh toán & kho hàng |
| [`09-erd-f-van-hanh-kiem-toan-thong-bao.png`](drawio/png/09-erd-f-van-hanh-kiem-toan-thong-bao.png) | 9. ERD F — Vận hành, kiểm toán & thông báo |
| [`10-dac-ta-bang-toan-bo-42-bang.png`](drawio/png/10-dac-ta-bang-toan-bo-42-bang.png) | 10. Đặc tả bảng — toàn bộ 42 bảng |
| [`11-kien-truc-he-thong.png`](drawio/png/11-kien-truc-he-thong.png) | 11. Kiến trúc hệ thống |
| [`12-quy-trinh-dat-ve.png`](drawio/png/12-quy-trinh-dat-ve.png) | 12. Quy trình đặt vé |
| [`13-state-machine-ghe-hoa-don.png`](drawio/png/13-state-machine-ghe-hoa-don.png) | 13. State machine ghế & hóa đơn |
| [`14-tinh-gia-ve.png`](drawio/png/14-tinh-gia-ve.png) | 14. Tính giá vé |
| [`15-khuyen-mai-diem-thuong.png`](drawio/png/15-khuyen-mai-diem-thuong.png) | 15. Khuyến mãi & điểm thưởng |
| [`16-ban-ve-quay-soat-ve.png`](drawio/png/16-ban-ve-quay-soat-ve.png) | 16. Bán vé quầy & soát vé |
| [`17-len-lich-chieu.png`](drawio/png/17-len-lich-chieu.png) | 17. Lên lịch chiếu |
| [`18-dang-nhap-2fa.png`](drawio/png/18-dang-nhap-2fa.png) | 18. Đăng nhập & 2FA |
| [`19-business-model-canvas.png`](drawio/png/19-business-model-canvas.png) | 19. Business Model Canvas |

## 1. System context

Who uses the system, and which outside services it talks to. Ports are the development defaults from `AGENTS.md`.

```mermaid
flowchart LR
    Customer(["Customer"])
    Staff(["Theater staff"])
    Admin(["Admin"])

    subgraph Browsers["Angular 21 apps (browser)"]
        UserApp["CinemaUser :4202"]
        StaffApp["CinemaStaff :4203"]
        AdminApp["CinemaAdmin :4201"]
    end

    subgraph Backend["Cinema Web API :5102 (.NET 9)"]
        Api["CinemaController, IdentityController, PaymentController"]
        Hubs["SignalR hubs: /hubs/booking, /hubs/staff"]
        Jobs["Background jobs: PendingBookingReaper, NotificationDispatchService, ShowtimeReminderService"]
    end

    DB[("SQL Server")]
    VNPay["VNPay (payment gateway)"]
    OAuth["Google and Facebook sign-in"]
    OMDb["OMDb (movie ratings)"]
    Smtp["SMTP (email)"]
    Twilio["Twilio (SMS)"]

    Customer --> UserApp
    Staff --> StaffApp
    Admin --> AdminApp
    UserApp -->|HTTPS JSON, JWT| Api
    StaffApp -->|HTTPS JSON, JWT| Api
    AdminApp -->|HTTPS JSON, JWT| Api
    UserApp <-->|WebSocket, token in query string| Hubs
    StaffApp <-->|WebSocket| Hubs
    Api --> DB
    Jobs --> DB
    Api -->|verify ID token| OAuth
    Api -->|rating lookup, 3 s timeout| OMDb
    Api -->|confirmation, reset, 2FA, reminders| Smtp
    Api -->|2FA code, confirmation| Twilio
    Api -->|signed payment URL| VNPay
    VNPay -->|signed IPN, server to server| Api
    UserApp -->|browser redirect to pay| VNPay
```

Checked against: the three apps and ports in `AGENTS.md`; the controllers and hubs in `architecture.md` sections 4 and 5; gateway, OAuth, OMDb, SMTP and SMS integrations in `integrations.md`; the 3 second OMDb timeout at `DependencyInjection.cs:27`; the two hosted services in `Program.cs` and `architecture.md` section 8. SMTP and Twilio are used only when configured; otherwise a log-only implementation is registered (`integrations.md` section 6).

## 2. Data model (ERD)

Core entities and the foreign keys declared in `cinemabe/sql/create_db.sql` (`create_db.sql` has 43 `CREATE TABLE` statements; the 42 tables here exclude `__EFMigrationsHistory`). Not drawn: `ComboItem` (two foreign keys to `FoodAndDrink`: the combo and its component) and `StockMovement` (a foreign key to `FoodAndDrink`); `News`, `Template` and `SplashBanner` have no foreign keys (`Holiday` is a parent only, of `HolidayTimeSlotPrice`); `LoyaltySetting` (`TheaterId`), `ReminderLog` (`UserId`, `ShowTimeId`), `Incident` (theater, room, seat, showtime and user ids) and `AuditLog` (by design) hold plain id columns with no foreign key. Primary keys are `Guid`; `InvoiceTicket` has a composite key.

```mermaid
erDiagram
    Theater ||--o{ Room : has
    Theater ||--o{ RoomType : defines
    Theater ||--o{ SeatType : defines
    Theater ||--o{ PatronCategory : defines
    Theater ||--o{ TimeSlot : defines
    Theater ||--o{ FoodAndDrink : stocks
    Theater |o--o{ User : "staff of"
    RoomType ||--o{ Room : classifies
    Room ||--o{ Seat : contains
    SeatType ||--o{ PatronCategory : "priced as"
    RoomType ||--o{ RoomTypePatronCategoryPrice : prices
    PatronCategory ||--o{ RoomTypePatronCategoryPrice : "priced in"
    TimeSlot ||--o{ TicketPrice : scopes
    RoomType ||--o{ TicketPrice : scopes
    Theater ||--o{ TicketPrice : prices
    Holiday ||--o{ HolidayTimeSlotPrice : "overrides per slot"
    TimeSlot ||--o{ HolidayTimeSlotPrice : scopes

    AgeRestriction ||--o{ Movie : rates
    Movie ||--o{ ShowTime : "is screened as"
    ShowTime ||--o{ ShowTimeRoom : "is held in"
    Room ||--o{ ShowTimeRoom : hosts
    Movie ||--o{ MovieCredit : credits
    Person ||--o{ MovieCredit : "appears in"
    Movie ||--o{ MovieTypeDetail : tagged
    MovieType ||--o{ MovieTypeDetail : tags
    Movie ||--o{ Comment : receives
    Movie ||--o{ Evaluation : receives

    UserType ||--o{ User : "role of"
    MemberShip |o--o{ User : "tier of"
    User |o--o{ Invoice : "places (customer optional)"
    Theater |o--o{ Invoice : "sold at"
    PromotionProgram |o--o{ Invoice : "applied to"
    User ||--o{ Comment : writes
    User ||--o{ Evaluation : writes
    Comment |o--o{ Comment : "reply to"

    Invoice ||--o{ InvoiceTicket : contains
    Seat ||--o{ InvoiceTicket : "sold as"
    ShowTimeRoom ||--o{ InvoiceTicket : "sold for"
    Invoice ||--o{ InvoicePayment : "paid by"
    Invoice ||--o{ InvoiceFoodAndDrink : includes
    FoodAndDrink ||--o{ InvoiceFoodAndDrink : "sold as"

    PromotionCampaign |o--o{ PromotionProgram : groups
    Movie |o--o{ PromotionProgram : "limited to"
    MemberShip |o--o{ PromotionProgram : "minimum tier"
    PromotionProgram ||--o{ PromotionProgramPrice : prices
    PromotionProgram ||--o{ PromotionProgramSchedule : schedules
    Theater |o--o{ PromotionProgramSchedule : "scoped to"

    Invoice {
        Guid Id PK
        Guid UserId FK "nullable: walk-in counter sales have no customer"
        int Status "Pending, Paid, Cancelled, Failed"
        string PaymentMethod
        string PaymentReference
    }
    InvoiceTicket {
        Guid InvoiceId PK
        Guid ShowTimeId PK
        Guid RoomId PK
        Guid SeatId PK
        bool IsActive "unique per seat while 1"
        bool IsUsed
    }
```

Checked against: every relationship line is a `FOREIGN KEY` in `create_db.sql`, inline in a `CREATE TABLE` or added by `ALTER TABLE` (extracted by script on 2026-11-12); `FK_Invoice_User_UserId` is inline at `create_db.sql:515`, and the `Theater` and `PromotionProgram` ones are added by `ALTER TABLE` at `create_db.sql:848-855`. `Invoice.UserId` is altered to nullable at `create_db.sql:839`. One guarantee worth knowing: the unique filtered index `IX_InvoiceTicket_ActiveSeat` on `(ShowTimeId, RoomId, SeatId) WHERE IsActive = 1` (`create_db.sql:723`) is what stops double booking across server instances. Field-level detail is in [`database-schema.md`](database-schema.md).

## 3. Booking, VNPay IPN and confirmation

The money path. The IPN (the signed server-to-server call) is the only thing that marks an invoice Paid; the browser redirect only shows the result.

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer (CinemaUser)
    participant H as BookingHub (SignalR)
    participant A as API (PaymentController)
    participant B as BookingManager
    participant D as SQL Server
    participant V as VNPay
    participant N as Email and SMS

    C->>H: JoinRoom, LockSeat (advisory, 5 min, in memory, signed-in only)
    H-->>C: SeatLocked broadcast to the room

    C->>A: CreateBooking (seats, code, points)
    A->>B: CreateBookingAsync
    B->>D: begin transaction, insert Invoice (Pending) and InvoiceTicket rows
    alt a seat was taken by someone else
        D-->>B: unique index IX_InvoiceTicket_ActiveSeat violated
        B-->>A: rolled back, "just booked by someone else"
        A-->>C: error shown to the customer
    else seats are free
        B->>D: commit
        B-->>H: SeatBooked broadcast
        A-->>C: Pending invoice
    end

    C->>A: InitiatePayment (invoice id)
    A->>B: InitiatePaymentAsync (owner and Pending checked)
    B->>D: store PaymentMethod and PaymentReference (TxnRef)
    B-->>A: signed pay URL (TxnRef per attempt, expires in 15 min)
    A-->>C: redirect URL
    C->>V: pays on the VNPay page

    V->>A: IPN api/Payment/PaymentCallback?provider=VNPay (anonymous)
    A->>B: HandlePaymentCallbackAsync
    B->>B: verify HMAC-SHA512, order, amount x100 equals FinalAmount
    alt bad signature, unknown order or wrong amount
        A-->>V: 200 {"RspCode":"97" or "01" or "04"}
    else signed IPN reports an unsuccessful payment
        A-->>V: 200 {"RspCode":"00"} (acknowledged, invoice stays Pending, nothing written)
    else valid
        B->>D: begin transaction, UPDATE Invoice SET Status = Paid WHERE Status = Pending
        alt claim lost (duplicate IPN, or the reaper cancelled it first)
            B->>D: roll back
            A-->>V: 200 {"RspCode":"02"}
        else claim won
            B->>D: payment row, loyalty points, promotion use count, commit
            B-->>N: confirmation email and SMS (best effort)
            A-->>V: 200 {"RspCode":"00","Message":"Confirm Success"}
        end
    end

    V-->>C: browser redirect to the return page
    loop every 2 s, up to 15 times (about 30 s)
        C->>A: GetInvoice
        A-->>C: Paid, Pending ("payment pending") or Cancelled
    end

    Note over B,D: An unsuccessful payment never sets Failed, only the admin status override can. PendingBookingReaper runs every minute and cancels Pending invoices older than 15 min (30 min once payment was started), freeing seats and restoring points
```

Checked against: `PaymentController.cs:89` (CreateBooking), `:253` (GetInvoice), `:181` (IPN reply built by `VnPayGateway.BuildIpnResponse`); `BookingManager.cs:1189` (atomic Pending to Paid claim) and the reaper claim in `BookingManager`; the codes 00/01/02/04/97/99 in `business-rules.md` section 3; `BookingHub.cs` (`LockSeat` at :29, `SeatLocked` sent at :49, `SeatUnlocked` at :58/:68; `SeatBooked` is sent from `BookingManager` through `ISeatNotificationService`); `payment-return.component.ts:20-21` (2 s, 15 attempts); `VnPayGateway.cs:74` (15 minute expiry); `PendingBookingReaper.cs:14-15`. The unsuccessful-payment branch is `BookingManager.cs:1164` (`PaymentFailedAcknowledged`); `InvoiceStatus.Failed` is reached only through `InvoiceAdminManager.UpdateStatusAsync` (`InvoiceAdminManager.cs:49`). Unresolved gateway outcomes (for example a payment confirmed after the invoice was cancelled) answer `RspCode` 02 and produce no ticket (`business-rules.md` section 2).

## 3a. Two customers, one seat (concurrent booking)

Three layers stop a double sale. Only the third holds when the API runs as more than one instance.

```mermaid
sequenceDiagram
    autonumber
    actor A as Customer A
    actor B as Customer B
    participant H as BookingHub (advisory lock, in memory)
    participant G as BookingGate (SemaphoreSlim per showtime + room)
    participant M as BookingManager
    participant D as SQL Server

    Note over A,D: Layer 1 - advisory lock (5 min, max 20 per user, UX only)
    A->>H: LockSeat A1
    H-->>B: SeatLocked A1 (B's seat map shows it held)

    Note over A,D: Layer 2 - gate serializes "read booked, validate, insert" in one process
    par both press Pay at the same time
        A->>G: CreateBooking {A1, A2}
    and
        B->>G: CreateBooking {A2, A3}
    end
    G->>M: A enters (B waits on the semaphore)
    M->>D: begin transaction, read booked seats (none), insert tickets A1 + A2, commit
    G->>M: A leaves, B enters
    M->>D: read booked seats (A2 is booked)
    M-->>B: InvalidOperationException "Seat ... is already booked." (nothing written, A3 stays free)

    Note over A,D: Layer 3 - DB unique filtered index, the real guarantee across instances
    opt B was served by another API instance (gate does not help)
        M->>D: insert ticket A2 for B
        D-->>M: IX_InvoiceTicket_ActiveSeat violated
        M->>D: rollback (all-or-nothing)
        M-->>B: "One or more selected seats were just booked by someone else."
    end
```

| Layer | Where | Survives several instances? | What it protects |
|---|---|---|---|
| Advisory lock | `_lockedSeats` in `SeatLockRegistry`, broadcast by `BookingHub` | No | Tells other viewers a seat is being chosen; a UX hint, not a guarantee |
| Booking gate | `_bookingGates`, `BookingManager.BookingGate` (taken by both `CreateBookingAsync` and `SellAtCounterAsync`, which has the same `SeatUnavailableException` catch) | No | Stops two requests in one process both passing the "seat free" check |
| Unique filtered index | `IX_InvoiceTicket_ActiveSeat` on `(ShowTimeId, RoomId, SeatId) WHERE IsActive = 1` | Yes | A seat can be active on one ticket only, whichever instance writes it |

All-or-nothing: the check and the ticket inserts share one transaction, so a booking that loses on any seat is rolled back whole and keeps none of its other seats.

Known limit: with several API instances the loser of a race only finds out when the insert is rejected, not when picking the seat, because the advisory lock is not shared. Moving the hold into a DB table with an expiry would close that gap; it has not been built.

Checked against: `BookingManager.cs:35-80` (gate), `:191-267` (`CreateBookingAsync`, including the `SeatUnavailableException` catch), `:613` (already-booked check), `create_db.sql:723` (index). Tests: `BookingServiceTests.CreateBookingAsync_TwoConcurrentBookingsForSameSeat_OnlyOneSucceeds` and `CreateBookingAsync_ConcurrentBookingsWithOverlappingSeatSets_AreAllOrNothing`. Those use a mocked store, so they cover layer 2 only. Layer 3 is proved against a real SQL Server by `BookingIntegrityIntegrationTests` (`The_unique_index_refuses_a_second_active_ticket_for_a_seat_but_allows_an_inactive_one` writes a second active ticket for a sold seat straight into the table and expects the unique-index violation; `Twenty_concurrent_bookings_of_one_seat_...` and `Concurrent_bookings_of_overlapping_seat_sets_are_all_or_nothing` book through the real HTTP pipeline and check that the losers leave no invoice or ticket).

## 4. Deployment

What runs where today. There is no release or deploy pipeline: CI builds and tests only (`docs/en/05-process/deployment.md`). The compose file is a local demo stack.

```mermaid
flowchart TB
    subgraph Dev["Developer machine"]
        Browser["Browser"]
        Ng["ng serve: CinemaAdmin 4201, CinemaUser 4202, CinemaStaff 4203"]
        Ngrok["ngrok http 5102 (dev only, for the VNPay IPN)"]
    end

    subgraph Compose["docker compose"]
        Init["db-init: fresh database runs create_db, upgrade_db, insert_db and writes the dbo.__DbInit marker; otherwise only the idempotent upgrade_db; then exits"]
        Db[("db: SQL Server 2022, port 1433, volume cinema-mssql")]
        Api["api: built from cinemabe/Dockerfile, host port 5102 to container 8080, volume cinema-logs, Payments__EnableSandbox=true (demo only)"]
    end

    subgraph GH["GitHub Actions (ci.yml, on push and pull request to master)"]
        J1["backend: build, analyzer ratchet, NuGet vulnerability audit, tests (integration tests on a SQL Server service container), 73% coverage gate"]
        J2["secrets: gitleaks scan"]
        J3["docker: image build only, no push"]
        J4["frontend: lint ratchet, unit tests, production builds"]
        J5["db-upgrade: old schema, upgrade_db.sql twice, assert result"]
    end

    VNPaySandbox["VNPay sandbox"]

    Browser --> Ng
    Ng -->|HTTP and WebSocket| Api
    Init -->|schema and seed| Db
    Db -.->|healthy before init| Init
    Api --> Db
    VNPaySandbox -->|IPN to the public ngrok URL| Ngrok
    Ngrok --> Api
    Browser -->|redirect to pay| VNPaySandbox
    VNPaySandbox -->|redirect back to the return page| Browser
```

Checked against: `docker-compose.yml` (services `db`, `db-init`, `api`, ports `1433` and `5102:8080`, volumes `cinema-mssql`, `cinema-logs`, `db-init` starts after `db` is healthy and the `api` after `db-init` completes); `ci.yml` job names and triggers (lines 1-9 and the `backend`, `secrets`, `docker`, `frontend`, `db-upgrade` jobs); `AGENTS.md` for the three dev ports and the ngrok requirement. The local e2e run (`e2e/README.md` exports `Payments__EnableSandbox=true`) and the compose file set `Payments__EnableSandbox` (see ADR-0007). The compose `api` service runs with `ASPNETCORE_ENVIRONMENT=Production` and `Payments__EnableSandbox=true`, which is for local demos only. Student input needed: where the system is meant to be hosted for the final demonstration, if anywhere beyond a laptop; no hosting target is recorded in the repository.
