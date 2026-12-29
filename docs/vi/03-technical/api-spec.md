# Đặc tả API

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/api-spec.md)

> Mục đích: Liệt kê mọi endpoint trên ba controller backend, kèm route, xác thực, dạng request/response và các trường hợp lỗi đáng chú ý.
> Nguồn: `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Controllers/{CinemaController,IdentityController,PaymentController,ApiControllerBase}.cs`, `.../Hubs/StaffHub.cs`, `.../Helpers/RateLimitPolicies.cs`, `cinemafe/projects/{CinemaAdmin,CinemaStaff}` (kiểm tra nơi sử dụng), `cinemabe/Cinema/2-Business/Cinema.Business/Managers/BookingManager.cs`, `cinemabe/Cinema/2-Business/Cinema.Business/Managers/Auth/AuthManager.cs`, `cinemabe/Cinema/2-Business/Cinema.Business.DTO/Auth/RoleNames.cs`
> Rà soát lần cuối: 2026-12-30

## Quy ước (đã đối chiếu với code)

- Mọi controller đều là `[ApiController]`, `[Route("api/[controller]/[action]")]`. Cả ba controller (`CinemaController`, `IdentityController`, `PaymentController`) vẫn tồn tại — không có controller thứ 4 (`ControllerArchitectureTests.OnlyThreeControllersExist`).
- Các endpoint danh sách/tìm kiếm là `[HttpPost]` nhận `PagingSearchDTO { PageIndex, PageSize, Filters: Dictionary<string,string>, Sort: SortDTO{Field,Ascending} }` trong body, trả về `DefaultSearchResults<T>`, dù chỉ là thao tác đọc.
- `PaymentController` có **`[Authorize]` ở cấp class** — mọi action không có `[AllowAnonymous]`/`[Authorize(Roles=...)]` riêng vẫn yêu cầu JWT hợp lệ. `IdentityController` và `CinemaController` không có attribute xác thực ở cấp class — action không có attribute là công khai.
- Ánh xạ lỗi chuẩn (`ApiControllerBase.HandleException`): `KeyNotFoundException`→404, `AccessDeniedException`→**403** (không bao giờ 401 — frontend buộc đăng xuất khi gặp 401), `UnauthorizedAccessException`→401, `InvalidOperationException`→400, còn lại→500. Dạng body: `{ error, statusCode }`. Việc pipeline từ chối `[Authorize(Roles=...)]` thuần (chưa chạy tới code controller) trả về mặc định của ASP.NET (401 khi không có token / 403 khi sai vai trò) với body rỗng.
- Các action CRUD một dòng của `CinemaController` dùng các helper `Run`/`RunNoContent`/`EnsureExistsAsync` (`#region Catalog helpers`) bao bọc cùng mẫu try/catch + `LogProvider` + 404 như các action viết tay dài dòng hơn.
- Các endpoint chỉ dành cho Admin (hầu hết thao tác ghi danh mục/quản trị) dùng `[Authorize(Roles = RoleNames.Admin)]` (ví dụ `CinemaController.cs:137`, `IdentityController.cs:272`, `PaymentController.cs:216`); không có hằng `_adminRole` cục bộ. Các composite `RoleNames.*` chỉ dùng cho endpoint khu vực nhân viên (Gate/BoxOffice/Operations/StaffReport).

---

## 1. IdentityController (`/swagger/identity`) — `api/Identity/*`

Không có `[Authorize]` ở cấp class; các action mặc định là ẩn danh trừ khi được gắn tag.

### Auth (không có `#region`, banner `// ── Auth ──`)

