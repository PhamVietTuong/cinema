# Phạm vi lõi — bán vé, bắp nước và tính toàn vẹn của đặt chỗ

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/scope-ticketing-and-concessions.md)

> Mục đích: Gom vào một tài liệu duy nhất phần phạm vi mà đợt này tập trung — "xây dựng hệ thống bán vé trực tuyến và tại quầy, hỗ trợ chọn ghế, thanh toán và soát vé; quản lý việc bán bắp, nước uống và quà lưu niệm cùng với giao dịch bán vé; kiểm thử tính nhất quán của dữ liệu đặt chỗ, xử lý đặt vé đồng thời và ngăn ngừa sử dụng lại vé đã soát" — kèm use case, sequence, ERD và đặc tả bảng của riêng phạm vi đó. Phần còn lại của sản phẩm được mô tả theo từng tính năng trong [`../02-product/features.md`](../02-product/features.md); tài liệu này cố ý chỉ bao phủ phạm vi trên.
> Nguồn: `BookingManager.cs`, `GateManager.cs`, `InvoiceLifecycle.cs`, `FoodStockRestorer.cs`, `InvoiceStore.cs`, `FoodAndDrinkStore.cs`, `cinemabe/sql/create_db.sql`, `e2e/tests/*`, `e2e/coverage/*`
> Rà soát lần cuối: 2026-12-29
> Sơ đồ: [`../../en/03-technical/drawio/cinema.drawio`](../../en/03-technical/drawio/cinema.drawio) vẽ lại đúng các mục 2-5 dưới đây — trang 3 use case của riêng phạm vi này (trang 1 đặt chúng vào bối cảnh toàn hệ thống), trang 5, 6, 8 và 9 là bốn sequence, mỗi luồng một trang (trang 4 gom cả bốn thành các khung trên một trục thời gian), trang 12-18 ERD, trang 19-27 đặc tả bảng.

## 1. Phạm vi

| Trong phạm vi | Ngoài phạm vi (đã có tài liệu khác) |
|---|---|
| Bán online: chọn ghế, giữ ghế, đặt vé, thanh toán VNPay, xác nhận | Quản lý danh mục phim / diễn viên, đoàn phim |
| Bán tại quầy (box office): báo giá, thu tiền nhiều hình thức, in biên nhận ngay | Lên lịch chiếu, ma trận giá và soạn khuyến mãi |
| Soát vé tại cổng: chỉ cho vào đúng một lần, mọi kết quả đều được ghi audit | Sự cố, báo cáo, hạng thành viên, thông báo |
| Đồ ăn, nước uống và combo mua trên cùng một hóa đơn, kèm sổ cái kho | Màn hình CRUD của admin cho các danh mục đứng sau |
| Ba tính chất toàn vẹn: dữ liệu đặt chỗ nhất quán, đặt vé đồng thời, không dùng lại vé | Mọi thứ khác trong [`../02-product/features.md`](../02-product/features.md) |

**Hai khoảng trống so với phát biểu phạm vi — đọc mục 7 trước khi lập kế hoạch.** Quà lưu niệm hoàn toàn chưa được mô hình hóa, và đơn online có đồ ăn thì không có bước giao hàng.

## 2. Use case

Tác nhân: **Customer** (CinemaUser), **TheaterStaff** (CinemaStaff, bị ràng vào một rạp qua JWT), **Admin**, và hai tác nhân không phải người: **VNPay** (IPN server-to-server) và **PendingBookingReaper** (tác vụ nền). Trang draw.io 1 vẽ đúng tập này, đặt trong tập tác nhân rộng hơn của toàn hệ thống.

| UC | Tên | Tác nhân | Nằm ở |
|---|---|---|---|
| UC-01 | Đặt và thanh toán vé online | Customer | [requirements-spec.md](../01-business/requirements-spec.md) §4 |
| UC-03 | Bán vé tại quầy | TheaterStaff | requirements-spec.md §4 |
| UC-04 | Soát vé tại cổng | TheaterStaff | requirements-spec.md §4 |
| UC-05 | Nhả ghế khi khách bỏ dở thanh toán | PendingBookingReaper | requirements-spec.md §4 |
| **UC-09** | **Mua đồ ăn, nước uống hoặc combo trên cùng giao dịch vé** | Customer / TheaterStaff | **mới, bên dưới** |

