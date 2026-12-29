# Cơ sở dữ liệu (Database Schema)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/database-schema.md)

> Mục đích: Mọi entity/bảng của EF Core — trường, kiểu, ràng buộc, quan hệ, index, và ý nghĩa nghiệp vụ của các trường không hiển nhiên.
> Nguồn: `cinemabe/sql/create_db.sql` (DDL chuẩn, gồm cả các khối `ALTER TABLE` có guard), `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/*.cs`, `.../Enums/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Configurations/*.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Contexts/CinemaContext.cs`, `cinemabe/Cinema/3-Data/Cinema.Data.Entities/Entities/AuditLog.cs`
> Rà soát lần cuối: 2026-12-29

Các mục 1–8 liệt kê mọi bảng theo cùng một dạng: `Trường | Kiểu | Null | Khóa | Ghi chú`, trong đó **Kiểu** là kiểu cột SQL lấy từ `create_db.sql`, **Null** cho biết cột có nhận `NULL` hay không, và **Khóa** đánh dấu `PK`, `FK → Bảng đích` và `U` (được một index duy nhất bao phủ). Sau mỗi bảng là quan hệ (kèm hành vi khi xóa), chỉ mục, ràng buộc CHECK và các ghi chú hành vi. Sơ đồ của chính các bảng này nằm ở trang 12-18 của [`../../en/03-technical/drawio/cinema.drawio`](../../en/03-technical/drawio/cinema.drawio) — một trang bản đồ sáu nhóm bảng, rồi mỗi nhóm một trang ERD — còn trang 19-27 là đặc tả bảng (trang 19 gộp cả 42 bảng, trang 20-27 mỗi nhóm một trang); tất cả cùng sinh ra từ `create_db.sql`.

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

Thay đổi schema được viết tay vào `cinemabe/sql/create_db.sql` / `upgrade_db.sql` (xem `CLAUDE.md` ở gốc), không sinh bằng `dotnet ef migrations add` (migration duy nhất `3-Data/Cinema.Data/Migrations/20260726064153_InitialBaseline` và snapshot của nó chỉ tồn tại làm baseline cho bảng lịch sử mà `create_db.sql` ghi vào `__EFMigrationsHistory`; không thêm cái nào nữa) — các `Configurations/` kiểu Fluent bên dưới vẫn mô tả model mà EF kỳ vọng, được đồng bộ bằng tay. Sai lệch đã biết (đợt audit 2026-11-29): `IX_ShowTime_StartTime`, `IX_Invoice_CreationTime` (`create_db.sql:718`), `IX_AuditLog_CreationTime` (`create_db.sql:776`) và `IX_Invoice_ExchangedFromInvoiceId` (`upgrade_db.sql:315`) tồn tại trong script SQL nhưng không được khai báo trong cấu hình EF; danh sách DROP ở phần đầu `create_db.sql` bỏ sót `PromotionCampaign` và `Template`, nên chạy lại nó trên DB đã có sẽ lỗi tại `CREATE TABLE [PromotionCampaign]` không có guard (bảng `Template` được tạo sau guard `IF OBJECT_ID(...) IS NULL`, nên đơn giản là được giữ nguyên cùng dữ liệu).

`upgrade_db.sql` còn chứa hai khối xóa dữ liệu (purge) có guard và mang tính phá hủy, khối child-ticket chạy một lần (marker `purge_child_ticket_done`) và khối gift-card idempotent (được bảo vệ bởi `COL_LENGTH`/`OBJECT_ID`); chúng xóa hóa đơn cùng vé, thanh toán, dòng đồ ăn và các dòng `StockMovement` của chúng). Phạm vi, guard và những gì chúng không hoàn tác được ghi trong [`../05-process/history.md`](../05-process/history.md). Chỉ áp dụng `upgrade_db.sql` cho database dev cục bộ; mọi môi trường khác cần chủ dự án xác nhận lại ngay lúc đó và có bản backup đã kiểm chứng trước.

## 1. Danh tính / Người dùng (Identity / Users)

### User
Mọi tài khoản — khách hàng, nhân viên và admin — cùng thông tin đăng nhập, số điểm tích lũy, tùy chọn nhận email và trạng thái bảo mật dùng cho đăng nhập, khóa tài khoản, xác thực email và 2FA.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Phone | `nvarchar(20)` | KHÔNG | U | định danh đăng nhập |
| Email | `nvarchar(200)` | KHÔNG | U | định danh đăng nhập |
| Name | `nvarchar(200)` | KHÔNG |  |  |
| Avatar | `nvarchar(max)` | CÓ |  |  |
| PasswordHash | `varbinary(max)` | KHÔNG |  |  |
| PasswordSalt | `varbinary(max)` | KHÔNG |  |  |
| Status | `int` | KHÔNG |  | `UserStatus`: Active=0 / Inactive=1 / Banned=2 |
| UserTypeId | `uniqueidentifier` | KHÔNG | FK → `UserType` | `Restrict`; vai trò của tài khoản |
| TheaterId | `uniqueidentifier` | CÓ | FK → `Theater` | `SetNull`; FK bóng, không có navigation ngược; chỉ set cho `TheaterStaff` |
| MemberShipId | `uniqueidentifier` | CÓ | FK → `MemberShip` | `SetNull`; hạng thành viên hiện tại |
| Points | `int` | KHÔNG |  | số điểm tích lũy |
| NotifyBookingEmails | `bit` | KHÔNG |  | default `1`; email đặt vé, mặc định bật (opt-out) |
| NotifyPromotionEmails | `bit` | KHÔNG |  | default `0`; email khuyến mãi, **mặc định tắt (opt-in)**; ràng buộc mặc định cột `DF_User_NotifyPromotionEmails` = 0. Người dùng tạo trước 2026-11-14 giữ nguyên giá trị đã lưu |
| NotifyReminderEmails | `bit` | KHÔNG |  | default `1`; email nhắc suất chiếu, mặc định bật (opt-out) |
| PasswordResetTokenHash | `nvarchar(max)` | CÓ |  | SHA-256 của token gửi qua email |
| PasswordResetExpiresAt | `datetime` | CÓ |  |  |
| FailedLoginCount | `int` | KHÔNG |  | default `0`; đầu vào cho cơ chế khóa tài khoản |
| LockoutEndUtc | `datetime` | CÓ |  | khóa tài khoản đến thời điểm UTC này |
| EmailConfirmed | `bit` | KHÔNG |  | default `0`; giá trị false mặc định chỉ đến từ initializer C#; true với tài khoản do Admin tạo, Google và Facebook |
| EmailVerificationTokenHash | `nvarchar(max)` | CÓ |  |  |
| EmailVerificationExpiresAt | `datetime` | CÓ |  |  |
| TwoFactorEnabled | `bit` | KHÔNG |  | default `0` |
| TwoFactorCodeHash | `nvarchar(max)` | CÓ |  | OTP gửi qua email |
| TwoFactorCodeExpiresAt | `datetime` | CÓ |  | hạn của OTP gửi qua email |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `MemberShipId` → `MemberShip` (`SetNull`), `UserTypeId` → `UserType` (`Restrict`), `TheaterId` → `Theater` (`SetNull`)

**Chỉ mục:** `IX_User_Email` (Email) — duy nhất; `IX_User_MemberShipId` (MemberShipId); `IX_User_Phone` (Phone) — duy nhất; `IX_User_UserTypeId` (UserTypeId); `IX_User_TheaterId` (TheaterId)

