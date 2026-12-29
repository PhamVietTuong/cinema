# Bảng thuật ngữ

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/00-overview/glossary.md)

> Mục đích: Các thuật ngữ nghiệp vụ và kỹ thuật được ánh xạ tới ý nghĩa và vị trí tương ứng trong code.
> Nguồn: E:\cinema\cinemabe\Cinema\3-Data\Cinema.Data.Entities, E:\cinema\cinemabe\Cinema\1-Service\Cinema.Service.WebApiHost\Services\PendingBookingReaper.cs, E:\cinema\CLAUDE.md
> Rà soát lần cuối: 2026-12-21

## Thuật ngữ nghiệp vụ / miền

| Thuật ngữ | Ý nghĩa | Code |
|---|---|---|
| Invoice | Phần đầu của đơn hàng/đặt vé (hóa đơn); mỗi giao dịch (đặt online hoặc bán tại quầy) một dòng. Vòng đời trạng thái: Pending → Paid/Cancelled/Failed. | `Cinema.Data.Entities/Entities/Invoice.cs`; DTO `InvoiceDTO`, `InvoiceAdminDTO` |
| InvoiceTicket | Một ghế đã bán trên một hóa đơn; khóa kép `(InvoiceId, ShowTimeId, RoomId, SeatId)`, không có `Id` riêng. `IsActive=false` khi hủy/hết hạn (xóa mềm). Unique filtered index trên các dòng đang hoạt động là chốt chặn chống đặt trùng ghế ở tầng DB. | `Cinema.Data.Entities/Entities/InvoiceTicket.cs` |
| InvoicePayment | Một dòng thanh toán (tender) trên hóa đơn (tiền mặt/thẻ/QR/điểm/online), qua enum `PaymentTender`. | `Cinema.Data.Entities/Entities/InvoicePayment.cs` |
| SeatLock | Khóa tư vấn (advisory) 5 phút trong bộ nhớ, cục bộ theo tiến trình, trên một ghế trong lúc thanh toán. Nằm trong `static ConcurrentDictionary` bên trong `SeatLockRegistry` (được gọi qua `BookingManager`); không tồn tại qua lần khởi động lại và không chia sẻ giữa các instance. Không phải cơ chế chống đặt trùng ghế thực sự — xem unique filtered index của InvoiceTicket. | `Cinema.Business/Managers/BookingManager.cs`; `BookingHub` (`/hubs/booking`) |
| PatronCategory | Nhóm đối tượng khách (patron category) — công cụ định giá + xác định điều kiện: mỗi dòng ứng với một (Theater, SeatKind-qua-SeatType, tên nhóm), vd Adult/Single. Không có dòng cho một loại ghế chính là toàn bộ quy tắc về điều kiện. | `Cinema.Data.Entities/Entities/PatronCategory.cs` |
| SeatType | Theo từng rạp, đúng hai loại `Single` + `Double`, được khóa theo enum `SeatKind` (khớp theo Kind, không bao giờ theo Name). | `Cinema.Data.Entities/Entities/SeatType.cs` |
| SeatKind | Enum: `Standard=0`, `Double=1`, `Aisle=2` (ô lối đi không đặt được, chỉ hợp lệ trên `Seat.Kind`, không bao giờ trên SeatType/PatronCategory). File nằm trong `Enums/` nhưng namespace là `Cinema.Data.Entities` (các enum anh em dùng `Cinema.Data.Enums`). | `Cinema.Data.Entities/Enums/SeatKind.cs` |
| MemberShip | Hạng tích điểm (loyalty tier): `Name`, `MinPoints`/`MaxPoints` (một khoảng điểm; không có giảm giá theo phần trăm). Cũng được `PromotionProgram.MinMemberShipId` tham chiếu như điều kiện hạng tối thiểu. | `Cinema.Data.Entities/Entities/MemberShip.cs` |
| PromotionProgram | Entity khuyến mãi/định giá duy nhất ("thẻ chiến dịch", kiểu Cinestar). Điều khiển trang khuyến mãi của CinemaUser và hạ giá khi thanh toán nếu được kích hoạt bởi đúng một trong `Code` (khách nhập) hoặc `AutoApply`. Đây là entity khuyến mãi/định giá duy nhất. | `Cinema.Data.Entities/Entities/PromotionProgram.cs` |
| Holiday | Hệ số giá theo ngày lịch trên toàn hệ thống (không có TheaterId) (mặc định 1.5), ghi đè hệ số theo thứ trong tuần của `TicketPrice` cho ngày đó. Hệ số này là mặc định của ngày lễ; một dòng `HolidayTimeSlotPrice` có thể đặt hệ số khác cho một khung giờ. | `Cinema.Data.Entities/Entities/Holiday.cs` |
| TicketPrice | Hệ số giá theo giờ trong ngày/thứ trong tuần, khóa theo (TheaterId, RoomTypeId, TimeSlotId, DayOfWeek). | `Cinema.Data.Entities/Entities/TicketPrice.cs` |
| ShowTimeRoom | Bảng nối giữa một ShowTime và Room nơi nó được chiếu; mang `BasePrice` (điều chỉnh thủ công cố định theo từng suất chiếu, không phải giá gốc của ghế). | `Cinema.Data.Entities/Entities/ShowTimeRoom.cs` |
| ComboItem | Một dòng thành phần của combo đồ ăn/thức uống (bảng nối giữa một dòng FoodAndDrink loại `Combo` và một dòng FoodAndDrink loại `Component`). Combo tự nó không giữ tồn kho — nó trừ tồn kho của các thành phần. | `Cinema.Data.Entities/Entities/ComboItem.cs` |
| ProductKind | Một dòng `FoodAndDrink` được bán dưới dạng gì: Food (0), Drink (1), Combo (2) hay Merchandise (3, quà lưu niệm). Một cột phân loại duy nhất, thay cho cặp cờ `IsCombo`+`IsDrink` trước đây. Combo chỉ được đặt qua `SaveComboComposition`. | `Cinema.Data.Entities/Enums/ProductKind.cs` |
| StockMovement | Sổ cái chỉ-chèn (insert-only) với số lượng có dấu cho tồn kho đồ ăn/thức uống; `FoodAndDrink.QuantityOnHand` chỉ bao giờ được đổi cùng với một dòng StockMovement (bất biến ở tầng ứng dụng). | `Cinema.Data.Entities/Entities/StockMovement.cs` |
| AuditLog | Bảng log dùng chung duy nhất cho mọi nhu cầu audit/log, phân biệt bằng enum `AuditAction`. Không có FK theo thiết kế — tồn tại được dù thứ nó tham chiếu bị xóa. | `Cinema.Data.Entities/Entities/AuditLog.cs` |
| Incident | Báo cáo sự cố vận hành (ghế/phòng/máy chiếu/âm thanh/an toàn/v.v.), không có FK theo thiết kế (như AuditLog). Có thể đánh dấu một ghế hoặc phòng ngừng bán (`BlocksSeat`/`BlocksRoom`). | `Cinema.Data.Entities/Entities/Incident.cs` |
| ReminderLog | Bảng chống trùng (`Unique(UserId, ShowTimeId)`) để job nhắc suất chiếu không gửi lại sau khi tiến trình khởi động lại. | `Cinema.Data.Entities/Entities/ReminderLog.cs` |
| Template | Mẫu thông báo email/SMS, được tra cứu bằng `Code` bất biến, render qua các placeholder `{{Token}}`. | `Cinema.Data.Entities/Entities/Template.cs`; `TemplateRenderer` |
| RoomType | Hạng chiếu thương mại theo từng rạp (Standard/IMAX/4DX/v.v.), mang phụ thu 3D và khoảng đệm giữa các suất. | `Cinema.Data.Entities/Entities/RoomType.cs` |
| PendingBookingReaper | Job nền riêng làm hết hạn các hóa đơn chưa thanh toán (Pending) và nhả ghế của chúng ở tầng DB — khác với bộ đếm SeatLock 5 phút trong bộ nhớ. Cửa sổ giữ cố định 15 phút (`_holdWindow`), chạy mỗi 1 phút (`_interval`), gọi `IBookingManager.ExpireStalePendingBookingsAsync(15m)` để hủy các hóa đơn Pending cũ, vô hiệu hóa vé, và hoàn lại điểm/tồn kho đồ ăn. | `Cinema.Service.WebApiHost/Services/PendingBookingReaper.cs` |

