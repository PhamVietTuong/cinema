# Vai trò & Phân quyền

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/01-business/roles-permissions.md)

> Mục đích: Mô tả mô hình vai trò hiện tại, các capability composite và cách từng thành phần được thực thi trong code.
> Nguồn: `cinemabe/Cinema/2-Business/Cinema.Business.DTO/Auth/RoleNames.cs`; `cinemabe/Cinema/2-Business/Cinema.Business/Managers/Auth/AuthManager.cs`; `cinemabe/Cinema/3-Data/Cinema.Data/Services/JwtTokenService.cs`; các attribute `[Authorize]` của controller trong `CinemaController.cs`/`IdentityController.cs`/`PaymentController.cs`; `cinemafe/projects/CinemaLib/src/lib/models/roles.models.ts`
> Rà soát lần cuối: 2026-12-21

## 1. Mô hình vai trò

Tồn tại đúng **3 vai trò**, mỗi vai trò là một giá trị `UserType.Name` và là role claim duy nhất trong JWT (`ClaimTypes.Role`):

| Vai trò | Ý nghĩa | Giới hạn theo rạp? |
|---|---|---|
| `Admin` | Toàn quyền truy cập mọi thứ; không giới hạn theo rạp. | Không |
| `TheaterStaff` | Vai trò nhân viên hợp nhất duy nhất. Quầy vé, soát vé và vận hành là các capability composite trong code, không phải các UserType/vai trò riêng biệt. | Có — yêu cầu claim JWT `theaterId` |
| `Customer` | Vai trò mặc định cho người dùng tự đăng ký / đăng nhập mạng xã hội. | Không |

**Không có bảng permission trong cơ sở dữ liệu** — các composite `[Authorize(Roles=...)]` là các hằng chuỗi được hard-code trong `RoleNames.cs`. Nếu sau này đưa lại các vai trò nhân viên chi tiết hơn thì chỉ cần sửa file đó, không phải sửa từng action của controller.

## 2. Các capability composite trong RoleNames.cs (đã đối chiếu với code)

| Composite | Tương đương | Kiểm soát |
|---|---|---|
| `RoleNames.Admin` | `Admin` | Giống literal `Admin` |
| `RoleNames.Customer` | `Customer` | Không thấy được dùng trong bất kỳ attribute `[Authorize]` nào — các hành động chỉ dành cho khách hàng dùng `[Authorize]` thuần + kiểm tra quyền sở hữu theo user id |
| `RoleNames.TheaterStaff` | `TheaterStaff` | — |
| `RoleNames.StaffApp` | `Admin,TheaterStaff` | Đăng nhập app CinemaStaff; các endpoint nhân viên chung (đọc seat-map admin, bảng lịch chiếu, đọc/báo cáo sự cố). Không có endpoint quản lý nhân sự (workforce) |
| `RoleNames.Sellers` | `Admin,TheaterStaff` | Region `BoxOffice`: `Quote`, `Sell`, `GetShowtimesToday`, `FindCustomer` |
| `RoleNames.GateKeepers` | `Admin,TheaterStaff` | Region `Gate`: `Scan`, `Lookup` |
| `RoleNames.BackOffice` | `Admin,TheaterStaff` | Không có `[Authorize]` nào của controller dùng nó. Nó được đọc bởi `ClaimsPrincipalExtensions._backOfficeRoles` (`TryGetBackOfficeScope`, ghim người gọi không phải Admin vào rạp của họ; được `StaffScopeTests` kiểm thử, nhưng không có action controller nào gọi — mọi endpoint có giới hạn phạm vi đều dùng `TryGetStaffScope`). Comment tài liệu của nó nhắc tới quyền truy cập kho/tồn kho, mà không endpoint nào cung cấp |
| `RoleNames.StockApprovers` | chỉ `Admin` | Ý định được ghi nhận: duyệt/từ chối kế hoạch lưu kho, đổi theo dõi tồn kho — không có quản lý kế hoạch lưu kho trong controller hay sidebar nhân viên, và không endpoint nào đang dùng hằng này. Việc kiểm đếm tồn kho cơ bản (`GetFoodStock`/`SetFoodStock`) chỉ cần `RoleNames.Admin` thông thường, không dùng hằng này |
| `RoleNames.Approvers` | chỉ `Admin` | Region `Operations`: `BlockSeat`/`BlockRoom` yêu cầu vai trò này hoàn toàn (không có đường thay thế bằng PIN); giải quyết sự cố kèm mở khóa: `ResolveIncident` được gate bằng `StaffApp` và `IncidentManager.ResolveAsync` thực thi kiểm tra approver qua `isApprover` (= `User.IsAdmin()`); ghi đè giá POS (`Sell`) cũng yêu cầu vai trò này khi bất kỳ dòng nào mang `OverrideUnitPrice` (kiểm tra ở tầng manager: `BoxOfficeManager.SellAsync` ném `AccessDeniedException` khi `isApprover` là false) |
| `RoleNames.Reporting` | chỉ `Admin` | Region `StaffReport`: `GetAuditLog`, `GetSales`, `GetOccupancy`, `GetKpis` |
| `RoleNames.TheaterScopedRoles` | `TheaterStaff` | Không phải bộ lọc authz — được `AuthManager.ResolveTheaterIdAsync` dùng để quyết định những `UserType` nào *bắt buộc* có `TheaterId` khác null khi tạo/cập nhật |