`Id` được khai báo lại bằng `new Guid Id` (cùng kiểu và ngữ nghĩa, chỉ che `BaseEntity.Id`). `TheaterId` là FK bóng, không có navigation ngược, và chỉ được set cho `TheaterStaff`. Collection điều hướng: `Invoices`, `Comments`, `Evaluations`.

### UserType
Nhãn vai trò của tài khoản (`Customer`, `TheaterStaff`, `Admin`); được `User.UserTypeId` tham chiếu.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(max)` | KHÔNG |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

### MemberShip (hạng thành viên)
Một hạng thành viên xác định bởi khoảng điểm. Bản thân hạng không mang phần trăm giảm giá nào.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(max)` | KHÔNG |  |  |
| MinPoints | `int` | KHÔNG |  | khoảng điểm của hạng |
| MaxPoints | `int` | KHÔNG |  | khoảng điểm của hạng |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

Cũng được `PromotionProgram.MinMemberShipId` tham chiếu làm điều kiện hạng tối thiểu.

## 2. Danh mục — Phim, Diễn viên/Đoàn phim, Rạp, Phòng, Ghế, Suất chiếu

### Movie
Một phim trong danh mục, metadata của nó và giới hạn độ tuổi chi phối việc bán vé.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Title | `nvarchar(300)` | KHÔNG |  |  |
| Description | `nvarchar(2000)` | KHÔNG |  |  |
| Duration | `int` | KHÔNG |  | phút |
| ReleaseDate | `date` | KHÔNG |  |  |
| EndDate | `date` | CÓ |  |  |
| PosterUrl | `nvarchar(max)` | CÓ |  |  |
| TrailerUrl | `nvarchar(max)` | CÓ |  |  |
| Director | `nvarchar(200)` | CÓ |  |  |
| Cast | `nvarchar(1000)` | CÓ |  | văn bản tự do kiểu cũ; dàn diễn viên còn được mô hình hóa quan hệ qua `MovieCredit` |
| Language | `nvarchar(100)` | CÓ |  |  |
| Subtitle | `nvarchar(max)` | CÓ |  |  |
| ImdbId | `nvarchar(20)` | CÓ |  | dùng để khớp điểm OMDb, dự phòng bằng tên + năm; admin có thể tự điền qua nút "Find IMDb ID" trong hộp thoại phim |
| IsActive | `bit` | KHÔNG |  |  |
| AgeRestrictionId | `uniqueidentifier` | KHÔNG | FK → `AgeRestriction` | `Restrict`; chi phối việc bán vé |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |
| Slug | `nvarchar(320)` | KHÔNG | U | slug dùng trong URL |

**Quan hệ:** `AgeRestrictionId` → `AgeRestriction` (`Restrict`)

**Chỉ mục:** `IX_Movie_AgeRestrictionId` (AgeRestrictionId); `IX_Movie_IsActive_ReleaseDate` (IsActive, ReleaseDate); `IX_Movie_Slug` (Slug) — duy nhất

Điều hướng: `MovieTypeDetails` (thể loại), `ShowTimes` (Cascade), `Comments` (Cascade), `Evaluations` (Cascade), `MovieCredits` (Cascade).

### AgeRestriction
Mã phân loại độ tuổi (P, C13, C16, C18…) và độ tuổi tối thiểu tương ứng.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Code | `nvarchar(max)` | KHÔNG |  | ví dụ `P`, `C13`, `C16`, `C18` |
| Description | `nvarchar(max)` | KHÔNG |  |  |
| MinAge | `int` | KHÔNG |  | tuổi |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

`Restrict` trên `Movie.AgeRestrictionId` — không xóa được một phân loại đang được dùng.

### Person (diễn viên / đoàn phim)
Một đạo diễn hoặc diễn viên, dùng chung cho nhiều phim.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(200)` | KHÔNG | U |  |
| PhotoUrl | `nvarchar(500)` | CÓ |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_Person_Name` (Name) — duy nhất

### MovieCredit
Liên kết quan hệ giữa phim và người (diễn viên/đạo diễn).

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| MovieId | `uniqueidentifier` | KHÔNG | FK → `Movie`, U | `Cascade` |
| PersonId | `uniqueidentifier` | KHÔNG | FK → `Person`, U | `Restrict` |
| CreditType | `int` | KHÔNG | U | `CreditType`: Director=1 / Actor=2 |
| CharacterName | `nvarchar(200)` | CÓ |  | chỉ với dòng diễn viên |
| DisplayOrder | `int` | KHÔNG |  | default `0`; thứ tự hiển thị trên trang phim |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `MovieId` → `Movie` (`Cascade`), `PersonId` → `Person` (`Restrict`)

**Chỉ mục:** `IX_MovieCredit_MovieId_PersonId_CreditType` (MovieId, PersonId, CreditType) — duy nhất; `IX_MovieCredit_PersonId` (PersonId)

Mỗi vai một dòng cho mỗi phim, bảo đảm bởi index duy nhất.

### MovieType
Nhãn thể loại phim.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(max)` | KHÔNG |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

### MovieTypeDetail
Bảng nối thuần: phim ↔ thể loại.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| MovieId | `uniqueidentifier` | KHÔNG | PK, FK → `Movie` | `Cascade` |
| MovieTypeId | `uniqueidentifier` | KHÔNG | PK, FK → `MovieType` | `Cascade` |

**Quan hệ:** `MovieTypeId` → `MovieType` (`Cascade`), `MovieId` → `Movie` (`Cascade`)

**Chỉ mục:** `IX_MovieTypeDetail_MovieTypeId` (MovieTypeId)

Khóa chính kép, cascade mặc định của EF qua hai FK bắt buộc.

### Comment
Bình luận của khách về một phim, có thể là trả lời cho một bình luận khác.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| MovieId | `uniqueidentifier` | KHÔNG | FK → `Movie` | `Cascade` |
| UserId | `uniqueidentifier` | KHÔNG | FK → `User` | `Restrict` |
| Content | `nvarchar(2000)` | KHÔNG |  |  |
| ParentId | `uniqueidentifier` | CÓ | FK → `Comment` | `Restrict`; FK tự trỏ — luồng trả lời đọc qua navigation `Replies` |
| IsApproved | `bit` | KHÔNG |  | cờ kiểm duyệt |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `ParentId` → `Comment` (`Restrict`), `MovieId` → `Movie` (`Cascade`), `UserId` → `User` (`Restrict`)

**Chỉ mục:** `IX_Comment_MovieId` (MovieId); `IX_Comment_ParentId` (ParentId); `IX_Comment_UserId` (UserId)

### Evaluation (chấm điểm / đánh giá)
Điểm và nhận xét của một khách cho một phim — tối đa một dòng cho mỗi (phim, người dùng).

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| MovieId | `uniqueidentifier` | KHÔNG | FK → `Movie`, U | `Cascade` |
| UserId | `uniqueidentifier` | KHÔNG | FK → `User`, U | `Restrict` |
| Score | `int` | KHÔNG |  | 1–5 |
| Review | `nvarchar(1000)` | CÓ |  | văn bản tự do, không bắt buộc |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `MovieId` → `Movie` (`Cascade`), `UserId` → `User` (`Restrict`)

**Chỉ mục:** `IX_Evaluation_MovieId_UserId` (MovieId, UserId) — duy nhất; `IX_Evaluation_UserId` (UserId)

### Theater
Một rạp: địa chỉ, liên hệ, tọa độ bản đồ và giới hạn đặt vé online của rạp.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(200)` | KHÔNG |  |  |
| Address | `nvarchar(500)` | KHÔNG |  |  |
| City | `nvarchar(100)` | KHÔNG |  |  |
| Phone | `nvarchar(max)` | CÓ |  |  |
| Email | `nvarchar(max)` | CÓ |  |  |
| ImageUrl | `nvarchar(max)` | CÓ |  |  |
| IsActive | `bit` | KHÔNG |  |  |
| Latitude | `float` | CÓ |  | độ thập phân WGS84, nhập tay; dùng cho tìm "rạp gần nhất" |
| Longitude | `float` | CÓ |  | độ thập phân WGS84, nhập tay; dùng cho tìm "rạp gần nhất" |
| MaxSeatsPerBooking | `int` | KHÔNG |  | default `10`; số ghế tối đa cho một lần đặt **online** tại rạp này (hợp lệ 1–50); bán tại quầy không bị giới hạn |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