| Action | HTTP verb của route | Xác thực | Rate limit | Request (trường chính) | Response | Lỗi đáng chú ý |
|---|---|---|---|---|---|---|
| `Login` | POST | anonymous | `Auth` (mặc định 10/phút/IP, `RateLimiting:AuthPermitLimit`) | `LoginRequest{EmailOrPhone, Password}` | `AuthResponse{Token, ExpiresAt, RequiresTwoFactor, User}` — `Token=""` nếu cần 2FA | 401 thông tin đăng nhập sai / bị khóa / email chưa xác nhận / `"This account is disabled."` (cũng áp dụng cho `GoogleLogin`/`FacebookLogin`); validate model: `EmailOrPhone` 3-256 ký tự, `Password` tối đa 100 |
| `Register` | POST | anonymous | `Auth` | `RegisterRequest{Name, Email, Phone, Password, ConfirmPassword}` | `AuthResponse` chỉ có `User` và `Token` rỗng — không có phiên đăng nhập cho tới khi email được xác nhận | 400 email/số điện thoại đã được dùng, thiếu UserType `Customer`; validate model: `Name` 2-200, `Email` tối đa 256, `Phone` 8-20, `Password` 8-100, `ConfirmPassword` phải khớp (`[Compare]`); `Email` của `ConfirmEmail`/`ResetPassword` tối đa 256 và `Token` tối đa 512; `IdToken`/`AccessToken` tối đa 4096 |
| `ForgotPassword` | POST | anonymous | `AuthEmail` (3/15 phút/IP) | `ForgotPasswordRequest{Email}` | luôn 204 (không để lộ email nào tồn tại) | — |
| `ResetPassword` | POST | anonymous | `Auth` | `ResetPasswordRequest{Email, Token, NewPassword}` | 204 | 400 token không hợp lệ/hết hạn |
| `ConfirmEmail` | POST | anonymous | `Auth` | `ConfirmEmailRequest{Email, Token}` | 204 | 400 token không hợp lệ/hết hạn |
| `ResendVerification` | POST | anonymous | `AuthEmail` | `ResendVerificationRequest{Email}` | luôn 204 (không để lộ email nào tồn tại) | — |
| `GoogleLogin` | POST | anonymous | `Auth` | `GoogleLoginRequest{IdToken}` | `AuthResponse` (luôn bỏ qua 2FA) | 401 token không hợp lệ / email chưa xác minh; 400 chưa cấu hình |
| `FacebookLogin` | POST | anonymous | `Auth` | `FacebookLoginRequest{AccessToken}` | `AuthResponse` (luôn bỏ qua 2FA) | 401 token không hợp lệ (cùng một thông báo dù token sai hay thiếu quyền email); 400 `"Facebook login is not configured (Facebook:AppId is missing)."` / `(Facebook:AppSecret is missing).` |
| `VerifyTwoFactor` | POST | anonymous | `Auth` | `VerifyTwoFactorRequest{EmailOrPhone, Code}` (`Code` phải khớp `^\d{6}$`) | `AuthResponse` kèm JWT đầy đủ | 401 mã không hợp lệ/hết hạn |

### Profile (banner `// ── Profile ──`)

| Action | Verb | Xác thực | Request | Response | Ghi chú |
|---|---|---|---|---|---|
| `GetProfile` | GET | `[Authorize]` | — | `UserDTO` | mọi vai trò đã xác thực |
| `UpdateProfile` | PUT | `[Authorize]` | `UpdateProfileRequest` | 204 | 400 `"Phone already in use."` khi tài khoản khác đang dùng số điện thoại đó (giữ nguyên số của chính mình thì không sao); trước đây lỗi này hiện ra là 500 từ unique index |
| `UpdateNotificationPreferences` | POST | `[Authorize]` | `UpdateNotificationPreferencesRequest` | 204 | bật/tắt theo từng kênh (khác với CRUD `Template` của admin) |
| `ChangePassword` | POST | `[Authorize]` | `ChangePasswordRequest` | 204 | |
| `SetTwoFactor` | POST | `[Authorize]` | `SetTwoFactorRequest{Enabled}` | 204 | tắt sẽ xóa mọi mã đang chờ |

### Admin (banner `// ── Admin ──`, `[Authorize(Roles = RoleNames.Admin)]`)

