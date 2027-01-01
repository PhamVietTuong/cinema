# Tham chiếu cấu hình

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/configuration.md)

> Mục đích: Mọi biến môi trường / khóa cấu hình mà backend và các app frontend sử dụng — mục đích, bắt buộc hay tùy chọn, giá trị mặc định.
> Nguồn: `cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost/appsettings.json` (chỉ tên khóa — `appsettings.Development.json`/`appsettings.Production.json` có tồn tại nhưng bị git-ignore và không được đọc giá trị), `Program.cs`, `cinemabe/Cinema/3-Data/Cinema.Data/Contexts/CinemaContextDesignTimeFactory.cs`, `cinemafe/projects/*/src/environments/environment*.ts`, `docker-compose.yml`, `.github/workflows/ci.yml`
> Rà soát lần cuối: 2026-11-12

Không có giá trị bí mật nào được chép lại ở bất kỳ đâu bên dưới — chỉ có tên khóa, giá trị mặc định như được commit trong `appsettings.json`, và việc ứng dụng báo lỗi/dùng phương án dự phòng khi một khóa bị để trống.

## 1. Backend — các khóa `appsettings.json`

### Kestrel / hosting
| Khóa | Mục đích | Bắt buộc | Mặc định (như đã commit) |
|---|---|---|---|
| `Kestrel:Endpoints:Http:Url` | Địa chỉ lắng nghe HTTP | tùy chọn | `http://localhost:5102` |
| `Kestrel:Endpoints:Https:Url` | Địa chỉ lắng nghe HTTPS | tùy chọn | `https://localhost:7068` |
| `AllowedOrigins` | Danh sách cho phép CORS (mảng), policy `AllowFrontend` | bắt buộc cho các lời gọi frontend khác origin | `localhost:4200`–`4203` (http+https) |
| `App:PublicUrl` | URL gốc của app CinemaUser; email xác thực và đặt lại mật khẩu dùng nó để tạo liên kết tuyệt đối (không cần dấu `/` cuối) | cần đặt ở staging/production (staging: biến `App__PublicUrl` trong `deploy/windows/web/api.web.config`), nếu không liên kết sẽ trỏ về localhost | `http://localhost:4202` |
| `AllowedHosts` | Lọc host của ASP.NET | tùy chọn | `*` |

### Cơ sở dữ liệu
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `ConnectionStrings:CinemaDatabase` | Chuỗi kết nối SQL Server | **bắt buộc** — để trống trong `appsettings.json` đã commit, phải đặt trong `appsettings.Development.json`/`appsettings.Production.json` hoặc biến môi trường | `""` |
| `CINEMA_DESIGNTIME_CONNECTION` (biến môi trường, không phải khóa appsettings) | Ghi đè chuỗi kết nối mà công cụ design-time `dotnet ef` dùng (`CinemaContextDesignTimeFactory`) | tùy chọn | quay về `Server=(localdb)\MSSQLLocalDB;Database=Cinema;Trusted_Connection=True;TrustServerCertificate=True` nếu không đặt |

### JWT
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `JWT:Secret` | Khóa ký HMAC-SHA256 | **bắt buộc** — ứng dụng ném `InvalidOperationException` khi khởi động nếu để trống hoặc bằng giá trị mặc định cũ không an toàn từng được commit (`"CinemaSecretKey2024!SuperSecureAndLongEnoughForHS256Algorithm"`) | `""` (lỗi ngay khi khởi động) |
| `JWT:Issuer` | Kiểm tra claim issuer của token | bắt buộc | `CinemaAPI` |
| `JWT:Audience` | Kiểm tra claim audience của token | bắt buộc | `CinemaClient` |
| `JWT:ExpiryHours` | Thời hạn token | tùy chọn | `24` |

### OAuth
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `Google:ClientId` | Xác minh Google ID token | tùy chọn — đăng nhập trả 400 "Google login is not configured" nếu để trống | `""` |
| `Facebook:AppId` | Đăng nhập Facebook; bắt buộc cho đăng nhập Facebook — `FacebookTokenValidator` ném `InvalidOperationException` (được ánh xạ thành 400) khi để trống | bắt buộc cho đăng nhập Facebook | `""` |
| `Facebook:AppSecret` | Dùng để xác minh app-id qua `debug_token` cho mọi token Facebook | **bắt buộc cho đăng nhập Facebook** — khi để trống, `FacebookLogin` bị từ chối (fail closed) thay vì bỏ qua bước kiểm tra app-id | `""` |