Hai cột trần khuyến mãi từng tồn tại ngắn hạn (`MaxPromotionDiscountPercent`, `MaxHolidayPromotionDiscountPercent`) đã bị `upgrade_db.sql` xóa ngày 2026-11-16. Điều hướng `Rooms` (Cascade).

### Room
Một phòng chiếu trong rạp, kèm kích thước lưới ghế và trạng thái vận hành.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(100)` | KHÔNG |  |  |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater` | `Cascade` |
| RoomTypeId | `uniqueidentifier` | KHÔNG | FK → `RoomType` | `Restrict` |
| TotalRows | `int` | KHÔNG |  | kích thước lưới ghế |
| TotalColumns | `int` | KHÔNG |  | kích thước lưới ghế |
| Status | `int` | KHÔNG |  | `RoomStatus`: Active=0 / Maintenance=1 / Inactive=2 |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`), `RoomTypeId` → `RoomType` (`Restrict`)

**Chỉ mục:** `IX_Room_TheaterId` (TheaterId); `IX_Room_RoomTypeId` (RoomTypeId)

### RoomType (hạng phòng theo rạp: Standard/IMAX/4DX/…)
Hạng thương mại của phòng trong một rạp, mang khả năng chiếu 3D, phụ thu 3D và thời gian đệm giữa hai suất.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater` | `Cascade` |
| Name | `nvarchar(100)` | KHÔNG |  |  |
| Description | `nvarchar(max)` | CÓ |  |  |
| SupportsThreeD | `bit` | KHÔNG |  | default `0`; khả năng chiếu của hạng phòng — không suy ra được từ `Name`: một hạng cao cấp như `Lagom` là thương hiệu nội thất, có thể có hoặc không có máy chiếu 3D |
| ThreeDSurcharge | `float` | KHÔNG |  | default `0`; số tiền cộng thêm cố định mỗi vé khi suất chiếu là 3D |
| TurnoverBufferMinutes | `int` | KHÔNG |  | default `0`; số phút giữ riêng phòng giữa hai suất để khán giả vào chỗ và dọn dẹp; 0 = không cần đệm |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`)

**Chỉ mục:** `IX_RoomType_TheaterId` (TheaterId)

### Seat
Một ô trong lưới ghế của phòng — ghế bán được hoặc ô lối đi không bán.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| RoomId | `uniqueidentifier` | KHÔNG | FK → `Room`, U | `Cascade` |
| RowName | `nvarchar(5)` | KHÔNG | U | nhãn hàng ghế, ví dụ `A` |
| ColIndex | `int` | KHÔNG | U | cột, đánh số từ 1 |
| IsActive | `bit` | KHÔNG |  |  |
| Kind | `int` | KHÔNG |  | default `0`; `SeatKind`, nhưng ở đây chỉ bao giờ lưu `Standard` (0) hoặc `Aisle` (2) |
| SeatGroupId | `uniqueidentifier` | CÓ |  | **nguồn sự thật duy nhất để phân biệt Standard và Double** — khác null nghĩa là nối hai ghế của một cặp đôi, nên `Double` không bao giờ được lưu trong `Kind`. Đọc loại ghế hiệu dụng qua `SeatKinds.EffectiveKind` (`cinemabe/Cinema/2-Business/Cinema.Business/Helpers/SeatKinds.cs:17`). `Seat` không có `SeatTypeId` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `RoomId` → `Room` (`Cascade`)

**Chỉ mục:** `IX_Seat_RoomId_RowName_ColIndex` (RoomId, RowName, ColIndex) — duy nhất; `IX_Seat_SeatGroupId` (SeatGroupId)

Điều hướng từ `Room` (Cascade). Ô lối đi là ô trống không bán được: `Kind = Aisle`, `SeatGroupId` null, `IsActive` true.

### SeatType (theo rạp: đúng hai loại Single + Double)
Các loại ghế rạp bán (đúng Single và Double); khớp theo `Kind`, không bao giờ theo `Name`.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater`, U | `Cascade` |
| Kind | `int` | KHÔNG | U | default `0`; `SeatKind` — các dòng được khớp theo `Kind`, không bao giờ theo `Name` |
| Name | `nvarchar(100)` | KHÔNG |  | chỉ để hiển thị |
| Description | `nvarchar(max)` | CÓ |  |  |
| Color | `nvarchar(max)` | KHÔNG |  | mã hex, mặc định `#808080` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`)

**Chỉ mục:** `IX_SeatType_TheaterId_Kind` (TheaterId, Kind) — duy nhất

Điều hướng `PatronCategories`.

### ShowTime
Một suất chiếu của một phim tại giờ đồng hồ treo tường, kèm định dạng chiếu.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| MovieId | `uniqueidentifier` | KHÔNG | FK → `Movie` | `Cascade` |
| StartTime | `datetime` | KHÔNG |  | giờ đồng hồ treo tường GMT+7 theo rạp, **không phải UTC** |
| EndTime | `datetime` | KHÔNG |  | giờ đồng hồ treo tường GMT+7 theo rạp, **không phải UTC** |
| ProjectionForm | `int` | KHÔNG |  | `ProjectionForm`: TwoD=1 / ThreeD=2 — thuộc tính của suất chiếu, không phải của phòng |
| ShowTimeType | `int` | KHÔNG |  | `ShowTimeType`: Normal=0 / Premiere=1 / Special=2 |
| IsActive | `bit` | KHÔNG |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `MovieId` → `Movie` (`Cascade`)

**Chỉ mục:** `IX_ShowTime_MovieId_StartTime` (MovieId, StartTime); `IX_ShowTime_StartTime` (StartTime)

`StartTime`/`EndTime` là giờ đồng hồ treo tường GMT+7 theo rạp, không phải UTC — chúng được so với `BusinessCalendar.LocalNow()`, luôn là GMT+7 bất kể múi giờ máy chủ (Dockerfile vẫn đặt `TZ=Asia/Ho_Chi_Minh`).

### ShowTimeRoom (bảng nối: một suất chiếu gán vào một phòng)
Gán suất chiếu vào phòng và mang phần cộng thêm cố định của suất đó.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| ShowTimeId | `uniqueidentifier` | KHÔNG | PK, FK → `ShowTime` | `Cascade` |
| RoomId | `uniqueidentifier` | KHÔNG | PK, FK → `Room` | `Cascade` |
| BasePrice | `float` | KHÔNG |  | `int` trong C#, lưu dưới dạng SQL `float` — phần cộng thêm thủ công cố định cho suất chiếu, không phải giá gốc của ghế |

**Quan hệ:** `RoomId` → `Room` (`Cascade`), `ShowTimeId` → `ShowTime` (`Cascade`)

**Chỉ mục:** `IX_ShowTimeRoom_RoomId` (RoomId)

## 3. Định giá (Pricing)

### PatronCategory (bộ máy giá + điều kiện áp dụng)
Mỗi dòng ứng với (rạp, loại ghế, tên nhóm khách). **Việc KHÔNG có dòng cho một loại ghế CHÍNH LÀ luật điều kiện** — không có dòng thì loại ghế đó không bán được.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater`, U | `Cascade` |
| SeatTypeId | `uniqueidentifier` | KHÔNG | FK → `SeatType`, U | `Restrict`; quyết định loại ghế mà nhóm khách này định giá |
| Name | `nvarchar(100)` | KHÔNG | U |  |
| Description | `nvarchar(max)` | CÓ |  |  |
| Price | `float` | KHÔNG |  | default `0`; số tiền VND tuyệt đối, độc lập theo từng dòng |
| IsActive | `bit` | KHÔNG |  | default `1` |
| RequiresIdCheck | `bit` | KHÔNG |  | default `0`; nhóm chỉ bán tại quầy: `BookingManager.ComposeInvoiceAsync` từ chối khi đặt online ("requires an ID check and can only be bought at the counter"), CinemaUser ẩn đi, bán tại quầy thì cho phép |
| IdCheckMessage | `nvarchar(1000)` | CÓ |  | sửa được trong hộp thoại nhóm khách của CinemaAdmin và được trả về cùng bảng giá suất chiếu, nhưng không app nào hiển thị: nhóm cần kiểm tra giấy tờ thì không mua online được, còn quầy không hiện thông báo nào |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`), `SeatTypeId` → `SeatType` (`Restrict`)

**Chỉ mục:** `IX_PatronCategory_TheaterId` (TheaterId); `IX_PatronCategory_SeatTypeId` (SeatTypeId); `IX_PatronCategory_TheaterId_Name_SeatTypeId` (TheaterId, Name, SeatTypeId) — duy nhất

Điều hướng `RoomTypePrices`.

### RoomTypePatronCategoryPrice (giá ghi đè / danh sách cho phép theo RoomType)
Giá ghi đè và danh sách cho phép theo RoomType cho một nhóm khách. Không có dòng nào = RoomType đó không đặt được gì.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| RoomTypeId | `uniqueidentifier` | KHÔNG | FK → `RoomType`, U | `Restrict` |
| PatronCategoryId | `uniqueidentifier` | KHÔNG | FK → `PatronCategory`, U | `Cascade` |
| Price | `float` | KHÔNG |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `RoomTypeId` → `RoomType` (`Restrict`), `PatronCategoryId` → `PatronCategory` (`Cascade`)

**Chỉ mục:** `IX_RoomTypePatronCategoryPrice_PatronCategoryId` (PatronCategoryId); `IX_RoomTypePatronCategoryPrice_RoomTypeId_PatronCategoryId` (RoomTypeId, PatronCategoryId) — duy nhất

### TicketPrice (hệ số theo khung giờ / thứ trong tuần)
Hệ số nhân vào giá gốc cho tổ hợp (rạp, hạng phòng, khung giờ, thứ trong tuần).

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater`, U | `Cascade` |
| RoomTypeId | `uniqueidentifier` | KHÔNG | FK → `RoomType`, U | `Restrict` |
| TimeSlotId | `uniqueidentifier` | KHÔNG | FK → `TimeSlot`, U | `Restrict` |
| DayOfWeek | `int` | KHÔNG | U | 0 = Chủ nhật … 6 = Thứ bảy |
| PriceMultiplier | `float` | KHÔNG |  | default `1`; nhân vào giá gốc |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`), `RoomTypeId` → `RoomType` (`Restrict`), `TimeSlotId` → `TimeSlot` (`Restrict`)

**Chỉ mục:** `IX_TicketPrice_RoomTypeId` (RoomTypeId); `IX_TicketPrice_TimeSlotId` (TimeSlotId); `IX_TicketPrice_TheaterId_RoomTypeId_TimeSlotId_DayOfWeek` (TheaterId, RoomTypeId, TimeSlotId, DayOfWeek) — duy nhất

### TimeSlot
Khung giờ có tên trong ngày (chuỗi `"HH:mm"`), theo từng rạp, dùng bởi `TicketPrice` và phần ghi đè ngày lễ.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater` | `Cascade` |
| Name | `nvarchar(100)` | KHÔNG |  |  |
| StartTime | `nvarchar(5)` | KHÔNG |  | chuỗi `"HH:mm"` |
| EndTime | `nvarchar(5)` | KHÔNG |  | chuỗi `"HH:mm"` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`)

**Chỉ mục:** `IX_TimeSlot_TheaterId` (TheaterId)

### Holiday
Một ngày lễ toàn hệ thống và hệ số giá mặc định của nó.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(max)` | KHÔNG |  |  |
| Date | `date` | KHÔNG |  |  |
| PriceMultiplier | `float` | KHÔNG |  | hệ số **mặc định** của ngày lễ; phần ghi đè theo khung giờ nằm ở `HolidayTimeSlotPrice` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

