# Tích hợp bên ngoài

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/integrations.md)

> Mục đích: Mọi dịch vụ bên thứ ba/bên ngoài mà backend giao tiếp — mục đích, vị trí gọi, và tên các thông tin xác thực cần có (không bao giờ ghi giá trị).
> Nguồn: `cinemabe/Cinema/2-Business/Cinema.Business/{Payments,Notifications,ExternalRatings,Managers/Auth}/*.cs`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/{Program.cs,Hubs/*}`, `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/appsettings.json`, `E:\cinema\CLAUDE.md` ở thư mục gốc
> Rà soát lần cuối: 2026-11-04

## 1. Cổng thanh toán (payment gateway)

Được trừu tượng hóa sau `IPaymentGateway` (`Cinema.Business.Contracts.Payments`), mỗi nhà cung cấp một cài đặt, đăng ký dạng singleton trực tiếp trong `Program.cs` (không qua `AddBusiness()`, vì resolver cần `IConfiguration`); `SandboxPaymentGateway` chỉ được đăng ký ở Development hoặc khi `Payments:EnableSandbox` là true, VNPay luôn được đăng ký. `IPaymentGatewayResolver` chọn mặc định từ khóa cấu hình `Payments:Provider`, nếu không có thì lấy gateway đầu tiên đã cấu hình, rồi đến gateway đầu tiên đã đăng ký (để một bản triển khai chưa cấu hình vẫn nhận lỗi riêng của nhà cung cấp thay vì lỗi chung chung).

**Callback-authoritative, không phải redirect-authoritative** — đã xác nhận với VNPay: `VerifyPaymentAsync` của gateway (đường xác nhận đồng bộ, do trình duyệt chuyển hướng kích hoạt) được code cứng để trả `Success = false` kèm thông báo trỏ về callback; chỉ `SandboxPaymentGateway.VerifyPaymentAsync` mới từng thành công đồng bộ. Con đường duy nhất đến `Paid` với gateway thật là lời gọi server-to-server có chữ ký tới `PaymentController.PaymentCallback?provider=...` → `BookingManager.HandlePaymentCallbackAsync`. `PaymentCallback` là `[AllowAnonymous]` theo thiết kế (do chính server của gateway gọi, không phải trình duyệt) và nhận cả GET lẫn POST; nó dựng một dict `data` phẳng từ query + các trường form, dự phòng bằng raw request body (`__rawBody`).

**Tính idempotent**: `HandlePaymentCallbackAsync` kiểm tra `invoice.Status == Paid` trước tiên và trả `AlreadyConfirmed` mà không finalize lại (không cộng điểm tích lũy hai lần, không có dòng `InvoicePayment` trùng) — xem ma trận kết quả bên dưới. Trạng thái không phải `Pending`/`Paid` (vd `Cancelled`) trả `NotPending` và để nguyên hóa đơn.

**Kiểm tra số tiền**: `ParseCallback` của mỗi gateway tính lại số tiền đã thanh toán từ các trường do chính nhà cung cấp ký; `HandlePaymentCallbackAsync` đối chiếu số tiền được báo với `invoice.FinalAmount`, cả hai được làm tròn về VND nguyên bởi một helper duy nhất `PaymentAmounts.GatewayAmount` (làm tròn về số chẵn, cùng giá trị mà `VnPayGateway` gửi làm `vnp_Amount` ÷ 100, được `PaymentAmountsTests` chốt cứng), trước khi finalize — lệch số tiền cho ra `InvalidAmount` và hóa đơn giữ nguyên. Toàn hệ thống ngầm định chỉ dùng VND (không có trường tiền tệ nào đi qua mô hình callback).

| Trạng thái / điều kiện của `ParseCallback` | Kết quả | Hóa đơn bị tác động? |
|---|---|---|
| `InvalidSignature` | `InvalidSignature` | Không |
| `InvalidOrderReference` | `OrderNotFound` | Không |
| `InvalidAmount` (trường không parse được) | `InvalidAmount` | Không |
| `Rejected` (gateway chưa cấu hình / sự kiện không nhận ra) | `Rejected` | Không |
| thành công, không tìm thấy hóa đơn cho `InvoiceId` đã parse | `OrderNotFound` | Không |
| thành công, có số tiền và ≠ `invoice.FinalAmount` | `InvalidAmount` | Không |
| thành công, hóa đơn đã `Paid` | `AlreadyConfirmed` | Không (idempotent) |
| thành công, trạng thái hóa đơn không phải `Pending` cũng không phải `Paid` | `NotPending` | Không |
| `PaymentFailed` trên hóa đơn `Pending` | `PaymentFailedAcknowledged` | Không — vẫn `Pending`, khách có thể thử lại |
| `Paid` trên hóa đơn `Pending` | `Confirmed` | Có — `FinalizePaidInvoiceAsync` |

| Gateway | File | Trạng thái | Thông tin xác thực (chỉ tên) | Ghi chú |
|---|---|---|---|---|
| Sandbox | `Cinema.Business.Payments.SandboxPaymentGateway` | Chỉ dev/test, luôn "đã cấu hình" | không có | Xác nhận đồng bộ luôn thành công; không dùng cho production. |
| VNPay | `Cinema.Business.Payments.VnPayGateway` | Có hình dạng production | `Payments:VnPay:TmnCode`, `Payments:VnPay:HashSecret`, `Payments:VnPay:PayUrl`, `Payments:VnPay:ReturnUrl` | Chuyển hướng + IPN ký HMAC-SHA512. **Callback-authoritative** — `VerifyPaymentAsync` luôn trả false; chỉ IPN server-to-server có chữ ký (`PaymentController.PaymentCallback?provider=VNPay`) mới đánh dấu được hóa đơn Paid. Cần tunnel công khai (ngrok) khi chạy local — xem §5. |

Cấu hình chọn gateway: `Payments:Provider` (tên nhà cung cấp mặc định khi client không chỉ định). Các gateway đã đăng ký và đã cấu hình (`IsConfigured`) có thể được chọn theo từng hóa đơn qua tham số `provider` của `PaymentController.InitiatePayment` (Sandbox chỉ ở nơi nó được đăng ký, xem trên); resolver bỏ qua nhà cung cấp chưa cấu hình hoặc không biết và trả về mặc định (`PaymentGatewayResolver.Resolve`).

## 2. OAuth / đăng nhập mạng xã hội

| Nhà cung cấp | Lớp validator | Vị trí gọi | Thông tin xác thực (chỉ tên) |
|---|---|---|---|
| Google | `Cinema.Business.GoogleTokenValidator` (`Managers/Auth/GoogleTokenValidator.cs`), interface `IGoogleTokenValidator` | `AuthManager.GoogleLoginAsync` → `IdentityController.GoogleLogin` | `Google:ClientId` |
| Facebook | `Cinema.Business.FacebookTokenValidator` (`Managers/Auth/FacebookTokenValidator.cs`), interface `IFacebookTokenValidator` | `AuthManager.FacebookLoginAsync` → `IdentityController.FacebookLogin` | `Facebook:AppId`, `Facebook:AppSecret` |

Hai bên lần lượt dùng `Google.Apis.Auth` / Facebook Graph API (`/me?fields=id,name,email`, `debug_token`). **Liên kết tài khoản theo email**: khi xác minh token thành công, `AuthManager` tìm người dùng theo email — không khớp thì tự tạo một `Customer` với mật khẩu ngẫu nhiên không đoán được (nên không thể đăng nhập bằng mật khẩu) và số điện thoại giữ chỗ (`"g"`/`"f"` + 15 ký tự hex, vì số điện thoại là duy nhất + bắt buộc nhưng các nhà cung cấp này không cung cấp), `EmailConfirmed=true` ngay lập tức; nếu khớp nhưng chưa xác nhận thì tự xác nhận (đăng nhập qua nhà cung cấp chứng minh quyền sở hữu email); nếu khớp và đã xác nhận thì đăng nhập vào tài khoản hiện có như bình thường. **Bỏ qua 2FA**: đăng nhập Google và Facebook luôn dựng thẳng `AuthResponse` đầy đủ — `TwoFactorEnabled` không bao giờ được kiểm tra, vì việc xác thực của chính nhà cung cấp mạng xã hội thay thế cho nó. Client ID phía frontend: `cinemafe/projects/*/src/environments/environment.ts` → `googleClientId` / `facebookAppId` (theo từng app, xem `configuration.md`).

## 3. Metadata phim — OMDb

| Thành phần | File | Mục đích |
|---|---|---|
| `IExternalRatingsProvider` / `OmdbRatingsProvider` | `Cinema.Business/ExternalRatings/OmdbRatingsProvider.cs` | Tra cứu trực tiếp điểm đánh giá bên ngoài (RottenTomatoes/IMDb/Metascore) cho trang chi tiết phim. Khớp theo `Movie.ImdbId` nếu có, nếu không thì theo tiêu đề+năm. Không gắn với entity — kết quả là DTO lúc chạy (`ExternalRatingsDTO`), không bao giờ được lưu. |
| `IExternalRatingsProvider.SearchImdbAsync` | cùng file | "Find IMDb ID" của admin trong dialog phim: OMDb `?s=<title>&y=<year>&type=movie` → tối đa 10 `ImdbMatchDTO` (id, title, year, poster). Được mở ra qua `CinemaController.SearchImdbMatches` (chỉ admin, `PagingSearchDTO` với các bộ lọc `title`, tùy chọn `year`). Cùng TTL cache và quy tắc không bao giờ ném lỗi (trả danh sách rỗng khi có bất kỳ lỗi nào). |

Được đăng ký trong `AddBusiness()` dưới dạng một `HttpClient` có tên (`OmdbRatingsProvider.HttpClientName`, địa chỉ gốc `https://www.omdbapi.com`, timeout 3 giây) cộng singleton `IExternalRatingsProvider`.

Thông tin xác thực: `OMDb:ApiKey`.

**Tùy chọn thanh toán ở checkout:** checkout của CinemaUser chỉ liệt kê VNPAY (`methods` trong `booking-checkout.component.ts`).


Không có bằng chứng về bản stub nào ngoài những gì liệt kê ở §1 — cả hai cài đặt `IPaymentGateway` dưới `Cinema.Business/Payments/` (Sandbox, VNPay) đều được cài đặt đầy đủ.

## 4. SignalR (thời gian thực, trong tiến trình — không phải dịch vụ bên thứ ba)

| Hub | Route | Mục đích |
|---|---|---|
| `BookingHub` | `/hubs/booking` | Phát (broadcast) việc khóa ghế trong lúc checkout (phương thức server `JoinRoom`/`LockSeat`/`UnlockSeat`; sự kiện client `SeatLocked`/`SeatUnlocked`/`SeatLockFailed`, cộng `SeatBooked` được `SignalRSeatNotificationService` phát tới nhóm phòng). |
| `StaffHub` | `/hubs/staff` | Sự kiện `IncidentRaised` của app nhân viên (là sự kiện duy nhất), nhóm theo `theater:{id}`. |

Xác thực JWT qua SignalR dùng tham số query-string `access_token` (trình duyệt không đặt được header tùy chỉnh cho WebSocket) — được cấu hình một lần trong `OnMessageReceived` của `Program.cs`: nếu đường dẫn request bắt đầu bằng `/hubs` và có giá trị query `access_token` không rỗng, nó được dùng làm bearer token thay cho header `Authorization`; các endpoint HTTP thông thường không bị ảnh hưởng. Xem `architecture.md` §4. Không có phụ thuộc bên ngoài; được liệt kê ở đây vì là điểm tích hợp xuyên suốt mà code frontend phải nối vào (token `HUB_BASE_URL` của `CinemaLib`).

## 5. ngrok (tunnel chỉ dành cho dev, phục vụ IPN của VNPay)

Không phải phụ thuộc lúc chạy của ứng dụng — là công cụ của lập trình viên ở máy local. Server sandbox của VNPay phải truy cập trực tiếp được URL callback IPN; chúng không bao giờ với tới được `localhost`. Quy trình (từ `CLAUDE.md` gốc):
1. `ngrok http 5102` (cài qua `winget install ngrok.ngrok`, authtoken đã được cấu hình sẵn trên các máy dev).
2. Sao chép URL `https://....ngrok-free.dev` được in ra.
3. Đặt nó làm IPN URL trong cổng merchant sandbox của VNPay (`sandbox.vnpayment.vn`, terminal code = `Payments:VnPay:TmnCode`).
4. Gói miễn phí của ngrok cấp URL mới mỗi lần khởi động lại — lặp lại bước 3 mỗi lần.
5. Thẻ test của sandbox: Ngân hàng NCB, `9704198526191432198`, tên `NGUYEN VAN A`, ngày phát hành `07/15`, OTP `123456`.

## 6. Các lớp trừu tượng thông báo Email / SMS

| Interface | Cài đặt mặc định (luôn được `AddBusiness()` đăng ký) | Cài đặt thật (chỉ được `Program.cs` thay vào nếu đã cấu hình) | Điều kiện kích hoạt | Thông tin xác thực |
|---|---|---|---|---|
| `INotificationService` | `DevLogNotificationService` (`Notifications/DevLogNotificationService.cs`) — ghi log thay vì gửi | `SmtpNotificationService` (`Notifications/SmtpNotificationService.cs`) | `Smtp:Host` không rỗng | `Smtp:Host`, `Smtp:Port`, `Smtp:User`, `Smtp:Password`, `Smtp:From`, `Smtp:EnableSsl` |
| `ISmsNotificationService` | `DevLogSmsNotificationService` (`Notifications/DevLogSmsNotificationService.cs`) | `TwilioSmsNotificationService` (`Notifications/TwilioSmsNotificationService.cs`) | `Sms:Twilio:AccountSid` không rỗng | `Sms:Provider`, `Sms:Twilio:AccountSid`, `Sms:Twilio:AuthToken`, `Sms:Twilio:FromNumber` |
| `ISeatNotificationService` | `NoOpSeatNotificationService` | `SignalRSeatNotificationService` (`Hubs/SignalRSeatNotificationService.cs`) | luôn luôn (không có cổng cấu hình — bị ghi đè vô điều kiện trong `Program.cs`) | — |
| `IStaffNotificationService` | `NoOpStaffNotificationService` | `SignalRStaffNotificationService` (`Hubs/SignalRStaffNotificationService.cs`) | luôn luôn (bị ghi đè vô điều kiện) | — |

Dùng cho: xác nhận đặt vé, mã đặt lại mật khẩu / xác minh email / 2FA (email + SMS — 2FA gửi mã số 6 chữ số, băm SHA-256, hết hạn sau 5 phút, gửi email và cả SMS nếu người dùng có số điện thoại; forgot-password/resend-verification trả 204 im lặng với email không tồn tại hoặc đã xác nhận, có chủ đích, để tránh dò tìm tài khoản), nhắc suất chiếu (`ShowtimeReminderService`), cảnh báo sự cố tới nhân viên. Các template được lưu trong entity `Template`, được render qua `TemplateRenderer` với các placeholder `{{Token}}` (xem `database-schema.md` §8). Template `BookingConfirmationEmail` có bố cục dạng thẻ (biểu tượng thành công, chi tiết vé, khung QR, các nút "Xem Vé Của Tôi" / "Về Trang Chủ"); các biểu tượng là file PNG nhúng trong `Cinema.Business` (`Assets/EmailIcons`) và được `EmailIcons` đính kèm dưới dạng ảnh inline `cid:icon-*@cinema`, còn các nút dùng token `{{TicketsUrl}}` / `{{HomeUrl}}` dựng từ URL gốc của CinemaUser (biến môi trường `CINEMA_PUBLIC_URL`, mặc định `http://localhost:4202`).

## 7. Tổng hợp — các khóa cấu hình thông tin xác thực theo từng tích hợp

| Tích hợp | Khóa cấu hình (chỉ tên, không bao giờ ghi giá trị) |
|---|---|
| JWT | `JWT:Secret`, `JWT:Issuer`, `JWT:Audience`, `JWT:ExpiryHours` |
| Google OAuth | `Google:ClientId` |
| Facebook OAuth | `Facebook:AppId`, `Facebook:AppSecret` |
| SMTP | `Smtp:Host`, `Smtp:Port`, `Smtp:User`, `Smtp:Password`, `Smtp:From`, `Smtp:EnableSsl`, `Smtp:TimeoutSeconds` (được kiểm tra khi khởi động, xem configuration.md) |
| SMS (Twilio) | `Sms:Provider`, `Sms:Twilio:AccountSid`, `Sms:Twilio:AuthToken`, `Sms:Twilio:FromNumber`, `Sms:Twilio:TimeoutSeconds` (được kiểm tra khi khởi động; người nhận được `PhoneNumberNormalizer` chuẩn hóa về E.164, số không hợp lệ bị ghi log và bỏ qua) |
| VNPay | `Payments:VnPay:TmnCode`, `Payments:VnPay:HashSecret`, `Payments:VnPay:PayUrl`, `Payments:VnPay:ReturnUrl` |
| Payment mặc định | `Payments:Provider` |
| OMDb | `OMDb:ApiKey` |
| Cơ sở dữ liệu | `ConnectionStrings:CinemaDatabase` |

Xem `configuration.md` để có tham chiếu cấu hình đầy đủ, gồm cả các khóa không thuộc tích hợp nào.