**Vì `TheaterStaff` hiện là giá trị nhân viên không phải Admin duy nhất, mọi composite ngoài ba composite chỉ dành cho Admin (`StockApprovers`, `Approvers`, `Reporting`) đều có hành vi giống hệt `StaffApp` (`Admin,TheaterStaff`)** — hiện không có cách cấp cho một tài khoản nhân viên quyền quét vé ở cổng mà không đồng thời cấp quyền quầy vé.

## 3. Mỗi vai trò làm được / không làm được gì

### Admin
- Mọi thứ: toàn bộ CRUD danh mục/rạp/giá/khuyến mãi, quản lý người dùng, quản trị hóa đơn (danh sách/ghi đè trạng thái/xóa), mọi hành động khu vực nhân viên (báo cáo, approvers), audit log.
- Vai trò duy nhất truy cập được các hành động được gate bởi `RoleNames.StockApprovers`/`Approvers`/`Reporting`.
- Không bị giới hạn theo rạp — có thể thao tác trên mọi rạp.

### TheaterStaff
- Bán vé tại quầy (`Quote`/`Sell`), quét/tra cứu vé ở cổng, bảng lịch chiếu, báo cáo sự cố (không được giải quyết kèm mở khóa, việc này `IncidentManager` giới hạn cho approvers), đọc seat-map (`GetRoomSeatMap`).
- Không được: khóa/mở khóa ghế hoặc phòng, ghi đè giá POS, chạy báo cáo nhân viên (region `StaffReport` chỉ dành cho `Admin` dù tên nghe như của nhân viên), ghi bất kỳ dữ liệu danh mục/giá/rạp/phim nào (tất cả được gate bằng `[Authorize(Roles = RoleNames.Admin)]`, không phải `RoleNames.TheaterStaff`).
- Luôn bị giới hạn theo rạp — JWT mang đúng một claim `theaterId` (được kiểm tra lại với tài khoản ở mỗi request: đổi rạp, hạ quyền, vô hiệu hóa hoặc xóa người dùng, hay đổi mật khẩu của họ (claim credential-stamp) sẽ làm token mất hiệu lực ngay lập tức và người dùng phải đăng nhập lại); `TryGetStaffScope` ghim người gọi vào rạp đó, trả 403 nếu cố truy cập chéo rạp.

### Customer
- Duyệt phim/rạp/suất chiếu (mọi thao tác đọc đều công khai/ẩn danh), đặt ghế, thanh toán, quản lý hồ sơ/tùy chọn thông báo/2FA của chính mình, đánh giá/bình luận phim đã xem, xem hóa đơn/vé của mình.
- `[Authorize]` thuần (bất kỳ vai trò nào đã xác thực, không có danh sách vai trò) trong `CinemaController`: `AddComment`, `RateMovie`, `UpdateOwnComment`, `DeleteOwnComment` (bình luận/đánh giá phim; quyền sở hữu được thực thi trong manager). Trong `IdentityController`, mọi người dùng đã xác thực đều gọi được `GetProfile`, `UpdateProfile`, `UpdateNotificationPreferences`, `ChangePassword`, `SetTwoFactor`; chỉ `GetUsers`/`CreateUser`/`UpdateUser`/`DeleteUser` là `[Authorize(Roles = RoleNames.Admin)]`.
- Không truy cập được bất kỳ hành động nào bị gate bởi Admin hoặc nhân viên. Không có đường vòng quyền sở hữu — `InitiatePayment`/`ConfirmPayment`/`GetMyInvoices` đều lọc theo `userId` của chính người gọi lấy từ JWT.

