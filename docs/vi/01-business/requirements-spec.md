# Đặc tả yêu cầu (REQ, use case, truy vết)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/01-business/requirements-spec.md)

> Mục đích: Bản đặc tả yêu cầu theo mẫu báo cáo môn Kiểm thử phần mềm: yêu cầu có mã `REQ-nn` và độ ưu tiên, use case dạng văn bản, bảng truy vết REQ → US → AC → test.
> Nguồn: `docs/en/01-business/requirements.md`, `docs/en/01-business/user-stories.md`, `docs/en/01-business/business-rules.md`, `e2e/coverage/*.md`, `docs/en/03-technical/drawio/cinema.drawio` (trang 1: sơ đồ use case toàn hệ thống, trang 2 theo vai trò; UC-06 ở trang 10 và UC-08 ở trang 11, đồng thời là khung F và khung G của trang sequence tổng hợp số 4)
> Rà soát lần cuối: 2026-12-21

Tài liệu này không thêm tính năng mới: mỗi `REQ` gom một hay nhiều `US-nn` đã có trong [user-stories.md](user-stories.md) (kèm tiêu chí chấp nhận `AC-nn.n`). Phần phi chức năng dùng lại `NFR-01…20` của [requirements.md](requirements.md) mục 5.

## 1. Thang độ ưu tiên

Dùng MoSCoW, xếp theo rủi ro nếu hệ thống thiếu chức năng đó:

| Mức | Ý nghĩa | Ví dụ |
|---|---|---|
| **Must** | Thiếu thì không bán được vé, hoặc mất tiền/dữ liệu | Đặt ghế, thanh toán, quét vé |
| **Should** | Cần cho vận hành thực tế nhưng có cách làm thay thế tạm | Báo cáo, audit log, 2FA |
| **Could** | Tiện ích, không ảnh hưởng doanh thu | Splash banner, đánh giá phim |

Won't (không làm, đã ghi trong user-stories.md mục "Explicitly out of scope"): hoàn tiền/hủy vé đã `Paid`, khách tự hủy booking `Pending`, đóng két, chấm công, kho.

## 2. Yêu cầu chức năng

Cột **Kiểm thử**: *UT* = unit test backend (`Cinema.Business.Tests`), *E2E* = Playwright/API trong `e2e/tests`. *Gap* = có tiêu chí chưa được test bảo vệ (xem AC tương ứng).

