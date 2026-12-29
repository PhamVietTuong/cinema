# Sơ đồ

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/diagrams.md)

> Mục đích: Năm góc nhìn về hệ thống dưới dạng sơ đồ Mermaid: ngữ cảnh hệ thống, mô hình dữ liệu (ERD), chuỗi đặt vé đến VNPay IPN, đặt vé đồng thời (hai khách hàng, một ghế), và triển khai.
> Nguồn: `docker-compose.yml`, `.github/workflows/ci.yml`, `cinemabe/sql/create_db.sql`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/{Program.cs,Controllers/PaymentController.cs,Hubs/BookingHub.cs,Services/PendingBookingReaper.cs}`, `cinemabe/Cinema/2-Business/Cinema.Business/{Managers/BookingManager.cs,Payments/VnPayGateway.cs}`, `cinemabe/Cinema/3-Data/Cinema.Data/Stores/InvoiceStore.cs`, `docs/en/03-technical/{architecture,integrations,database-schema}.md`
> Rà soát lần cuối: 2026-12-29

Bộ draw.io (36 trang) dùng cho Word hoặc slide nằm ở [`drawio/cinema.drawio`](../../en/03-technical/drawio/cinema.drawio); mở bằng app.diagrams.net, hoặc lấy sẵn bản PNG (2x) ở [`drawio/png/`](../../en/03-technical/drawio/png/), mỗi trang một file, đặt tên `NN-<tên trang>.png`. Các trang xếp lần lượt theo từng artefact, và trừ ba trang tổng hợp thì mọi trang đều được chỉnh vừa khổ A4 ngang để chữ vẫn đọc được khi in ra báo cáo. Trang 1-3 là use case: toàn hệ thống (8 nhóm, 34 use case, 8 tác nhân, kèm một nhóm cho những gì hệ thống chưa có), chính các use case đó sắp theo vai trò, và phần thuộc phạm vi bán vé & bắp nước hiện tại. Trang 4-11 là sequence: trang 4 đặt cả tám luồng trên một trục thời gian dưới dạng khung có nhãn, trang 5-11 mỗi luồng một trang — đặt vé online kèm bắp nước, hai khách tranh một ghế, thanh toán VNPay, bán tại quầy, soát vé ở cổng, admin đổi trạng thái hóa đơn (UC-06) và sự cố ghế (UC-08). Trang 12-18 là ERD: trang 12 là bản đồ sáu nhóm bảng và các khóa ngoại đi qua ranh giới nhóm, trang 13-18 mỗi nhóm một trang với đủ cột, bảng của nhóm khác được tham chiếu vẽ dạng hộp xám nét đứt — mỗi quan hệ vẽ đúng một lần, ở trang của bảng giữ khóa ngoại. Trang 19-27 là đặc tả bảng: trang 19 gộp cả 42 bảng, trang 20-27 mỗi nhóm một trang. Trang 12-27 được sinh từ `cinemabe/sql/create_db.sql` nên không thể lệch schema do sửa tay. Trang 28-36 là các hình bổ trợ: kiến trúc, swimlane đặt vé, máy trạng thái ghế và hóa đơn, tính giá vé, khuyến mãi và tích điểm, bán vé tại quầy và quét vé tại cổng dạng flowchart, lên lịch suất chiếu, đăng nhập và 2FA, và business model canvas. Canvas đánh dấu các ô mà docs không điền được (mô hình doanh thu, chi phí, quy mô thị trường) là phần chủ dự án cần bổ sung.

Sơ đồ phụ thuộc giữa các tầng (góc nhìn thứ năm) nằm ở [`architecture.md`](architecture.md) mục 2. Mỗi sơ đồ dưới đây liệt kê những gì nó đã được đối chiếu, để người đọc có thể tự kiểm chứng lại.

## Bản PNG xuất sẵn

Mỗi trang đều được commit kèm một file PNG ở tỉ lệ 2x trong [`drawio/png/`](../../en/03-technical/drawio/png/). Sau khi sửa file nguồn thì xuất lại toàn bộ bằng `node docs/en/03-technical/drawio/export-png.js` (script render từng trang qua static viewer của diagrams.net trong Chromium headless, nên PNG không thể có trang mà file nguồn không có).

| File | Trang |
| --- | --- |
| [`01-tong-hop-use-case-toan-he-thong.png`](../../en/03-technical/drawio/png/01-tong-hop-use-case-toan-he-thong.png) | 1. Tổng hợp — Use case (toàn hệ thống) |
| [`02-use-case-theo-vai-tro.png`](../../en/03-technical/drawio/png/02-use-case-theo-vai-tro.png) | 2. Use case theo vai trò |
| [`03-use-case-pham-vi-ban-ve-bap-nuoc.png`](../../en/03-technical/drawio/png/03-use-case-pham-vi-ban-ve-bap-nuoc.png) | 3. Use case — phạm vi bán vé & bắp nước |
| [`04-tong-hop-sequence-toan-bo-vong-doi-mot-giao-dich.png`](../../en/03-technical/drawio/png/04-tong-hop-sequence-toan-bo-vong-doi-mot-giao-dich.png) | 4. Tổng hợp — Sequence (toàn bộ vòng đời một giao dịch) |
| [`05-sequence-dat-ve-online-kem-bap-nuoc.png`](../../en/03-technical/drawio/png/05-sequence-dat-ve-online-kem-bap-nuoc.png) | 5. Sequence — đặt vé online kèm bắp nước |
| [`06-sequence-hai-khach-tranh-mot-ghe.png`](../../en/03-technical/drawio/png/06-sequence-hai-khach-tranh-mot-ghe.png) | 6. Sequence — hai khách tranh một ghế |
| [`07-sequence-thanh-toan-vnpay.png`](../../en/03-technical/drawio/png/07-sequence-thanh-toan-vnpay.png) | 7. Sequence thanh toán VNPay |
| [`08-sequence-ban-ve-tai-quay-kem-bap-nuoc.png`](../../en/03-technical/drawio/png/08-sequence-ban-ve-tai-quay-kem-bap-nuoc.png) | 8. Sequence — bán vé tại quầy kèm bắp nước |
| [`09-sequence-soat-ve-chong-dung-lai-ve.png`](../../en/03-technical/drawio/png/09-sequence-soat-ve-chong-dung-lai-ve.png) | 9. Sequence — soát vé & chống dùng lại vé |
| [`10-admin-doi-trang-thai-hoa-don-uc-06.png`](../../en/03-technical/drawio/png/10-admin-doi-trang-thai-hoa-don-uc-06.png) | 10. Admin đổi trạng thái hóa đơn (UC-06) |
| [`11-bao-xu-ly-su-co-uc-08.png`](../../en/03-technical/drawio/png/11-bao-xu-ly-su-co-uc-08.png) | 11. Báo & xử lý sự cố (UC-08) |
| [`12-erd-ban-do-nhom-bang.png`](../../en/03-technical/drawio/png/12-erd-ban-do-nhom-bang.png) | 12. ERD — bản đồ nhóm bảng |
| [`13-erd-a-danh-tinh-rap-phong-ghe-suat-chieu.png`](../../en/03-technical/drawio/png/13-erd-a-danh-tinh-rap-phong-ghe-suat-chieu.png) | 13. ERD A — Danh tính, rạp, phòng, ghế & suất chiếu |
| [`14-erd-b-phim-nguoi-lam-phim-danh-gia.png`](../../en/03-technical/drawio/png/14-erd-b-phim-nguoi-lam-phim-danh-gia.png) | 14. ERD B — Phim, người làm phim & đánh giá |
| [`15-erd-c-dinh-gia-ve.png`](../../en/03-technical/drawio/png/15-erd-c-dinh-gia-ve.png) | 15. ERD C — Định giá vé |
| [`16-erd-d-khuyen-mai-tich-diem.png`](../../en/03-technical/drawio/png/16-erd-d-khuyen-mai-tich-diem.png) | 16. ERD D — Khuyến mãi & tích điểm |
| [`17-erd-e-dat-ve-hoa-don-thanh-toan-kho-hang.png`](../../en/03-technical/drawio/png/17-erd-e-dat-ve-hoa-don-thanh-toan-kho-hang.png) | 17. ERD E — Đặt vé, hóa đơn, thanh toán & kho hàng |
| [`18-erd-f-van-hanh-kiem-toan-thong-bao.png`](../../en/03-technical/drawio/png/18-erd-f-van-hanh-kiem-toan-thong-bao.png) | 18. ERD F — Vận hành, kiểm toán & thông báo |
| [`19-tong-hop-dac-ta-bang-toan-bo-42-bang.png`](../../en/03-technical/drawio/png/19-tong-hop-dac-ta-bang-toan-bo-42-bang.png) | 19. Tổng hợp — Đặc tả bảng (toàn bộ 42 bảng) |
| [`20-dac-ta-bang-1-danh-tinh-nguoi-dung-identity-users.png`](../../en/03-technical/drawio/png/20-dac-ta-bang-1-danh-tinh-nguoi-dung-identity-users.png) | 20. Đặc tả bảng — 1. Danh tính / Người dùng (Identity / Users) |
| [`21-dac-ta-bang-2-danh-muc-phim-dien-vien-doan-phim-rap-phong-ghe-suat-chieu.png`](../../en/03-technical/drawio/png/21-dac-ta-bang-2-danh-muc-phim-dien-vien-doan-phim-rap-phong-ghe-suat-chieu.png) | 21. Đặc tả bảng — 2. Danh mục — Phim, Diễn viên/Đoàn phim, Rạp, Phòng, Ghế, Suất chiếu |
| [`22-dac-ta-bang-3-dinh-gia-pricing.png`](../../en/03-technical/drawio/png/22-dac-ta-bang-3-dinh-gia-pricing.png) | 22. Đặc tả bảng — 3. Định giá (Pricing) |
| [`23-dac-ta-bang-4-khuyen-mai-tich-diem-promotions-loyalty.png`](../../en/03-technical/drawio/png/23-dac-ta-bang-4-khuyen-mai-tich-diem-promotions-loyalty.png) | 23. Đặc tả bảng — 4. Khuyến mãi / Tích điểm (Promotions / Loyalty) |
| [`24-dac-ta-bang-5-dat-ve-hoa-don-thanh-toan-booking-invoicing-payments.png`](../../en/03-technical/drawio/png/24-dac-ta-bang-5-dat-ve-hoa-don-thanh-toan-booking-invoicing-payments.png) | 24. Đặc tả bảng — 5. Đặt vé / Hóa đơn / Thanh toán (Booking / Invoicing / Payments) |
| [`25-dac-ta-bang-6-danh-muc-kho-catalog-inventory.png`](../../en/03-technical/drawio/png/25-dac-ta-bang-6-danh-muc-kho-catalog-inventory.png) | 25. Đặc tả bảng — 6. Danh mục / Kho (Catalog / Inventory) |
| [`26-dac-ta-bang-7-nhan-vien-van-hanh-staff-operations.png`](../../en/03-technical/drawio/png/26-dac-ta-bang-7-nhan-vien-van-hanh-staff-operations.png) | 26. Đặc tả bảng — 7. Nhân viên / Vận hành (Staff / Operations) |
| [`27-dac-ta-bang-8-kiem-toan-thong-bao-khac-audit-notifications-misc.png`](../../en/03-technical/drawio/png/27-dac-ta-bang-8-kiem-toan-thong-bao-khac-audit-notifications-misc.png) | 27. Đặc tả bảng — 8. Kiểm toán / Thông báo / Khác (Audit / Notifications / Misc) |
| [`28-kien-truc-he-thong.png`](../../en/03-technical/drawio/png/28-kien-truc-he-thong.png) | 28. Kiến trúc hệ thống |
| [`29-quy-trinh-dat-ve.png`](../../en/03-technical/drawio/png/29-quy-trinh-dat-ve.png) | 29. Quy trình đặt vé |
| [`30-state-machine-ghe-hoa-don.png`](../../en/03-technical/drawio/png/30-state-machine-ghe-hoa-don.png) | 30. State machine ghế & hóa đơn |
| [`31-tinh-gia-ve.png`](../../en/03-technical/drawio/png/31-tinh-gia-ve.png) | 31. Tính giá vé |
| [`32-khuyen-mai-diem-thuong.png`](../../en/03-technical/drawio/png/32-khuyen-mai-diem-thuong.png) | 32. Khuyến mãi & điểm thưởng |
| [`33-ban-ve-quay-soat-ve.png`](../../en/03-technical/drawio/png/33-ban-ve-quay-soat-ve.png) | 33. Bán vé quầy & soát vé |
| [`34-len-lich-chieu.png`](../../en/03-technical/drawio/png/34-len-lich-chieu.png) | 34. Lên lịch chiếu |
| [`35-dang-nhap-2fa.png`](../../en/03-technical/drawio/png/35-dang-nhap-2fa.png) | 35. Đăng nhập & 2FA |
| [`36-business-model-canvas.png`](../../en/03-technical/drawio/png/36-business-model-canvas.png) | 36. Business Model Canvas |

## 1. Ngữ cảnh hệ thống

Ai dùng hệ thống, và nó giao tiếp với những dịch vụ bên ngoài nào. Các cổng là mặc định khi phát triển, lấy từ `AGENTS.md`.

```mermaid
flowchart LR
    Customer(["Khách hàng"])
    Staff(["Nhân viên rạp"])
    Admin(["Admin"])

    subgraph Browsers["Ứng dụng Angular 21 (trình duyệt)"]
        UserApp["CinemaUser :4202"]
        StaffApp["CinemaStaff :4203"]
        AdminApp["CinemaAdmin :4201"]
    end

    subgraph Backend["Cinema Web API :5102 (.NET 9)"]
        Api["CinemaController, IdentityController, PaymentController"]
        Hubs["SignalR hubs: /hubs/booking, /hubs/staff"]
        Jobs["Job nền: PendingBookingReaper, NotificationDispatchService, ShowtimeReminderService"]
    end

    DB[("SQL Server")]
    VNPay["VNPay (cổng thanh toán)"]
    OAuth["Đăng nhập Google và Facebook"]
    OMDb["OMDb (điểm đánh giá phim)"]
    Smtp["SMTP (email)"]
    Twilio["Twilio (SMS)"]

    Customer --> UserApp
    Staff --> StaffApp
    Admin --> AdminApp
    UserApp -->|HTTPS JSON, JWT| Api
    StaffApp -->|HTTPS JSON, JWT| Api
    AdminApp -->|HTTPS JSON, JWT| Api
    UserApp <-->|WebSocket, token trong query string| Hubs
    StaffApp <-->|WebSocket| Hubs
    Api --> DB
    Jobs --> DB
    Api -->|xác minh ID token| OAuth
    Api -->|tra điểm đánh giá, timeout 3 giây| OMDb
    Api -->|xác nhận, đặt lại mật khẩu, 2FA, nhắc lịch| Smtp
    Api -->|mã 2FA, xác nhận| Twilio
    Api -->|URL thanh toán có chữ ký| VNPay
    VNPay -->|IPN có chữ ký, server đến server| Api
    UserApp -->|trình duyệt redirect để thanh toán| VNPay