### UC-09 Mua đồ ăn, nước uống hoặc combo trên cùng giao dịch vé

| Mục | Nội dung |
|---|---|
| Tác nhân chính | Customer (online) hoặc TheaterStaff (tại quầy) |
| Tiền điều kiện | Mặt hàng thuộc đúng rạp của giao dịch và `IsAvailable = 1`. Mặt hàng có theo dõi tồn cần `QuantityOnHand >= số lượng`; combo cần mọi thành phần còn hàng |
| Luồng chính | 1. Chọn mặt hàng kèm số lượng; combo là một dòng. 2. Server gộp các dòng trùng theo `FoodAndDrinkId` (nếu không khóa `(InvoiceId, FoodAndDrinkId)` sẽ đụng nhau). 3. Combo được bung qua `ComboItem` thành các thành phần; nhu cầu được cộng dồn theo từng thành phần. 4. Nhu cầu được trừ theo thứ tự `FoodAndDrinkId` tăng dần — thứ tự cố định để hai đơn đồng thời cùng mặt hàng không thể deadlock — mỗi lần bằng lệnh cập nhật có điều kiện `WHERE QuantityOnHand + delta >= 0`. 5. Hóa đơn được tạo với `FoodStatus = Pending`, và mỗi thành phần được ghi một dòng `StockMovement` kiểu `Sale` với số lượng **âm**, trong cùng transaction |
| Luồng thay thế | Báo giá (`QuoteCounter`, `QuoteBooking`) là dry run: vẫn kiểm tra tồn nhưng không giữ gì cả. Thiếu hàng, mặt hàng ngừng bán, mặt hàng của rạp khác, hoặc combo mất thành phần → 400 và không đặt gì. Mặt hàng không tồn tại → 404 |
| Hậu điều kiện | Online: hóa đơn ở `Pending` và kho đã bị trừ; nếu hủy hoặc hết hạn, `FoodStockRestorer` trả kho lại dựa trên sổ cái (idempotent). Tại quầy: hóa đơn `Paid` và `FoodStatus` chuyển thẳng sang `HandedOver`, đóng dấu nhân viên và thời điểm |
| Chưa làm | Không có bước giao hàng cho đơn **online** có đồ ăn — xem mục 7 |

## 3. Sequence

Trang draw.io 5, 6, 8 và 9 vẽ bốn sequence này, mỗi luồng một trang; trang 4 lặp lại chúng ở các khung A, A2, D và E trên cùng một trục thời gian.

### 3.1 Đặt vé online kèm bắp nước (trang draw.io 5; khung A của trang 4)

```mermaid
sequenceDiagram
    autonumber
    actor C as Khách (CinemaUser)
    participant H as BookingHub (SignalR)
    participant B as BookingManager
    participant F as FoodAndDrinkStore
    participant DB as SQL Server
    participant V as VNPay

    C->>H: JoinRoom, LockSeat (giữ tạm, 5 phút)
    H-->>C: SeatLocked broadcast (mọi người trong phòng)
    C->>B: CreateBooking(ghế, đồ ăn, mã KM, điểm)
    Note over B: BookingGate(ShowTimeId, RoomId) — mỗi phòng chỉ 1 đơn tại một thời điểm
    B->>DB: BEGIN TRANSACTION
    B->>B: bung combo qua ComboItem, cộng dồn nhu cầu theo thành phần
    loop từng mặt hàng có theo dõi tồn, FoodAndDrinkId tăng dần
        B->>F: TryApplyStockDelta(id, -qty) WHERE QuantityOnHand + delta >= 0
        F-->>B: false → 400 "hết hàng", ROLLBACK
    end
    B->>DB: INSERT Invoice (Pending, FoodStatus = Pending) + các dòng InvoiceTicket
    B->>DB: INSERT StockMovement (Sale, số lượng âm, InvoiceId)
    B->>DB: COMMIT
    B-->>H: SeatBooked broadcast
    C->>B: InitiatePayment → URL VNPay đã ký (HMAC-SHA512, 15 phút)
    V->>B: IPN (server tới server, có chữ ký)
    B->>DB: claim nguyên tử Pending → Paid, InvoicePayment, điểm, lượt khuyến mãi
    B-->>V: RspCode 00
    C->>B: GetInvoice poll (2 giây) → Paid
```