| Mã | Yêu cầu | Vai trò | Ưu tiên | User story | Kiểm thử |
|---|---|---|---|---|---|
| REQ-01 | Đăng ký, đăng nhập mật khẩu/Google/Facebook, quên và đặt lại mật khẩu, khóa tài khoản sau 5 lần sai | Customer | Must | US-01 | UT + E2E (`api-auth`, `api-identity-auth`, `user-auth-register-verify-reset`) |
| REQ-02 | Xác thực hai yếu tố (mã 6 số, hiệu lực 5 phút) | Customer | Should | US-02 | UT. AC-02.5: đăng nhập mạng xã hội bỏ qua 2FA (ghi nhận, chưa sửa). Bật/tắt 2FA chỉ qua API `SetTwoFactor`, chưa có màn hình nào |
| REQ-03 | Duyệt phim đang chiếu/sắp chiếu, chi tiết phim, điểm OMDb | Customer | Must | US-03 | UT + E2E (`api-public-catalog`) |
| REQ-04 | Xem rạp và suất chiếu theo phim | Customer | Must | US-04 | UT + E2E |
| REQ-05 | Sơ đồ ghế thời gian thực, khóa/mở khóa ghế (SignalR) | Customer | Must | US-05 | UT + E2E (`api-seat-hub`) |
| REQ-06 | Mã giảm giá, điểm thưởng, báo giá không ghi dữ liệu | Customer | Should | US-06 | UT + E2E (`api-booking-quote`, `api-loyalty-points`, `api-promotions`) |
| REQ-07 | Thanh toán qua cổng (VNPay/Sandbox); chỉ IPN có chữ ký mới đặt hóa đơn `Paid` | Customer | Must | US-07 | UT + E2E (`api-payment-callback`, `api-payment-flow`) |
| REQ-08 | Trang quay lại sau thanh toán: hiện "đang chờ", không xác nhận giả | Customer | Must | US-08 | UT (backend) + E2E (`user-booking-checkout`); vòng polling ở `payment-return.component.ts` |
| REQ-09 | Giữ ghế hết hạn tự động (15 phút, +15 nếu đã bắt đầu thanh toán) | Customer / hệ thống | Must | US-09 | UT + E2E (`api-booking-lifecycle`) |
| REQ-10 | Chấm điểm và bình luận phim sau khi đã xem | Customer | Could | US-10 | UT + E2E (`api-reviews`) |
| REQ-11 | Splash banner hiện một lần mỗi phiên | Customer | Could | US-11 | UT. AC-11.4 chưa có test hai banner cùng hiệu lực |
| REQ-12 | Lịch sử đặt vé, vé điện tử, email/SMS xác nhận | Customer | Must | US-12 | UT + E2E (`api-my-invoices`) |
| REQ-13 | Tùy chọn nhận thông báo (booking/khuyến mãi/nhắc lịch) | Customer | Could | US-13 | UT. **Gap**: AC-13.3, AC-13.4 (cờ được lưu nhưng không code nào đọc) |
| REQ-14 | Bán vé tại quầy: báo giá, chia tiền mặt/thẻ, giảm giá do Approver | Staff (Seller) | Must | US-14 | UT + E2E (`staff-counter-sale`) |
| REQ-15 | Tra khách theo số điện thoại để gắn điểm thưởng | Staff (Seller) | Should | US-15 | UT |
| REQ-16 | Quét QR soát vé: Admitted/NotFound/NotPaid/WrongTheater/WrongShowTime/AlreadyUsed/TooEarly/Expired/AgeCheckRequired | Staff (GateKeeper) | Must | US-16 | UT + E2E (`api-gate`, `staff-gate-scan`) |
| REQ-17 | Tra vé thủ công theo mã hóa đơn/số điện thoại | Staff (GateKeeper) | Should | US-17 | UT + E2E (`staff-gate-lookup`) |
| REQ-18 | Bảng lịch chiếu trong ngày của rạp | Staff | Could | US-18 | UT + E2E (`staff-schedule-board`) |
| REQ-19 | Báo và xử lý sự cố; khóa/mở khóa ghế, phòng (cần Approver) | Staff | Should | US-19 | UT + E2E (`staff-incidents`) |
| REQ-20 | CRUD danh mục: phim, rạp, phòng, loại ghế, bảng giá, suất chiếu | Admin | Must | US-20 | UT + E2E (`admin-*`) |
| REQ-21 | Chương trình khuyến mãi (cố định/phần trăm, tự áp dụng) | Admin | Should | US-21 | UT + E2E (`admin-promotion-programs`) |
| REQ-22 | Tỉ lệ điểm thưởng theo rạp | Admin | Could | US-22 | UT + E2E (`admin-theater-loyalty`) |
| REQ-23 | Kiểm duyệt bình luận (duyệt/từ chối/xóa) | Admin | Should | US-23 | E2E (`admin-comment-moderation`). **Gap**: AC-23.5, chưa có unit test |
| REQ-24 | Xem và ghi đè trạng thái hóa đơn (chuyển trạng thái có ràng buộc) | Admin | Should | US-25 | UT + E2E (`admin-invoices`) |
| REQ-25 | Báo cáo doanh thu, lấp đầy, KPI (tối đa 92 ngày) | Admin | Should | US-26 | UT + E2E (`staff-sales-reports`, `admin-reports-csv`) |
| REQ-26 | Nhật ký audit (lọc theo hành động, ngày, người, rạp) | Admin | Should | US-27 | UT + E2E (`admin-audit-log`) |
| REQ-27 | Quản lý splash banner và mẫu thông báo | Admin | Could | US-28 | UT + E2E (`admin-splash-banners`, `admin-notification-templates`) |
| REQ-28 | Quản lý tài khoản và phân quyền; không xóa Admin cuối cùng | Admin | Must | US-29 | UT + E2E (`admin-users`, `api-roles-matrix`) |

Tổng: **28 yêu cầu** = 12 Must (REQ-01, 03, 04, 05, 07, 08, 09, 12, 14, 16, 20, 28), 10 Should (REQ-02, 06, 15, 17, 19, 21, 23, 24, 25, 26), 6 Could (REQ-10, 11, 13, 18, 22, 27).

Phần **chưa test hoặc test một phần**: REQ-13 (hai tiêu chí gap), REQ-23 (không có unit test), REQ-11 (thiếu một tình huống), REQ-08 (không có unit test frontend riêng cho vòng polling). Các điểm này nên đưa vào mục "phạm vi không test / rủi ro" của kế hoạch kiểm thử.