Không có `TheaterId` — ngày lễ là toàn hệ thống. `Date` không duy nhất, nên hai ngày lễ có thể trùng ngày và luồng đặt vé lấy dòng khớp đầu tiên.

### HolidayTimeSlotPrice
Ghi đè `Holiday.PriceMultiplier` theo từng khung giờ.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| HolidayId | `uniqueidentifier` | KHÔNG | FK → `Holiday`, U | `Cascade` |
| TimeSlotId | `uniqueidentifier` | KHÔNG | FK → `TimeSlot`, U | `Cascade` |
| PriceMultiplier | `float` | KHÔNG |  | default `1`; ghi đè `Holiday.PriceMultiplier` cho các suất bắt đầu trong khung giờ đó vào ngày lễ |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `HolidayId` → `Holiday` (`Cascade`), `TimeSlotId` → `TimeSlot` (`Cascade`)

**Chỉ mục:** `IX_HolidayTimeSlotPrice_TimeSlotId` (TimeSlotId); `IX_HolidayTimeSlotPrice_HolidayId_TimeSlotId` (HolidayId, TimeSlotId) — duy nhất

`TimeSlot` thuộc về một rạp, nên mỗi dòng ngầm định chỉ áp cho rạp của khung giờ đó. Xóa ngày lễ hoặc khung giờ sẽ xóa các dòng của nó. Không có chiều hạng phòng: một hệ số cho mỗi khung giờ, áp cho mọi hạng phòng.

## 4. Khuyến mãi / Tích điểm (Promotions / Loyalty)

