# Cơ sở dữ liệu (Database Schema)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/database-schema.md)

> Mục đích: Mọi entity/bảng của EF Core — trường, kiểu, ràng buộc, quan hệ, index, và ý nghĩa nghiệp vụ của các trường không hiển nhiên.
> Nguồn: `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/*.cs`, `.../Enums/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Configurations/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Contexts/CinemaContext.cs`, `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/AuditLog.cs`
> Rà soát lần cuối: 2026-11-29

## Điểm đặc thù của EF Core — `datetime`, không phải `datetime2`

`CinemaContext.OnModelCreating` (sau `ApplyConfigurationsFromAssembly`) duyệt mọi property của mọi entity và ép mọi cột `DateTime`/`DateTime?` sang SQL `datetime` thay vì `datetime2` mặc định của EF Core:

```csharp
foreach (var entity in mb.Model.GetEntityTypes())
    foreach (var prop in entity.GetProperties())
        if (prop.ClrType == typeof(DateTime) || prop.ClrType == typeof(DateTime?))
            prop.SetColumnType("datetime");
```

Điều này tự động áp dụng cho entity mới — đừng ghi đè trừ khi có chủ đích. Mọi cột `DateTime` liệt kê dưới đây đều là `datetime`, không phải `datetime2`.

Mọi entity kế thừa `BaseEntity`: `Id` (`Guid`, do client sinh, không phải DB identity), `CreationTime` (`DateTime`), `LastUpdatedTime` (`DateTime?`). `Invoice` và `User` khai báo lại `Id` bằng `new Guid Id` — cùng kiểu/ngữ nghĩa, chỉ che property của lớp cơ sở.

**Tùy chọn database — `READ_COMMITTED_SNAPSHOT ON`.** Cả `create_db.sql` và `upgrade_db.sql` đều chứa lệnh có điều kiện bảo vệ `ALTER DATABASE ... SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE` (nó ngắt các session khác một lần, nên hãy chạy ngoài giờ cao điểm). Nếu thiếu, thao tác đọc ghế đã đặt (`SELECT DISTINCT SeatId FROM InvoiceTicket JOIN Invoice ... Status IN (0,1)`) lấy shared lock và gây deadlock (lỗi SQL 1205) với `DeleteInvoice` (cascade vào `InvoiceTicket`) và việc chèn hóa đơn khi đặt vé đồng thời (phát hiện bởi `performance/k6`: 224 deadlock trong một lần chạy, 0 sau khi sửa). Giờ các lệnh đọc dùng row version và không bao giờ bị writer chặn. Việc đặt trùng ghế vẫn được ngăn bởi cổng đặt vé trong process theo từng suất chiếu/phòng cộng với unique filtered index của `InvoiceTicket`, cả hai đều không dựa vào khóa của reader; một request thua tại index sẽ nhận phản hồi 400 "seats were just booked by someone else".

Thay đổi schema được viết tay vào `cinemabe/sql/create_db.sql` / `upgrade_db.sql` (xem `CLAUDE.md` ở gốc), không sinh bằng `dotnet ef migrations add` (migration duy nhất `3-Data/Cinema.Data/Migrations/20260726064153_InitialBaseline` và snapshot của nó chỉ tồn tại làm baseline cho bảng lịch sử mà `create_db.sql` ghi vào `__EFMigrationsHistory`; không thêm cái nào nữa) — các `Configurations/` kiểu Fluent bên dưới vẫn mô tả model mà EF kỳ vọng, được đồng bộ bằng tay. Sai lệch đã biết (đợt audit 2026-11-29): `IX_ShowTime_StartTime`, `IX_Invoice_CreationTime` (`create_db.sql:718`), `IX_AuditLog_CreationTime` (`create_db.sql:776`) và `IX_Invoice_ExchangedFromInvoiceId` (`upgrade_db.sql:315`) tồn tại trong script SQL nhưng không được khai báo trong cấu hình EF; danh sách DROP ở phần đầu `create_db.sql` bỏ sót `PromotionCampaign` và `Template`, nên chạy lại nó trên DB đã có sẽ lỗi tại `CREATE TABLE [PromotionCampaign]` không có guard (bảng `Template` được tạo sau guard `IF OBJECT_ID(...) IS NULL`, nên đơn giản là được giữ nguyên cùng dữ liệu). Các index phụ trợ FK thuần trên `StockMovement`, `InvoicePayment`, `ComboItem`, `MovieCredit` và `RoomTypePatronCategoryPrice` được định nghĩa trong `create_db.sql` và không liệt kê theo từng bảng.