## 3. Yêu cầu phi chức năng

Giá trị và nguồn `file:line` của từng `NFR-nn` nằm trong [requirements.md](requirements.md) mục 5.1 và 5.2.

| Nhóm | Mã | Ưu tiên | Ghi chú |
|---|---|---|---|
| Bảo mật (rate limit, khóa tài khoản, JWT, băm mật khẩu, độ dài mật khẩu) | NFR-01 đến NFR-07 | Must | `api-security-fuzz`, UT `AuthServiceTests` |
| Toàn vẹn dữ liệu (khóa ghế, giữ chỗ, unique index vé) | NFR-08 đến NFR-11 | Must | Chống đặt trùng ghế là rủi ro lớn nhất |
| Vận hành (cổng soát vé, giới hạn báo cáo, nhắc lịch, múi giờ) | NFR-12, 13, 16, 17 | Should | Múi giờ rạp `Asia/Ho_Chi_Minh` |
| Hiệu năng (OMDb timeout 3 giây, trang tối đa 100 dòng) | NFR-14, 15 | Should | Có kịch bản k6 trong `performance/` |
| Chất lượng build (coverage ≥ 73%, trần cảnh báo analyzer/lint) | NFR-18 đến NFR-20 | Should | Kiểm trong CI |

Chỉ số chưa đo (xem requirements.md mục 5.3) không được ước lượng ở đây.

## 4. Use case

Sơ đồ use case: `docs/en/03-technical/drawio/cinema.drawio`, trang 1 (trang 2 sắp xếp đúng các use case đó theo vai trò); UC-06 có sequence riêng ở trang 10, UC-08 ở trang 11, và cả hai cũng là khung F, khung G của trang sequence tổng hợp số 4. Dưới đây là đặc tả văn bản cho 8 luồng quan trọng nhất. Mã tiêu chí `AC-nn.n` trỏ về [user-stories.md](user-stories.md).

Lưu ý về vai trò: hệ thống chỉ có 3 role (`Admin`, `TheaterStaff`, `Customer`). "Seller", "GateKeeper" và "Approver" là nhóm quyền trong `RoleNames.cs`, không phải role: `Sellers` và `GateKeepers` = `Admin,TheaterStaff`, `Approvers` = chỉ `Admin` (xem [roles-permissions.md](roles-permissions.md)).

### UC-01 Đặt vé và thanh toán trực tuyến (REQ-05, 06, 07, 08, 09, 12)

| Mục | Nội dung |
|---|---|
| Actor chính | Customer. Actor phụ: cổng VNPay, hệ thống thông báo (email/SMS) |
| Tiền điều kiện | Đã đăng nhập; suất chiếu còn hiệu lực; còn ghế trống |
| Luồng chính | 1. Chọn suất chiếu, xem sơ đồ ghế. 2. Khóa ghế (hiện cho mọi người xem, giữ 5 phút; khách chưa đăng nhập xem được các ghế đang giữ nhưng phải đăng nhập mới chọn được ghế). 3. Chọn đồ ăn, nhập mã giảm giá hoặc điểm; xem báo giá. 4. Tạo booking, hóa đơn ở trạng thái `Pending`. 5. Bắt đầu thanh toán, được chuyển sang VNPay. 6. VNPay gọi IPN có chữ ký; hóa đơn thành `Paid`, cộng điểm. 7. Trình duyệt quay lại, trang kiểm tra hóa đơn và hiện vé kèm QR; gửi email/SMS xác nhận |
| Luồng thay thế | 2a. Ghế đang bị người khác khóa: bị từ chối (AC-05.2). 4a. Hai người cùng đặt một ghế: người thua nhận "just booked by someone else" (AC-05.7). 4b. Điểm đã bị booking khác dùng: "Not enough loyalty points." (AC-06.5). 5a. Số tiền cần trả bằng 0: hóa đơn `Paid` ngay, không gọi cổng (AC-07.8). 6a. Chữ ký sai: IPN trả `RspCode` 97, không đổi gì (AC-07.3). 6b. Sai số tiền: `RspCode` 04 (AC-07.4). 6c. IPN gửi hai lần: chỉ xử lý một lần, `RspCode` 02 (AC-07.5). 7a. Khách hủy ở VNPay: hiện "Payment not completed", không polling (AC-08.0). 7b. IPN chưa tới: polling 2 giây × 15 lần rồi hiện "đang chờ" (AC-08.1) |
| Hậu điều kiện | Thành công: hóa đơn `Paid`, vé có QR, điểm được cộng một lần. Thất bại hoặc bỏ dở: sau 15 phút (30 nếu đã bắt đầu thanh toán) hóa đơn bị hủy, ghế, điểm, tồn kho đồ ăn, lượt dùng mã được trả lại (AC-09.1, AC-09.2) |
| Quy tắc | Chỉ IPN có chữ ký mới đặt `Paid`; trình duyệt không có quyền xác nhận (AC-08.2). IPN luôn trả HTTP 200 đúng dạng `{"RspCode","Message"}` (AC-07.6) |