### PromotionProgram (entity khuyến mãi/định giá duy nhất)
Entity khuyến mãi/định giá duy nhất: vừa hiển thị thẻ chương trình, vừa định giá theo mã hoặc tự động áp dụng. Một chương trình được kích hoạt bởi đúng một trong hai: `Code` (khách nhập) **xor** `AutoApply = true`, kiểm tra trong `PromotionProgramManager.ValidateAsync`.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Title | `nvarchar(200)` | KHÔNG |  |  |
| Summary | `nvarchar(500)` | CÓ |  |  |
| BannerUrl | `nvarchar(max)` | CÓ |  |  |
| CampaignId | `uniqueidentifier` | CÓ | FK → `PromotionCampaign` | `SetNull`; nhóm/bộ lọc hiển thị cho khách, không bắt buộc |
| Mechanic | `int` | KHÔNG |  | default `0`; `PromotionMechanic`: Info=0 / FixedPrice=1 / PercentOff=2 |
| PercentOff | `float` | CÓ |  | bắt buộc khi và chỉ khi `Mechanic = PercentOff`, trong khoảng (0, 100] |
| Eligibility | `int` | KHÔNG |  | default `0`; `PromotionEligibility`: Everyone=0 / Members=1 / StudentOrTeacher=2 / AgeLimit=3 |
| MinMemberShipId | `uniqueidentifier` | CÓ | FK → `MemberShip` | `Restrict`; bắt buộc khi và chỉ khi `Eligibility = Members` |
| MaxAge | `int` | CÓ |  | bắt buộc khi và chỉ khi `Eligibility = AgeLimit` |
| StartDate | `datetime` | KHÔNG |  |  |
| EndDate | `datetime` | KHÔNG |  |  |
| ExcludeHolidays | `bit` | KHÔNG |  | default `0`; bỏ qua các ngày có trong `Holiday` |
| AllowedChannelsMask | `int` | CÓ |  | bitmask của `SalesChannel`; null = mọi kênh |
| MaxTicketsPerTransaction | `int` | CÓ |  |  |
| TermsText | `nvarchar(2000)` | CÓ |  |  |
| DisplayOrder | `int` | KHÔNG |  | default `0` |
| IsPublished | `bit` | KHÔNG |  | default `0` |
| AutoApply | `bit` | KHÔNG |  | default `0`; yêu cầu `Mechanic != Info`, `Eligibility` thuộc (Everyone, Members) và `Code` null |
| Code | `nvarchar(50)` | CÓ | U | mã khách nhập, duy nhất khi có giá trị (index duy nhất có lọc `WHERE [Code] IS NOT NULL`) — loại trừ lẫn nhau với `AutoApply` |
| MaxUsage | `int` | CÓ |  | giới hạn số lượt dùng; null = không giới hạn |
| UsedCount | `int` | KHÔNG |  | default `0`; một lượt được giữ chỗ bằng lệnh UPDATE có điều kiện nguyên tử, chỉ khi còn dưới `MaxUsage`, lúc tạo hóa đơn trỏ tới chương trình này — bất kể kích hoạt bằng cách nào — và được trả lại khi hóa đơn đó bị hủy, hết hạn hoặc bị xóa khi còn Pending |
| MaxDiscountAmount | `float` | CÓ |  | giới hạn *tổng* phần tiết kiệm trên từng đơn vị (sau `ComputeProgramSaving`, khi chương trình đã được chọn) |
| MovieId | `uniqueidentifier` | CÓ | FK → `Movie` | `SetNull`; phạm vi theo phim, không bắt buộc |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `MinMemberShipId` → `MemberShip` (`Restrict`), `MovieId` → `Movie` (`SetNull`), `CampaignId` → `PromotionCampaign` (`SetNull`)

**Chỉ mục:** `IX_PromotionProgram_IsPublished_EndDate` (IsPublished, EndDate); `IX_PromotionProgram_MinMemberShipId` (MinMemberShipId); `IX_PromotionProgram_Code` (Code) — duy nhất, có lọc `WHERE [Code] IS NOT NULL`; `IX_PromotionProgram_MovieId` (MovieId); `IX_PromotionProgram_CampaignId` (CampaignId)

`Invoice.PromotionProgramId` là cột nguồn giá duy nhất mà code ghi (`Invoice.DiscountId` không được dùng — xem `Invoice`). Phạm vi rạp/ngày/giờ được thể hiện qua `Schedules`, không phải bằng cột ở đây. Điều hướng `Prices`, `Schedules`.

### PromotionCampaign (nhóm có tên do admin quản lý, ví dụ "C'Student", "Happy Hour")
Nhóm chương trình hiển thị cho khách; điều khiển các tab lọc trên trang Khuyến mãi.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Name | `nvarchar(100)` | KHÔNG | U |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_PromotionCampaign_Name` (Name) — duy nhất

Entity, cấu hình và bảng đều tồn tại, nhưng `CinemaContext` **không có `DbSet`** cho nó (41 `DbSet` so với 42 entity); EF chỉ chạm tới nó qua `HasOne(Campaign)` trong `PromotionProgramConfiguration`. Được quản lý bằng màn hình CRUD riêng (Danh mục ▸ Chiến dịch khuyến mãi) thay vì enum cố định, nên thêm nhóm chiến dịch mới không cần sửa code.

### PromotionProgramPrice
Giá trọn gói chương trình áp cho tổ hợp (định dạng chiếu, loại ghế); `NULL` = áp cho mọi giá trị.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| PromotionProgramId | `uniqueidentifier` | KHÔNG | FK → `PromotionProgram`, U | `Cascade` |
| ProjectionForm | `int` | CÓ | U | null = mọi định dạng |
| SeatKind | `int` | CÓ | U | null = mọi loại ghế |
| Price | `float` | KHÔNG |  | default `0`; giá trọn gói |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `PromotionProgramId` → `PromotionProgram` (`Cascade`)

**Chỉ mục:** `IX_PromotionProgramPrice_PromotionProgramId_ProjectionForm_SeatKind` (PromotionProgramId, ProjectionForm, SeatKind) — duy nhất

### PromotionProgramSchedule
Chương trình áp ở đâu và khi nào. Không có dòng nào = áp mọi nơi, mọi lúc.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| PromotionProgramId | `uniqueidentifier` | KHÔNG | FK → `PromotionProgram` | `Cascade` |
| TheaterId | `uniqueidentifier` | CÓ | FK → `Theater` | `Restrict`; null = mọi rạp |
| DaysOfWeekMask | `int` | CÓ |  | bitmask các thứ trong tuần; null = mọi ngày |
| StartTimeOfDay | `time` | CÓ |  | null = mọi giờ |
| EndTimeOfDay | `time` | CÓ |  | null = mọi giờ |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `PromotionProgramId` → `PromotionProgram` (`Cascade`), `TheaterId` → `Theater` (`Restrict`)

**Chỉ mục:** `IX_PromotionProgramSchedule_PromotionProgramId` (PromotionProgramId); `IX_PromotionProgramSchedule_TheaterId` (TheaterId)

### SplashBanner
Banner quảng cáo toàn màn hình hiển thị trên app khách giữa hai mốc ngày.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Title | `nvarchar(200)` | KHÔNG |  |  |
| ImageUrl | `nvarchar(500)` | KHÔNG |  |  |
| LinkUrl | `nvarchar(500)` | CÓ |  |  |
| StartDate | `datetime` | KHÔNG |  | chỉ phần ngày, bao gồm cả mốc |
| EndDate | `datetime` | KHÔNG |  | chỉ phần ngày, bao gồm cả mốc |
| IsPublished | `bit` | KHÔNG |  | default `0` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_SplashBanner_IsPublished_EndDate` (IsPublished, EndDate)

Không FK, không navigation. Trạng thái "đang hiệu lực" được tính theo ngày địa phương Việt Nam, không lưu trong DB.

