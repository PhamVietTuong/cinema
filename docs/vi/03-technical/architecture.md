# Kiến trúc Backend

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/architecture.md)

> Mục đích: `cinemabe` được chia tầng như thế nào, một request đi từ đầu đến cuối ra sao, và cách nối dây cho xác thực/realtime/xử lý lỗi.
> Nguồn: `cinemabe/Cinema/**/*.csproj`, `1-Service/Cinema.Service.WebApiHost/Program.cs`, `2-Business/Cinema.Business/DependencyInjection.cs`, `2-Business/Cinema.Business/Managers/BookingManager.cs`, `3-Data/Cinema.Data/DependencyInjection.cs`, `3-Data/Cinema.Data/ApplicationUnitOfWork.cs`, `3-Data/Cinema.Data/Contexts/CinemaContext.cs`, `3-Data/Cinema.Data/Services/JwtTokenService.cs`, `1-Service/Cinema.Service.WebApiHost/{Controllers,Hubs,Middlewares,Services}/*`, `E:\cinema\CLAUDE.md`
> Rà soát lần cuối: 2026-12-21

## 1. Bốn tầng đánh số

Chiều phụ thuộc được ép buộc bằng tiền tố thư mục và bằng các `ProjectReference` thực tế (đã đối chiếu với mọi `.csproj` trong `cinemabe/Cinema`): một project chỉ được tham chiếu project cùng tầng hoặc tầng có số thấp hơn, và thường chỉ sâu hơn một tầng.