### UC-02 Đăng nhập có xác thực hai yếu tố (REQ-01, 02)

| Mục | Nội dung |
|---|---|
| Actor chính | Customer |
| Tiền điều kiện | Tài khoản đã xác nhận email, đã bật 2FA (qua API `SetTwoFactor`, chưa có giao diện), không bị khóa |
| Luồng chính | 1. Nhập email và mật khẩu đúng. 2. Hệ thống chưa cấp token, gửi mã 6 số (hiệu lực 5 phút) qua email, và SMS nếu có số điện thoại (AC-02.1). 3. Nhập mã đúng. 4. Nhận token, mã bị tiêu thụ (AC-02.2) |
| Luồng thay thế | 1a. Sai mật khẩu hoặc tài khoản không tồn tại: cùng một thông báo 401 "Invalid credentials." (AC-01.5). 1b. Tài khoản bị khóa: báo khóa dù mật khẩu đúng (AC-01.6). 3a. Mã sai, đã dùng, hết hạn: 401 "Invalid or expired code." (AC-02.3). 3b. Sai tổng cộng 5 lần (mật khẩu và mã dùng chung bộ đếm): khóa 15 phút, mã hiện tại bị hủy (AC-02.4). 1c. Tài khoản `Inactive`/`Banned`: "This account is disabled." (AC-01.7) |
| Hậu điều kiện | Thành công: token 24 giờ; bộ đếm lỗi được reset. Thất bại: bộ đếm tăng, có thể bị khóa 15 phút |
| Ghi chú | Đăng nhập Google/Facebook không hỏi 2FA (AC-02.5, đã ghi nhận) |

### UC-03 Bán vé tại quầy (REQ-14, 15)

| Mục | Nội dung |
|---|---|
| Actor chính | Staff có vai trò Seller (Approver khi cần giảm giá) |
| Tiền điều kiện | Đăng nhập app Staff; suất chiếu thuộc rạp của nhân viên, chưa kết thúc |
| Luồng chính | 1. Chọn suất và ghế. 2. (Tùy chọn) nhập số điện thoại để gắn thành viên (AC-15.1). 3. Báo giá (không ghi dữ liệu, AC-14.2). 4. Nhập tiền mặt/thẻ đủ số tiền. 5. Gửi: tạo hóa đơn `Paid` cùng các lần thanh toán trong một giao dịch (AC-14.1); trả tiền thối nếu thừa (AC-14.3) |
| Luồng thay thế | 1a. Ghế đã bán, bị khóa, hoặc đang giữ bởi quầy khác: từ chối (AC-14.5). 1b. Suất đã kết thúc hoặc của rạp khác: 400 hoặc 403 (AC-14.6). 3a. Giỏ trống, ghế trùng: từ chối (AC-14.4). 4a. Thiếu tiền: từ chối, không lưu gì (AC-14.3). 4b. Không phải Approver mà ghi đè giá: 403; Approver chỉ giảm, không tăng, và việc này vào audit (AC-14.7). 2a. Không có khách tài khoản: số điện thoại không tìm thấy (AC-15.2); dùng điểm mà chưa gắn thành viên: từ chối (AC-15.3) |
| Hậu điều kiện | Hóa đơn `Paid` loại quầy; khách vãng lai không cộng điểm và không gửi email (AC-14.8) |

### UC-04 Quét vé tại cổng (REQ-16, 17)

