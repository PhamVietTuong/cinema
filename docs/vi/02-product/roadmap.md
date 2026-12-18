# Lộ trình (Roadmap)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/02-product/roadmap.md)

> Mục đích: Backlog tính năng và trạng thái của nền tảng rạp chiếu phim đa rạp, được cấu trúc lại từ roadmap ở thư mục gốc repo.
> Nguồn: E:\cinema\ROADMAP.md
> Rà soát lần cuối: 2026-12-13

Trạng thái được xác minh trực tiếp với code vào ngày 2026-12-13.

**Chú giải** — Hoàn thành (done) · Một phần (partial: tầng dữ liệu đã có, cần thêm nghiệp vụ/API/UI) · Mới (new)
Kích cỡ: S (~nửa ngày) · M (1-2 ngày) · L (3+ ngày / hạ tầng)

## Mới hoàn thành gần đây

- Sửa theo khảo sát thị trường (2026-11-14): giới hạn độ tuổi được áp dụng cả online và tại cổng (xác nhận từ 13 tuổi, banner người giám hộ cho phim loại K), kiểm tra bán vé online (suất chiếu còn mở, `MaxSeatsPerBooking` theo từng rạp), các nhóm đối tượng cần kiểm tra giấy tờ chỉ bán tại quầy, không bán online.
- Đơn giản hóa giảm giá (2026-11-14): mỗi hóa đơn một `PromotionProgram` cộng với đổi điểm; không có phần trăm theo hạng, không có thẻ quà tặng.
- Mức trần khuyến mãi theo từng rạp (thêm 2026-11-14) đã bị gỡ bỏ lại (2026-11-16): số tiền tiết kiệm từ khuyến mãi không còn bị giới hạn theo rạp; chỉ `MaxDiscountAmount` của chính chương trình mới giới hạn nó.
- Seed giá suất khuya 0.85 kèm cảnh báo cho admin (2026-11-14).
- Bản ghi đồng ý (consent) và xác nhận độ tuổi trong `AuditLog`, đăng ký nhận email khuyến mãi (2026-11-14).
- Danh mục đa rạp: loại ghế, đồ ăn & thức uống, phòng đều theo từng rạp; trang chi tiết rạp có các tab; giá vé theo loại phòng x loại ghế x khung giờ x ngày lễ; các loại phòng chiếu; trình chỉnh sửa sơ đồ ghế.
- Dọn dẹp tài liệu (2026-11-14): các tài liệu theo chủ đề chỉ mô tả hệ thống hiện tại, các mục bị gỡ được ghi lại trong `docs/en/05-process/history.md`, `market-research.md` đã được điền.

## Các hạng mục ưu tiên đang mở

| Hạng mục | Trạng thái | Kích cỡ | Ghi chú |
|---|---|---|---|
| Hóa đơn điện tử và VAT | Mới | L | Chưa có hóa đơn thuế hay bảng chi tiết VAT. Thuế suất và quy tắc chưa được nghiên cứu (`01-business/market-research.md`, `UNVERIFIED`). |
| Lưu trữ và ẩn danh hóa dữ liệu | Mới | M | Chưa có quy tắc lưu trữ cho số điện thoại, email, điểm hay `AuditLog`; khách hàng không thể tự xóa dữ liệu (Admin có thể xóa người dùng qua `IdentityController.DeleteUser`). Bằng chứng đồng ý đã có sẵn. |
| Các loại ghế VIP | Mới | M | `SeatKind` có `Standard`, `Double` và `Aisle`; chưa có loại VIP. Phạm vi chưa được xác định. |
| Rà soát giá ngày lễ | Hoàn thành (2026-11-21) | S | Hướng đã chọn: hệ số theo từng ngày lễ theo từng khung giờ (`HolidayTimeSlotPrice`), dùng hệ số mặc định của ngày lễ làm dự phòng, chỉnh trên timeline giá của admin (phương án B). Việc ánh xạ ngày lễ vào hàng cuối tuần không được xây dựng. Hai ngày lễ trùng một ngày vẫn được xử lý theo khớp đầu tiên; chủ sở hữu chưa quyết định có cấm trường hợp này hay không. |
| Nhóm được giảm giá tối thiểu (Nghị định 131/2022 điều 10) | Mới | M | Chưa được áp dụng: không có gì ép buộc giảm ít nhất 20% cho các nhóm được liệt kê. Xem `01-business/market-research.md`. |
| Củng cố test (hoãn lại) | Một phần | M | Test dựa trên cơ sở dữ liệu cho các đường store mới và bước chiếm quyền chuyển `Pending -> Paid`, test khởi động ở mức host cho các section SMTP/Twilio, một test kiến trúc về tham chiếu giữa các tầng, `BookingHub.LockSeat` mang tính nguyên tử, một `FallbackPolicy` yêu cầu xác thực. Danh sách đầy đủ nằm trong `_bmad-output/implementation-artifacts/deferred-work.md`. |