```

Đã đối chiếu với: ba ứng dụng và các cổng trong `AGENTS.md`; các controller và hub trong `architecture.md` mục 4 và 5; các tích hợp cổng thanh toán, OAuth, OMDb, SMTP và SMS trong `integrations.md`; timeout OMDb 3 giây tại `DependencyInjection.cs:27`; hai hosted service trong `Program.cs` và `architecture.md` mục 8. SMTP và Twilio chỉ được dùng khi đã cấu hình; nếu không, một bản hiện thực chỉ ghi log sẽ được đăng ký (`integrations.md` mục 6).

## 2. Mô hình dữ liệu (ERD)

Các entity cốt lõi và khóa ngoại được khai báo trong `cinemabe/sql/create_db.sql` (`create_db.sql` có 43 câu lệnh `CREATE TABLE`; 42 bảng ở đây không gồm `__EFMigrationsHistory`). Không vẽ: `ComboItem` (hai khóa ngoại tới `FoodAndDrink`: combo và thành phần của nó) và `StockMovement` (một khóa ngoại tới `FoodAndDrink`); `News`, `Template` và `SplashBanner` không có khóa ngoại (`Holiday` chỉ là bảng cha, của `HolidayTimeSlotPrice`); `LoyaltySetting` (`TheaterId`), `ReminderLog` (`UserId`, `ShowTimeId`), `Incident` (các id rạp, phòng, ghế, suất chiếu và người dùng) và `AuditLog` (theo thiết kế) chỉ giữ các cột id thuần, không có khóa ngoại. Khóa chính là `Guid`; `InvoiceTicket` có khóa phức hợp.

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

Đã đối chiếu với: mỗi đường quan hệ là một `FOREIGN KEY` trong `create_db.sql`, hoặc nằm trực tiếp trong `CREATE TABLE`, hoặc được thêm bằng `ALTER TABLE` (trích bằng script ngày 2026-11-12); `FK_Invoice_User_UserId` nằm trực tiếp tại `create_db.sql:515`, còn các khóa của `Theater` và `PromotionProgram` được thêm bằng `ALTER TABLE` tại `create_db.sql:848-855`. `Invoice.UserId` được đổi thành nullable tại `create_db.sql:839`. Một đảm bảo đáng biết: unique filtered index `IX_InvoiceTicket_ActiveSeat` trên `(ShowTimeId, RoomId, SeatId) WHERE IsActive = 1` (`create_db.sql:723`) là thứ ngăn đặt trùng ghế xuyên suốt nhiều instance server. Chi tiết mức trường nằm ở [`database-schema.md`](database-schema.md).

## 3. Đặt vé, VNPay IPN và xác nhận

Đường đi của tiền. IPN (lời gọi server-to-server có chữ ký) là thứ duy nhất đặt hóa đơn thành Paid; redirect của trình duyệt chỉ hiển thị kết quả.

```mermaid
sequenceDiagram
    autonumber
    actor C as Khách hàng (CinemaUser)
    participant H as BookingHub (SignalR)
    participant A as API (PaymentController)
    participant B as BookingManager
    participant D as SQL Server
    participant V as VNPay
    participant N as Email và SMS

    C->>H: JoinRoom, LockSeat (tư vấn, 5 phút, trong bộ nhớ, chỉ người đã đăng nhập)
    H-->>C: SeatLocked broadcast tới phòng

    C->>A: CreateBooking (ghế, mã, điểm)
    A->>B: CreateBookingAsync
    B->>D: begin transaction, insert Invoice (Pending) và các dòng InvoiceTicket
    alt một ghế đã bị người khác lấy
        D-->>B: vi phạm unique index IX_InvoiceTicket_ActiveSeat
        B-->>A: rollback, "just booked by someone else"
        A-->>C: hiện lỗi cho khách
    else ghế còn trống
        B->>D: commit
        B-->>H: SeatBooked broadcast
        A-->>C: Hóa đơn Pending
    end

    C->>A: InitiatePayment (invoice id)
    A->>B: InitiatePaymentAsync (kiểm tra chủ sở hữu và Pending)
    B->>D: lưu PaymentMethod và PaymentReference (TxnRef)
    B-->>A: URL thanh toán có chữ ký (TxnRef cho mỗi lần thử, hết hạn sau 15 phút)
    A-->>C: URL redirect
    C->>V: thanh toán trên trang VNPay

    V->>A: IPN api/Payment/PaymentCallback?provider=VNPay (ẩn danh)
    A->>B: HandlePaymentCallbackAsync
    B->>B: xác minh HMAC-SHA512, đơn hàng, số tiền x100 bằng FinalAmount
    alt chữ ký sai, đơn hàng không tồn tại hoặc sai số tiền
        A-->>V: 200 {"RspCode":"97" hoặc "01" hoặc "04"}
    else IPN có chữ ký báo thanh toán không thành công
        A-->>V: 200 {"RspCode":"00"} (đã ghi nhận, hóa đơn vẫn Pending, không ghi gì)
    else hợp lệ
        B->>D: begin transaction, UPDATE Invoice SET Status = Paid WHERE Status = Pending
        alt thua cuộc đua claim (IPN trùng, hoặc reaper hủy trước)
            B->>D: rollback
            A-->>V: 200 {"RspCode":"02"}
        else thắng claim
            B->>D: dòng thanh toán, điểm thưởng, số lần dùng khuyến mãi, commit
            B-->>N: email và SMS xác nhận (cố gắng hết sức)
            A-->>V: 200 {"RspCode":"00","Message":"Confirm Success"}
        end
    end

    V-->>C: trình duyệt redirect về trang quay lại
    loop mỗi 2 giây, tối đa 15 lần (khoảng 30 giây)
        C->>A: GetInvoice
        A-->>C: Paid, Pending ("payment pending") hoặc Cancelled
    end

    Note over B,D: Thanh toán không thành công không bao giờ đặt Failed, chỉ ghi đè trạng thái của admin mới làm được. PendingBookingReaper chạy mỗi phút và hủy các hóa đơn Pending cũ hơn 15 phút (30 phút nếu đã bắt đầu thanh toán), giải phóng ghế và hoàn điểm