| Mục | Nội dung |
|---|---|
| Actor chính | Staff có vai trò GateKeeper |
| Tiền điều kiện | Khách có vé điện tử (QR) hoặc mã hóa đơn/số điện thoại |
| Luồng chính | 1. Quét QR. 2. Hệ thống kiểm tra vé `Paid`, còn hiệu lực, đúng rạp, chưa dùng, trong cửa sổ cho vào (mặc định 30 phút trước giờ chiếu). 3. Kết quả `Admitted` kèm phim, phòng, ghế; vé đánh dấu đã dùng bởi người quét (AC-16.1). 4. Mọi lần quét đều ghi audit (AC-16.8) |
| Luồng thay thế | Mã lạ hoặc rỗng: NotFound (AC-16.2). Hóa đơn chưa trả, vé bị vô hiệu: NotPaid (AC-16.3). Rạp khác: WrongTheater, không lộ thông tin (AC-16.4). Đã quét: AlreadyUsed kèm thời điểm và người quét (AC-16.5). Còn hơn 30 phút: TooEarly; quá giờ kết thúc: Expired (AC-16.6). Phim giới hạn tuổi từ 13: AgeCheckRequired cho tới khi xác nhận (AC-16.7). Hai máy quét cùng lúc: chỉ một Admitted (AC-16.8). QR không đọc được: tra thủ công theo mã hoặc số điện thoại, số điện thoại được che (AC-17.1) |
| Hậu điều kiện | Vé đã dùng một lần duy nhất; có dòng audit cho mỗi kết quả |

### UC-05 Giải phóng ghế khi bỏ dở thanh toán (REQ-09)

| Mục | Nội dung |
|---|---|
| Actor chính | Hệ thống (`PendingBookingReaper`, chạy mỗi 1 phút) |
| Tiền điều kiện | Có hóa đơn `Pending` quá hạn: 15 phút, hoặc 30 phút nếu đã bắt đầu thanh toán |
| Luồng chính | 1. Tìm các hóa đơn quá hạn. 2. Hủy hóa đơn. 3. Trả ghế, hoàn điểm đã dùng, hoàn tồn kho đồ ăn, trả lượt dùng mã khuyến mãi (AC-09.1, AC-06.8) |
| Luồng thay thế | Hóa đơn vừa được thanh toán ngay lúc quét: bỏ qua (AC-09.3). IPN trễ trong khoảng gia hạn vẫn xác nhận được (AC-09.2) |
| Hậu điều kiện | Ghế bán lại được; khách không có nút hủy tay (AC-09.4) |

### UC-06 Admin ghi đè trạng thái hóa đơn (REQ-24)

| Mục | Nội dung |
|---|---|
| Actor chính | Admin |
| Tiền điều kiện | Hóa đơn tồn tại; cần xử lý ngoài luồng thông thường |
| Luồng chính | 1. Mở hóa đơn. 2. Chọn trạng thái mới. 3. `Pending → Cancelled`: trả ghế, điểm, tồn kho (AC-25.1). `Pending → Paid`: thêm dòng thanh toán, cộng điểm đúng một lần (AC-25.2) |
| Luồng thay thế | `Paid → Cancelled`: hủy vé nhưng không hoàn điểm hay tiền cổng (AC-25.3). Mở lại hóa đơn đã đóng: từ chối, không ghi gì (AC-25.4). Hai thay đổi cùng lúc: bên thua báo lỗi và rollback (AC-25.5) |
| Hậu điều kiện | Trạng thái đổi một cách nguyên tử; không có cơ chế hoàn tiền |

### UC-07 Admin lên lịch suất chiếu (REQ-20)

| Mục | Nội dung |
|---|---|
| Actor chính | Admin |
| Tiền điều kiện | Phim đang hoạt động; phòng không bảo trì |
| Luồng chính | 1. Chọn phim, phòng, giờ bắt đầu và kết thúc. 2. Hệ thống kiểm tra thời lượng, ngày nằm trong thời gian phát hành, không trùng suất khác, đủ khoảng nghỉ dọn phòng, phòng hỗ trợ 3D nếu là suất 3D. 3. Lưu suất chiếu; giá tính theo ma trận giá, hệ số ngày lễ thắng hệ số tuần, phụ thu 3D cộng sau (AC-20.7) |
| Luồng thay thế | Suất ngắn hơn thời lượng phim, phim ngừng chiếu, ngoài ngày phát hành, phòng bảo trì: từ chối (AC-20.3). Trùng suất hoặc thiếu khoảng nghỉ: từ chối (AC-20.5). Đúng ngày phát hành hoặc ngày kết thúc: cho phép (AC-20.4). Người dùng không phải Admin: 403 (AC-20.9) |
| Hậu điều kiện | Suất chiếu xuất hiện cho khách; khách đặt hạng vé chưa có giá trong loại phòng đó thì bị từ chối (AC-20.8) |