`upgrade_db.sql` còn chứa hai khối xóa dữ liệu (purge) có guard và mang tính phá hủy, khối child-ticket chạy một lần (marker `purge_child_ticket_done`) và khối gift-card idempotent (được bảo vệ bởi `COL_LENGTH`/`OBJECT_ID`); chúng xóa hóa đơn cùng vé, thanh toán, dòng đồ ăn và các dòng `StockMovement` của chúng). Phạm vi, guard và những gì chúng không hoàn tác được ghi trong [`../05-process/history.md`](../05-process/history.md). Chỉ áp dụng `upgrade_db.sql` cho database dev cục bộ; mọi môi trường khác cần chủ dự án xác nhận lại ngay lúc đó và có bản backup đã kiểm chứng trước.

## 1. Danh tính / Người dùng (Identity / Users)

### User
| Trường | Kiểu | Ràng buộc / ghi chú |
|---|---|---|
| Id | Guid | PK |
| Phone | string | bắt buộc, tối đa 20, **unique** |
| Email | string | bắt buộc, tối đa 200, **unique** |
| Name | string | bắt buộc, tối đa 200 |
| Avatar | string? | |
| PasswordHash, PasswordSalt | byte[] | bắt buộc |
| Status | UserStatus | Active=0/Inactive=1/Banned=2 |
| UserTypeId | Guid | FK → UserType, `Restrict` |
| TheaterId | Guid? | FK → Theater (shadow, không có navigation ngược), `SetNull`; chỉ đặt cho `TheaterStaff` |
| MemberShipId | Guid? | FK → MemberShip, `SetNull` |
| Points | int | số dư điểm tích lũy, mặc định 0 |
| NotifyBookingEmails / NotifyReminderEmails | bool | mặc định true (opt-out) |
| NotifyPromotionEmails | bool | mặc định **false** (opt-in); default constraint của cột `DF_User_NotifyPromotionEmails` = 0; người dùng tạo trước 2026-11-14 giữ giá trị đã lưu |
| PasswordResetTokenHash | string? | SHA-256 của token gửi qua email |
| PasswordResetExpiresAt | DateTime? | |
| FailedLoginCount | int | mặc định 0 |
| LockoutEndUtc | DateTime? | tài khoản bị khóa đến thời điểm này |
| EmailConfirmed | bool | mặc định false (chỉ là initializer trong C#); true với tài khoản do Admin tạo, tài khoản Google và Facebook |
| EmailVerificationTokenHash / EmailVerificationExpiresAt | string? / DateTime? | |
| TwoFactorEnabled | bool | mặc định false |
| TwoFactorCodeHash / TwoFactorCodeExpiresAt | string? / DateTime? | OTP gửi qua email |

Quan hệ: `UserType` (Restrict), `MemberShip` (SetNull), `Theater` (SetNull). Navigation collection: `Invoices`, `Comments`, `Evaluations`.

### UserType
| Trường | Kiểu |
|---|---|
| Name | string |

Nav: `Users` (1:nhiều).

### MemberShip (hạng tích điểm)
| Trường | Kiểu | Ghi chú |
|---|---|---|
| Name | string | |
| MinPoints, MaxPoints | int | khoảng điểm của hạng; các hạng không kèm phần trăm giảm giá |

Nav: `Users`. Cũng được `PromotionProgram.MinMemberShipId` tham chiếu như một ngưỡng hạng tối thiểu.

## 2. Danh mục — Phim, Diễn viên/Đoàn phim, Rạp, Phòng, Ghế, Suất chiếu

### Movie
| Trường | Kiểu | Ghi chú |
|---|---|---|
| Title | string | tối đa 300 |
| Slug | string | tối đa 320, **unique** (`IX_Movie_Slug`; còn có `IX_Movie_IsActive_ReleaseDate` (IsActive, ReleaseDate — bộ lọc đang chiếu/sắp chiếu)) |
| Description | string | tối đa 2000 |
| Duration | int | phút |
| ReleaseDate | DateOnly | |
| EndDate | DateOnly? | |
| PosterUrl, TrailerUrl | string? | |
| Director | string? | tối đa 200 |
| Cast | string? | tối đa 1000, văn bản tự do kiểu cũ; dàn diễn viên cũng được mô hình hóa quan hệ qua `MovieCredit` |
| Language | string? | tối đa 100 |
| Subtitle | string? | |
| ImdbId | string? | tối đa 20, dùng để khớp đánh giá OMDb; nếu không có thì dùng tiêu đề+năm. Admin có thể tự điền qua nút "Find IMDb ID" của hộp thoại phim (tìm theo tiêu đề trên OMDb) |
| IsActive | bool | |
| AgeRestrictionId | Guid | FK → AgeRestriction, `Restrict` |

Quan hệ: `MovieTypeDetails` (bảng nối thể loại), `ShowTimes` (Cascade), `Comments` (Cascade), `Evaluations` (Cascade), `MovieCredits` (Cascade).

### AgeRestriction
`Code`, `Description`, `MinAge` (int). Nav `Movies` — `Restrict` (không thể xóa một giới hạn tuổi đang được dùng).

### Person (diễn viên/đoàn phim)
`Name` (tối đa 200, **unique**, `IX_Person_Name`), `PhotoUrl` (tối đa 500).

### MovieCredit
| Trường | Ghi chú |
|---|---|
| MovieId | FK → Movie, Cascade |
| PersonId | FK → Person, Restrict |
| CreditType | enum (Director=1, Actor=2) |
| CharacterName | tối đa 200, chỉ dành cho diễn viên |
| DisplayOrder | int |

**Unique** (MovieId, PersonId, CreditType) — mỗi vai trò mỗi phim chỉ một credit.

### MovieType / MovieTypeDetail
`MovieType.Name` = nhãn thể loại. `MovieTypeDetail` là bảng nối thuần (PK kép MovieId+MovieTypeId), cascade mặc định của EF qua các FK bắt buộc.

### Comment
| Trường | Ghi chú |
|---|---|
| MovieId | Cascade |
| UserId | Restrict |
| Content | tối đa 2000 |
| ParentId | FK tự tham chiếu, Restrict — phân luồng qua nav `Replies` |
| IsApproved | bool, mặc định true |

### Evaluation (đánh giá/review)
MovieId (Cascade), UserId (Restrict), Score (int), Review (tối đa 1000). **Unique** (MovieId, UserId).

### Theater
Name (200), Address (500), City (100), Phone, Email, ImageUrl, IsActive, Latitude/Longitude (double?), MaxSeatsPerBooking (int, NOT NULL, mặc định 10, hợp lệ 1-50 — số ghế tối đa một lần đặt **online** được giữ tại rạp này; bán tại quầy không bị giới hạn; được thêm bởi khối idempotent `COL_LENGTH` trong `upgrade_db.sql`). Hai cột giới hạn khuyến mãi từng tồn tại ngắn ngủi (`MaxPromotionDiscountPercent`, `MaxHolidayPromotionDiscountPercent`) đã bị xóa (2026-11-16) bởi `upgrade_db.sql`. Nav `Rooms` (Cascade).

### Room
Name (100), TheaterId (Cascade), RoomTypeId (Restrict), TotalRows/TotalColumns (int), Status (RoomStatus: Active=0/Maintenance=1/Inactive=2). Nav `Seats` (Cascade), `ShowTimeRooms`.

### RoomType (hạng thương mại theo từng rạp: Standard/IMAX/4DX/v.v.)
TheaterId (Cascade), Name (100), Description, SupportsThreeD (bool), ThreeDSurcharge (double), TurnoverBufferMinutes (int, mặc định 0). Nav `Rooms`, `PatronCategoryPrices`.

### Seat
RoomId (Cascade), RowName (tối đa 5), ColIndex (int), IsActive, Kind (`SeatKind`, int, mặc định 0 — chỉ lưu `Standard` (0) hoặc `Aisle` (2); lối đi là ô trống không đặt được, `SeatGroupId` null và `IsActive` true; `Seat.cs:14`, `create_db.sql` `[Seat].[Kind]`), SeatGroupId (Guid?, **nguồn sự thật duy nhất cho Standard so với Double** — khác null nghĩa là liên kết hai ghế của một cặp ghế đôi/couple, nên `Double` không bao giờ được lưu trong `Kind`; đọc loại ghế hiệu lực qua `SeatKinds.EffectiveKind` (`cinemabe/Cinema/2-Business/Cinema.Business/Helpers/SeatKinds.cs:17`); Seat không có SeatTypeId). **Unique** (RoomId, RowName, ColIndex). Có index trên SeatGroupId.

### SeatType (theo từng rạp: đúng hai loại Single + Double)
TheaterId (Cascade), Kind (enum SeatKind — khớp theo Kind, không bao giờ theo Name), Name (chỉ để hiển thị), Description (string?, `nvarchar(max)` NULL), Color (hex, mặc định `#808080`). **Unique** (TheaterId, Kind). Nav `PatronCategories`.

### ShowTime
MovieId (Cascade), StartTime/EndTime (DateTime, **giờ treo tường theo giờ địa phương của rạp GMT+7**, không phải UTC — được so với `BusinessCalendar.LocalNow()`, luôn là GMT+7 bất kể múi giờ máy chủ; Dockerfile vẫn đặt `TZ=Asia/Ho_Chi_Minh`), ProjectionForm (TwoD=1/ThreeD=2 — thuộc tính của buổi chiếu, không phải của phòng), ShowTimeType (Normal=0/Premiere=1/Special=2), IsActive. Nav `ShowTimeRooms`. Index: `IX_ShowTime_MovieId_StartTime` (thay cho index chỉ có MovieId; các suất chiếu của phim theo ngày), `IX_ShowTime_StartTime` (phục vụ bộ lọc khoảng `StartTime` và sắp xếp của lịch tuần phía admin).

### ShowTimeRoom (bảng nối: một suất chiếu được gán cho một phòng)
PK kép (ShowTimeId, RoomId). BasePrice (`int` trong C#, lưu dưới dạng SQL `float` — khoản cộng thêm thủ công cố định theo suất chiếu, không phải giá gốc của ghế). Nav `InvoiceTickets`.

## 3. Định giá (Pricing)

### PatronCategory (bộ máy định giá + điều kiện áp dụng)
Mỗi dòng ứng với một (Theater, SeatKind-qua-SeatType, tên nhóm). **Bỏ một dòng cho một loại ghế CHÍNH LÀ quy tắc về điều kiện áp dụng.**

| Trường | Ghi chú |
|---|---|
| TheaterId | Cascade |
| SeatTypeId | FK → SeatType, Restrict (quyết định SeatKind) |
| Name (100), Description | |
| Price | double, VND tuyệt đối — độc lập theo từng dòng |
| IsActive | |
| RequiresIdCheck | bool, mặc định false. Nhóm chỉ dành cho quầy: `BookingManager.ComposeInvoiceAsync` từ chối nó với đặt vé online ("requires an ID check and can only be bought at the counter"), CinemaUser ẩn nó, bán tại quầy cho phép |
| IdCheckMessage | tối đa 1000. Sửa được trong hộp thoại patron-category của CinemaAdmin và được trả về cùng giá suất chiếu, nhưng không ứng dụng nào hiển thị: nhóm cần kiểm tra giấy tờ không mua online được và quầy không hiện thông báo |

**Unique** (TheaterId, Name, SeatTypeId). Nav `RoomTypePrices`.

### RoomTypePatronCategoryPrice (ghi đè/danh sách cho phép theo từng RoomType)
RoomTypeId (Restrict), PatronCategoryId (Cascade), Price (double). **Unique** (RoomTypeId, PatronCategoryId). Không có dòng nào = không đặt được gì cho RoomType đó.

### TicketPrice (hệ số theo khung giờ/ngày trong tuần)
(TheaterId Cascade, RoomTypeId Restrict, TimeSlotId Restrict, DayOfWeek) → PriceMultiplier (double, mặc định 1). **Unique** trên bộ bốn.

### TimeSlot
TheaterId (Cascade), Name, StartTime/EndTime (chuỗi "HH:mm"). Nav `TicketPrices`.

### Holiday
Name, Date (DateOnly), PriceMultiplier (double, mặc định 1.5). Không có TheaterId — áp dụng toàn cục. `PriceMultiplier` là hệ số **mặc định** của ngày lễ; ghi đè theo từng khung giờ nằm ở `HolidayTimeSlotPrice`. `Date` không unique, nên hai ngày lễ có thể trùng ngày (khi đặt vé lấy dòng khớp đầu tiên).

### HolidayTimeSlotPrice
HolidayId (Cascade), TimeSlotId (Cascade), PriceMultiplier (double, mặc định 1). Unique `(HolidayId, TimeSlotId)`. Ghi đè `Holiday.PriceMultiplier` cho các suất chiếu bắt đầu trong `TimeSlot` đó vào ngày của ngày lễ. `TimeSlot` thuộc từng rạp, nên một dòng mặc nhiên bị giới hạn trong rạp của khung giờ đó. Xóa ngày lễ hoặc khung giờ sẽ xóa các dòng của nó. Không có chiều room-type: một hệ số cho mỗi khung giờ với mọi loại phòng. Được tạo bởi khối idempotent trong `upgrade_db.sql`.

## 4. Khuyến mãi / Tích điểm (Promotions / Loyalty)

### PromotionProgram (entity khuyến mãi/định giá duy nhất — hiển thị thẻ chiến dịch + định giá bằng mã/tự động áp dụng)
Đây là entity khuyến mãi/định giá duy nhất: một đường định giá và một màn hình admin. Một chương trình được kích hoạt bởi
đúng một trong `Code` (khách nhập) **xor** `AutoApply=true`, được ép buộc trong
`PromotionProgramManager.ValidateAsync`.

| Trường | Ghi chú |
|---|---|
| Title (200), Summary (500)?, BannerUrl? | |
| CampaignId? | FK → PromotionCampaign, SetNull — nhóm/bộ lọc hướng khách hàng, tùy chọn |
| Mechanic | enum: Info=0/FixedPrice=1/PercentOff=2 |
| PercentOff? | double, bắt buộc khi và chỉ khi Mechanic=PercentOff, (0,100] |
| Eligibility | enum: Everyone=0/Members=1/StudentOrTeacher=2/AgeLimit=3 |
| MinMemberShipId? | FK → MemberShip, **Restrict**, bắt buộc khi và chỉ khi Eligibility=Members |
| MaxAge? | int, bắt buộc khi và chỉ khi Eligibility=AgeLimit |
| StartDate/EndDate | DateTime |
| ExcludeHolidays | bool |
| AllowedChannelsMask? | int bitmask của SalesChannel; null = tất cả |
| MaxTicketsPerTransaction? | int |
| TermsText (2000)?, DisplayOrder, IsPublished | |
| AutoApply | bool; yêu cầu Mechanic != Info, Eligibility thuộc (Everyone, Members), Code null |
| Code? | string, tối đa 50, unique khi có giá trị (filtered unique index `WHERE [Code] IS NOT NULL`) — loại trừ lẫn nhau với AutoApply |
| MaxUsage? / UsedCount | int, UsedCount mặc định 0 — một lượt dùng được giữ chỗ (UPDATE có điều kiện nguyên tử, chỉ khi còn dưới `MaxUsage`) khi tạo hóa đơn có `PromotionProgramId` trỏ tới đây, bất kể kích hoạt bằng cách nào (mã hay tự động áp dụng), và được trả lại khi hóa đơn đó bị hủy, hết hạn hoặc bị xóa khi còn Pending |
| MaxDiscountAmount? | double — giới hạn *tổng* mức tiết kiệm trên từng đơn vị (sau `ComputeProgramSaving`, khi chương trình đã được xác định) |
| MovieId? | FK → Movie, **SetNull** — phạm vi theo phim, tùy chọn. Phạm vi rạp/ngày/giờ được biểu diễn qua `Schedules` (không có trường riêng ở đây) |

Index: (IsPublished, EndDate), MinMemberShipId, Code (filtered unique), MovieId, `IX_PromotionProgram_CampaignId` (CampaignId). `PromotionProgramSchedule` cũng có các index không unique trên (PromotionProgramId) và (TheaterId). Nav `Prices`, `Schedules`.

`Invoice.PromotionProgramId` là cột nguồn định giá duy nhất mà code ghi (`Invoice.DiscountId` là cột không dùng, xem bảng Invoice).

### PromotionCampaign (nhóm có tên do admin quản lý, ví dụ "C'Student", "Happy Hour")
Name (100, unique), được `PromotionProgram.CampaignId` tham chiếu. Entity, cấu hình và bảng đều tồn tại, nhưng `CinemaContext` **không có `DbSet`** cho nó (41 `DbSet` so với 42 entity); EF chỉ truy cập nó qua `HasOne(Campaign)` của `PromotionProgramConfiguration`. Được quản lý bằng màn hình CRUD riêng (Catalog > Promotion Campaigns) thay vì là enum cố định, nên có thể thêm họ chiến dịch mới mà không cần sửa code. Điều khiển các tab lọc được dựng động trên trang Khuyến mãi của khách hàng.

### PromotionProgramPrice
PromotionProgramId (Cascade), ProjectionForm?/SeatKind? (null = "bất kỳ"). Price (double, giá trọn gói). **Unique** (PromotionProgramId, ProjectionForm, SeatKind).

### PromotionProgramSchedule
PromotionProgramId (Cascade), TheaterId (Guid?, **Restrict**, null = tất cả rạp), DaysOfWeekMask?, StartTimeOfDay/EndTimeOfDay?. Không có dòng nào = áp dụng mọi nơi/mọi lúc.

### SplashBanner
Title, ImageUrl (bắt buộc), LinkUrl (tùy chọn), StartDate/EndDate (DateTime, chỉ tính ngày, bao gồm cả hai đầu), IsPublished (bool). Index `IX_SplashBanner_IsPublished_EndDate` (IsPublished, EndDate). Không có FK, không có nav. "Đang hoạt động" được tính theo ngày địa phương Việt Nam, không lưu trữ.

### LoyaltySetting
TheaterId (Guid, bắt buộc, **unique** — một dòng cho mỗi rạp; không có dòng toàn cục), PointsPerUnit (int, số VND chi tiêu cho mỗi 1 điểm tích được), PointValueVnd (int, giá trị VND của 1 điểm khi quy đổi). Rạp không có dòng dùng mặc định tích hợp sẵn 1000 / 10 (1.000 VND = 1 điểm; 100 điểm = 1.000 VND).

## 5. Đặt vé / Hóa đơn / Thanh toán (Booking / Invoicing / Payments)

### Invoice (phần đầu đơn hàng/đặt vé)
| Trường | Kiểu | Ghi chú |
|---|---|---|
| Id | Guid | khai báo lại bằng `new` |
| Code | string | tối đa 50, **unique** |
| UserId | Guid? | FK → User, Restrict; null = bán tại quầy cho khách vãng lai |
| TotalAmount, DiscountAmount, FinalAmount | double | kiểu cột `float`; DiscountAmount mặc định 0 |
| DiscountId | Guid? | Cột không dùng: tồn tại trong `create_db.sql` và trên entity, nhưng EF bỏ qua (`b.Ignore` trong `InvoiceConfiguration`), không có FK và không code nào ghi vào |
| PromotionProgramId | Guid? | FK → PromotionProgram, SetNull; nguồn định giá cho mọi hóa đơn đã dùng một chương trình (mã hoặc tự động áp dụng) |
| Status | InvoiceStatus | Pending=0/Paid=1/Cancelled=2/Failed=3 (4 được dành riêng, không bao giờ dùng lại) |
| PaymentMethod?, PaymentReference? | string | |
| PaidAt | DateTime? | |
| PointsRedeemed | int | được giữ chỗ khi tạo, hoàn lại khi hủy/hết hạn |
| TheaterId | Guid? | FK (shadow), Restrict; chỉ null ở các dòng có trước khi có cột này |
| Channel | SalesChannel | Online=0/Counter=1 |
| SoldByUserId | Guid? | không có FK |
| CashDrawerSessionId | Guid? | không có FK. Không dùng: không code nào đọc hay ghi nó (không có két tiền hay chốt ca cuối ngày). |
| FoodStatus | FoodOrderStatus | None=0/Pending=1/Preparing=2/Ready=3/HandedOver=4/Cancelled=5. Code đặt `Pending` khi tạo nếu đơn có đồ ăn (nếu không thì `None`), `HandedOver` khi bán tại quầy, và `Cancelled` khi hóa đơn bị hủy hoặc hết hạn; `Preparing` và `Ready` không bao giờ được đặt. |
| FoodHandedOverAt / FoodHandedOverByUserId | | Chỉ được đóng dấu ở bước chuyển sang HandedOver của bán tại quầy. |
| ExchangedFromInvoiceId | Guid? | không có FK |

Index: (TheaterId, PaidAt); `IX_Invoice_UserId` (UserId, CreationTime DESC — "hóa đơn của tôi"); `IX_Invoice_Status_CreationTime` (Status, CreationTime — reaper/danh sách admin); `IX_Invoice_CreationTime` (CreationTime DESC, Id — danh sách hóa đơn admin không lọc, mới nhất trước mà không cần sắp xếp cả bảng); `IX_Invoice_Status_PaidAt` (Status, PaidAt) INCLUDE (FinalAmount) — báo cáo doanh thu; `IX_Invoice_PromotionProgramId` (PromotionProgramId); `IX_Invoice_ExchangedFromInvoiceId` (ExchangedFromInvoiceId, filtered `IS NOT NULL`). Nav `InvoiceTickets`, `InvoiceFoodAndDrinks`, `Payments`.

**Không có entity hoàn tiền.** Hóa đơn bị hủy/hết hạn chỉ hoàn lại điểm/tồn kho đồ ăn thông qua `InvoiceStatus.Cancelled`, không bao giờ có dòng hoàn tiền riêng. Giá trị `InvoiceStatus` 4 và `AuditAction` 4 là các khoảng trống được dành riêng (mục 9). Xem `01-business/business-rules.md`.

### InvoiceTicket (một ghế đã bán; không có Id riêng)
PK: kép (InvoiceId, ShowTimeId, RoomId, SeatId). Price (double), PatronCategoryId (Guid?, **không có FK**, bản chụp), PatronCategoryName (tối đa 100, bản chụp), PatronDiscountPercent (double), QrCode? (nvarchar(64), một GUID 32 ký tự; filtered index không unique `IX_InvoiceTicket_QrCode` WHERE QrCode IS NOT NULL, vì các dòng cũ không đảm bảo phân biệt), IsUsed (bool, mặc định false) + UsedAt (DateTime?) + UsedByUserId (Guid?, không có FK), IsActive (bool, mặc định true), SeatLabel (tối đa 16, đóng băng tại thời điểm bán, không bao giờ tính lại).

**Bất biến then chốt**: filtered unique index trên (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` — chốt chặn duy nhất ở tầng DB chống đặt trùng ghế giữa các instance. Quan hệ: Invoice (Cascade), ShowTimeRoom (FK kép, Restrict), Seat (Restrict).

### InvoiceFoodAndDrink (bảng nối, không có Id riêng)
PK (InvoiceId, FoodAndDrinkId). Quantity (int), UnitPrice/TotalPrice (double). Invoice (Cascade), FoodAndDrink (Restrict).

### InvoicePayment (một dòng thanh toán)
InvoiceId (Cascade), Method (PaymentTender: Cash=0/Card=1/QrWallet=2/Points=4/Online=5; 3 được dành riêng, không bao giờ dùng lại), Amount (double), TenderedAmount/ChangeAmount (double?, chỉ tiền mặt), Reference (string?, tối đa 100).

## 6. Danh mục / Kho (Catalog / Inventory)

### FoodAndDrink
TheaterId (Cascade), Name (200), Price (double), ImageUrl?, Description?, IsAvailable (bool, mặc định true), TrackInventory (bool), QuantityOnHand (int, **check constraint `>= 0`**), LowStockThreshold (int), TargetStockLevel (int, 0=chưa đặt), Kind (int, mặc định 0 = `ProductKind`: 0 Food, 1 Drink, 2 Combo, 3 Merchandise; một cột phân loại duy nhất, thay cho cặp `IsCombo`+`IsDrink` cũ vốn không diễn đạt được nhóm thứ tư và cho phép trạng thái vô nghĩa cả hai cùng true. Combo chỉ do `SaveComboComposition` ghi: các endpoint tạo/sửa danh mục từ chối giá trị này. Quầy và trang đặt vé của khách nhóm danh mục theo cột này). `LowStockThreshold`/`TargetStockLevel` không dùng: không endpoint nào đọc chúng (không có cảnh báo sắp hết hàng). Nav `InvoiceFoodAndDrinks`, `ComboItems`.

### ComboItem
ComboId (Cascade, FK → FoodAndDrink "Combo"), ComponentId (NoAction, FK → FoodAndDrink "Component"), Quantity (int, mặc định 1). **Unique** (ComboId, ComponentId). Check constraint: `Quantity > 0`, `ComboId <> ComponentId`.

### StockMovement (sổ cái chỉ thêm)
FoodAndDrinkId (NoAction), TheaterId (phi chuẩn hóa, không có đối tượng FK), Type (StockMovementType: Receive=0/Sale=1/SaleReversal=2/Adjust=3/Waste=4), Quantity (int, **có dấu**), ReasonCode (StockReasonCode?, chỉ Adjust/Waste), Reason (500)?, InvoiceId (Guid?, không có FK), StoragePlanId (Guid?), UserId (Guid?, null = hệ thống/reaper hết hạn). Hiện được ghi bởi: `Sale` (đặt vé), `SaleReversal` (`FoodStockRestorer`) và `Adjust` (`FoodAndDrinkManager.SetStockAsync`, kiểm đếm tồn kho của admin; `ReasonCode` = `OpeningBalance` / `StockCountCorrection`). `upgrade_db.sql` cũng ghi một dòng `Adjust`/`OpeningBalance` +50 cho mọi món đơn lẻ hiện có (bật theo dõi, `QuantityOnHand` = 50; bỏ qua combo, món đã có dòng sổ cái và món tạo từ 2026-12-22). `Receive`, `Waste` và `StoragePlanId` chưa có nơi ghi.

## 7. Nhân viên / Vận hành (Staff / Operations)

### Incident
TheaterId (Guid, thường), RoomId/SeatId/ShowTimeId (Guid?, thường), Category (IncidentCategory), Severity (IncidentSeverity, mặc định Medium), Status (IncidentStatus, mặc định Open), Title (200), Description (2000)?, ReportedByUserId (Guid), ResolvedByUserId (Guid?), ResolvedAt (DateTime?), ResolutionNote (1000)?, BlocksSeat (bool), BlocksRoom (bool). Index (TheaterId, Status, CreationTime). Không có FK theo thiết kế (tồn tại dù các dòng được tham chiếu bị xóa).

## 8. Kiểm toán / Thông báo / Khác (Audit / Notifications / Misc)

### AuditLog (chỉ thêm, không có FK theo thiết kế)
TheaterId (Guid?), ActorUserId (Guid), ApproverUserId (Guid?), Action (AuditAction), EntityType (100, bắt buộc), EntityId (Guid?), Amount (double?), ReasonCode (StaffReasonCode?), Reason (500)?, DataJson (string?). Index (TheaterId, CreationTime), (ActorUserId, CreationTime), `IX_AuditLog_CreationTime` (CreationTime DESC, Id DESC — trang nhật ký kiểm toán admin không lọc, cùng thứ tự với truy vấn).

### ReminderLog
UserId, ShowTimeId, SentAt (DateTime). **Unique** (UserId, ShowTimeId) — chống trùng qua các lần khởi động lại process.

### Template (email/SMS)
Code (100, **unique**, bất biến), Name (200), Channel (TemplateChannel: Email=1/Sms=2), Subject (500?, chỉ email), Body (bắt buộc), IsActive. Được phân giải qua các placeholder `{{Token}}`.

### News
Title, Content, ThumbnailUrl?, Author?, IsPublished (mặc định false), PublishedAt (DateTime?). Chỉ dùng convention của EF, không có file `Configurations/` tường minh.

## 9. Tham chiếu enum

Mọi enum dưới đây đều được lưu dưới dạng `int`. Nhiều enum chỉ được thêm vào (append-only) với các khoảng trống dành riêng, không bao giờ được đánh số lại hoặc dùng lại.

| Enum | Giá trị | Ghi chú |
|---|---|---|
| `AuditAction` | Other=0, OverrideFailed=1, OverridePinChanged=2, PriceOverride=3, (4 reserved), Exchange=5, Reprint=6, VoidSale=7, CashPayOut=8, DrawerReconcile=9, Compensation=10, PointsAdjust=11, ResendTicket=12, BlockSeat=13, BlockRoom=14, TicketAdmitOverride=15, (16 reserved), GateScan=17, ConsentChanged=18 (DataJson: Channel, Value, Source), AgeConfirmed=19 (DataJson: RatingCode, MinAge, InvoiceId) | Chỉ thêm; không bao giờ đánh số lại; các khoảng trống là có chủ đích |
| `CreditType` | Director=1, Actor=2 | vai trò trên một MovieCredit |
| `FoodOrderStatus` | None=0, Pending=1, Preparing=2, Ready=3, HandedOver=4, Cancelled=5 | do code đặt: None/Pending (khi tạo), HandedOver (bán tại quầy), Cancelled (hủy/hết hạn); Preparing và Ready không bao giờ được đặt |
| `IncidentCategory` | Other=0, Seat=1, Room=2, Projection=3, Sound=4, Safety=5, Customer=6, Cleanliness=7 | |
| `IncidentSeverity` | Low=0, Medium=1, High=2, Critical=3 | |
| `IncidentStatus` | Open=0, Resolved=1 | |
| `InvoiceStatus` | Pending=0, Paid=1, Cancelled=2, Failed=3 | 4 được dành riêng |
| `PaymentTender` | Cash=0, Card=1, QrWallet=2, Points=4, Online=5 | không bao giờ đánh số lại; 3 được dành riêng và không được dùng lại |
| `ProjectionForm` | TwoD=1, ThreeD=2 | thuộc tính của buổi chiếu, không phải của phòng |
| `PromotionEligibility` | Everyone=0, Members=1, StudentOrTeacher=2, AgeLimit=3 | chỉ Everyone/Members an toàn để AutoApply (hệ thống không thể xác minh hai loại còn lại khi online) |
| `PromotionMechanic` | Info=0, FixedPrice=1, PercentOff=2 | Info không bao giờ ảnh hưởng giá |
| `RoomStatus` | Active=0, Maintenance=1, Inactive=2 | |
| `SalesChannel` | Online=0, Counter=1 | |
| `SalesGroupBy` | Day=0, Movie=1, Theater=2, PaymentMethod=3, Staff=4, Channel=5 | hợp đồng API báo cáo nhân viên; không bao giờ đánh số lại |
| `ScanOutcome` | Admitted=0, NotFound=1, NotPaid=2, AlreadyUsed=3, WrongTheater=4, WrongShowTime=5, TooEarly=6, Expired=7, AgeCheckRequired=8 | mọi giá trị != Admitted đều nghĩa là từ chối vào cửa; AgeCheckRequired KHÔNG đánh dấu vé đã dùng |
| `SeatKind` | Standard=0, Double=1, Aisle=2 | `Aisle` chỉ hợp lệ trên `Seat.Kind` (không bao giờ là seat kind của SeatType, PatronCategory hay promotion-program); namespace là `Cinema.Data.Entities`, không phải `...Enums` (không nhất quán với các enum cùng cấp) |
| `SeatStatus` | Available=0, Reserved=1, Occupied=2 | |
| `ShowTimeType` | Normal=0, Premiere=1, Special=2 | |
| `StaffReasonCode` | Other=0, CustomerRequest=1, WrongShowtime=2, DuplicateSale=3, ServiceFailure=4, TechnicalIssue=5, PriceMatch=6, Compensation=7 | |
| `StockMovementType` | Receive=0, Sale=1, SaleReversal=2, Adjust=3, Waste=4 | chiều được mang bởi Quantity có dấu |
| `StockReasonCode` | Other=0, Expired=1, Damaged=2, Spilled=3, TheftOrLoss=4, StockCountCorrection=5, OpeningBalance=6 | |
| `TemplateChannel` | Email=1, Sms=2 | |
| `UserStatus` | Active=0, Inactive=1, Banned=2 | |

## 10. Entity khóa kép (không có `Id` riêng)

`InvoiceTicket` (PK 4 phần), `InvoiceFoodAndDrink` (PK 2 phần), `MovieTypeDetail` (PK 2 phần), `ShowTimeRoom` (PK 2 phần) — các dòng nối quan hệ thuần túy, phá quy ước `BaseEntity.Id`.

## 11. Tránh nhiều đường cascade

SQL Server từ chối nhiều đường cascade tới cùng một bảng. Ở bất kỳ nơi nào hai FK trên một dòng nối/dòng con có thể cùng cascade từ một tổ tiên chung, đúng một nhánh là `Restrict`/`NoAction` theo thiết kế: `PromotionProgramSchedule.TheaterId` (Restrict), `RoomTypePatronCategoryPrice.RoomTypeId` (Restrict). Đừng "sửa" chúng thành Cascade.

AgeRestriction, Holiday, MemberShip, MovieType, News và UserType không có file `Configurations/*.cs` riêng và dựa vào convention của EF (đã đối chiếu với `3-Data/Cinema.Data/Configurations/`). Cần chủ dự án cho biết: việc này có chủ đích hay không.