| # | Thư mục | Project | Vai trò |
|---|---|---|---|
| 1 | `1-Service/` | `Cinema.Service.WebApiHost` | Host ASP.NET Core 9 Web API. Controller, SignalR hub, middleware, background service, composition root `Program.cs`. |
| 1 | `1-Service/` | `Cinema.Service.Clients` | HTTP client do NSwag sinh ra (C# + Angular). Bản thân host không tham chiếu; được các client .NET khác dùng và được sao chép vào `cinemafe`. Không sửa tay. |
| 1 | `1-Service/Swagger/` | (không có project) | Ba tài liệu OpenAPI được xuất ra (`cinema.swagger.json`, `identity.swagger.json`, `payment.swagger.json`) mà bộ sinh NSwag (`Generator/*.nswag`) xuất trước khi build các client. |
| 1 | `1-Service/` | `Cinema.Service.WebApiHost.IntegrationTests` | Test chạy trong cùng process bằng `WebApplicationFactory<Program>` trên SQL Server thật; tham chiếu host. |
| 1 | `1-Service/` | `Cinema.Service.WebApiHost.Tests` | Test xUnit cho host (ví dụ `ControllerArchitectureTests.OnlyThreeControllersExist`). |
| 2 | `2-Business/` | `Cinema.Business.Contracts` | Mỗi file một interface `I*Manager`/`ITokenService`/gateway. Chỉ tham chiếu `Cinema.Data.Contracts` + `Cinema.Business.DTO`. |
| 2 | `2-Business/` | `Cinema.Business.DTO` | DTO nhóm theo domain (`Auth/`, `Booking/`, `BoxOffice/`, `Catalog/`, `Gate/`, `Invoices/`, `Loyalty/`, `Movies/`, `Operations/`, `Requests/`, `Staff/`, `Theaters/`, `Validation/`, cùng `UserDTO.cs` ở gốc). Chỉ tham chiếu `Cinema.Data.Entities`. |
| 2 | `2-Business/` | `Cinema.Business` | Cài đặt các manager, cổng thanh toán, dịch vụ thông báo, provider đánh giá bên ngoài. Được nối dây qua `AddBusiness()`. |
| 2 | `2-Business/` | `Cinema.Business.Tests` | Hai mục đích: `dotnet run` seed tài khoản dev, `dotnet test` chạy các bộ xUnit. Tham chiếu `Cinema.Business`, `Cinema.Business.DTO`, `Cinema.Data`, `Cinema.Data.Entities` và `Cinema.Data.Contracts`. |
| 3 | `3-Data/` | `Cinema.Data.Entities` | Entity POCO + enum. Không tham chiếu project nào ngoài chính EF Core. |
| 3 | `3-Data/` | `Cinema.Data.Contracts` | Interface store + `IApplicationUnitOfWork`. Tham chiếu `Cinema.Data.Entities`. |
| 3 | `3-Data/` | `Cinema.Data` | `CinemaContext`, `Configurations/` kiểu Fluent, `Stores/`, `ApplicationUnitOfWork`, `JwtTokenService`. Tham chiếu `Cinema.Data.Contracts` **và** `Cinema.Business.Contracts` (cho `ITokenService`) + `Cinema.Foundation`. |
| 4 | `4-Foundation/` | `Cinema.Foundation` | Lớp trừu tượng `ILog`/`LogProvider` dùng Serilog. Không tham chiếu bất kỳ project Cinema nào khác. |

Một điểm đáng chú ý (không có trong phần văn xuôi của AGENTS.md nhưng có thật trong các `.csproj`): `Cinema.Data` tham chiếu `Cinema.Business.Contracts` (để cài đặt `ITokenService`), nên tầng 3 vươn ngược một interface về tầng 2 — đây là một ngoại lệ hẹp, có chủ đích, chứ không phải lệnh cấm tuyệt đối chiều 3→2. Bản thân `Cinema.Service.WebApiHost` tham chiếu trực tiếp `Cinema.Business`, `Cinema.Data` và `Cinema.Foundation` (không chỉ "sâu hơn một tầng" theo quy ước) vì nó là composition root.

## 2. Sơ đồ phụ thuộc giữa các tầng

```mermaid
flowchart TB
    subgraph L1["1-Service"]
        Host["Cinema.Service.WebApiHost"]
        Clients["Cinema.Service.Clients (NSwag, generated)"]
    end
    subgraph L2["2-Business"]
        BizContracts["Cinema.Business.Contracts"]
        BizDTO["Cinema.Business.DTO"]
        Biz["Cinema.Business (Managers, Payments, Notifications)"]
    end
    subgraph L3["3-Data"]
        DataEntities["Cinema.Data.Entities"]
        DataContracts["Cinema.Data.Contracts"]
        Data["Cinema.Data (CinemaContext, Stores, UoW, JwtTokenService)"]
    end
    subgraph L4["4-Foundation"]
        Foundation["Cinema.Foundation (Logging)"]
    end

    Host --> Biz
    Host --> Data
    Host --> Foundation
    Biz --> BizContracts
    Biz --> BizDTO
    Biz --> DataContracts
    Biz --> Foundation
    BizContracts --> DataContracts
    BizContracts --> BizDTO
    BizDTO --> DataEntities
    DataContracts --> DataEntities
    Data --> DataContracts
    Data -. "ITokenService only" .-> BizContracts
    Data --> Foundation
```

Các góc nhìn system context, ERD, sequence từ đặt vé đến thanh toán, đặt vé đồng thời (hai khách, một ghế) và triển khai nằm trong [`diagrams.md`](diagrams.md).

## 3. Luồng request — controller → manager → store → EF Core → DB

1. **Controller** (`CinemaController`, `IdentityController` hoặc `PaymentController` — xem §5) nhận một POST, được bọc trong mẫu try/catch + `LogProvider.Current` dùng chung toàn repo (`"{GetType().Name}.{Method} being awakened…"` khi vào, `Fatal` + `HandleException` khi lỗi).
2. Controller gọi một `I*Manager` được inject (từ `Cinema.Business.Contracts`, được phân giải thành cài đặt `Cinema.Business.Managers.*` qua `AddBusiness()`).
3. Manager gọi `IApplicationUnitOfWork` (DI singleton-per-scope `ApplicationUnitOfWork`, `cinemabe/Cinema/3-Data/Cinema.Data/ApplicationUnitOfWork.cs`), nơi cung cấp mỗi entity một property `I*Store` có kiểu (được tạo sớm ngay trong constructor, ví dụ `MovieStore = new MovieStore(db)`), cùng `BeginTransactionAsync`/`CommitTransactionAsync`/`RollbackTransactionAsync`/`SaveChangesAsync`.
4. Mỗi store (`Cinema.Data/Stores/*`) bọc `GenericStore<T>` trên `CinemaContext` dùng chung (`DbContext` của EF Core), phát sinh các truy vấn LINQ-to-SQL Server.
5. `CinemaContext.OnModelCreating` áp dụng mọi `IEntityTypeConfiguration<T>` trong assembly (`Configurations/*.cs`) qua `ApplyConfigurationsFromAssembly`, rồi ghi đè toàn cục kiểu cột của mọi property `DateTime`/`DateTime?` thành `datetime` (không phải `datetime2` mặc định của EF) — đã xác nhận trong `CinemaContext.cs` dòng 107-114.
6. Manager ánh xạ entity sang DTO (`Cinema.Business.DTO`) và trả về controller, controller trả chúng làm body HTTP response (luôn là JSON 200/4xx/5xx; các endpoint danh sách trả `DefaultSearchResults<T>`).

Các thao tác ghi nhiều bước (ví dụ tạo booking, hết hạn) bọc các bước 3-5 trong `BeginTransactionAsync`/`CommitTransactionAsync` để đảm bảo tính nguyên tử — xem `BookingManager.CreateBookingAsync`/`ExpireStalePendingBookingsAsync` để biết hình mẫu tham chiếu.

## 4. SignalR

Hai hub, đều được map trong `Program.cs` (`app.MapHub<BookingHub>("/hubs/booking")`, `app.MapHub<StaffHub>("/hubs/staff")`):

| Hub | Route | Authorize | Mục đích |
|---|---|---|---|
| `BookingHub` | `/hubs/booking` | không cần để kết nối hoặc xem (kể cả khách); `[Authorize]` (mọi vai trò) trên `LockSeat`/`UnlockSeat` | Phát trực tiếp việc khóa ghế trong lúc thanh toán. Các method: `JoinRoom`, `LockSeat`, `UnlockSeat`; tự động nhả các khóa của một connection ở `OnDisconnectedAsync`. Dựa trên `IBookingManager.LockSeat/UnlockSeat/IsSeatLocked/ReleaseConnectionLocks` — các dictionary static, cục bộ theo process: khóa ghế nằm trong `SeatLockRegistry` static (`Managers/SeatLockRegistry.cs`: `_lockedSeats` có khóa `"{showTimeId}:{roomId}:{seatId}"` và chỉ mục `_locksByConnection`; `BookingManager` ủy quyền cho nó), và `_bookingGates` đếm tham chiếu có khóa `"{showTimeId}:{roomId}"` nằm trong `BookingGate` (`Managers/BookingGate.cs`). Không phân tán: triển khai nhiều instance dựa vào unique index có lọc ở tầng DB trên `InvoiceTicket(ShowTimeId, RoomId, SeatId) WHERE IsActive = 1`, chứ không phải dictionary này, để chống đặt trùng ghế. |
| `StaffHub` | `/hubs/staff` | `[Authorize(Roles = RoleNames.StaffApp)]` | Sự kiện `IncidentRaised` của staff app (sự kiện server-to-client duy nhất, `StaffHub.IncidentRaisedEvent`) được phát theo từng group `theater:{id}`. Khi kết nối, client tự động vào group của mọi claim `theaterId` mà token mang theo (Admin không có claim nào nên không tự động vào group nào); `JoinTheater(theaterId)` cho phép client vào group một cách tường minh, ném `HubException` nếu người gọi không phải Admin và rạp chưa có sẵn trong claim của họ; `LeaveTheater(theaterId)` rời group. |

`ISeatNotificationService`/`IStaffNotificationService` là các cài đặt no-op do `AddBusiness()` đăng ký; `Program.cs` ghi đè cả hai bằng các cài đặt `SignalR*NotificationService` thật (`Hubs/SignalRSeatNotificationService.cs`, `Hubs/SignalRStaffNotificationService.cs`) để tầng business không phụ thuộc SignalR (chỉ phụ thuộc interface).

## 5. Controller (đúng 3 — được ép buộc, không bao giờ thêm cái thứ 4)

`1-Service/Cinema.Service.WebApiHost/Controllers/`: `ApiControllerBase.cs` (`HandleException` dùng chung), `CinemaController.cs` (danh mục/đặt vé/nhân viên — 93 action `[Authorize(Roles = RoleNames.Admin)]` cộng 18 action bị chặn bằng role composite (`Approvers` 2, `GateKeepers` 2, `Reporting` 4, `Sellers` 4, `StaffApp` 6) trong các `#region` Gate/BoxOffice/StaffReport/Operations (111 attribute `[Authorize(Roles = …)]` tính đến 2026-12-15); không có region Workforce), `IdentityController.cs` (xác thực/hồ sơ), `PaymentController.cs` (khởi tạo/callback/quản trị cổng thanh toán). Mọi route: `api/[controller]/[action]`; endpoint danh sách/tìm kiếm là POST với body `PagingSearchDTO`, còn đọc theo id dùng GET và cập nhật/xóa dùng PUT/DELETE. `ControllerArchitectureTests.OnlyThreeControllersExist` ép buộc số lượng. Xem `api-spec.md` để biết đầy đủ ma trận vai trò/phân quyền và `01-business/roles-permissions.md` để biết mô hình vai trò.

NSwag phát ra một tài liệu OpenAPI cho mỗi nhóm `[ApiExplorerSettings(GroupName=...)]` (`cinema`, `identity`, `payment` — cấu hình trong `Program.cs`), được phục vụ tại `/swagger/{group}/swagger.json`; Swagger UI (`/swagger`) và ReDoc (`/redoc`) chỉ có ở môi trường dev (`app.Environment.IsDevelopment()`).

## 6. Pipeline xác thực JWT

Xem `01-business/roles-permissions.md` để biết đầy đủ mô hình đăng nhập/vai trò/claim. Nối dây trong `Program.cs`:
- `AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(...)` kiểm tra issuer/audience/lifetime/signing key từ `JWT:Issuer`/`JWT:Audience`/`JWT:Secret`, `ClockSkew = TimeSpan.Zero`.
- Host **từ chối khởi động** nếu `JWT:Secret` để trống hoặc bằng giá trị mặc định không an toàn cũ đã từng được commit (`Program.cs` dòng 112-120).
- `OnMessageReceived`: với mọi request path bắt đầu bằng `/hubs`, giá trị query-string `access_token` không rỗng được dùng làm bearer token (SignalR không thể đặt header tùy ý ở bước handshake).
- `ClaimsPrincipalExtensions.GetUserId()`/`GetUserRole()`/`GetTheaterId()` (`Helpers/ClaimsPrincipalExtensions.cs`) là các hàm đọc claim chuẩn mà controller/manager dùng.
- Token được sinh bởi `JwtTokenService` (`Cinema.Data/Services/JwtTokenService.cs`, đăng ký qua `AddData()` thành `ITokenService`) — tầng 3 cài đặt một interface do tầng 2 khai báo, ngoại lệ xuyên tầng duy nhất đã nêu ở §1.

## 7. Xử lý lỗi

Hai cơ chế chồng lên nhau, đều tạo JSON camelCase `{ error, statusCode }`:
- **`ApiControllerBase.HandleException`** — được gọi từ try/catch của từng controller; ánh xạ `KeyNotFoundException`→404, `AccessDeniedException`→403 (không bao giờ 401 — có chủ đích, vì `errorInterceptor` của frontend ép đăng xuất khi gặp bất kỳ 401 nào, nên việc lệch vai trò/phạm vi trên một token vốn hợp lệ không được kích hoạt hành vi đó), `UnauthorizedAccessException`→401, `InvalidOperationException`→400, còn lại→500.
- **`ExceptionMiddleware`** (`Middlewares/ExceptionMiddleware.cs`, đăng ký qua `app.UseMiddleware<ExceptionMiddleware>()` đầu tiên trong pipeline, trước `UseAuthentication`/`UseAuthorization`) — lưới đỡ cho các exception lọt qua try/catch của controller (ví dụ ném từ middleware/filter/code hub). Cùng hình dạng JSON và cùng ánh xạ kiểu→status (`KeyNotFoundException`→404, `AccessDeniedException`→403, `UnauthorizedAccessException`→401, `InvalidOperationException`→400); điểm khác duy nhất là mọi trường hợp còn lại thành 500 với thông điệp chung "An unexpected error occurred." thay vì `e.Message` (được `ExceptionMiddlewareTests` kiểm); ghi log qua `ILogger<ExceptionMiddleware>` (không dùng trực tiếp `LogProvider`).
- Các lỗi thuần của pipeline `[Authorize]`/`[Authorize(Roles=...)]` (không có token so với sai vai trò) trả 401/403 gốc của ASP.NET với body rỗng — chúng không bao giờ đến được hai handler trên.

## 8. Background service

Đăng ký qua `AddHostedService<T>()` trong `Program.cs`:

| Service | File | Chu kỳ | Mục đích |
|---|---|---|---|
| `PendingBookingReaper` | `Services/PendingBookingReaper.cs` | mỗi 1 phút, `_holdWindow = 15 minutes` | Gọi `IBookingManager.ExpireStalePendingBookingsAsync(15min)` để hủy các hóa đơn `Pending` quá hạn và giải phóng ghế của chúng — phần bổ sung liên-instance cho việc hết hạn khóa trong process của `BookingHub`. Mỗi nhịp nó cũng quét các khóa ghế tạm (advisory) đã hết hạn (`SweepExpiredLocks`) và phát `SeatUnlocked` qua `IHubContext<BookingHub>`. |
| `NotificationDispatchService` | `Services/NotificationDispatchService.cs` (đăng ký trong `Program.cs`) | liên tục (một `BackgroundService` sống suốt vòng đời host) | Gọi `NotificationDispatcher.RunAsync`, xả hàng đợi `Channel<Func<Task>>` có giới hạn chứa các email/SMS xác nhận đang chờ, để việc gửi diễn ra ngoài luồng request (xem §9). |
| `ShowtimeReminderService` | `Services/ShowtimeReminderService.cs` | mỗi 5 phút (`_interval`); đi trước 60 phút (`_lead`); cửa sổ quét 15 phút (`_window`) (`ShowtimeReminderService.cs:18-20`) | Gửi email nhắc suất chiếu khoảng 1 giờ trước khi bắt đầu; chống trùng qua bảng `ReminderLog` (unique index `(UserId, ShowTimeId)` — xem `database-schema.md` §8), thay cho tập chống trùng trong bộ nhớ để lời nhắc không bị gửi lại sau khi process khởi động lại. |

## 9. Các nối dây khác ở mức host (đã đối chiếu trong `Program.cs`, không phải cái nào cũng được nhắc trong CLAUDE.md)

- **CORS**: policy `AllowFrontend`, origin lấy từ config key `AllowedOrigins` (mảng), `AllowAnyHeader/AllowAnyMethod/AllowCredentials`.
- **Rate limiting**: `AddCinemaRateLimiting()` (`Helpers/RateLimitPolicies.cs`) — các policy `Auth` (10 req/phút/IP, fixed window, `QueueLimit=0` → khi vượt trả 429 `"Too many requests. Please wait and try again."` + header `Retry-After`) và `AuthEmail` (3/15 phút/IP) chặn các endpoint của `IdentityController`.
- **Health check**: `/health` (liveness) và `/health/ready` (readiness, gồm `AddDbContextCheck<CinemaContext>`, tag `ready`).
- **File tĩnh**: `/uploads/*` (trên đĩa, bị git bỏ qua, `wwwroot/uploads`; tên là GUID và không bao giờ bị ghi đè, nên được phục vụ với `Cache-Control: public,max-age=2592000,immutable`) và `/seed-assets/*` (được commit, `wwwroot/seed-assets`, ví dụ banner khuyến mãi; `public,max-age=3600`).
- **Thứ tự pipeline và nén**: `ExceptionMiddleware` đứng đầu, rồi `UseResponseCompression()` (Brotli + Gzip ở mức `Fastest`, `EnableForHttps = true`), sau đó là CORS và các header tăng cường bảo mật. `UploadImage` có `[RequestSizeLimit]` (giới hạn ảnh + 1 MB overhead multipart).
- **Gửi xác nhận ngoài luồng request**: `BookingManager.SendConfirmationAsync` dựng email/SMS ngay trong request nhưng xếp việc gửi thật vào `INotificationDispatcher` (`NotificationDispatcher`, một `Channel<Func<Task>>` có giới hạn, được hosted service `NotificationDispatchService` xả). Vì vậy một cuộc gọi SMTP/Twilio lỗi hoặc chậm không bao giờ làm trễ hay làm hỏng IPN/confirm thanh toán; `FinalizePaidInvoiceAsync` còn bắt và ghi log (Warning) mọi exception từ bước xác nhận. `SmtpNotificationService` thử lại một lần khi gặp `SmtpException`.
- **Cache (tất cả đều cục bộ theo process)**: (1) `UserSnapshotCache` — snapshot 20 giây của các trường tài khoản mà `TokenRevalidator` kiểm tra ở mỗi request đã xác thực; `CinemaContext.SaveChanges*` xóa mục của một user mỗi khi dòng user đó được lưu hoặc xóa (khóa tài khoản, đổi vai trò/rạp, đổi mật khẩu), nên việc thu hồi có hiệu lực ngay trong process; TTL chỉ bao các thay đổi thực hiện ngoài ứng dụng. (2) Ngữ cảnh giá ghế theo từng (suất chiếu, phòng) trong `IMemoryCache`, TTL 45 giây, khóa kèm `PricingCache.Version`, giá trị này được `CinemaContext.SaveChanges*` (và `GenericStore.ExecuteDeleteAsync`) tăng lên mỗi khi Holiday, TicketPrice, TimeSlot, PatronCategory, RoomTypePatronCategoryPrice, RoomType, SeatType, Room, ShowTime hoặc ShowTimeRoom thay đổi. Chỉnh sửa bằng SQL thô chỉ được nhận khi TTL hết hạn; triển khai nhiều instance chỉ thấy thay đổi admin của instance khác sau khi TTL hết.
- **Tăng cường bảo mật response** (`Program.cs`, trước static files để `/uploads` cũng được bao phủ): mọi response đều mang `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` và `Referrer-Policy: strict-origin-when-cross-origin`; ngoài môi trường Development, `UseHsts()` chạy trước `UseHttpsRedirection()`. API không có CSP — các ứng dụng Angular được phục vụ riêng, nên CSP của chúng thuộc về thứ phục vụ chúng.
- **Cổng thanh toán**: cả hai cài đặt `IPaymentGateway` (`Sandbox`, `VnPay`) và `IPaymentGatewayResolver` được đăng ký trực tiếp trong `Program.cs` (không qua `AddBusiness()`) vì resolver cần `IConfiguration`. Xem `integrations.md` để biết đầy đủ luồng callback-authoritative và quy tắc chữ ký.
- **Ghi đè thông báo có điều kiện**: `AddBusiness()` mặc định đăng ký `INotificationService`/`ISmsNotificationService` kiểu dev-log/no-op; `Program.cs` chỉ thay bằng `SmtpNotificationService`/`TwilioSmsNotificationService` nếu `Smtp:Host`/`Sms:Twilio:AccountSid` không để trống.