## 4. Cơ chế thực thi

- **JWT claim**: `ClaimTypes.Role` = `user.UserType?.Name ?? "Customer"` — đúng một vai trò mỗi token (`JwtTokenService.GenerateToken`).
- **Claim `theaterId`**: chỉ có khi `user.TheaterId` được đặt (tức là tài khoản `TheaterStaff`). Không có với `Admin`/`Customer`. Token còn mang `sub`, `email`, `name`, `jti` và một credential-stamp claim (`TokenStamp.ClaimType`); `TokenRevalidator` từ chối token khi tài khoản không còn tồn tại, không Active, hoặc vai trò, rạp hay credential stamp đã thay đổi ("Credentials changed. Sign in again.").
- **Scope helper** (`ClaimsPrincipalExtensions`): `TryGetStaffScope` (dùng bởi mọi action có giới hạn theo rạp) và `TryGetBackOfficeScope` (tồn tại, chỉ được `StaffScopeTests` dùng, không endpoint nào gọi) — Admin nhận `isAdmin:true` (không giới hạn); vai trò bị giới hạn theo rạp bị ghim vào (các) claim `theaterId` của nó, thất bại (403, không phải 401) nếu claim thiếu hoặc vai trò không đủ điều kiện.
- **Quy ước 403 so với 401 (có chủ đích)**: người dùng đã xác thực gọi endpoint ngoài phạm vi vai trò/rạp của mình nhận **403** (`AccessDeniedException` → `ApiControllerBase.HandleException`, hoặc 403 mặc định của framework khi `[Authorize(Roles=...)]` thuần không khớp). **401 chỉ dành cho "hoàn toàn không có token hợp lệ."** Điều này quan trọng vì `errorInterceptor` của frontend sẽ buộc đăng xuất người dùng khi gặp bất kỳ 401 nào — sai vai trò/phạm vi không được kích hoạt việc đó.
- **Tạo/cập nhật người dùng** (`AuthManager.ResolveTheaterIdAsync`): bất kỳ `UserType` nào trong `RoleNames.TheaterScopedRoles` (hiện chỉ `TheaterStaff`) yêu cầu `TheaterId` hợp lệ và tồn tại → nếu không thì 400. Các vai trò không bị giới hạn theo rạp (`Admin`, `Customer`) ép `TheaterId = null` bất kể request cung cấp gì.
- **SignalR hub**: `StaffHub` (`/hubs/staff`) là `[Authorize(Roles = RoleNames.StaffApp)]` và giới hạn theo rạp: `OnConnectedAsync` cho vào các group theo claim rạp của người gọi; `JoinTheater` cho phép Admin vào bất kỳ rạp nào, người khác chỉ rạp của mình (nếu không thì `HubException`). `BookingHub` không có `[Authorize]` ở cấp class: khách vẫn kết nối, `JoinRoom` và nhận các sự kiện ghế của phòng, còn `LockSeat` và `UnlockSeat` mỗi hàm có `[Authorize]` thuần (mọi người dùng đã đăng nhập). JWT được gửi qua query string `access_token` cho `/hubs/*`.
- **Bề mặt ẩn danh**: các thao tác đọc công khai trong `CinemaController` (`[AllowAnonymous]` trên `GetComboComponents`, `GetPeopleByNames`, `GetPublishedPromotionPrograms`, `GetActiveSplashBanner`; nhiều thao tác đọc khác không có attribute nào nên cũng công khai, ví dụ `GetMemberShips`, `GetTicketPrices`, `GetPatronCategories`, `GetEffectiveLoyaltyRate`, `GetPromotionCampaigns`; `GetNewsList`/`GetNews` là công khai nhưng chỉ trả các mục đã xuất bản cho người không phải Admin. Một số thao tác đọc thay vào đó chỉ dành cho Admin: `GetUserTypes`/`GetUserType` (từ 2026-12-13), `GetPeople`, `GetPerson`, `GetTemplates`, `GetShowTimeCalendar`, `GetRoomTypePatronCategoryPrices`) và trong `PaymentController` (`GetSeats`, `GetShowTimePrices`, và `PaymentCallback` — IPN có chữ ký của cổng thanh toán, ẩn danh có chủ đích). Danh sách chuẩn của các action công khai có chủ đích là `AnonymousAllowList` trong `ControllerAuthorizationCoverageTests.cs`. Mọi SignalR hub đều được bảo vệ: `StaffHub` bằng `[Authorize]` ở cấp class, `BookingHub` bằng `[Authorize]` trên mọi method trừ `JoinRoom`, được cố ý đưa vào `AnonymousHubMethodAllowList` trong `ControllerAuthorizationCoverageTests.cs`. `IdentityController` không có `[Authorize]` ở cấp class nên đăng nhập/đăng ký là ẩn danh. Chỉ `PaymentController` có `[Authorize]` ở cấp class.
- **Gate route frontend theo từng app**: CinemaAdmin — toàn bộ cây nằm sau `authGuard` + `adminGuard`, đăng nhập chỉ chấp nhận `[Admin]`, `homeRedirectGuard` chuyển Admin tới `/dashboard` và mọi người khác tới `/forbidden`. CinemaStaff — gốc nằm sau `authGuard` + `roleGuard(STAFF_APP_ROLES)`; `/gate` dùng `GATE_KEEPER_ROLES`, `/reports` và audit-log dùng `REPORTING_ROLES`, `/pos` dùng `SELLER_ROLES`; `/home`, `/profile`, `/schedule`, `/incidents` không có guard bổ sung; trang đích qua `homeRedirectByRole`. CinemaUser — chỉ `authGuard` (đặt vé và hồ sơ), không giới hạn vai trò.
- **Helper vai trò chỉ ở FE**: `selectIsBackOffice` / `selectIsStockApprover` (`auth.selectors.ts`, dùng `BACK_OFFICE_ROLES` / `STOCK_APPROVER_ROLES`) và `THEATER_SCOPED_ROLES` (dialog người dùng của Admin).
- **Bản phản chiếu ở frontend** (`cinemafe/projects/CinemaLib/src/lib/models/roles.models.ts`): phản chiếu `RoleNames.cs` — `UserRoles.{Admin,Customer,TheaterStaff}` cùng các mảng composite có tên tương ứng — với một ngoại lệ: `COMPLAINT_ROLES` (= `SELLER_ROLES`, `roles.models.ts:37`) chỉ tồn tại ở frontend; `RoleNames.cs` không có đối ứng và không có `CustomerServiceController` ở backend. Nó không có nơi sử dụng nào ngoài `roles.models.ts` trong `cinemafe/projects`. Các guard: `authGuard` (bất kỳ người dùng đã xác thực nào), `adminGuard` (chỉ Admin, chuyển tới `/forbidden`, cố ý đặt ngoài cây route được bảo vệ để tránh vòng lặp redirect), `roleGuard(roles)` (factory cho danh sách vai trò tùy ý).

## 5. Sai lệch đã xác minh

`PaymentController.ValidateTicket` được gate bằng `[Authorize(Roles = RoleNames.Admin)]` (chỉ Admin), **không phải** `RoleNames.GateKeepers` — nghĩa là tài khoản `TheaterStaff` không gọi được, mặc dù action `Scan` của `CinemaController` (`api/Cinema/Scan`, `#region Gate`) (dường như là luồng quét vé ở cổng dành cho nhân viên) được gate bằng `RoleNames.GateKeepers` (`Admin,TheaterStaff`). Không app frontend nào gọi `ValidateTicket` (chỉ `payment-http.service.ts` được sinh tự động có phơi bày nó); CinemaStaff dùng `Scan`. Cần ý kiến của chủ sản phẩm: `ValidateTicket` là một cơ chế ghi đè thủ công có chủ đích dành cho admin hay là endpoint không dùng cần loại bỏ.
