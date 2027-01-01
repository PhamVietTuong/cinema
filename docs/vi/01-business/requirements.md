# Yêu cầu (Requirements)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/01-business/requirements.md)

> Mục đích: Những gì hệ thống hiện cho phép từng loại người dùng làm, suy ra từ bề mặt API đang chạy và mô hình vai trò.
> Nguồn: `docs/en/03-technical/api-spec.md`, `docs/en/01-business/roles-permissions.md`, `docs/en/01-business/business-rules.md`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Controllers/CinemaController.cs`
> Rà soát lần cuối: 2026-12-21

Đây là bản kiểm kê năng lực của những gì đang tồn tại hôm nay (đã đối chiếu với code), không phải product backlog. Những thứ hệ thống cố ý không làm được liệt kê dưới mục "Explicitly not supported" (không hỗ trợ rõ ràng) để không bị nhầm là chỗ còn thiếu cần bổ sung.

## 1. Năng lực dành cho khách hàng (CinemaUser)

| Lĩnh vực | Năng lực | Endpoint hỗ trợ |
|---|---|---|
| Tài khoản | Đăng ký, đăng nhập (mật khẩu/Google/Facebook), 2FA (OTP qua email/SMS), quên/đặt lại mật khẩu, xác minh email, quản lý tùy chọn nhận thông báo, đổi mật khẩu | `IdentityController.*` |
| Khám phá | Duyệt phim đang chiếu/sắp chiếu/gợi ý, xem chi tiết phim + điểm đánh giá bên ngoài (OMDb), duyệt rạp (kể cả theo phim), xem suất chiếu | `CinemaController` Movies/Theaters/ShowTimes |
| Đánh giá | Chấm điểm và bình luận phim, nhưng chỉ sau khi đã xem (có hóa đơn Paid của một suất chiếu đã qua của phim đó) | `CinemaController.RateMovie`/`AddComment` |
| Khuyến mãi | Xem các chương trình khuyến mãi đã công bố, xem splash banner đang hiệu lực một lần mỗi phiên trình duyệt | `GetPublishedPromotionPrograms`, `GetActiveSplashBanner` |
| Đặt vé | Xem sơ đồ ghế + trạng thái khóa ghế trực tiếp (SignalR), xem giá, xem ghế đang được giữ trực tiếp (cả khách chưa đăng nhập), khóa/mở khóa ghế theo thời gian thực (chỉ khách hàng đã đăng nhập), áp dụng mã giảm giá / điểm tích lũy, tạo booking, thanh toán qua cổng (VNPay/Sandbox), polling trạng thái hóa đơn sau khi redirect | `PaymentController.*`, `BookingHub` |
| Sau khi mua | Xem hóa đơn/vé của mình, xem xác nhận vé điện tử (email/SMS) | `GetMyInvoices`, `GetInvoice` |
| Hồ sơ | Cập nhật hồ sơ, đặt tùy chọn nhận thông báo | `IdentityController.UpdateProfile`/`UpdateNotificationPreferences` |

### Explicitly not supported (Customer) - Không hỗ trợ rõ ràng (Khách hàng)
- Khách tự hoàn tiền hoặc tự hủy booking đã `Paid`.
- Khách tự hủy booking còn Pending: booking Pending chỉ được dọn bởi job reaper hóa đơn quá hạn 15 phút (`ExpireStalePendingBookingsAsync`), không phải do khách thao tác.

## 2. Năng lực của nhân viên rạp (CinemaStaff)

| Lĩnh vực | Năng lực | Endpoint / vai trò hỗ trợ |
|---|---|---|
| Quầy vé | Báo giá và lập đơn bán tại quầy (luôn là `Paid` ngay khi tạo), tra khách theo số điện thoại, xem các suất chiếu trong ngày của rạp | `RoleNames.Sellers` |
| Cổng soát vé | Quét vé QR để cho vào, tra vé đã trả trong ngày theo mã hóa đơn/số điện thoại | `RoleNames.GateKeepers` |
| Vận hành | Xem bảng lịch chiếu, báo sự cố, xem/xử lý sự cố (xử lý kèm mở khóa cần `Approvers`) | `RoleNames.StaffApp` (+`Approvers` để mở khóa) |
| Sơ đồ ghế | Xem (không sửa) sơ đồ ghế của phòng | `RoleNames.StaffApp` |

### Explicitly not supported (TheaterStaff) - Không hỗ trợ rõ ràng (Nhân viên rạp)
- Đóng két / chốt ca cuối ngày, chấm công, công việc/checklist, quản lý kho/kế hoạch lưu trữ, bàn chăm sóc khách hàng/hậu mãi, giao diện hoàn/đổi vé (trường `Invoice.ExchangedFromInvoiceId` vẫn còn nhưng không có quy trình đổi vé nào được mở ra), hàng đợi nhận đồ ở bếp / cảnh báo sắp hết hàng — không thứ nào trong số này có trong cây tính năng hay sidebar của `CinemaStaff`.
- Chạy báo cáo doanh thu/lấp đầy/KPI (region `StaffReport` chỉ dành cho Admin dù tên gọi như vậy).
- Mọi thao tác ghi lên danh mục/giá/rạp/phim/khuyến mãi — tất cả bị chặn bằng literal `Admin`, không phải `TheaterStaff`.

## 3. Năng lực của Admin (CinemaAdmin)

| Lĩnh vực | Năng lực |
|---|---|
| Danh mục | CRUD đầy đủ: phim (kèm đoàn làm phim/diễn viên, thể loại), rạp, phòng, loại phòng (+ giá ghi đè theo nhóm đối tượng khách), loại ghế (chỉ đổi tên/đổi màu — không tạo/xóa), nhóm đối tượng khách (patron category), khung giờ, ma trận giá vé, suất chiếu, giới hạn độ tuổi, loại phim, ngày lễ, nhân sự (diễn viên/đoàn làm phim), đồ ăn & thức uống (kèm combo) |
| Giá & khuyến mãi | Quản lý chương trình khuyến mãi (theo mã hoặc tự áp dụng, giá cố định/giảm phần trăm, giới hạn theo lịch), tỉ lệ tích điểm theo từng rạp (mặc định 1.000 VND = 1 điểm; 100 điểm = 1.000 VND) |
| Vận hành nội dung | Kiểm duyệt bình luận (duyệt/từ chối/xóa), quản lý tin tức, quản lý mẫu thông báo, quản lý splash banner, tải ảnh lên |
| Người dùng | Liệt kê/tạo/sửa/xóa người dùng, gán vai trò (vai trò gắn với rạp yêu cầu rạp hợp lệ) |
| Hóa đơn | Liệt kê hóa đơn, ghi đè trạng thái hóa đơn (chuyển trạng thái có ràng buộc; xem business-rules), xóa hóa đơn (hoàn lại tồn kho đồ ăn, điểm đã dùng nếu đang Pending), xem báo cáo doanh thu (theo ngày/phim/rạp) |
| Giám sát nhân viên/vận hành | Mọi thứ TheaterStaff làm được, cộng thêm: chạy báo cáo doanh thu/lấp đầy/KPI, xem audit log, duyệt việc khóa ghế/phòng và ghi đè giá tại POS |

### Explicitly not supported (Admin) - Không hỗ trợ rõ ràng (Admin)
- Hoàn tiền hoặc đảo ngược trạng thái tài chính của hóa đơn `Paid` bằng bất kỳ cơ chế chuyên dụng nào — chỉ có `UpdateInvoiceStatus`; chuyển hóa đơn `Paid` sang `Cancelled/Failed` sẽ giải phóng ghế nhưng không hoàn điểm hay đụng tới cổng thanh toán nào.
- Xuất file CSV/báo cáo phía server — báo cáo trả về JSON; CSV được tạo phía client trong giao diện Admin.

## 4. Yêu cầu xuyên suốt / nền tảng

- Mọi thao tác đọc dạng danh sách/tìm kiếm đều đi qua `POST` + `PagingSearchDTO` + `DefaultSearchResults<T>`, dù chỉ là đọc.
- Mọi cổng thanh toán đều do callback quyết định (callback-authoritative) — redirect của trình duyệt không bao giờ xác nhận thanh toán; chỉ callback server-to-server có chữ ký mới làm được.
- Trạng thái khóa ghế chỉ nằm trong tiến trình (in-memory); đảm bảo bền vững duy nhất chống đặt trùng ghế là unique index ở mức DB cùng job reaper hóa đơn Pending 15 phút.
- Sai lệch vai trò/phạm vi trên một request đã xác thực luôn trả 403, không bao giờ 401 (401 chỉ dành cho "không có token hợp lệ", khiến client frontend bị đăng xuất cưỡng bức).


## 5. Yêu cầu phi chức năng được lượng hóa

Mọi giá trị trong hai bảng đầu được đọc từ code hoặc cấu hình và dẫn file:line. Bảng thứ ba liệt kê những con số mà người đọc có thể mong đợi nhưng chưa ai đo; chúng được để mở chờ đầu vào, không ước lượng.

### 5.1 Do ứng dụng thực thi

| ID | Nhóm | Yêu cầu | Giá trị | Nguồn (file:line) |
|---|---|---|---|---|
| NFR-01 | Bảo mật | Login, Register, ResetPassword, ConfirmEmail, GoogleLogin, FacebookLogin và VerifyTwoFactor bị giới hạn tốc độ theo từng client | Mặc định 10 request mỗi 1 phút (cửa sổ cố định, không xếp hàng; vượt giới hạn trả 429); `RateLimiting:AuthPermitLimit` ghi đè con số 10, giá trị thiếu hoặc không hợp lệ thì giữ 10 | `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Helpers/RateLimitPolicies.cs:23-35,64-65`; áp dụng trong `IdentityController.cs:31`, `:48`, `:82`, `:99`, `:133`, `:150`, `:167` (`[EnableRateLimiting(RateLimitPolicies.Auth)]`) |
| NFR-02 | Bảo mật | ForgotPassword và ResendVerification (có gửi email) bị giới hạn chặt hơn | 3 request mỗi 15 phút | `RateLimitPolicies.cs:73-74`; áp dụng trong `IdentityController.cs:65`, `:116` (`RateLimitPolicies.AuthEmail`) |
| NFR-03 | Bảo mật | Khóa tài khoản sau các lần đăng nhập sai liên tiếp (nhập sai mã 2FA cũng được tính) | 5 lần sai, sau đó khóa 15 phút | `cinemabe/Cinema/2-Business/Cinema.Business/Managers/Auth/AuthManager.cs:70-71` |
| NFR-04 | Bảo mật | Thời hạn access token, không có refresh token; tài khoản được kiểm tra lại mỗi request | 24 giờ (`JWT:ExpiryHours`, mặc định 24); việc bị cấm, hạ quyền, đổi rạp và đổi mật khẩu làm token mất hiệu lực ngay (`TokenRevalidator`) | `cinemabe/Cinema/3-Data/Cinema.Data/Services/JwtTokenService.cs:52`; `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/appsettings.json:19` |
| NFR-05 | Bảo mật | Thời hạn mã hai yếu tố (6 chữ số, băm SHA-256, dùng một lần) | 5 phút | `AuthManager.IssueTwoFactorCodeAsync` |
| NFR-06 | Bảo mật | Chi phí lưu trữ mật khẩu | PBKDF2-SHA256, 100000 vòng lặp | `cinemabe/Cinema/2-Business/Cinema.Business/Security/PasswordHasher.cs:14` |
| NFR-07 | Bảo mật | Độ dài mật khẩu khi đăng ký, đặt lại, đổi mật khẩu và Admin tạo tài khoản | 8 đến 100 ký tự | `cinemabe/Cinema/2-Business/Cinema.Business.DTO/Auth/RegisterRequest.cs:21`, `ResetPasswordRequest.cs:16`, `ChangePasswordRequest.cs:11`, `CreateUserRequest.cs:22` (cùng thư mục) |
| NFR-08 | Toàn vẹn dữ liệu | Thời hạn khóa ghế mang tính tư vấn (trong bộ nhớ, một tiến trình) | 5 phút, không gia hạn khi khóa lại; tối đa 20 khóa mỗi người dùng trên mọi connection và 30 yêu cầu khóa mỗi phút mỗi người dùng | `cinemabe/Cinema/2-Business/Cinema.Business/Managers/SeatLockRegistry.cs:26` (`SeatLockRegistry._seatLockTtl`), `:18` (`MaxLocksPerUser`), `:20` (`MaxLockRequestsPerMinute`) |
| NFR-09 | Toàn vẹn dữ liệu | Booking Pending (chưa thanh toán) giữ ghế, sau đó reaper hủy nó | 15 phút; reaper chạy mỗi 1 phút | `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Services/PendingBookingReaper.cs:14-15` |
| NFR-10 | Toàn vẹn dữ liệu | Thời gian giữ thêm cho booking đã bắt đầu thanh toán (khớp thời gian sống của trang thanh toán VNPay) | +15 phút, tức tối đa 30 phút tổng cộng | `BookingManager._paymentGrace` (`BookingManager.cs:1530`); `cinemabe/Cinema/2-Business/Cinema.Business/Payments/VnPayGateway.cs:74` |
| NFR-11 | Toàn vẹn dữ liệu | Một ghế chỉ bán được cho một vé đang hoạt động, xuyên suốt nhiều instance server | Unique filtered index trên `InvoiceTicket(ShowTimeId, RoomId, SeatId)` với điều kiện `IsActive = 1` | `cinemabe/sql/create_db.sql:723` (`IX_InvoiceTicket_ActiveSeat`) |
| NFR-12 | Vận hành | Cửa sổ cho vào cổng trước giờ chiếu (cấu hình qua `Gate:AdmitBeforeMinutes`); phim có độ tuổi tối thiểu từ 13 trở lên sẽ yêu cầu kiểm tra tuổi; phân loại K cho vào kèm banner người giám hộ | 30 phút trước giờ chiếu (mặc định); yêu cầu kiểm tra tuổi từ 13 (mặc định của `Gate:AgePromptMinAge`, chỉ điều khiển cổng soát vé; thanh toán online dùng cố định 13) | `cinemabe/Cinema/2-Business/Cinema.Business/Managers/GateManager.cs:15-18` |
| NFR-13 | Vận hành | Khoảng ngày tối đa của một báo cáo doanh thu, lấp đầy hoặc KPI | 92 ngày | `cinemabe/Cinema/2-Business/Cinema.Business/Managers/StaffReportManager.Sales.cs:11` |
| NFR-14 | Hiệu năng | Lời gọi lấy điểm đánh giá phim bên ngoài (OMDb) không được làm treo trang | HTTP timeout 3 giây; cache 24 giờ khi tìm thấy, 6 giờ khi không tìm thấy, 10 phút khi lỗi | `cinemabe/Cinema/2-Business/Cinema.Business/DependencyInjection.cs:27`; `cinemabe/Cinema/2-Business/Cinema.Business/ExternalRatings/OmdbRatingsProvider.cs:30-32` |
| NFR-15 | Hiệu năng | Trang lớn nhất của `SearchShowTimesAsync` và `GetCommentsAsync`. Các endpoint danh sách `PagingSearchDTO` khác không có giới hạn: tìm trong `Cinema.Business` các giới hạn `Math.Min(...PageSize...)` khác không thấy cái nào | 100 dòng suất chiếu, 50 bình luận | `cinemabe/Cinema/2-Business/Cinema.Business/Managers/MovieManager.cs` (`SearchShowTimesAsync`, `GetCommentsAsync`) |
| NFR-16 | Vận hành | Email nhắc lịch suất chiếu | Job chạy mỗi 5 phút, nhắc trước giờ bắt đầu khoảng 60 phút, quét một dải 15 phút | `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/Services/ShowtimeReminderService.cs:18-20` |
| NFR-17 | Tính đúng đắn | Lịch ngày kinh doanh dùng giờ Việt Nam | UTC+7 (`Asia/Ho_Chi_Minh`, dùng offset cố định khi HĐH thiếu múi giờ) | `cinemabe/Cinema/2-Business/Cinema.Business/Helpers/BusinessCalendar.cs:31` |

### 5.2 Do build pipeline thực thi

| ID | Nhóm | Yêu cầu | Giá trị | Nguồn (file:line) |
|---|---|---|---|---|
| NFR-18 | Chất lượng | Line coverage của package `Cinema.Business` không được thấp hơn ngưỡng | 73% (chỉ được nâng lên, không bao giờ hạ) | `.github/workflows/ci.yml` (job backend, bước coverage ratchet, `ci.yml:67`); `.github/scripts/check-coverage.py` |
| NFR-19 | Chất lượng | Cảnh báo analyzer của backend không được tăng vượt baseline | Baseline 632 cảnh báo, tăng tối đa 5% | `.github/workflows/ci.yml` (job backend, bước analyzer ratchet, `ci.yml:42`); `.github/scripts/analyzer-baseline.txt:1` |
| NFR-20 | Chất lượng | Frontend lint sạch | Không cảnh báo và không lỗi (`--max-warnings 0`) | `cinemafe/package.json:11` |

### 5.3 Chưa đo

| Chất lượng | Con số | Trạng thái |
|---|---|---|
| Thời gian phản hồi của các endpoint đặt vé và thanh toán (ví dụ p95) | không có | Student input needed: chưa đo. Có script tải k6 trong `performance/k6/` (xem `performance/README.md`), nhưng không có con số thời gian phản hồi hay đồng thời nào được ghi làm baseline yêu cầu. |
| Số người dùng đồng thời hoặc số lượt chọn ghế đồng thời mà hệ thống chịu được | không có | Student input needed: chưa đo. Khóa ghế chỉ nằm trong tiến trình (`SeatLockRegistry._seatLockTtl`), nên giới hạn một tiến trình chưa bao giờ được thử với tải thật. |
| Mục tiêu về tính sẵn sàng hoặc uptime | không có | Student input needed: chưa đo, và chưa có deployment pipeline (`docs/en/05-process/deployment.md`). |
| Mục tiêu khôi phục (tần suất backup, thời gian restore) | không có | Student input needed: chưa đo, và không có quy trình backup nào được ghi trong repository. |
| Khả năng tiếp cận (bàn phím, trình đọc màn hình, độ tương phản) | không có | Student input needed: chưa đo. Không có đợt kiểm tra khả năng tiếp cận nào được ghi lại; `ci.yml` ghi chú các rule lint a11y label của frontend được giữ ở mức cảnh báo. |
| Quyền riêng tư và lưu trữ dữ liệu cá nhân (điện thoại, email, điểm thưởng; `AuditLog` chỉ chèn thêm và không có khóa ngoại nên tồn tại lâu hơn người dùng đã xóa) | một phần | Có bằng chứng đồng ý: email khuyến mãi là opt-in (mặc định tắt) và mỗi lần đổi đồng ý cùng mỗi lần xác nhận tuổi online đều là một dòng `AuditLog` (`ConsentChanged`, `AgeConfirmed`). Vẫn cần Student input: còn lưu những gì khác, trong bao lâu, và khách hàng yêu cầu xóa bằng cách nào. Không có quy tắc lưu trữ nào trong code hoặc docs. |
| Lưu trữ log (volume `cinema-logs` trong `docker-compose.yml`) | không có | Student input needed: chưa đo hay định nghĩa. Không có xoay vòng hay thời hạn lưu nào được ghi. |
| Kiểm thử bảo mật ngoài việc quét secret bằng gitleaks và các bản kiểm toán advisory của NuGet và npm trong `ci.yml` (ví dụ penetration test) | không có | Student input needed: đã làm hay chưa. Cả hai bản kiểm toán chỉ mang tính thông tin (`continue-on-error`). |
| Ma trận trình duyệt và thiết bị hỗ trợ ngoài quy tắc responsive trong `AGENTS.md` (độ rộng điện thoại, máy tính bảng nhỏ, máy tính bảng) | không có | Student input needed: bạn đã thử trên trình duyệt và thiết bị nào. |