### 3.2 Hai khách, một ghế (trang draw.io 6; khung A2 của trang 4)

```mermaid
sequenceDiagram
    autonumber
    actor A as Khách A
    actor B as Khách B
    participant M as BookingManager
    participant DB as SQL Server

    par hai yêu cầu đồng thời
        A->>M: CreateBooking(ghế S)
    and
        B->>M: CreateBooking(ghế S)
    end
    Note over M: BookingGate — semaphore theo (ShowTimeId, RoomId) xếp hàng hai yêu cầu
    M->>DB: A: kiểm tra ghế trống → INSERT InvoiceTicket (IsActive = 1)
    DB-->>M: ok (index duy nhất có lọc chấp nhận)
    M-->>A: 200, hóa đơn Pending
    M->>DB: B: kiểm tra ghế trống → đã bị lấy
    M-->>B: 400 "ghế vừa được người khác đặt"
    Note over DB: lá chắn khi gate bị bỏ qua (nhiều tiến trình):<br/>IX_InvoiceTicket_ActiveSeat UNIQUE (ShowTimeId, RoomId, SeatId) WHERE IsActive = 1
```

Tập ghế là tất-cả-hoặc-không-gì: khi hai tập ghế giao nhau cùng chạy đua, bên thua không giữ được ghế nào.

### 3.3 Bán tại quầy và giao đồ ăn (trang draw.io 8; khung D của trang 4)

```mermaid
sequenceDiagram
    autonumber
    actor S as Nhân viên rạp (CinemaStaff)
    participant B as BookingManager
    participant DB as SQL Server

    S->>B: QuoteCounter(ghế, đồ ăn, SĐT thành viên, điểm)
    Note over B: dry run — tính giá và kiểm tra tồn, không ghi gì
    B-->>S: các dòng, tổng tiền, giá trị điểm
    S->>B: SellAtCounter(tiền mặt / thẻ / ví QR / điểm)
    Note over B: cùng BookingGate như đặt online khi giỏ có ghế —<br/>đơn chỉ có đồ ăn thì không cần gate
    B->>DB: BEGIN TRANSACTION
    B->>B: TenderSettlement.Settle — thu thiếu thì từ chối (400)
    B->>DB: INSERT Invoice (Paid ngay, Channel = Counter, SoldByUserId)
    B->>DB: FoodStatus Pending → HandedOver + FoodHandedOverAt / ByUserId
    B->>DB: INSERT InvoicePayment cho từng hình thức (+ dòng Points nếu có dùng điểm)
    B->>DB: INSERT StockMovement (Sale) + ApplyPaidSideEffects (điểm, lượt khuyến mãi)
    opt ghi đè giá
        B->>DB: AuditLog(PriceOverride) — chỉ Approver, TheaterStaff bị 403
    end
    B->>DB: COMMIT
    B-->>S: biên nhận (mã hóa đơn, mỗi ghế một thẻ vé)
```

Khách vãng lai không có `UserId` nên không tích điểm; gắn thành viên bằng số điện thoại thì đơn tại quầy vẫn cộng điểm như đơn online.

### 3.4 Soát vé và chống dùng lại vé (trang draw.io 9; khung E của trang 4)