## Thuật ngữ kỹ thuật / hạ tầng

| Thuật ngữ | Ý nghĩa | Code |
|---|---|---|
| `PagingSearchDTO` | Dạng request chuẩn cho mọi endpoint danh sách/tìm kiếm (POST body); mang thông tin phân trang + một túi `Filters` chung đọc qua các extension method như `GetGuid("key")`. | `Cinema.Business.DTO/Requests/PagingSearchDTO.cs`; `Cinema.Business/Extensions/FilterExtensions.cs` |
| `DefaultSearchResults<T>` | Dạng response danh sách phân trang chuẩn do mọi endpoint tìm kiếm trả về, đi cặp với `PagingSearchDTO`. | `Cinema.Data.Entities/Entities/DefaultSearchResults.cs` |
| `IApplicationUnitOfWork` | Interface duy nhất mở ra mọi store (repository) có kiểu cùng các phương thức transaction; điểm nối mà các business manager dùng để chạm vào cơ sở dữ liệu. | `Cinema.Data.Contracts/IApplicationUnitOfWork.cs` |
| `BaseEntity` | Lớp cơ sở mà mọi entity kế thừa: `Id` kiểu Guid (do client sinh), `CreationTime`, `LastUpdatedTime`. `Invoice` và `User` khai báo lại `Id` qua `new` (cùng ngữ nghĩa). | `Cinema.Data.Entities/Entities/BaseEntity.cs` |
| `CatalogManager<T>` (**không** tồn tại) | Dù được nhắc trong các ghi chú cũ, **không có** lớp cơ sở generic `CatalogManager<T>` nào — mỗi catalog manager tự cài đặt cùng quy ước `GetQuery`/`FilterQuery`/`OrderQuery` + `PagingHelper` một cách độc lập. | `Cinema.Business/Managers/*.cs` |
| `ILog` / `LogProvider` | Lớp trừu tượng logging dựa trên Serilog, truy cập toàn cục qua `LogProvider.Current.Information(...)` và đăng ký bằng `services.AddFoundationLogging()`. Mọi thông điệp đều đi qua `LogSanitizer.Neutralize` trước (CR/LF và ký tự điều khiển trở thành chuỗi escape nhìn thấy được, dấu ngoặc nhọn được nhân đôi), nên các giá trị request được nội suy vào thông điệp không thể giả mạo dòng log. | `Cinema.Foundation/Logging/` |
| `ClaimsPrincipalExtensions.GetUserId()` | Cách chuẩn để controller đọc GUID của người dùng đã xác thực từ các claim JWT. | `Cinema.Service.WebApiHost` (extension method) |
| `RoleNames` | Lớp tĩnh ánh xạ các vai trò thô (`Admin`, `Customer`, `TheaterStaff`) sang các "nhóm vai trò" tổng hợp theo năng lực (vd `Sellers`, `GateKeepers`, `Approvers`) mà tất cả đều quy về `Admin` hoặc `Admin,TheaterStaff` — không có hệ thống quyền nhân viên chi tiết hơn. | `Cinema.Business.DTO/Auth/RoleNames.cs` |
| `API_BASE_URL` / `HUB_BASE_URL` | Các DI token của Angular được export từ `public-api.ts` của `CinemaLib` cho URL gốc của Web API và URL gốc của SignalR hub. | `cinemafe/projects/CinemaLib/src/public-api.ts` |
| `authGuard` / `adminGuard` | Các route guard của Angular được export từ `CinemaLib`, dùng trong cấu hình route của `CinemaUser`/`CinemaAdmin`. | `cinemafe/projects/CinemaLib` |
| `*ServiceAgent` | Lớp đầu ra NSwag đã hậu xử lý, bọc namespace được sinh ra cho từng nhóm API (Cinema/Identity/Payment) để các app Angular có thể import một lớp duy nhất. | `cinemafe/projects/CinemaLib/src/lib/services/*-http.service.ts` (được sinh tự động — không sửa tay) |