### LoyaltySetting
Tỉ lệ tích và đổi điểm theo từng rạp. Rạp không có dòng nào dùng mặc định 1000 / 10 (1.000 VND = 1 điểm; 100 điểm = 1.000 VND).

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | U | mỗi rạp một dòng; không có dòng toàn hệ thống |
| PointsPerUnit | `int` | KHÔNG |  | số VND chi tiêu để được 1 điểm |
| PointValueVnd | `int` | KHÔNG |  | giá trị VND của 1 điểm khi đổi |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_LoyaltySetting_TheaterId` (TheaterId) — duy nhất

## 5. Đặt vé / Hóa đơn / Thanh toán (Booking / Invoicing / Payments)

### Invoice (đầu đơn hàng / đặt vé)
Đầu của một đơn hàng — đặt online hoặc bán tại quầy — với số tiền, trạng thái thanh toán, nguồn khuyến mãi và trạng thái nhận đồ ăn.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khai báo lại bằng `new Guid Id` |
| Code | `nvarchar(50)` | KHÔNG | U |  |
| UserId | `uniqueidentifier` | CÓ | FK → `User` | `Restrict`; null = khách vãng lai mua tại quầy (xem `SoldByUserId`) |
| TotalAmount | `float` | KHÔNG |  | kiểu cột `float` |
| DiscountAmount | `float` | KHÔNG |  | kiểu cột `float` |
| FinalAmount | `float` | KHÔNG |  | kiểu cột `float` |
| Status | `int` | KHÔNG |  | `InvoiceStatus`: Pending=0 / Paid=1 / Cancelled=2 / Failed=3 (4 dành riêng, không bao giờ dùng lại) |
| PaymentMethod | `nvarchar(max)` | CÓ |  |  |
| PaymentReference | `nvarchar(max)` | CÓ |  |  |
| PaidAt | `datetime` | CÓ |  |  |
| PointsRedeemed | `int` | KHÔNG |  | default `0`; giữ chỗ lúc tạo, hoàn lại khi hủy hoặc hết hạn |
| DiscountId | `uniqueidentifier` | CÓ |  | **cột không dùng**: có trong `create_db.sql` và trên entity, nhưng EF bỏ qua (`InvoiceConfiguration` `b.Ignore`), không có FK và không code nào ghi vào |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |
| TheaterId | `uniqueidentifier` | CÓ | FK → `Theater` | `Restrict`; FK bóng; chỉ null ở các dòng có trước khi thêm cột |
| Channel | `int` | KHÔNG |  | default `0`; `SalesChannel`: Online=0 / Counter=1 |
| SoldByUserId | `uniqueidentifier` | CÓ |  | nhân viên bán tại quầy; không có FK |
| CashDrawerSessionId | `uniqueidentifier` | CÓ |  | không có FK. **Không dùng**: không code nào đọc hay ghi (không có ngăn kéo tiền hay chốt ca) |
| PromotionProgramId | `uniqueidentifier` | CÓ | FK → `PromotionProgram` | `SetNull`; nguồn giá cho mọi hóa đơn đã dùng chương trình (theo mã hoặc tự động) |
| FoodHandedOverAt | `datetime` | CÓ |  | chỉ được đóng dấu ở bước chuyển sang HandedOver của bán tại quầy |
| FoodHandedOverByUserId | `uniqueidentifier` | CÓ |  | chỉ được đóng dấu ở bước chuyển sang HandedOver của bán tại quầy; không có FK |
| FoodStatus | `int` | KHÔNG |  | default `0`; `FoodOrderStatus`: None=0 / Pending=1 / Preparing=2 / Ready=3 / HandedOver=4 / Cancelled=5. Code đặt `Pending` lúc tạo nếu đơn có đồ ăn (`None` nếu không), `HandedOver` khi bán tại quầy và `Cancelled` khi hủy hoặc hết hạn; `Preparing` và `Ready` không bao giờ được đặt |
| ExchangedFromInvoiceId | `uniqueidentifier` | CÓ |  | hóa đơn mà dòng này thay thế trong một lần đổi vé tại quầy; không có FK |

**Quan hệ:** `UserId` → `User` (`Restrict`), `TheaterId` → `Theater` (`Restrict`), `PromotionProgramId` → `PromotionProgram` (`SetNull`)

**Chỉ mục:** `IX_Invoice_Code` (Code) — duy nhất; `IX_Invoice_UserId` (UserId, CreationTime DESC); `IX_Invoice_Status_CreationTime` (Status, CreationTime); `IX_Invoice_CreationTime` (CreationTime DESC, Id); `IX_Invoice_Status_PaidAt` (Status, PaidAt) — `INCLUDE ([FinalAmount])`; `IX_Invoice_PromotionProgramId` (PromotionProgramId); `IX_Invoice_TheaterId_PaidAt` (TheaterId, PaidAt); `IX_Invoice_ExchangedFromInvoiceId` (ExchangedFromInvoiceId) — có lọc `WHERE [ExchangedFromInvoiceId] IS NOT NULL`

**Không tồn tại entity hoàn tiền.** Hóa đơn bị hủy hoặc hết hạn chỉ hoàn lại điểm và tồn kho đồ ăn thông qua `InvoiceStatus.Cancelled`, không bao giờ tạo dòng hoàn tiền riêng. Giá trị 4 của `InvoiceStatus` và giá trị 4 của `AuditAction` là khoảng trống dành riêng (mục 9). Xem [`../01-business/business-rules.md`](../01-business/business-rules.md). Điều hướng `InvoiceTickets`, `InvoiceFoodAndDrinks`, `Payments`.

### InvoiceTicket (một ghế đã bán; không có `Id` riêng)
Một ghế đã bán, với giá và nhóm khách đóng băng tại thời điểm bán, kèm mã QR và trạng thái soát vé.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| InvoiceId | `uniqueidentifier` | KHÔNG | PK, FK → `Invoice` | `Cascade` |
| ShowTimeId | `uniqueidentifier` | KHÔNG | PK, FK → `ShowTimeRoom`, U | `Restrict` |
| RoomId | `uniqueidentifier` | KHÔNG | PK, FK → `ShowTimeRoom`, U | `Restrict` |
| SeatId | `uniqueidentifier` | KHÔNG | PK, FK → `Seat`, U | `Restrict` |
| Price | `float` | KHÔNG |  |  |
| PatronCategoryId | `uniqueidentifier` | CÓ |  | **không có FK** — ảnh chụp nhóm khách đã bán |
| PatronCategoryName | `nvarchar(100)` | CÓ |  | ảnh chụp, đóng băng lúc bán |
| PatronDiscountPercent | `float` | KHÔNG |  | default `0`; ảnh chụp, đóng băng lúc bán |
| QrCode | `nvarchar(64)` | CÓ |  | một GUID 32 ký tự; index có lọc và **không** duy nhất, vì các dòng cũ không bảo đảm khác nhau |
| IsUsed | `bit` | KHÔNG |  | đặt bởi thao tác soát vé |
| IsActive | `bit` | KHÔNG |  | default `1`; false = đã hủy/đã đổi; index chống đặt trùng chỉ tính các dòng đang hoạt động |
| UsedAt | `datetime` | CÓ |  |  |
| UsedByUserId | `uniqueidentifier` | CÓ |  | nhân viên đã quét vé; không có FK |
| SeatLabel | `nvarchar(16)` | CÓ |  | đóng băng lúc bán, không bao giờ tính lại |

**Quan hệ:** `InvoiceId` → `Invoice` (`Cascade`), `SeatId` → `Seat` (`Restrict`), `ShowTimeId` → `ShowTimeRoom` (`Restrict`), `RoomId` → `ShowTimeRoom` (`Restrict`)

**Chỉ mục:** `IX_InvoiceTicket_SeatId` (SeatId); `IX_InvoiceTicket_ShowTimeId_RoomId` (ShowTimeId, RoomId); `IX_InvoiceTicket_ActiveSeat` (ShowTimeId, RoomId, SeatId) — duy nhất, có lọc `WHERE [IsActive] = 1`; `IX_InvoiceTicket_QrCode` (QrCode) — có lọc `WHERE [QrCode] IS NOT NULL`

**Bất biến then chốt:** index duy nhất có lọc trên (ShowTimeId, RoomId, SeatId) `WHERE IsActive = 1` là lá chắn duy nhất ở tầng DB chống đặt trùng ghế giữa nhiều tiến trình.

### InvoiceFoodAndDrink (bảng nối, không có `Id` riêng)
Một dòng đồ ăn/uống của đơn hàng.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| InvoiceId | `uniqueidentifier` | KHÔNG | PK, FK → `Invoice` | `Cascade` |
| FoodAndDrinkId | `uniqueidentifier` | KHÔNG | PK, FK → `FoodAndDrink` | `Restrict` |
| Quantity | `int` | KHÔNG |  |  |
| UnitPrice | `float` | KHÔNG |  |  |
| TotalPrice | `float` | KHÔNG |  |  |

**Quan hệ:** `FoodAndDrinkId` → `FoodAndDrink` (`Restrict`), `InvoiceId` → `Invoice` (`Cascade`)

**Chỉ mục:** `IX_InvoiceFoodAndDrink_FoodAndDrinkId` (FoodAndDrinkId)

### InvoicePayment (một dòng thanh toán)
Một dòng thanh toán của đơn hàng; một đơn có thể được trả bằng nhiều dòng.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| InvoiceId | `uniqueidentifier` | KHÔNG | FK → `Invoice` | `Cascade` |
| Method | `int` | KHÔNG |  | `PaymentTender`: Cash=0 / Card=1 / QrWallet=2 / Points=4 / Online=5 (3 dành riêng, không bao giờ dùng lại) |
| Amount | `float` | KHÔNG |  |  |
| TenderedAmount | `float` | CÓ |  | chỉ với tiền mặt |
| ChangeAmount | `float` | CÓ |  | chỉ với tiền mặt |
| Reference | `nvarchar(100)` | CÓ |  |  |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `InvoiceId` → `Invoice` (`Cascade`)

**Chỉ mục:** `IX_InvoicePayment_InvoiceId` (InvoiceId)

## 6. Danh mục / Kho (Catalog / Inventory)

### FoodAndDrink
Một mặt hàng hoặc combo bán tại một rạp, kèm phần theo dõi tồn kho tùy chọn.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG | FK → `Theater` | `Cascade` |
| Name | `nvarchar(200)` | KHÔNG |  |  |
| Price | `float` | KHÔNG |  |  |
| ImageUrl | `nvarchar(max)` | CÓ |  |  |
| Description | `nvarchar(max)` | CÓ |  |  |
| IsAvailable | `bit` | KHÔNG |  |  |
| TrackInventory | `bit` | KHÔNG |  | default `0`; false = bán mà không kiểm soát tồn kho |
| QuantityOnHand | `int` | KHÔNG |  | default `0`; số dư lũy kế của `StockMovement`; ràng buộc CHECK `>= 0` |
| LowStockThreshold | `int` | KHÔNG |  | default `0`; **không dùng** — không endpoint nào đọc |
| TargetStockLevel | `int` | KHÔNG |  | default `0`; **không dùng**; 0 = chưa đặt |
| Kind | `int` | KHÔNG |  | default `0` — `ProductKind`: 0 Food, 1 Drink, 2 Combo, 3 Merchandise (quà lưu niệm). Một cột phân loại duy nhất, thay cho cặp `IsCombo` + `IsDrink` cũ vốn không diễn đạt được nhóm thứ tư và cho phép trạng thái vô nghĩa cả hai cùng true. `Combo` chỉ do `SaveComboComposition` ghi; các endpoint tạo/sửa danh mục từ chối giá trị này. Quầy và trang đặt vé của khách nhóm danh mục theo cột này. |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `TheaterId` → `Theater` (`Cascade`)

**Chỉ mục:** `IX_FoodAndDrink_TheaterId` (TheaterId)

**Ràng buộc CHECK:** `CK_FoodAndDrink_QuantityOnHand: ([QuantityOnHand] >= 0)`

`LowStockThreshold` và `TargetStockLevel` không được dùng — không endpoint nào đọc chúng (không có cảnh báo sắp hết hàng). Điều hướng `InvoiceFoodAndDrinks`, `ComboItems`.

### ComboItem
Một thành phần của mặt hàng combo.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| ComboId | `uniqueidentifier` | KHÔNG | FK → `FoodAndDrink`, U | `Cascade`; combo |
| ComponentId | `uniqueidentifier` | KHÔNG | FK → `FoodAndDrink`, U | `Restrict`; mặt hàng nằm trong combo |
| Quantity | `int` | KHÔNG |  | ràng buộc CHECK `> 0` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `ComboId` → `FoodAndDrink` (`Cascade`), `ComponentId` → `FoodAndDrink` (`Restrict`)

**Chỉ mục:** `IX_ComboItem_ComboId_ComponentId` (ComboId, ComponentId) — duy nhất; `IX_ComboItem_ComponentId` (ComponentId)

**Ràng buộc CHECK:** `CK_ComboItem_Quantity: ([Quantity] > 0)`; `CK_ComboItem_NotSelf: ([ComboId] <> [ComponentId])`

### StockMovement (sổ cái chỉ ghi thêm)
Sổ cái kho chỉ ghi thêm; `QuantityOnHand` là số dư lũy kế mà sổ này giải thích.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| FoodAndDrinkId | `uniqueidentifier` | KHÔNG | FK → `FoodAndDrink` | `Restrict` |
| TheaterId | `uniqueidentifier` | KHÔNG |  | phi chuẩn hóa, không có FK |
| Type | `int` | KHÔNG |  | `StockMovementType`: Receive=0 / Sale=1 / SaleReversal=2 / Adjust=3 / Waste=4 |
| Quantity | `int` | KHÔNG |  | **có dấu** — chiều tăng/giảm nằm ở đây, không ở `Type` |
| ReasonCode | `int` | CÓ |  | `StockReasonCode`; chỉ dùng với Adjust và Waste |
| Reason | `nvarchar(500)` | CÓ |  |  |
| InvoiceId | `uniqueidentifier` | CÓ |  | không có FK |
| StoragePlanId | `uniqueidentifier` | CÓ |  | không có FK; chưa có nơi nào ghi |
| UserId | `uniqueidentifier` | CÓ |  | null = hệ thống hoặc tiến trình dọn hóa đơn hết hạn |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Quan hệ:** `FoodAndDrinkId` → `FoodAndDrink` (`Restrict`)

**Chỉ mục:** `IX_StockMovement_FoodAndDrinkId_CreationTime` (FoodAndDrinkId, CreationTime); `IX_StockMovement_TheaterId_CreationTime` (TheaterId, CreationTime); `IX_StockMovement_InvoiceId` (InvoiceId)

Hiện được ghi bởi `Sale` (đặt vé), `SaleReversal` (`FoodStockRestorer`) và `Adjust` (`FoodAndDrinkManager.SetStockAsync`, phần kiểm kê của admin, `ReasonCode` = `OpeningBalance` / `StockCountCorrection`). `upgrade_db.sql` cũng ghi một dòng `Adjust`/`OpeningBalance` +50 cho mỗi mặt hàng đơn lẻ có theo dõi tồn đã tồn tại (bỏ qua combo, mặt hàng đã có dòng sổ cái, và mặt hàng tạo từ 2026-12-22 trở đi). `Receive`, `Waste` và `StoragePlanId` chưa có nơi nào ghi.

## 7. Nhân viên / Vận hành (Staff / Operations)

### Incident
Sự cố vận hành do nhân viên báo, có thể khóa một ghế hoặc một phòng.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | KHÔNG |  | cột thường, không FK |
| RoomId | `uniqueidentifier` | CÓ |  | cột thường, không FK |
| SeatId | `uniqueidentifier` | CÓ |  | cột thường, không FK |
| ShowTimeId | `uniqueidentifier` | CÓ |  | cột thường, không FK |
| Category | `int` | KHÔNG |  | `IncidentCategory` |
| Severity | `int` | KHÔNG |  | `IncidentSeverity`, mặc định Medium |
| Status | `int` | KHÔNG |  | `IncidentStatus`, mặc định Open |
| Title | `nvarchar(200)` | KHÔNG |  |  |
| Description | `nvarchar(2000)` | CÓ |  |  |
| ReportedByUserId | `uniqueidentifier` | KHÔNG |  |  |
| ResolvedByUserId | `uniqueidentifier` | CÓ |  |  |
| ResolvedAt | `datetime` | CÓ |  |  |
| ResolutionNote | `nvarchar(1000)` | CÓ |  |  |
| BlocksSeat | `bit` | KHÔNG |  | default `0`; ghế ngừng bán được khi sự cố còn mở |
| BlocksRoom | `bit` | KHÔNG |  | default `0`; phòng ngừng bán được khi sự cố còn mở |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_Incident_TheaterId_Status_CreationTime` (TheaterId, Status, CreationTime)