### UC-08 Báo và xử lý sự cố (REQ-19)

| Mục | Nội dung |
|---|---|
| Actor chính | Staff (bất kỳ). Actor phụ: Approver |
| Tiền điều kiện | Đăng nhập app Staff |
| Luồng chính | 1. Staff báo sự cố (ghế, phòng, máy chiếu, âm thanh, an toàn…); sự cố `Open`, chưa khóa gì (AC-19.1). 2. Approver khóa ghế hoặc phòng; ghế đôi khóa cả hai nửa và trả danh sách vé bị ảnh hưởng, không tự hủy vé (AC-19.5). 3. Approver giải quyết sự cố, có thể mở khóa |
| Luồng thay thế | Ghế không thuộc phòng: từ chối (AC-19.2). Không phải Approver mà khóa/mở khóa: 403; khóa ghế lối đi hoặc ghế đã khóa: 400; ghế rạp khác: 403 (AC-19.3). Giải quyết lần hai: 400; sự cố rạp khác: 403 (AC-19.4) |
| Hậu điều kiện | Sự cố ở trạng thái đã giải quyết; thao tác khóa được ghi audit |

## 5. Bảng truy vết

Một REQ truy về story, tiêu chí, và test. Bảng này dùng cho slide "Yêu cầu" và phần "Kết quả kiểm thử" của báo cáo.

| REQ | US | Số AC | Use case | Test chính (ví dụ) |
|---|---|---|---|---|
| REQ-01 | US-01 | 12 | UC-02 | `AuthServiceTests.Login_FiveWrongPasswords_LocksTheAccount_ThenTheCorrectPasswordIsRefused` |
| REQ-02 | US-02 | 5 | UC-02 | `AuthServiceTests.VerifyTwoFactor_FiveWrongCodes_LocksAccountAndBurnsTheCode` |
| REQ-05 | US-05 | 7 | UC-01 | `Cinema.Service.WebApiHost.Tests/BookingHubTests.LockSeat_WhenAnotherConnectionHoldsIt_IsRefusedToTheCallerOnly` |
| REQ-06 | US-06 | 10 | UC-01 | `BookingServiceTests.CreateBookingAsync_PointsAlreadySpentByAConcurrentBooking_IsRejectedAndRolledBack` |
| REQ-07 | US-07 | 9 | UC-01 | `PaymentCallbackTests.HandlePaymentCallbackAsync_TamperedSignature_ReturnsInvalidSignature_NoInvoiceLookup` |
| REQ-08 | US-08 | 4 | UC-01 | `payment-return.component.ts` (polling), e2e `api-payment-flow` |
| REQ-09 | US-09 | 4 | UC-05 | `PaymentCallbackTests.ExpireStalePendingBookingsAsync_RestoresRedeemedPoints_AndFreesTheSeats` |
| REQ-14 | US-14 | 8 | UC-03 | `BoxOfficeTests.Sell_CashShortfall_IsRejectedAndNothingIsSaved` |
| REQ-15 | US-15 | 3 | UC-03 | `BoxOfficeTests.Sell_RedeemingPointsWithoutAMember_IsRejected` |
| REQ-16 | US-16 | 8 | UC-04 | `GateManagerTests.Scan_UnknownCode_IsNotFound` |
| REQ-17 | US-17 | 2 | UC-04 | `GateManagerTests.Lookup_WithoutCodeOrPhone_IsRejected` |
| REQ-19 | US-19 | 5 | UC-08 | `OperationsBoardAndIncidentTests.Report_AnyStaff_CreatesOpenIncident_WithoutBlockingAnything` |
| REQ-20 | US-20 | 9 | UC-07 | `ShowTimeServiceTests.CreateAsync_AllowsShowTime_OnTheReleaseDateItself` |
| REQ-24 | US-25 | 6 | UC-06 | `InvoiceAdminManagerTests.UpdateStatus_ReopeningAClosedInvoice_Throws_NoWrites` |

Các REQ còn lại (03, 04, 10 đến 13, 18, 21 đến 23, 25 đến 28) truy vết theo cột "User story" ở mục 2: mở `user-stories.md` tại `US-nn` để xem từng `AC-nn.n` và test của nó. Ma trận e2e theo ứng dụng nằm trong `e2e/coverage/*.md`.

Khi thêm hay đổi một yêu cầu: sửa `user-stories.md` trước, rồi cập nhật hàng REQ tương ứng và (nếu là luồng chính) use case ở đây.