```mermaid
sequenceDiagram
    autonumber
    actor K as Nhân viên cổng (TheaterStaff)
    participant G as GateManager
    participant DB as SQL Server

    K->>G: Scan(mã QR, theaterId)
    G->>DB: GetGateTicketByQr(code)
    alt không tìm thấy / hóa đơn chưa Paid / vé đã vô hiệu
        G-->>K: NotFound · NotPaid
    else vé của rạp khác
        G-->>K: WrongTheater (kiểm tra trước IsUsed nên không lộ thông tin)
    else IsUsed đã bằng true
        G-->>K: AlreadyUsed (+ UsedAt, UsedBy)
    else ngoài khung giờ cho vào
        G-->>K: TooEarly · Expired · WrongShowTime
    else phim từ 13+ và nhân viên chưa xác nhận tuổi
        G-->>K: AgeCheckRequired (vé vẫn chưa dùng)
    else
        G->>DB: UPDATE InvoiceTicket SET IsUsed = 1, UsedAt, UsedByUserId<br/>WHERE IsUsed = 0 AND IsActive = 1
        alt cập nhật được 1 dòng
            G-->>K: Admitted
        else 0 dòng — một lần quét đồng thời đã thắng
            G->>DB: đọc lại để lấy UsedAt / UsedBy
            G-->>K: AlreadyUsed
        end
    end
    G->>DB: AuditLog(GateScan) — mọi lần quét, bất kể kết quả (best effort)
```

Chính lệnh `UPDATE … WHERE IsUsed = 0` có điều kiện là thứ khiến một vé chỉ vào được đúng một lần: hai lần quét đồng thời cùng một vé luôn ra một `Admitted` và một `AlreadyUsed`.

## 4. ERD của phạm vi (phần trong phạm vi của trang draw.io 12-18)

```mermaid
erDiagram
    Invoice ||--o{ InvoiceTicket : "vé (Cascade)"
    Invoice ||--o{ InvoiceFoodAndDrink : "dòng đồ ăn (Cascade)"
    Invoice ||--o{ InvoicePayment : "thanh toán (Cascade)"
    Invoice }o--|| Theater : "TheaterId (Restrict)"
    Invoice }o--o| User : "UserId, null = khách vãng lai (Restrict)"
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
    PatronCategory ||..o{ InvoiceTicket : "ảnh chụp, không FK"
    AuditLog }o..o| Invoice : "EntityId, cố ý không FK"

    Invoice {
        guid Id PK
        string Code UK
        guid UserId FK "null = khách vãng lai"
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
        bit IsActive "index duy nhất chỉ đếm dòng đang hiệu lực"
        bit IsUsed "cờ cho vào, cập nhật nguyên tử"
        string QrCode
        string SeatLabel "đóng băng lúc bán"
    }
    FoodAndDrink {
        guid Id PK
        guid TheaterId FK
        bit TrackInventory
        int QuantityOnHand "CHECK >= 0"
        bit IsCombo
        bit IsDrink "không có loại quà lưu niệm — xem mục 7"
    }
    StockMovement {
        guid Id PK
        guid FoodAndDrinkId FK
        int Type "Sale / SaleReversal / Adjust / ..."
        int Quantity "có dấu"
        guid InvoiceId "không FK"
    }
```

Trang draw.io 12-18 vẽ cả 42 bảng, mỗi nhóm một trang; tập con ở trên là mười ba bảng gánh phạm vi này, giữ lại `ComboItem`, `StockMovement` và `AuditLog` — phần bắp nước và phần audit của cùng một giao dịch.

## 5. Đặc tả bảng của phạm vi

Mười ba bảng gánh toàn bộ phạm vi này. Mọi cột, kiểu, khả năng NULL và khóa nằm trong [`database-schema.md`](database-schema.md) (và trang draw.io 19-27); bảng dưới đây là mục lục kèm bất biến quan trọng nhất ở đây.