Cố ý không có FK — dòng dữ liệu vẫn tồn tại khi các dòng nó tham chiếu bị xóa.

## 8. Kiểm toán / Thông báo / Khác (Audit / Notifications / Misc)

### AuditLog (chỉ ghi thêm, cố ý không có FK)
Vết kiểm toán chỉ ghi thêm cho các thao tác nhạy cảm của nhân viên/admin. Một bảng cho mọi tính năng (cột phân loại type/action), không bao giờ tạo bảng riêng cho từng tính năng.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| TheaterId | `uniqueidentifier` | CÓ |  |  |
| ActorUserId | `uniqueidentifier` | KHÔNG |  |  |
| ApproverUserId | `uniqueidentifier` | CÓ |  |  |
| Action | `int` | KHÔNG |  | `AuditAction` — chỉ thêm, không bao giờ đánh số lại (mục 9) |
| EntityType | `nvarchar(100)` | KHÔNG |  | cột phân loại, ghi bằng `nameof(X)` |
| EntityId | `uniqueidentifier` | CÓ |  |  |
| Amount | `float` | CÓ |  |  |
| ReasonCode | `int` | CÓ |  | `StaffReasonCode` |
| Reason | `nvarchar(500)` | CÓ |  |  |
| DataJson | `nvarchar(max)` | CÓ |  | payload tự do; cấu trúc theo từng action liệt kê ở mục 9 |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_AuditLog_TheaterId_CreationTime` (TheaterId, CreationTime); `IX_AuditLog_ActorUserId_CreationTime` (ActorUserId, CreationTime); `IX_AuditLog_CreationTime` (CreationTime DESC, Id DESC)

Cố ý không có FK.

### ReminderLog
Mỗi dòng là một nhắc lịch chiếu đã gửi cho một người dùng — khóa chống gửi trùng qua các lần khởi động lại tiến trình.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| UserId | `uniqueidentifier` | KHÔNG | U | khóa chống trùng cùng với `ShowTimeId` |
| ShowTimeId | `uniqueidentifier` | KHÔNG | U | khóa chống trùng cùng với `UserId` |
| SentAt | `datetime` | KHÔNG |  | thời điểm gửi nhắc |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_ReminderLog_UserId_ShowTimeId` (UserId, ShowTimeId) — duy nhất

