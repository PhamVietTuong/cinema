# Bản đồ mã nguồn

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/03-technical/codebase-map.md)

> Mục đích: Thư mục/module → trách nhiệm, kèm hướng dẫn "muốn đổi X thì sửa ở đâu".
> Nguồn: cinemabe/Cinema/**, cinemafe/projects/**, AGENTS.md
> Rà soát lần cuối: 2026-12-12

## Backend (`cinemabe/`)

| Thư mục | Trách nhiệm |
|---|---|
| `Cinema/1-Service/Cinema.Service.WebApiHost/` | Host Web API ASP.NET Core 9: 3 controller (Cinema, Identity, Payment), các SignalR hub (`BookingHub` tại `/hubs/booking`, `StaffHub` tại `/hubs/staff`), `ExceptionMiddleware`, các background service (`PendingBookingReaper`, `NotificationDispatchService`, `ShowtimeReminderService`), health check (`/health`, `/health/ready`), các route tĩnh (`/uploads`, `/seed-assets`), composition root (`Program.cs`). |
| `Cinema/1-Service/Cinema.Service.Clients/` | HTTP client do NSwag sinh ra (C# `*Client.cs` + Angular `*-http.service.ts`). **Không bao giờ sửa tay** — sinh lại qua `Generator/GenerateNswag.ps1`. |
| `Cinema/1-Service/Cinema.Service.WebApiHost.IntegrationTests/` | Test trong tiến trình (in-process) `WebApplicationFactory<Program>` chạy trên SQL Server thật (`RequiresSqlServerFact`; nằm trong `Cinema.sln` và CI). |
| `Cinema/1-Service/Cinema.Service.WebApiHost.Tests/` | Test xUnit cho host, gồm `ControllerArchitectureTests` (ép quy tắc đúng 3 controller). |
| `Cinema/2-Business/Cinema.Business.Contracts/` | Mỗi manager/service/gateway một interface (`I*Manager`, `ITokenService`, các interface gateway thanh toán/thông báo). |
| `Cinema/2-Business/Cinema.Business.DTO/` | DTO request/response nhóm theo thư mục miền nghiệp vụ (`Auth/`, `Booking/`, `BoxOffice/`, `Catalog/`, `Gate/`, `Invoices/`, `Loyalty/`, `Movies/`, `Operations/`, `Requests/`, `Staff/`, `Theaters/`, `Validation/`, cộng `UserDTO.cs` ở gốc). |
| `Cinema/2-Business/Cinema.Business/Managers/` | Các manager chứa logic nghiệp vụ, mỗi manager ứng với một interface `I*Manager`. Các thư mục ngang hàng trong `Cinema.Business`: `Payments/`, `Security/`, `Extensions/`, `Helpers/`, `Assets/`. Manager chỉ giữ luồng nghiệp vụ chính (nạp dữ liệu, transaction, điều phối). |
| `Cinema/2-Business/Cinema.Business/Helpers/` | Các hàm nhỏ không trạng thái mà manager gọi, mỗi chủ đề một static class: `*Rules` (kiểm tra và tính toán), `*Mappings` (entity sang DTO), và các parser/normalizer như `TextNormalizer`, `TimeOfDayParser`. Xem ở đây trước khi thêm một hàm `private static` vào manager. |
| `Cinema/2-Business/Cinema.Business/Managers/Auth/` | `AuthManager`, các validator token Google/Facebook. |
| `Cinema/2-Business/Cinema.Business/Payments/` | Các cài đặt `IPaymentGateway` (Sandbox/VNPay) + gateway resolver. |
| `Cinema/2-Business/Cinema.Business/Notifications/` | Các cài đặt thông báo email/SMS/ghế/nhân viên (dev-log, no-op, SMTP, Twilio, SignalR). |
| `Cinema/2-Business/Cinema.Business/ExternalRatings/` | Nhà cung cấp điểm đánh giá OMDb. |
| `Cinema/2-Business/Cinema.Business.Tests/` | Hai mục đích: `dotnet run` seed các tài khoản dev (`admin@cinema.vn`/`user@cinema.vn`), `dotnet test` chạy các bộ xUnit. |
| `Cinema/3-Data/Cinema.Data.Entities/` | Entity POCO + enum, không chứa logic nghiệp vụ. Tất cả kế thừa `BaseEntity`. |
| `Cinema/3-Data/Cinema.Data.Contracts/` | Interface store + `IApplicationUnitOfWork`. |
| `Cinema/3-Data/Cinema.Data/` | `CinemaContext` (EF Core), `Configurations/` Fluent API, `Stores/`, `ApplicationUnitOfWork`, `JwtTokenService`. Tham chiếu `Cinema.Business.Contracts` chỉ để cài đặt `ITokenService` (một ngoại lệ hẹp, có chủ đích so với quy tắc hướng phụ thuộc giữa các tầng). |
| `Cinema/3-Data/Cinema.Data/Migrations/` | Chỉ có EF baseline (`InitialBaseline`) + model snapshot — đã đóng băng, không bao giờ thêm migration ([ADR-0003](../04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md)). |
| `Cinema/3-Data/Cinema.Data/Services/` | `JwtTokenService`, `TokenStamp` (dấu vân tay thông tin đăng nhập nhúng trong JWT dưới claim `stamp`), `UserSnapshotCache` (snapshot 20 giây của các trường tài khoản mà `TokenRevalidator` kiểm tra). |
| `Cinema/4-Foundation/Cinema.Foundation/` | Lớp trừu tượng `ILog`/`LogProvider` dựa trên Serilog. |

**Muốn đổi X (backend):**
- Công thức giá → `Cinema.Business/Managers/` (các manager catalog/showtime), cụ thể là `BookingManager.BuildSeatPricingContextAsync` — xem `01-business/business-rules.md` để biết công thức chính xác `price = roomTypePrice * priceFactor + threeDSurcharge + showTimeRoom.BasePrice` và thứ tự ưu tiên.
- Hành vi khóa ghế → `SeatLockRegistry` (`ConcurrentDictionary` tĩnh, nằm sau `BookingManager`) + `BookingHub` + `PendingBookingReaper` — xem `01-business/business-rules.md` để biết máy trạng thái khóa ghế (khóa tạm 5 phút so với giữ hóa đơn chờ thanh toán 15 phút).
- Xử lý callback thanh toán → `PaymentController.PaymentCallback` + `Cinema.Business/Payments/*Gateway.cs` — xem `integrations.md` §1 và `01-business/business-rules.md` về quy tắc callback có thẩm quyền quyết định (callback-authoritative).
- Xác thực/vai trò → `Cinema.Business/Managers/Auth/`, `RoleNames.cs`, `IdentityController` — xem `01-business/roles-permissions.md`.
- Endpoint mới → chỉ trong `CinemaController`, đặt vào `#region` phù hợp. Không bao giờ tạo controller mới.
- Đổi schema → entity trong `Cinema.Data.Entities`, cấu hình Fluent trong `Cinema.Data/Configurations/`, sau đó sửa tay `cinemabe/sql/create_db.sql` + `upgrade_db.sql` (không dùng EF migration — xem [ADR-0003](../04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md)).

## E2E (`e2e/`)

Bộ Playwright được theo dõi trong git (API + CinemaUser/Admin/Staff, stack thật, chạy tuần tự): `e2e/tests/*.spec.ts` (mỗi tính năng một file, 91 file), `tests/{fixtures,helpers,data,signalr-client}.ts` cùng các file theo từng app `admin-helpers.ts`, `staff-helpers.ts`, `user-support.ts`, `global-setup.ts`, `playwright.config.ts`, `scripts/{run-locked,coverage}.mjs`, `coverage/*.md` (ma trận tính năng, quy tắc và story), `AUTHORING.md`. Xem `e2e/README.md` và `docs/en/05-process/testing.md`.

## Frontend (`cinemafe/`)

| Thư mục | Trách nhiệm |
|---|---|
| `projects/CinemaUser/src/app/features/` | Ứng dụng khách hàng: auth, discover (home/movies/theaters/promotions/membership), booking (seats/checkout/payment-return), profile (bookings/tickets/notification prefs). |
| `projects/CinemaAdmin/src/app/features/` | Ứng dụng quản trị: auth, categories (CRUD dữ liệu tham chiếu: age-restrictions, holidays, memberships, movie-types, news, promotion-campaigns, templates, user-types), operations (audit-log, comments, invoices, promotion-programs, splash-banners), overview (dashboard, movies, theaters+tabs, showtimes, users, reports). |
| `projects/CinemaStaff/src/app/features/` | Ứng dụng nhân viên: auth, gate (quét/tra cứu), home, incidents, pos (bán vé tại quầy), profile, reports/audit-log, sales-reports, schedule. |
| `projects/CinemaLib/src/lib/components/` | UI dùng chung cho từ 2 app trở lên: seat-map, shell, dialogs, table base, filter-bar, filter-pills (bộ lọc dạng pill/menu/bottom-sheet, danh sách phim của CinemaUser), select-search (`cl-select-search`: ô tìm kiếm trong `mat-select` dài), status-pill, ticket/qr, price, empty-state (`cl-empty-state`: khối `.ad-empty` thuần hoặc biến thể trang `illustrated` kèm CTA), kpi-card (`cl-kpi-card`: `default` / `stub` / `compact`), forbidden, profile, bar-chart. |
| `projects/CinemaLib/src/lib/pipes/`, `utils/` | pipe `vnd` + `formatVnd()` (mọi số tiền: số đồng nguyên, `1,234,567đ`; không bao giờ gõ tay `number:'1.0-0'` + `đ` hay `currency`), `serverUtc`, `toDateKey`/`toTimeKey`/`parseDateKey` (`date-range.ts`: `yyyy-MM-dd` / `HH:mm` theo giờ địa phương, không bao giờ dùng `toISOString().slice`), `form-validators.ts` (`VN_PHONE_PATTERN`, `passwordsMatch(passwordField, confirmField)`), `breakpoints.ts` (các hằng `BREAKPOINT_*` / `MEDIA_*` cho TypeScript; phản chiếu `$bp-*` trong `_mixins.scss`), paging, video-embed, strip-html. |
| `projects/CinemaLib/src/lib/services/` | Các service agent API do NSwag sinh (cinema/identity/payment http service) + `seat-lock-session.service`, `booking-hub`/`staff-hub` (SignalR, nạp lười qua `import('@microsoft/signalr')` động), `toast.service`, `lookup-cache.service` (`LookupCacheService`: cache dùng chung 5 phút cho danh sách rạp / hạng thành viên / loại phim / giới hạn độ tuổi / các phòng của một rạp dùng trong dropdown; gọi `invalidate('<key>')` sau khi tạo, sửa hoặc xóa), xử lý lỗi API. |
| `projects/CinemaLib/src/lib/store/` | NgRx: các feature store `auth` và `movies` (gắn vào cả 3 app), cộng thư mục cũ `reducers/actions/selectors` (các slice search, loading, notification). |
| `projects/CinemaLib/src/lib/directives/` | `cinemaDragScroll` (`drag-scroll.directive.ts`) và `cinemaThousands` (`thousands-input.directive.ts`, định dạng dấu phân cách hàng nghìn trên `input[cinemaThousands]`). |
| `projects/CinemaLib/src/lib/guards/` | `authGuard`, `adminGuard`, `roleGuard`, `homeRedirectGuard`/`homeRedirectByRole`. |
| `projects/CinemaLib/src/lib/interceptors/` | `authInterceptor`, `errorInterceptor`. |
| `projects/CinemaLib/src/lib/theme/` | Một theme service dùng chung duy nhất (không nhân bản theo từng app). |

**Muốn đổi X (frontend):**
- Component dùng cho từ 2 app trở lên → `CinemaLib/src/lib/components/`, không bao giờ copy-paste theo từng app.
- UI sơ đồ ghế → component seat-map của `CinemaLib` + `seat-lock-session.service` + `booking-hub.service`. Sơ đồ dùng OnPush với view model hàng/ô được tính sẵn: truyền vào một mảng `seats` mới hoặc sửa tại chỗ các cờ của ghế rồi đánh dấu owner cần kiểm tra (`ngDoCheck` lấy dấu vân tay các cờ và chỉ dựng lại khi có thay đổi thật).
- Import của root shell → `CinemaLibModule` export `SharedCoreModule` gọn nhẹ (sidenav, menu, icons, translate); các feature component import `SharedModule` đầy đủ. Giữ tables/tabs/datepicker/v.v. ra khỏi mọi thứ mà root module hoặc eager route import, nếu không chúng sẽ rơi vào bundle khởi tạo.
- Các app biên dịch `CinemaLib` từ mã nguồn (`tsconfig.json` `paths` → `projects/CinemaLib/src/public-api.ts`) nên esbuild có thể tách theo từng file; unit test của các app vẫn resolve `dist/CinemaLib` (`tsconfig.spec.json`), vì vậy chạy `ng build CinemaLib` trước `ng test <app>`. Ngân sách khởi tạo trong `angular.json` là một ngưỡng "ratchet" đặt ngay trên kích thước đo được.
- Code API client → sinh lại qua NSwag (`Generator/GenerateNswag.ps1`), không bao giờ sửa tay `*-http.service.ts`.
- Định tuyến theo vai trò → `CinemaLib/src/lib/guards/`.
- Breakpoint responsive → `CinemaLib/src/lib/theme/_mixins.scss` là nguồn duy nhất: `m.phone` (<=480), `m.tablet-small` (<=768, nav dạng drawer + danh sách dạng thẻ), `m.tablet` (<=1024, sidebar dạng icon-rail). Dùng `@use 'lib/theme/mixins' as m;` trong SCSS component của app (component của CinemaLib dùng đường dẫn tương đối `../../theme/mixins`). Chuyển động: bọc animation trong `m.motion-ok { }` và phần ghi đè reduced-motion trong `m.motion-reduce { }`, không bao giờ gõ tay query `prefers-reduced-motion`. TypeScript cần breakpoint thì import các hằng từ `utils/breakpoints.ts` của `CinemaLib`. Các quy tắc responsive dùng chung của admin (input co giãn, vùng chạm 44px, max-width của dialog, thu gọn `.dlg-row--2/3`) nằm trong `_marquee-ledger.scss` / `_dialog-ledger.scss`.
- Các thanh cuộn ngang → `shared/scroll-row` của CinemaUser (`app-scroll-row`) bọc mọi hàng/dải cuộn ngang (các hàng ở home, cast/crew ở movie-detail). Hợp đồng: nút chevron trước/sau cho con trỏ chuột tinh mỗi khi nội dung tràn (chỉ ẩn khi `hover: none` + `pointer: coarse` và khi không có gì tràn; vô hiệu ở hai đầu; 44px và nằm trong viewport ở <=1024), shift/con lăn ngang + vuốt cảm ứng gốc, kéo thả chuột (kéo không bao giờ kích hoạt thẻ dưới con trỏ), Arrow/Home/End trên track đang focus, mờ viền ở <=1024, con lăn dọc thuần không bao giờ bị chặn. Đo lại khi resize, khi nội dung đổi và khi ảnh tải xong. Không tự viết thêm scroller mới; hãy dùng lại cái này. Thanh tab có xuống dòng (vd nav của profile) phải xuống dòng thay vì cuộn để không tab nào bị giấu ngoài màn hình.
- Kéo chuột để di chuyển (pan) cho các scroller không thuộc CinemaUser → directive `cinemaDragScroll` (`CinemaLib/src/lib/directives/drag-scroll.directive.ts`, export qua `SharedModule`). Gắn vào bất kỳ container cuộn ngang nào (bảng showtimes của admin, biểu đồ ngày của report/dashboard, lưới seat-map, bảng lịch của staff). Chỉ dùng chuột (cảm ứng/bút giữ cuộn gốc), bắt đầu sau khi di chuyển 5px để click vào các khối vẫn hoạt động, nuốt cú click kết thúc thao tác kéo, chỉ hiện con trỏ grab khi container tràn. Con lăn/shift+con lăn/bàn phím/cảm ứng là mặc định của trình duyệt; đặt `overscroll-behavior-x: contain` cho container ở nơi cần thiết.
- Responsive của CinemaUser → toàn bộ SCSS component của CinemaUser dùng các mixin dùng chung (không gõ tay `@media` trừ `prefers-*`/`hover`). Kích thước ghế trong seat-map là biến CSS `--cl-seat-size` (mặc định 34px trong `seat-map.component.scss`, nên CinemaStaff không đổi); `booking-selection.component.scss` đặt thành 38px (<=768); seat map thêm một lề chạm vô hình 3px để vùng bấm đạt 44px, cùng bóng cuộn (<=768) và gợi ý vuốt (`seatMap.swipeHint`) chỉ hiện khi lưới tràn (`SeatMapComponent.overflowing`, một ResizeObserver). `BookingSelectionComponent` công bố chiều cao thực của thanh đơn hàng cố định dưới dạng `--cx-order-bar-h` trên `<html>`; phần đệm (spacer) và nút nổi chatbot FAB (<=768) dùng nó để tránh thanh này.
- Responsive của CinemaStaff → SCSS component của CinemaStaff dùng các mixin dùng chung (chỉ `@media print` trong `pos-receipt.component.scss` còn gõ tay). `counter-cart` đặt `--cl-seat-size: 30px` trên `cl-seat-map` chỉ ở `m.phone`; các dòng vé đổi sang dạng thẻ bằng SCSS cục bộ (không nhân bản markup) ở `m.tablet`; `incident-list` và `audit-log` dùng mẫu thẻ `.ad-desktop-only` / `.ad-mobile-only`.