| Action | Verb | Xác thực | Request | Response |
|---|---|---|---|---|
| `GetUsers` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<UserDTO>` — `UserDTO.TheaterName` được resolve theo lô từ `TheaterId` (null nếu chưa đặt hoặc lỗi thời); `Filters["theaterId"]` giới hạn kết quả trong một rạp (ví dụ tab Staff của một rạp) |
| `CreateUser` | POST | Admin | `CreateUserRequest` | `UserDTO` — các vai trò bị giới hạn theo rạp yêu cầu `TheaterId` hợp lệ (nếu không thì 400); tài khoản được tạo ở trạng thái đã xác nhận email nên đăng nhập được ngay |
| `UpdateUser` | POST | Admin | `UpdateUserRequest` | `UserDTO` — 400 `"Cannot remove, demote or deactivate the last active administrator."` (chốt chặn quản trị viên hoạt động cuối cùng, áp dụng cả cho `DeleteUser`); `CreateUser`/`UpdateUser` 400 `"Email already in use."` / `"Phone already in use."` |
| `DeleteUser` | POST | Admin | `[FromQuery] Guid id` | 204 |

---

## 2. PaymentController (`/swagger/payment`) — `api/Payment/*`

`[Authorize]` ở cấp class — mọi action đều yêu cầu JWT trừ khi được đánh dấu `[AllowAnonymous]`.

### Booking (banner `// ── Booking ──`)

| Action | Verb | Xác thực | Request (trường chính) | Response | Lỗi đáng chú ý |
|---|---|---|---|---|---|
| `GetSeats` | POST | `[AllowAnonymous]` (ghi đè `[Authorize]` cấp class) | `PagingSearchDTO` (filters: showTimeId, roomId) | `DefaultSearchResults<SeatDTO>` — `Status` Available/Reserved/Occupied | |
| `GetShowTimePrices` | POST | `[AllowAnonymous]` | `showTimeId`, `roomId` (query) | danh sách giá đã resolve theo từng PatronCategory | |
| `CreateBooking` | POST | `[Authorize]` (chủ sở hữu = người gọi) | `CreateBookingRequest{ShowTimeId, RoomId, Seats[], ConnectionId?, DiscountCode?, PointsToRedeem (int, mặc định 0), Foods[], AgeConfirmed, PaymentMethod}`; `PaymentMethod` là `string` không nullable mặc định rỗng; validate model (400 trước khi manager chạy): `PaymentMethod` `[Required]` tối đa 50 (rỗng bị từ chối), `Seats` `[Required]` ít nhất 1, `ShowTimeId`/`RoomId` là GUID không rỗng, `PointsToRedeem` 0..int.MaxValue, `DiscountCode` tối đa 64, `ConnectionId` tối đa 128 | kết quả hóa đơn/giá | 400 với các chuỗi bao gồm (chưa đầy đủ; còn có `"ShowTime/Room combination not found."`, `"This room is not open for booking."`, `"Seat {row}{col} does not belong to this room."`, `"Seat {row}{col} is blocked and cannot be booked."`, `"Seat {row}{col} is an aisle and cannot be booked."`, `"Selected patron category is invalid or unavailable."`, `"Not enough loyalty points."`, lỗi đồ ăn như `"'{name}' is out of stock or has insufficient quantity."`, và `KeyNotFoundException` cho `"Seat {id} not found."` / `"Food item {id} not found."`): `"Seat {id} is already booked."`, `"Seat {id} is being held by another user."` (kiểm tra vô điều kiện; không có `ConnectionId` thì mọi lock còn sống đều chặn việc đặt vé), `"A double seat must be booked together with its partner."`, `"A patron category is required for every seat."` / `"Seat {id} is not available for the selected patron category."`, `"This showtime is not open for sale."` (suất chiếu/phim/rạp không hoạt động, hoặc hiện tại >= giờ bắt đầu + `Booking:OnlineSalesCloseMinutesAfterStart`), `"You can book at most {n} seats per order at this theater."` (`Theater.MaxSeatsPerBooking`, kiểm tra trên số ghế yêu cầu trước khi loại trùng), `"Please confirm that every viewer meets this film's age rating ({n}+) before booking."` (phim MinAge >= 13, `AgeConfirmed=false`), `"The '{category}' ticket requires an ID check and can only be bought at the counter."`, `"Discount code is invalid or no longer available."`; tình huống đua do unique index của DB hiện ra là `"One or more selected seats were just booked by someone else."` |
| `QuoteBooking` | POST | `[Authorize]` | `CreateBookingRequest` (giống `CreateBooking`; `ageConfirmed` không bắt buộc) | `BookingQuoteDTO{TotalAmount, DiscountAmount (khuyến mãi hoặc mã, không gồm điểm), PointsValue, PointsRedeemed, FinalAmount, AppliedPromotionTitle?}` | Mức giá mà `CreateBooking` sẽ chốt, từ cùng `ComposeInvoiceAsync` ở chế độ dry-run: mọi kiểm tra và giá (ghế còn trống, độ tuổi, chương trình tự áp dụng hoặc mã, điểm) nhưng **không** ghi hóa đơn, tồn kho, lượt dùng khuyến mãi hay điểm. Cùng các lỗi với `CreateBooking` (ví dụ ghế đã bị lấy). Màn hình thanh toán hiển thị con số này để nó bằng `vnp_Amount` của VNPay |
| `ConfirmPayment` | POST | `[Authorize]` (chủ sở hữu) | `ConfirmPaymentRequest{InvoiceId, PaymentReference}` | 200 `{message:"Payment confirmed."}` hoặc 400 `{error:"Failed to confirm payment."}` | chỉ thành công với cổng Sandbox — VNPay luôn trả false (callback là nguồn quyết định) |
| `InitiatePayment` | POST | `[Authorize]` (chủ sở hữu) | `InitiatePaymentRequest{InvoiceId, Provider?, ReturnUrl?}` | `PaymentInitiationDTO{Provider, PaymentReference, RedirectUrl?}` | `FinalAmount<=0` (xảy ra với khuyến mãi 100% hoặc khi điểm trả hết phần còn lại) hoàn tất ngay, không gọi cổng, `Provider="None"`, `PaymentReference` mặc định `ZERO-AMOUNT` (`invoice.PaymentReference ?? "ZERO-AMOUNT"`), `AlreadyPaid=true`; hóa đơn không tồn tại/không thuộc người gọi/không ở trạng thái Pending trả 400 `{error:"Cannot start payment for this invoice."}` |
| `PaymentCallback` | GET/POST | `[AllowAnonymous]` | query `provider` + các trường query/form/raw-body riêng của từng cổng | VNPay: `{"RspCode","Message"}`; cổng khác: `{message:"Payment processed."}` chung khi Confirmed/AlreadyConfirmed hoặc `{error}` | xác minh chữ ký theo từng cổng; idempotent; đối chiếu chéo số tiền; `[AllowAnonymous]` có chủ đích (do server của cổng thanh toán gọi); callback không phải VNPay bị từ chối trả 400 `{error:"Callback rejected."}`; một exception của VNPay vẫn trả HTTP 200 với body `RspCode` báo lỗi (để VNPay không retry) |
| `ValidateDiscountCode` | POST | `[Authorize]` | `ValidateDiscountCodeRequest{Code, RoomId, ShowTimeId, Total (double), Seats[]}` (tên trên đường truyền được giữ để tương thích FE; resolve một `PromotionProgram` theo `Code`) | kết quả khả dụng/số tiền không ném exception (`Valid`, `DiscountAmount`, bị giới hạn bởi `MaxDiscountAmount` của chương trình và tổng đơn) | `Seats[]` cho phép server tính mức tiết kiệm theo từng đơn vị vé giống cách đặt vé; rỗng với báo giá chỉ có đồ ăn (tiết kiệm bằng 0, nhưng sự tồn tại/khung thời gian/lượt dùng của mã vẫn được xác thực) |
| `ValidateTicket` | POST | Admin | `ValidateTicketRequest{QrCode}` | kết quả xác thực vé | yêu cầu `Invoice.Status==Paid`; 404 `"Ticket not found."`, 400 `"Ticket is no longer valid."` (vé đã bị vô hiệu hóa) và từ chối vé đã dùng; khác với `Gate/Scan`, nó không kiểm tra rạp hay khung thời gian; đây là endpoint check-in ở cổng nhưng được gate bằng `Admin` thuần, không phải `RoleNames.GateKeepers` — đối chiếu với `Gate/Scan` trong `CinemaController` vốn truy cập được bởi nhân viên (xem ghi chú sai lệch bên dưới). Không app frontend nào gọi nó (chỉ `payment-http.service.ts` được sinh tự động có phơi bày) |

### Invoices (banner `// ── Invoices ──`)

| Action | Verb | Xác thực | Request | Response |
|---|---|---|---|---|
| `GetMyInvoices` | POST | `[Authorize]` (của chính mình) | `PagingSearchDTO` | `DefaultSearchResults<InvoiceDTO>` giới hạn theo người gọi; mỗi vé mang phim, rạp, phòng, suất chiếu, ghế và token QR (giống `GetInvoice`) |
| `GetInvoice` | GET | `[Authorize]` (của chính mình) | `[FromQuery] Guid id` | `InvoiceDTO` |
| `GetInvoices` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<InvoiceAdminDTO>` — danh sách toàn hệ thống cho admin (tách biệt với region `Invoice (admin)` của `CinemaController`, nơi cũng có cập nhật trạng thái/xóa) |
| `GetRevenue` | GET | Admin | `from`, `to` (query) | tóm tắt doanh thu |
| `GetRevenueByDay` | GET | Admin | `days` (query, mặc định 7) | |
| `GetRevenueByMovie` | GET | Admin | `from`, `to` | |
| `GetRevenueByTheater` | GET | Admin | `from`, `to` | |

Chồng lấn: nhóm `GetRevenue*`/`GetInvoices` của `PaymentController` trùng mục đích với các region `StaffReport` và `Invoice (admin)` của `CinemaController`. Bên sử dụng khác nhau: nhóm `GetRevenue*` được gọi bởi các component `dashboard` và `reports` của CinemaAdmin, còn `StaffReport.GetSales` được gọi bởi `sales-reports` của CinemaStaff. Cần ý kiến của chủ sản phẩm: có nên hợp nhất hai bề mặt này không.

---

## 3. CinemaController (`/swagger/cinema`) — `api/Cinema/*`

~2370 dòng (tính đến 2026-11-29), tổ chức theo `#region`. Các thao tác đọc là công khai trừ khi có ghi chú; các thao tác ghi là `[Authorize(Roles = RoleNames.Admin)]` trừ khi có hiển thị một composite `RoleNames.*`.

### Movies / Theaters / ShowTimes (đầu file; bình luận nằm trong `#region Reviews`, `SearchShowTimes`/`GetMovieLanguages` trong `#region Search`)

| Action | Verb | Xác thực | Request | Response | Ghi chú |
|---|---|---|---|---|---|
| `UploadImage` | POST | Admin | `IFormFile` (jpg/png/webp/gif, ≤5MB) | `UploadResultDTO{Url}` | 400 khi phần mở rộng/Content-Type không phải ảnh được phép **hoặc các byte đầu của file không phải định dạng ảnh đó** (`ImageSignature`; file HTML/script/SVG bị đổi tên sẽ bị từ chối) |
| `GetRecommendedMovies` | POST | anonymous | `count` query (mặc định 8) | `List<MovieDTO>` — cá nhân hóa nếu đã đăng nhập | |
| `GetMovies` | POST | anonymous | `PagingSearchDTO` (filters `search`, `director`, `movieTypeId`, `language`, `theaterId`, `date`, `status` = `now`/`coming`) | `DefaultSearchResults<MovieDTO>` | |
| `GetNowShowingMovies` | POST | anonymous | `PagingSearchDTO` | tương tự — lọc `IsNowShowing` | |
| `GetComingSoonMovies` | POST | anonymous | `PagingSearchDTO` | tương tự — lọc `IsComingSoon` | |
| `GetMovie` | GET | anonymous | `id` query | `MovieDetailDTO` (`CanReview` được cá nhân hóa nếu đã đăng nhập) | |
| `GetMovieBySlug` | GET | anonymous | `slug` query | `MovieDetailDTO` | 404 với slug không xác định **và với phim đã bị vô hiệu hóa (xóa)**, khớp với danh sách vốn chỉ hiển thị phim đang hoạt động. `ShowTimes` bị **giới hạn**: `[LocalNow(), hôm nay + ScheduleWindowDays)` với `ScheduleWindowDays = 4` (hôm nay + 3 ngày kế tiếp), cận dưới là `now` nên một suất đã bắt đầu không được trả về. Mọi bề mặt công khai đều cắt từ đúng payload này phía client — tab ngày trang chi tiết, liên kết sâu `?showTimeId=`, thanh đặt vé nhanh ở trang chủ — nên một suất chiếu ngoài cửa sổ là vô hình với tất cả (xem `business-rules.md`, "Cửa sổ lịch chiếu công khai") |
| `SearchImdbMatches` | POST | Admin | `PagingSearchDTO` (filters `title` bắt buộc, `year` tùy chọn) | `DefaultSearchResults<ImdbMatchDTO>` — tối đa 10 kết quả khớp tiêu đề từ OMDb (`imdbId`, `title`, `year`, `posterUrl`); rỗng khi key OMDb trống/không truy cập được | Phục vụ nút "Find IMDb ID" của dialog phim |
| `CreateMovie` | POST | Admin | `CreateMovieRequest` | `MovieDetailDTO` | |
| `UpdateMovie` | PUT | Admin | `UpdateMovieRequest` | `MovieDetailDTO` (slug không bao giờ được tạo lại) | |
| `DeleteMovie` | DELETE | Admin | `id` query | 204 — xóa mềm (`IsActive=false`) | |
| `AddComment` | POST | `[Authorize]` | `movieId` query + `AddCommentRequest{Content, ParentId?}` | `CommentDTO` | bị chặn bởi `EnsureCanReviewAsync` (phải đã xem phim, nếu không 403); nội dung 1-2000 ký tự (400); `ParentId` phải là bình luận cấp cao nhất đã duyệt của cùng phim (400) |
| `RateMovie` | POST | `[Authorize]` | `movieId` query + `RateMovieRequest{Score, Review?}` | 204 | cùng điều kiện đã xem phim (403); `Score` phải 1-10 (400); `Review` tối đa 1000, `null` giữ nguyên review đã lưu, để trống thì xóa; một dòng cho mỗi (phim, người dùng) |
| `GetMovieComments` | POST | anonymous | `movieId` query + `PagingSearchDTO` | `DefaultSearchResults<CommentDTO>` | bình luận cấp cao nhất đã duyệt, mới nhất trước, kèm các phản hồi; `isMine` được đặt cho người gọi đã đăng nhập |
| `UpdateOwnComment` | PUT | `[Authorize]` | `commentId` query + `UpdateCommentRequest{Content}` | `CommentDTO` | chỉ tác giả (nếu không 403), cùng quy tắc độ dài |
| `DeleteOwnComment` | DELETE | `[Authorize]` | `commentId` query | 204 | chỉ tác giả (nếu không 403); các phản hồi của nó cũng bị xóa |
| `SearchShowTimes` | POST | anonymous | `PagingSearchDTO` (filters `movieId`, `theaterId`, `movieTypeId`, `language`, `date` yyyy-MM-dd, `timeFrom`/`timeTo` HH:mm) | `DefaultSearchResults<ShowTimeSearchResultDTO>` | các dòng suất chiếu sắp tới x phòng sắp theo giờ bắt đầu; kích thước trang bị chặn ở 100 (mặc định 20); `timeFrom` sau `timeTo` là 400 |
| `GetMovieLanguages` | GET | anonymous | - | `string[]` | các ngôn ngữ phân biệt của phim đang hoạt động |
| `GetTheaters` | POST | anonymous | `PagingSearchDTO` | `DefaultSearchResults<TheaterDTO>` | |
| `GetTheater` | GET | anonymous | `id` query | `TheaterDTO` | |
| `GetTheatersByMovie` | POST | anonymous | `PagingSearchDTO` | các rạp đang chiếu một phim | |
| `CreateTheater` / `UpdateTheater` / `DeleteTheater` | POST/PUT/DELETE | Admin | `Create/UpdateTheaterRequest` / `id` | `TheaterDTO` / 204 — request mang `MaxSeatsPerBooking` (1-50, mặc định 10, ngoài khoảng là 400) | |
| `GetShowTimes` | POST | anonymous | `PagingSearchDTO` | `DefaultSearchResults<ShowTimeListDTO>` | |

### Duyệt bình luận (admin, nằm rời trước các region được đánh số)

| Action | Verb | Xác thực | Request | Response |
|---|---|---|---|---|
| `GetCommentsForModeration` | POST | Admin | `PagingSearchDTO` | `DefaultSearchResults<CommentModerationDTO>` |
| `ModerateComment` | POST | Admin | `ModerateCommentRequest{CommentId, Approved}` | `{message}` / 404 |
| `DeleteComment` | POST | Admin | `DeleteCommentRequest{CommentId}` | `{message}` / 404 — xóa lan truyền tới các phản hồi trực tiếp |

### Các region CRUD tra cứu danh mục (danh sách ẩn danh, Get-by-id ẩn danh, Create/Update/Delete Admin — trừ khi có ghi chú)

| Region | Danh sách/Get | Ghi | Các action đáng chú ý ngoài CRUD cơ bản |
|---|---|---|---|
| `AgeRestriction` | anonymous | Admin | — |
| `MovieType` | anonymous | Admin | — |
| `Template` | **chỉ Admin, kể cả danh sách/get** | Admin | CRUD mẫu thông báo (nội dung xác nhận đặt vé) |
| `SeatType` | anonymous | Admin (chỉ Update) | không có Create/Delete — được seed 2 dòng/rạp (Standard+Double) khi tạo rạp |
| `PatronCategory` | anonymous (+`GetPatronCategoriesByTheater`) | Admin | |
| `TimeSlot` | anonymous | Admin | |
| `TicketPrice` | anonymous | Admin | + `UpsertTicketPrices` (theo lô, một hệ số cho nhiều ngày) |
| `UserType` | `GetUserTypes` / `GetUserType` / `Create` / `Update` / `Delete` | Admin (tất cả, kể cả các thao tác đọc) | Các thao tác đọc là ẩn danh cho tới 2026-12-13 và làm lộ danh sách vai trò; chỉ CinemaAdmin (màn hình user-types, dialog người dùng) gọi chúng nên giờ chúng là `[Authorize(Roles = RoleNames.Admin)]` và không còn trong `AnonymousAllowList` |
| `MemberShip` | anonymous | Admin | |
| `Holiday` | anonymous | Admin | + `GetHolidayTimeSlotPrices` (`[HttpPost]` `PagingSearchDTO`, filters `holidayId` / `theaterId`) và `UpsertHolidayTimeSlotPrices` (theo lô cho một ngày lễ + rạp; một mục có `priceMultiplier` là `null` sẽ xóa ghi đè của khung giờ đó). **Cả hai đều chỉ dành cho Admin**, kể cả thao tác đọc. Từ chối hệ số không dương, khung giờ trùng trong một request, và khung giờ của rạp khác |
| `News` | anonymous (`GetNewsList`, `GetNews`) — **chỉ bài đã xuất bản**: người gọi không phải Admin không bao giờ nhận được bản nháp, bất kể gửi bộ lọc `isPublished` nào (`GetNews` của một bản nháp là 404); Admin thấy cả bản nháp | Admin | |
| `Person` | **chỉ Admin** cho CRUD; `GetPeopleByNames` là `[AllowAnonymous]` | Admin | |
| `PromotionCampaign` | `GetPromotionCampaigns` / `GetPromotionCampaign` (danh sách là `[HttpPost]`) | List/Get anonymous (có trong `AnonymousAllowList`); Admin (`Create`/`Update`/`Delete`) | Nhóm chiến dịch cho khuyến mãi; danh sách lọc theo văn bản tên qua `filters.name` (khóa của màn hình admin) hoặc `filters.keyword` cũ hơn (`#region PromotionCampaign`); CRUD chuẩn, không có action bổ sung |
| `PromotionProgram` | `GetPublishedPromotionPrograms` `[AllowAnonymous]`; `GetPromotionPrograms`/`GetPromotionProgram` Admin | Admin | Thực thể khuyến mãi/giá duy nhất; kích hoạt bởi `Code` xor `AutoApply` |
| `SplashBanner` | `GetActiveSplashBanner` `[AllowAnonymous]` (trả `List<SplashBannerDTO>`, 0 hoặc 1 phần tử); phần còn lại Admin | Admin | |
| `FoodAndDrink` | anonymous | Admin | + `GetFoodStock` (`[HttpGet]`, query `id` → `FoodStockDTO{FoodAndDrinkId, TrackInventory, QuantityOnHand}`) và `SetFoodStock` (`[HttpPut]`, `SetFoodStockRequest{FoodAndDrinkId, TrackInventory, Quantity 0..1000000}` → `FoodStockDTO`). **Cả hai chỉ Admin**: số lượng chính xác không bao giờ nằm trong `FoodAndDrinkDTO` công khai (chỉ có `AvailableQuantity` giới hạn tối đa 10). `SetFoodStock` ghi một dòng `Adjust` vào `StockMovement` trong cùng transaction; combo hoặc số lượng âm bị từ chối (400), id không tồn tại trả 404. `CreateFoodAndDrink`/`UpdateFoodAndDrink` không ghi được tồn kho, và cả hai từ chối `Kind = Combo` (400, "Combo cannot be set here") — tính combo chỉ do `SaveComboComposition` ghi, nên khi cập nhật một combo đã có thì kind được giữ nguyên bất kể request gửi gì. `GetFoodAndDrinks` nhận thêm bộ lọc `kind` (tên enum hoặc số). `DeleteFoodAndDrink` bị từ chối (400) với món đang nằm trong combo hoặc đã có dòng `StockMovement` |
| `Room` | anonymous | Admin | |
| `RoomType` | anonymous | Admin | + `GetRoomTypePatronCategoryPrices` / `SaveRoomTypePatronCategoryPrices` (Admin) |
| `ShowTime` | danh sách ẩn danh (`GetShowTimeList`) và `GetShowTime` ẩn danh (`[HttpGet]` trần, không có `[Authorize]`); `CreateShowTime` (`[HttpPost]`), `UpdateShowTime` và `DeleteShowTime` chỉ dành cho Admin. `GetShowTimeCalendar` (Admin, `[HttpPost]`, `PagingSearchDTO`) phục vụ thời khóa biểu tuần của admin: các filter `movieId`, `theaterId`, `projectionForm`, `from`, `to` (StartTime, nửa mở) được áp dụng trong SQL và nó trả các dòng `ShowTimeCalendarItemDTO` gọn nhẹ (không có tên phòng/giá; mở một khối bằng `GetShowTime`). Kích thước trang bị chặn bởi `[Range(0, 200)]` của `PagingSearchDTO`; UI kéo các trang 2..N song song. `GetShowTime` là ẩn danh, và `ControllerAuthorizationCoverageTests.AnonymousAllowList` (`:59`) ghi nhận nó là công khai có chủ đích. Cần ý kiến của chủ sản phẩm: xác nhận `GetShowTime` có chủ đích là công khai | Admin | |
| `MovieTypeDetail` | danh sách ẩn danh | Admin (Create/Delete) | Bảng nối Movie↔MovieType |
| `Room seat map` | `GetRoomSeatMap` = `RoleNames.StaffApp` | Admin | `SaveRoomSeatMap`, `ResizeRoomSeatGrid`, `RemoveRoomSeat` |
| `Invoice (admin)` | Admin | Admin | `GetInvoices` (`PagingSearchDTO.Filters`: `status` = `InvoiceStatus`, `theaterId` = Guid → chỉ hóa đơn của rạp đó; không có `theaterId` thì liệt kê mọi rạp, gồm cả các dòng cũ có rạp null; mỗi `InvoiceAdminDTO` mang `TheaterId` + `TheaterName`, đều null ở các dòng cũ), `UpdateInvoiceStatus` (giá trị enum không xác định bị từ chối; các chuyển trạng thái bị ràng buộc, xem business-rules), `DeleteInvoice` (khôi phục tồn kho đồ ăn, điểm đã đổi nếu đang Pending) |
| `Loyalty` | `GetEffectiveLoyaltyRate` ẩn danh; phần còn lại Admin | Admin | `SaveLoyaltySetting` (yêu cầu `TheaterId`), `ResetTheaterLoyaltyToDefault` (`[HttpDelete]`, `theaterId` query); `GetEffectiveLoyaltyRate?theaterId=` (bắt buộc) trả `{pointsPerUnit, pointValueVnd, isCustom}`. Không có endpoint cho thiết lập toàn cục |
| `Combo` | `GetComboComponents` `[AllowAnonymous]` | `RoleNames.Admin` | `SaveComboComposition` |

### Các region khu vực nhân viên (gate bằng composite `RoleNames.*`, không phải Admin thuần)

| Region | Gate vai trò | Các action |
|---|---|---|
| `Gate` | `RoleNames.GateKeepers` (`Admin,TheaterStaff`) | `Scan` (quét QR — một lần quét bị từ chối vẫn là HTTP 200 với trường `Outcome`; chỉ lỗi xác thực mới là 403; vé phim nhóm K được cho vào trả `GuardianRequired=true`; vé của nhóm đối tượng cần kiểm tra giấy tờ trả `RequiresIdCheck=true` ở mọi outcome có hiển thị chi tiết vé, tức là không phải `NotFound`, `NotPaid` hay `WrongTheater`), `Lookup` (tìm vé đã thanh toán trong ngày theo mã hóa đơn/số điện thoại) |
| `BoxOffice` | `RoleNames.Sellers` (`Admin,TheaterStaff`) | `Quote` (giá dry-run), `Sell` (tạo trực tiếp hóa đơn `Paid`), `GetShowtimesToday`, `FindCustomer` (theo số điện thoại chính xác) |
| `StaffReport` | `RoleNames.Reporting` (chỉ `Admin`) | `GetAuditLog` (phân trang `PagingSearchDTO`, không có giới hạn 92 ngày; filters `from`, `to`, `action` (enum `AuditAction`), `actorId`, `theaterId` (rạp ngoài phạm vi người gọi là 403); filter `from`/`to` nhận ngày trần `yyyy-MM-dd` như một ngày theo đồng hồ của RẠP, Asia/Ho_Chi_Minh 00:00 tới 23:59:59.997, được đổi sang UTC trước khi so với `CreationTime` UTC, nên một hành động lúc 03:00 giờ địa phương thuộc ngày địa phương đó; giá trị có giờ trong ngày được dùng nguyên như gửi. Đây là ngày dương lịch, khác với báo cáo doanh thu có ngày kinh doanh bắt đầu từ mốc cắt 06:00), `GetSales`, `GetOccupancy`, `GetKpis` (`StaffReportRequest`: khoảng ngày bị chặn ở 92 ngày, giới hạn theo rạp) |
| `Operations` | `RoleNames.StaffApp` (`Admin,TheaterStaff`); `BlockSeat`/`BlockRoom` chỉ dành cho `RoleNames.Approvers` (`Admin`) | `GetScheduleBoard`, `ReportIncident`, `GetIncidents`, `GetIncident`, `ResolveIncident`, `BlockSeat`, `BlockRoom` (`BlockSeat`/`BlockRoom` yêu cầu vai trò `Approvers` hoàn toàn — nếu không thì 403, không có đường thay thế bằng PIN; chúng đặt `Incident.BlocksSeat`/`BlocksRoom`, và cờ `Unblock` tùy chọn của `ResolveIncident`, cũng cần `Approvers`, mở lại ghế/phòng) |

---

## 4. SignalR hub (không phải controller, nhưng thuộc bề mặt API)

| Hub | Route | Xác thực | Ghi chú |
|---|---|---|---|
| `BookingHub` | `/hubs/booking` | mở cho khách (không cần token để kết nối, `JoinRoom` và nhận sự kiện); `[Authorize]` trên `LockSeat` và `UnlockSeat` | `JoinRoom`, `LockSeat`, `UnlockSeat`, `ExtendHold` (client→hub, `[Authorize]`: kéo dài các khóa còn hiệu lực của chính người gọi lên tổng cộng 15 phút khi vào trang thanh toán; `LockSeat`/`UnlockSeat` chưa xác thực bị hub từ chối bằng lỗi hub); một người dùng giữ tối đa 20 khóa trên mọi connection và được gửi 30 yêu cầu `LockSeat` mỗi phút, vượt quá thì người gọi nhận `SeatLockFailed`; `SeatLockFailed` (chỉ gửi người gọi), `SeatLocked` (phát cho phòng tới mọi người trừ người khóa, payload = chỉ seat id)/`SeatUnlocked`/`SeatBooked` (phát theo group). Khi ngắt kết nối (`OnDisconnectedAsync`) các ghế mà kết nối bị rớt đang giữ được nhả kèm broadcast `SeatUnlocked` |
| `StaffHub` | `/hubs/staff` | `[Authorize(Roles=RoleNames.StaffApp)]` | `IncidentRaised` là sự kiện server-to-client duy nhất (`StaffHub.IncidentRaisedEvent`); `JoinTheater(theaterId)` / `LeaveTheater(theaterId)` (client-to-hub). Không có sự kiện đơn đồ ăn hay tồn kho |

JWT cho cả hai được đọc từ query string `access_token` với mọi đường dẫn bắt đầu bằng `/hubs` (cấu hình trong `Program.cs`), không phải header `Authorization`.

---

## Sai lệch / điểm cần xác minh thêm

- `PaymentController.ValidateTicket` được gate bằng `[Authorize(Roles = RoleNames.Admin)]` (chỉ Admin), trong khi region `Gate/Scan` của `CinemaController` (luồng quét vé ở cổng rõ ràng được nhân viên dùng) được gate bằng `RoleNames.GateKeepers` (`Admin,TheaterStaff`). Nếu trên thực tế `TheaterStaff` được dự định làm check-in ở cổng (UI quét vé ở cổng của app CinemaStaff gọi `Gate/Scan`, không phải `PaymentController.ValidateTicket`), hãy xác nhận hai cái này là cùng một thao tác logic được phơi bày hai lần với gate vai trò khác nhau, hay là hai đường code riêng biệt (ghi đè thủ công của admin so với thiết bị cổng của nhân viên). Cần ý kiến của chủ sản phẩm: `ValidateTicket` là cơ chế ghi đè thủ công có chủ đích của admin hay là endpoint không dùng cần loại bỏ.
- `PaymentController` có nhóm `GetInvoices`(Admin)/`GetRevenue*` riêng, trùng mục đích với region `Invoice (admin)` của `CinemaController` và `StaffReport.GetSales`. Không nhất thiết là lỗi (DTO/phạm vi khác nhau), nhưng bên sử dụng khác nhau (xem ghi chú ở mục Invoices). Cần ý kiến của chủ sản phẩm: bề mặt nào là chuẩn.