## Xác thực & tài khoản

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Đăng nhập Google | Hoàn thành | - | `AuthManager` + `GoogleTokenValidator`; OTP/2FA, xác minh email, khóa tài khoản cũng đã xong. |
| Đăng nhập Facebook | Hoàn thành | - | Đã cài đặt đầu-cuối (`loginWithFacebook()` của `login.component.ts`, backend `IdentityController.FacebookLogin`) nhưng bị chặn bởi `facebookEnabled = !!environment.facebookAppId`; cả hai file env đều để App ID trống, nên nút vẫn ẩn cho đến khi cấu hình App ID/secret Facebook thật. |
| Phân quyền theo vai trò (admin / nhân viên rạp / khách hàng) | Hoàn thành | - | `TheaterStaff` là vai trò thứ ba (`RoleNames.cs`, `UserType.Name`), luôn bị giới hạn theo rạp qua claim JWT `theaterId`, với bộ tính năng quầy vé/soát vé/vận hành trong `CinemaController` và app `CinemaStaff`. Xem `docs/en/01-business/roles-permissions.md`. |

## Đặt vé & vé

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Giữ/khóa ghế khi thanh toán | Hoàn thành | - | `ConcurrentDictionary` tĩnh trong `SeatLockRegistry` (cục bộ theo tiến trình; `BookingManager` ủy quyền cho nó). |
| Tình trạng ghế theo thời gian thực | Hoàn thành | - | SignalR `BookingHub`. |
| Đặt combo đồ ăn/thức uống cùng vé | Hoàn thành | - | `InvoiceFoodAndDrink` được nối đầu-cuối vào `booking-checkout.component.ts` (đã xử lý hết hàng). |
| Xem vé đã đặt | Hoàn thành | - | Lịch sử đặt vé trong `profile.component.ts`; khách không thể hủy (chỉ reaper 15 phút mới dọn được hóa đơn Pending). |
| Vé điện tử + mã QR | Hoàn thành | - | Hiển thị bằng `cl-qr-code` dùng chung trong `profile`, `booking-checkout` và `payment-return`; `cl-ticket-card` chỉ dùng ở biên lai POS của CinemaStaff. |
| Cổng thanh toán (VNPay) | Hoàn thành | L | VNPay là cổng thật duy nhất và là tùy chọn thanh toán duy nhất. |
| Email/SMS xác nhận đơn hàng | Hoàn thành | - | `BookingManager.SendConfirmationAsync` gửi qua `NotificationDispatcher`; việc gửi theo kiểu cố gắng hết sức (best-effort) (xem hạ tầng nhắn tin bên dưới). |

## Khám phá & tương tác

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Đánh giá & bình luận | Hoàn thành | - | Điểm được kiểm tra 1-10 (400), bình luận dài 1-2000 ký tự, phản hồi chỉ gắn một cấp vào bình luận gốc đã duyệt của cùng phim, và mỗi người dùng chỉ có một đánh giá cho mỗi phim. Bấm sao vẫn giữ lại bài đánh giá đã lưu. CinemaUser hiển thị "No ratings yet" (không có vòng tròn), đánh giá và bài đánh giá riêng tư của chính người xem (`myRating`/`myReview`), form phản hồi, "load more" bình luận (`GetMovieComments`) và sửa/xóa bình luận của chính mình (`UpdateOwnComment`/`DeleteOwnComment`). Chỉ người đã xem phim mới được đánh giá/bình luận/phản hồi (nếu không trả 403, UI chỉ đọc). Bình luận phải qua admin kiểm duyệt. |
| Gợi ý phim theo sở thích | Hoàn thành | - | `CinemaController.GetRecommendedMovies` → `MovieManager.GetRecommendedAsync`, cá nhân hóa cho người dùng đã đăng nhập (phim điểm cao nhất cho người ẩn danh), được nối vào trang chủ CinemaUser. |
| Tìm kiếm & lọc phim/suất chiếu (rạp, ngày, giờ, thể loại, ngôn ngữ) | Hoàn thành | M | Đã xong: `GetMovies` lọc phía server theo thể loại (`movieTypeId`), `language`, `theaterId`, `date` và `status` (now/coming) trên tất cả các trang; `SearchShowTimes` tìm suất chiếu xuyên các phim với `theaterId`/`movieTypeId`/`language`/`date`/`timeFrom`/`timeTo`; `GetMovieLanguages` cấp dữ liệu cho bộ lọc ngôn ngữ. UI: `cl-filter-pills` trên `/movies` của CinemaUser (gồm cả tab "Showtimes"). |
| Rạp gần nhất theo vị trí | Hoàn thành | - | `Theater.Latitude`/`Longitude` (nhập tay cho từng rạp trong CinemaAdmin, không có API geocoding) + định vị của trình duyệt + sắp xếp theo khoảng cách Haversine trên danh sách rạp của CinemaUser. |