| Bảng | Mục trong database-schema.md | Bất biến quan trọng với phạm vi này |
|---|---|---|
| `Invoice` | 5 | `Status` chỉ đi tới; hóa đơn đã đóng không bao giờ mở lại |
| `InvoiceTicket` | 5 | `IX_InvoiceTicket_ActiveSeat` UNIQUE (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` — lá chắn chống đặt trùng ở tầng DB |
| `InvoiceFoodAndDrink` | 5 | PK (InvoiceId, FoodAndDrinkId) — phải gộp dòng trùng trước khi insert |
| `InvoicePayment` | 5 | Mỗi hình thức thu tiền một dòng; `Points` (4) cũng là một hình thức |
| `Seat` | 2 | `SeatGroupId` khác null = một nửa của ghế đôi; hai nửa luôn bán cùng nhau |
| `ShowTime`, `ShowTimeRoom` | 2 | `StartTime`/`EndTime` là giờ treo tường GMT+7 của rạp, so với `BusinessCalendar.LocalNow()` |
| `PatronCategory` | 3 | Thiếu dòng cho một loại ghế chính là luật điều kiện; `RequiresIdCheck` chỉ bán tại quầy |
| `FoodAndDrink` | 6 | `CHECK (QuantityOnHand >= 0)` cộng với lệnh cập nhật có điều kiện là lá chắn tồn kho |
| `ComboItem` | 6 | `CHECK (Quantity > 0)`, `CHECK (ComboId <> ComponentId)`; combo tự nó không giữ tồn |
| `StockMovement` | 6 | Chỉ ghi thêm, `Quantity` có dấu; `FoodStockRestorer` phát lại chính sổ cái này |
| `AuditLog` | 8 | Một bảng dùng chung; `GateScan` (17) được ghi cho mọi lần quét |
| `Theater` | 2 | `MaxSeatsPerBooking` chỉ giới hạn đơn **online**; bán tại quầy không bị chặn |

## 6. Toàn vẹn, đồng thời và chống dùng lại — cơ chế và bằng chứng

| Tính chất | Cơ chế | Ở đâu | Được chứng minh bởi |
|---|---|---|---|
| Dữ liệu đặt chỗ nhất quán | Hóa đơn, vé, dòng đồ ăn, thanh toán và sổ cái kho được ghi trong một transaction; lỗi ở bất kỳ bước nào thì rollback toàn bộ | `BookingManager.CreateBookingAsync`, `SellAtCounterAsync` | `api-booking-lifecycle` (`@BR-BOOK-02`), `staff-counter-sale` (`@BR-POS-01`) |
| Một ghế không bao giờ bán hai lần | Semaphore `BookingGate` trong tiến trình theo (ShowTimeId, RoomId) + `IX_InvoiceTicket_ActiveSeat` làm lá chắn liên tiến trình | `BookingManager`, `create_db.sql` | `api-booking-lifecycle` "two customers racing for the same seat" (`@BR-SEAT-04`, `@BR-SEAT-05`), `BookingIntegrityIntegrationTests` |
| Tập ghế là tất-cả-hoặc-không-gì | Gate xếp hàng cả tập ghế trong một transaction | `BookingManager.CreateBookingAsync` | `api-booking-lifecycle` "overlapping seat sets" (`@BR-SEAT-05`) |
| Tồn kho không bao giờ âm | `UPDATE … WHERE QuantityOnHand + delta >= 0` + `CHECK (QuantityOnHand >= 0)`; trừ theo id tăng dần để tránh deadlock | `FoodAndDrinkStore.TryApplyStockDeltaAsync` | `api-booking-lifecycle` "food: a quantity above the tracked stock is refused", `user-booking-checkout` (`@BR-FOOD-01`) |
| Đơn bỏ dở trả lại kho và điểm | `PendingBookingReaper` sau 15 phút (30 nếu đã bắt đầu thanh toán) → `FoodStockRestorer` phát lại sổ cái, idempotent | `InvoiceLifecycle`, `FoodStockRestorer` | `api-booking-lifecycle`, `api-payment-flow` |
| Một lần thanh toán chỉ được ghi nhận một lần | Claim nguyên tử `Pending → Paid`; gửi lại và IPN đồng thời đều trả 02 | `InvoiceStore.TryTransitionStatusAsync` | `api-payment-flow` "concurrent IPN deliveries" (`@BR-PAY-04`) |
| Một vé chỉ vào được đúng một lần | `UPDATE InvoiceTicket SET IsUsed = 1 WHERE IsUsed = 0 AND IsActive = 1`, kiểm tra số dòng | `InvoiceStore.TryAdmitTicketAsync` | `api-gate` "admitted once; the second scan is AlreadyUsed" và pha hai lần quét đồng thời (`@BR-BOOK-10`) |
| Mọi lần quét đều truy vết được | `AuditLog(GateScan)` ghi cho mọi kết quả, best effort nên không bao giờ làm hỏng lần quét | `GateManager.LogScanAttemptAsync` | `api-gate` (`@BR-SCHEMA-03`) |

## 7. Khoảng trống so với phát biểu phạm vi

| # | Khoảng trống | Bằng chứng | Hướng quyết định |
|---|---|---|---|
| 1 | **Quà lưu niệm chưa được mô hình hóa.** Phạm vi yêu cầu bán quà lưu niệm cùng bắp và nước, nhưng `FoodAndDrink` chỉ phân biệt `IsDrink` và `IsCombo`; không có chỗ nào trong backend, frontend hay docs nhắc tới quà lưu niệm/merchandise. Hiện chỉ có thể bán quà lưu niệm bằng cách nhập nó như một mặt hàng "đồ ăn" không phải đồ uống | `FoodAndDrink.cs`; tìm `souvenir` / `merchandise` / `lưu niệm` trong toàn repo không ra kết quả | Hoặc chấp nhận "mặt hàng với `IsDrink = 0`" là cách biểu diễn quà lưu niệm và ghi rõ trong docs, hoặc thêm cột loại mặt hàng (`FoodAndDrink.Kind`: Food / Drink / Souvenir / Combo) thay cho `IsDrink`. Cần chủ dự án quyết |
| 2 | **Đơn online có đồ ăn không có bước giao hàng.** `FoodStatus` lên `Pending` khi đặt vé và chỉ được chuyển sang `HandedOver` trong luồng bán tại quầy; `Preparing` và `Ready` không bao giờ được ghi, không endpoint nào đặt `HandedOver`, và không frontend nào đọc `FoodStatus`. Vì vậy đơn đồ ăn của khách online nằm mãi ở `Pending` | `BookingManager.cs:361-366`, `InvoiceLifecycle.cs:47-49`; không có tham chiếu `FoodStatus` nào dưới `cinemafe/projects` | Thêm thao tác "giao đồ ăn" cho nhân viên trên màn hình quầy, đóng dấu `HandedOver` cho hóa đơn online; hoặc bỏ các giá trị enum không dùng. Cần chủ dự án quyết |
| 3 | **Không truy ngược được luật bắp nước từ tag sang ma trận.** Dòng vẫn có (`user.md` "Out-of-stock item or combo is hidden from the booking page", `admin.md` "Food and drink stock count") nhưng gọi tên luật bằng chữ, trong khi spec gắn tag `@BR-FOOD-01`. `api.md` dùng mã BR còn ma trận của các app thì không — 11 trong số 99 tag `@BR-*` ở `e2e/tests` không xuất hiện trong ma trận nào theo mã: `BR-AGE-01`, `BR-BROWSE-01/02`, `BR-CONSENT-01`, `BR-FOOD-01`, `BR-POINTS-01`, `BR-REVIEW-01/02/03`, `BR-SPLASH-01`, `BR-TICKET-01` | `e2e/tests/admin-food-stock.spec.ts`, `e2e/tests/user-booking-checkout.spec.ts`, `e2e/coverage/*.md` | Hai dòng về bắp nước đã được bổ sung `(BR-FOOD-01)`. Chín tag còn lại nằm ngoài phạm vi này, vẫn cần thêm mã vào `e2e/coverage/user.md` |