### Email / SMS
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `Smtp:Host` | Sự hiện diện của khóa này quyết định `SmtpNotificationService` có thay thế bộ gửi dev-log hay không | tùy chọn | `""` (dùng dev-log dự phòng) |
| `Smtp:Port` | Cổng SMTP | tùy chọn | `587` |
| `Smtp:User`, `Smtp:Password`, `Smtp:From` | Thông tin đăng nhập/người gửi SMTP | tùy chọn | `""` |
| `Smtp:EnableSsl` | TLS cho SMTP | tùy chọn | `true` |
| `Smtp:TimeoutSeconds` | Timeout mỗi lần gửi (1-120) | tùy chọn | `15` |
| `Sms:Provider` | Nhãn nhà cung cấp SMS | tùy chọn | `Twilio` |
| `Sms:Twilio:AccountSid` | Sự hiện diện của khóa này quyết định `TwilioSmsNotificationService` có thay thế bộ gửi dev-log hay không | tùy chọn | `""` (dùng dev-log dự phòng) |
| `Sms:Twilio:AuthToken`, `Sms:Twilio:FromNumber` | Thông tin đăng nhập/số gửi của Twilio (bắt buộc khi đã đặt `AccountSid`; `FromNumber` phải là số hợp lệ, được chuẩn hóa về E.164) | tùy chọn | `""` |
| `Sms:Twilio:TimeoutSeconds` | Timeout mỗi request (1-120) | tùy chọn | `10` |

Kiểm tra khi khởi động: khi `Smtp:Host` hoặc `Sms:Twilio:AccountSid` được đặt, `Program.cs` kiểm tra toàn bộ section (`SmtpOptions`/`TwilioOptions`; `Sms:Twilio:AccountSid` phải bắt đầu bằng `AC`) và host từ chối khởi động, liệt kê mọi vấn đề (cổng sai, người gửi không phải email, có `User` mà không có `Password`, thiếu `AuthToken`, `FromNumber` không hợp lệ...). Một section có thông tin đăng nhập/người gửi nhưng thiếu khóa chính (`Smtp:User`/`Password`/`From` mà không có `Smtp:Host`, hoặc `Sms:Twilio:AuthToken`/`FromNumber` mà không có `AccountSid`) cũng bị lỗi, để không thể âm thầm quay về bộ gửi dev-log. Một section hoàn toàn trống thì vẫn giữ các bộ gửi dev-log. `Smtp:From` có thể kèm tên hiển thị (`Cinema <noreply@x.vn>`).

### Thanh toán
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `Payments:Provider` | Tên gateway mặc định khi client không chỉ định | tùy chọn | `Sandbox` |
| `Payments:EnableSandbox` | Đăng ký gateway Sandbox không ký bên ngoài môi trường Development. Mặc định tắt; chỉ `docker-compose.yml` (dòng 82) và thiết lập e2e cục bộ (`e2e/README.md`) đặt thành `true`. Không bao giờ bật trên bản triển khai thật | tùy chọn | `false` |
| `Payments:VnPay:TmnCode` | Mã terminal VNPay | tùy chọn — gateway báo `IsConfigured=false` nếu để trống | `""` |
| `Payments:VnPay:HashSecret` | Khóa bí mật ký HMAC-SHA512 của VNPay | tùy chọn (xem trên) | `""` |
| `Payments:VnPay:PayUrl` | Trang thanh toán do VNPay lưu trữ | tùy chọn | `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html` |
| `Payments:VnPay:ReturnUrl` | Đích chuyển hướng của trình duyệt sau khi thanh toán (chỉ để hiển thị — VNPay là callback-authoritative, nên URL này không bao giờ được tin để xác nhận thanh toán; xem `integrations.md` §1) | tùy chọn | `http://localhost:4202/booking/payment-return` |

### Giới hạn tốc độ (rate limiting)

| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `RateLimiting:AuthPermitLimit` | Số request mỗi phút theo IP client trên policy giới hạn tốc độ `auth` (hằng `RateLimitPolicies.Auth`; Login, Register, ResetPassword, ConfirmEmail, GoogleLogin, FacebookLogin, VerifyTwoFactor). Chỉ thiết lập e2e cục bộ mới nâng giá trị này (`e2e/README.md`; bộ Playwright đăng nhập khoảng 16 lần từ một IP trong vài phút); giá trị thiếu, không phải số hoặc không dương sẽ giữ mặc định, nên gõ nhầm không bao giờ tắt được bộ giới hạn | tùy chọn | `10` |
| _(không có khóa)_ policy `auth-email` | Cửa sổ cố định 3 request mỗi 15 phút theo IP client trên các endpoint auth gửi email (`Helpers/RateLimitPolicies.cs`, tên policy `auth-email`, hằng `AuthEmail`); không cấu hình được | n/a | 3 / 15 phút |

### Metadata phim
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `OMDb:ApiKey` | Tra cứu điểm đánh giá bên ngoài từ OMDb | tùy chọn — khi để trống, `OmdbRatingsProvider.GetRatingsAsync` trả `null` ngay lập tức (không gọi HTTP, không lỗi; điểm đánh giá bên ngoài đơn giản là không có) | `""` |

### Quy tắc soát vé / đặt vé (tùy chọn, mặc định nằm trong code, đọc bằng `IConfiguration` thô)
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `Gate:AdmitBeforeMinutes` | Vé được phép quét vào cổng sớm nhất bao lâu trước giờ bắt đầu suất chiếu | tùy chọn | `30` |
| `Gate:AgePromptMinAge` | Độ tuổi tối thiểu (MinAge của phim) từ đó cổng sẽ nhắc kiểm tra tuổi. Chỉ áp dụng cho cổng: xác nhận tuổi khi đặt online dùng ngưỡng cố định 13 | tùy chọn | `13` (T13, T16, T18) |
| `Booking:OnlineSalesCloseMinutesAfterStart` | Bán online vẫn mở thêm bấy nhiêu phút sau giờ bắt đầu suất chiếu (0 = đóng đúng lúc bắt đầu) | tùy chọn | `0` |
| `Business:TimeZoneId` | Múi giờ mà báo cáo doanh số của nhân viên dùng để chia ngày (`StaffReportManager.Sales.cs`); chuỗi dự phòng (`ResolveTimeZone`, `StaffReportManager.Sales.cs`): id được cấu hình, rồi `Asia/Ho_Chi_Minh`, rồi `SE Asia Standard Time` (id của Windows), rồi múi giờ địa phương của server | tùy chọn | `Asia/Ho_Chi_Minh` |
| `Business:DayCutoffHour` | Giờ trong ngày kinh doanh mà tại đó báo cáo doanh số chuyển sang ngày kế tiếp; chỉ nhận số nguyên 0-23, mọi giá trị khác (không phải số, âm, lớn hơn 23) quay về `6` | tùy chọn | `6` |

### Ghi log
| Khóa | Mục đích | Bắt buộc | Mặc định |
|---|---|---|---|
| `Serilog:MinimumLevel:Default` / `:Override:*` | Mức log Serilog | tùy chọn | `Information`, với `Microsoft`/`Microsoft.EntityFrameworkCore` ở `Warning` |
| `Serilog:WriteTo` | Các sink (Console + File xoay vòng) | tùy chọn | Console + File tại `logs/cinema-.log`, xoay vòng theo ngày. Đường dẫn tính tương đối với thư mục làm việc: thư mục dự án WebApiHost khi chạy `dotnet run`, `/app/logs` trong container (compose gắn named volume `cinema-logs`). Ghi đè đường dẫn file bằng biến môi trường `Serilog__WriteTo__1__Args__path`; số `1` là chỉ số của sink trong mảng `WriteTo` (Console là 0, File là 1), nên sẽ hỏng nếu sắp xếp lại thứ tự các sink. |
| `Logging:LogLevel:Default` / `:Microsoft.AspNetCore` | Cấu hình logging chuẩn của ASP.NET | tùy chọn | `Information` / `Warning` |