## Thành viên & khuyến mãi

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Thành viên / điểm / mã khuyến mãi | Hoàn thành | - | Các hạng `MemberShip` + `PromotionProgram` (mã/tự động áp dụng) đã có; cộng điểm khi mua và nâng hạng đã được nối (`BookingManager.ApplyPaidSideEffectsAsync`). |
| Khuyến mãi phạm vi toàn hệ thống HOẶC theo từng rạp | Hoàn thành | - | Các dòng `PromotionProgramSchedule` giới hạn một chương trình cho các rạp/ngày/giờ cụ thể (không có dòng nào = toàn hệ thống); được áp dụng khi đổi khuyến mãi trong `BookingManager.MatchesProgramScope`. |

## Quản trị & báo cáo

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Dashboard | Hoàn thành | - | Dashboard "Ledger Plus" với các ô KPI và biểu đồ doanh thu 7/30 ngày (xem `features.md`). |
| Thống kê doanh thu & báo cáo chi tiết | Một phần | M | Báo cáo doanh số, tỷ lệ lấp đầy và KPI đã có (`modules/overview/reports`); bộ báo cáo đầy đủ hơn (theo khung giờ, xu hướng bán vé) chưa được xác định. |
| Dashboard thống kê nâng cao | Mới | M | Biểu đồ phong phú hơn dựa trên các báo cáo ở trên (biểu đồ đường doanh thu 7/30 ngày đã có trên dashboard). |
| Chế độ tối (admin) | Hoàn thành | - | Nút chuyển trong `cl-app-shell` dùng chung, dựa trên `ThemeService`. |

## Nền tảng / hạ tầng

| Tính năng | Trạng thái | Kích cỡ | Ghi chú / câu hỏi mở |
|---|---|---|---|
| Nhắn tin (email/SMS) | Một phần | M | Các nhà cung cấp đã được cài đặt nhưng chưa được kiểm chứng với tài khoản thật: `SmtpNotificationService` (email) và `TwilioSmsNotificationService` (SMS) nhận `SmtpOptions`/`TwilioOptions` có kiểu được kiểm tra khi khởi động (một section điền dở sẽ làm host không khởi động được), chuẩn hóa số điện thoại về E.164 (`0900123456` -> `+84900123456`) và áp dụng timeout khi gửi; chưa cấu hình thì quay về bộ gửi dev-log. Không có hàng đợi outbox/retry (gửi lỗi chỉ bị ghi log, không được thử lại). |
| Nhắc suất chiếu | Hoàn thành | - | `ShowtimeReminderService` chạy mỗi 5 phút và nhắc khoảng 60 phút trước giờ bắt đầu (`03-technical/architecture.md`, `01-business/requirements.md` NFR-16); việc gửi phụ thuộc vào các nhà cung cấp nhắn tin ở trên. |
| Đa ngôn ngữ (i18n) | Một phần | L | `@ngx-translate/core` với file tiếng Việt và tiếng Anh cho mỗi app; mức bao phủ mọi màn hình chưa được kiểm toán. |
| Chatbot hỗ trợ | Hoàn thành | - | Dựa trên luật, không có LLM/API key: khớp từ khóa với một bộ FAQ soạn sẵn (đặt vé, suất chiếu, hủy, thành viên, rạp gần nhất, thanh toán, combo) trong `CinemaUser/shared/chatbot`. |

## Các bước tiếp theo đề xuất

1. Hạ tầng nhắn tin (Một phần, M): chạy thử các provider SMTP/Twilio với tài khoản thật; thêm outbox nếu cần đảm bảo việc gửi.
2. Thống kê doanh thu & báo cáo chi tiết (Một phần, M): xác định bộ báo cáo đầy đủ.
3. Các hạng mục ưu tiên đang mở ở trên, theo thứ tự của chủ sở hữu.

Các mảng lớn hơn (hóa đơn điện tử và VAT, mức bao phủ i18n) nên được lên lịch riêng.