### Template (email / SMS)
Mẫu email hoặc SMS, điền qua placeholder `{{Token}}`.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Code | `nvarchar(100)` | KHÔNG | U | khóa tra cứu, không đổi |
| Name | `nvarchar(200)` | KHÔNG |  |  |
| Channel | `int` | KHÔNG |  | `TemplateChannel`: Email=1 / Sms=2 |
| Subject | `nvarchar(500)` | CÓ |  | chỉ với email |
| Body | `nvarchar(max)` | KHÔNG |  | điền qua placeholder `{{Token}}` |
| IsActive | `bit` | KHÔNG |  | default `1` |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

**Chỉ mục:** `IX_Template_Code` (Code) — duy nhất

### News
Một bài tin tức/blog trên trang khách.

| Trường | Kiểu | Null | Khóa | Ghi chú |
|---|---|---|---|---|
| Id | `uniqueidentifier` | KHÔNG | PK | default `NEWID()`; khóa thay thế (`BaseEntity.Id`, sinh ở client) |
| Title | `nvarchar(max)` | KHÔNG |  |  |
| Content | `nvarchar(max)` | KHÔNG |  |  |
| ThumbnailUrl | `nvarchar(max)` | CÓ |  |  |
| Author | `nvarchar(max)` | CÓ |  |  |
| IsPublished | `bit` | KHÔNG |  |  |
| PublishedAt | `datetime` | CÓ |  | đặt khi `IsPublished` chuyển sang true |
| CreationTime | `datetime` | KHÔNG |  | dấu thời gian (`BaseEntity`) |
| LastUpdatedTime | `datetime` | CÓ |  | dấu thời gian (`BaseEntity`) |

Chỉ dùng quy ước EF, không có file `Configurations/` riêng.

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

## 11. Các script SQL trong `cinemabe/sql/`

| Script | Làm gì |
|---|---|
| `create_db.sql` | Toàn bộ schema của một database mới. |
| `upgrade_db.sql` | Các khối idempotent đưa database đang có về cùng schema. Cả hai phải mô tả cùng một hình dạng cuối (xem `AGENTS.md`). |
| `insert_db.sql` | Danh mục demo: rạp, phòng, ghế, phim, suất chiếu, đồ ăn thức uống, giá. |
| `seed_merchandise.sql` | Thêm cho mọi rạp ba món quà lưu niệm (`ProductKind.Merchandise`) với theo dõi tồn kho bật sẵn và tồn ban đầu 50 mỗi món (`@OpeningStock`, `@ActiveTheatersOnly` ở đầu file). Chạy lại được: không chèn trùng cặp `(rạp, tên)`, không ghi đè số tồn mà người vận hành đang quản lý, và chỉ bật theo dõi cho dòng đang tắt. Mọi số lượng script ghi đều kèm một movement `Adjust` riêng — `OpeningBalance` cho món chưa có sổ cái, `StockCountCorrection` khi đã có — nên `QuantityOnHand` không bao giờ đổi mà thiếu dòng `StockMovement`. |
| `tests/run-upgrade-harness.sh` | Dựng database schema cũ, chạy `upgrade_db.sql` hai lần và kiểm tra kết quả (job CI `db-upgrade`). |

Chạy chúng với `sqlcmd -f 65001`, nếu không các literal `N'...'` tiếng Việt sẽ bị hỏng.

## 12. Tránh nhiều đường cascade

SQL Server từ chối nhiều đường cascade tới cùng một bảng. Ở bất kỳ nơi nào hai FK trên một dòng nối/dòng con có thể cùng cascade từ một tổ tiên chung, đúng một nhánh là `Restrict`/`NoAction` theo thiết kế: `PromotionProgramSchedule.TheaterId` (Restrict), `RoomTypePatronCategoryPrice.RoomTypeId` (Restrict). Đừng "sửa" chúng thành Cascade.

AgeRestriction, Holiday, MemberShip, MovieType, News và UserType không có file `Configurations/*.cs` riêng và dựa vào convention của EF (đã đối chiếu với `3-Data/Cinema.Data/Configurations/`). Cần chủ dự án cho biết: việc này có chủ đích hay không.