### Biến môi trường khi triển khai

| Biến | Mục đích |
|---|---|
| quy ước ghi đè `__` | Mọi khóa appsettings đều có thể được ghi đè bằng biến môi trường `Section__Key` (vd `ConnectionStrings__CinemaDatabase`, `JWT__Secret`, `AllowedOrigins__0..2`, `Payments__VnPay__*`) như trong `docker-compose.yml` và thiết lập e2e cục bộ (`e2e/README.md`) |
| `ASPNETCORE_ENVIRONMENT` | Quyết định việc bật gateway Sandbox, Swagger/ReDoc và HSTS/chuyển hướng HTTPS. `docker-compose.yml` chạy container api ở `Production`, đó là lý do nó cũng đặt `Payments__EnableSandbox` |
| `TZ` | Múi giờ container, `Asia/Ho_Chi_Minh` (`ENV TZ` trong `cinemabe/Dockerfile`) |
| `ASPNETCORE_URLS` | `http://+:8080` bên trong container (`Dockerfile`); compose ánh xạ `5102:8080` |
| `CINEMA_PUBLIC_URL` | URL gốc công khai dùng trong liên kết vé điện tử (`BookingConfirmationContent`); mặc định `http://localhost:4202` |
| `CINEMA_DB_PASSWORD` | Mật khẩu SQL Server cho `docker-compose.yml` |
| `CINEMA_IT_SERVER_CONNECTION` | Chỉ dùng cho CI: chuỗi kết nối cho `WebApiHost.IntegrationTests` |

## 2. Frontend — các khóa `environment.ts` của Angular (theo từng app)

Mỗi app trong ba app (`CinemaUser`, `CinemaAdmin`, `CinemaStaff`) có `environment.ts` (dev) / `environment.prod.ts` (build production) riêng, được hoán đổi qua file replacement của `angular.json`.

### Chung cho cả ba app
| Khóa | Mục đích | Mặc định dev | Mặc định prod |
|---|---|---|---|
| `production` | Cờ build của Angular | `false` | `true` |
| `apiUrl` | URL gốc backend, được nạp vào `CinemaServiceAgent.CINEMA_BASE_URL` | `http://localhost:5102` | `/api` |
| `hubUrl` | URL gốc SignalR (các token `API_BASE_URL`/`HUB_BASE_URL` trong `CinemaLib`) | `http://localhost:5102/hubs` | `/hubs` |

### Riêng cho CinemaUser
| Khóa | Mục đích | Mặc định dev | Mặc định prod |
|---|---|---|---|
| `googleClientId` | Nút Google Sign-In; để trống sẽ tắt tính năng ở phía client | một client ID thật được commit ở dev (`616638523895-...apps.googleusercontent.com`) | `""` |
| `facebookAppId` | Nút đăng nhập Facebook; để trống sẽ tắt tính năng ở phía client | `""` | `""` |

### Riêng cho CinemaAdmin
| Khóa | Mục đích | Mặc định dev | Mặc định prod |
|---|---|---|---|
| `staffAppUrl` | Liên kết chéo sang CinemaStaff (dùng từ `/forbidden` và thông báo đăng nhập tài khoản nhân viên) | `http://localhost:4203` | `/staff` (cùng origin, xem `deploy/windows/README.md`) |

### Riêng cho CinemaStaff
| Khóa | Mục đích | Mặc định dev | Mặc định prod |
|---|---|---|---|
| `adminAppUrl` | Liên kết chéo sang CinemaAdmin | `http://localhost:4201` | `/admin` |

## 3. Công cụ dev (không phải cấu hình app, nhưng cần để chạy một số luồng ở máy local)

| Công cụ | Mục đích |
|---|---|
| ngrok | Tunnel công khai để sandbox của VNPay gọi tới được callback IPN cục bộ — xem `integrations.md` §5. |
| `dotnet user-secrets` | Cách được khuyến nghị để đặt `JWT:Secret` (và các bí mật khác) ở môi trường Development mà không phải commit (`UserSecretsId` `cinema-webapihost-secrets`, `Cinema.Service.WebApiHost.csproj`). |