```

Đã đối chiếu với: `PaymentController.cs:89` (CreateBooking), `:253` (GetInvoice), `:181` (phản hồi IPN do `VnPayGateway.BuildIpnResponse` dựng); `BookingManager.cs:1189` (claim nguyên tử Pending sang Paid) và claim của reaper trong `BookingManager`; các mã 00/01/02/04/97/99 trong `business-rules.md` mục 3; `BookingHub.cs` (`LockSeat` tại :29, `SeatLocked` được gửi tại :49, `SeatUnlocked` tại :58/:68; `SeatBooked` được gửi từ `BookingManager` qua `ISeatNotificationService`); `payment-return.component.ts:20-21` (2 giây, 15 lần thử); `VnPayGateway.cs:74` (hết hạn 15 phút); `PendingBookingReaper.cs:14-15`. Nhánh thanh toán không thành công là `BookingManager.cs:1164` (`PaymentFailedAcknowledged`); `InvoiceStatus.Failed` chỉ đạt được qua `InvoiceAdminManager.UpdateStatusAsync` (`InvoiceAdminManager.cs:49`). Các kết quả cổng chưa giải quyết được (ví dụ một khoản thanh toán được xác nhận sau khi hóa đơn đã bị hủy) trả `RspCode` 02 và không tạo vé (`business-rules.md` mục 2).

## 3a. Hai khách hàng, một ghế (đặt vé đồng thời)

Ba lớp ngăn việc bán trùng. Chỉ lớp thứ ba còn đúng khi API chạy nhiều hơn một instance.

```mermaid
sequenceDiagram
    autonumber
    actor A as Khách hàng A
    actor B as Khách hàng B
    participant H as BookingHub (khóa tư vấn, trong bộ nhớ)
    participant G as BookingGate (SemaphoreSlim cho mỗi suất chiếu + phòng)
    participant M as BookingManager
    participant D as SQL Server

    Note over A,D: Lớp 1 - khóa tư vấn (5 phút, tối đa 20 ghế mỗi người dùng, chỉ cho UX)
    A->>H: LockSeat A1
    H-->>B: SeatLocked A1 (sơ đồ ghế của B hiện ghế đang được giữ)

    Note over A,D: Lớp 2 - gate tuần tự hóa "đọc ghế đã đặt, kiểm tra, chèn" trong một tiến trình
    par cả hai bấm Thanh toán cùng lúc
        A->>G: CreateBooking {A1, A2}
    and
        B->>G: CreateBooking {A2, A3}
    end
    G->>M: A vào (B chờ ở semaphore)
    M->>D: begin transaction, đọc ghế đã đặt (không có), chèn vé A1 + A2, commit
    G->>M: A ra, B vào
    M->>D: đọc ghế đã đặt (A2 đã được đặt)
    M-->>B: InvalidOperationException "Seat ... is already booked." (không ghi gì, A3 vẫn trống)

    Note over A,D: Lớp 3 - unique filtered index của DB, đảm bảo thật sự xuyên suốt các instance
    opt B được phục vụ bởi instance API khác (gate không giúp được)
        M->>D: chèn vé A2 cho B
        D-->>M: vi phạm IX_InvoiceTicket_ActiveSeat
        M->>D: rollback (tất cả hoặc không gì)
        M-->>B: "One or more selected seats were just booked by someone else."
    end
```

| Lớp | Ở đâu | Còn đúng khi có nhiều instance? | Bảo vệ điều gì |
|---|---|---|---|
| Khóa tư vấn | `_lockedSeats` trong `SeatLockRegistry`, broadcast bởi `BookingHub` | Không | Báo cho những người xem khác biết một ghế đang được chọn; là gợi ý UX, không phải đảm bảo |
| Booking gate | `_bookingGates`, `BookingManager.BookingGate` (được dùng bởi cả `CreateBookingAsync` và `SellAtCounterAsync`, vốn có cùng khối catch `SeatUnavailableException`) | Không | Ngăn hai request trong cùng một tiến trình cùng vượt qua bước kiểm tra "ghế còn trống" |
| Unique filtered index | `IX_InvoiceTicket_ActiveSeat` trên `(ShowTimeId, RoomId, SeatId) WHERE IsActive = 1` | Có | Một ghế chỉ có thể hoạt động trên một vé, bất kể instance nào ghi |

Tất cả hoặc không gì: bước kiểm tra và các lần chèn vé dùng chung một transaction, nên một booking thua ở bất kỳ ghế nào đều bị rollback toàn bộ và không giữ lại ghế nào khác.

Giới hạn đã biết: khi có nhiều instance API, bên thua cuộc đua chỉ biết khi lần chèn bị từ chối, không phải lúc chọn ghế, vì khóa tư vấn không được chia sẻ. Chuyển việc giữ ghế vào một bảng DB có thời hạn sẽ lấp khoảng trống này; việc đó chưa được xây dựng.

Đã đối chiếu với: `BookingManager.cs:35-80` (gate), `:191-267` (`CreateBookingAsync`, gồm cả khối catch `SeatUnavailableException`), `:613` (kiểm tra đã đặt), `create_db.sql:723` (index). Test: `BookingServiceTests.CreateBookingAsync_TwoConcurrentBookingsForSameSeat_OnlyOneSucceeds` và `CreateBookingAsync_ConcurrentBookingsWithOverlappingSeatSets_AreAllOrNothing`. Các test này dùng store giả lập (mock), nên chỉ bao phủ lớp 2. Lớp 3 được chứng minh trên SQL Server thật bởi `BookingIntegrityIntegrationTests` (`The_unique_index_refuses_a_second_active_ticket_for_a_seat_but_allows_an_inactive_one` ghi một vé active thứ hai cho ghế đã bán thẳng vào bảng và mong đợi vi phạm unique index; `Twenty_concurrent_bookings_of_one_seat_...` và `Concurrent_bookings_of_overlapping_seat_sets_are_all_or_nothing` đặt vé qua pipeline HTTP thật và kiểm tra rằng các bên thua không để lại hóa đơn hay vé nào).

## 4. Triển khai

Những gì chạy ở đâu hôm nay. Không có pipeline release hay deploy: CI chỉ build và test (`docs/en/05-process/deployment.md`). Tệp compose là một stack demo cục bộ.

```mermaid
flowchart TB
    subgraph Dev["Máy của lập trình viên"]
        Browser["Trình duyệt"]
        Ng["ng serve: CinemaAdmin 4201, CinemaUser 4202, CinemaStaff 4203"]
        Ngrok["ngrok http 5102 (chỉ dev, cho VNPay IPN)"]
    end

    subgraph Compose["docker compose"]
        Init["db-init: database mới thì chạy create_db, upgrade_db, insert_db và ghi marker dbo.__DbInit; nếu không thì chỉ chạy upgrade_db (idempotent); rồi thoát"]
        Db[("db: SQL Server 2022, cổng 1433, volume cinema-mssql")]
        Api["api: build từ cinemabe/Dockerfile, cổng host 5102 tới container 8080, volume cinema-logs, Payments__EnableSandbox=true (chỉ demo)"]
    end

    subgraph GH["GitHub Actions (ci.yml, khi push và pull request vào master)"]
        J1["backend: build, analyzer ratchet, kiểm tra lỗ hổng NuGet, test (integration test trên một service container SQL Server), ngưỡng coverage 73%"]
        J2["secrets: quét gitleaks"]
        J3["docker: chỉ build image, không push"]
        J4["frontend: lint ratchet, unit test, production build"]
        J5["db-upgrade: schema cũ, chạy upgrade_db.sql hai lần, kiểm tra kết quả"]
    end

    VNPaySandbox["VNPay sandbox"]

    Browser --> Ng
    Ng -->|HTTP và WebSocket| Api
    Init -->|schema và seed| Db
    Db -.->|healthy trước khi init| Init
    Api --> Db
    VNPaySandbox -->|IPN tới URL ngrok công khai| Ngrok
    Ngrok --> Api
    Browser -->|redirect để thanh toán| VNPaySandbox
    VNPaySandbox -->|redirect về trang quay lại| Browser
```

Đã đối chiếu với: `docker-compose.yml` (các service `db`, `db-init`, `api`, cổng `1433` và `5102:8080`, volume `cinema-mssql`, `cinema-logs`, `db-init` khởi động sau khi `db` healthy và `api` sau khi `db-init` hoàn tất); tên job và trigger trong `ci.yml` (dòng 1-9 và các job `backend`, `secrets`, `docker`, `frontend`, `db-upgrade`); `AGENTS.md` cho ba cổng dev và yêu cầu ngrok. Lần chạy e2e cục bộ (`e2e/README.md` export `Payments__EnableSandbox=true`) và tệp compose đặt `Payments__EnableSandbox` (xem ADR-0007). Service `api` trong compose chạy với `ASPNETCORE_ENVIRONMENT=Production` và `Payments__EnableSandbox=true`, chỉ dành cho demo cục bộ. Student input needed: hệ thống dự kiến được host ở đâu cho buổi demo cuối, nếu có nơi nào ngoài một laptop; repository không ghi mục tiêu hosting nào.
