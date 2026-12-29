# Kiểm thử (Testing)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/testing.md)

> Mục đích: Các framework kiểm thử, cách chạy, và các bộ test hiện có bao phủ những gì.
> Nguồn: E:\cinema\AGENTS.md, E:\cinema\.github\workflows\ci.yml, E:\cinema\cinemabe\Cinema\2-Business\Cinema.Business.Tests\*.cs, E:\cinema\e2e\
> Rà soát lần cuối: 2026-12-30

## Backend — `Cinema.Business.Tests`

- Framework: **xUnit + Moq + FluentAssertions**.
- Project này **có hai mục đích**: `<OutputType>Exe</OutputType>` với một `Program.cs` seed các tài khoản
  `admin@cinema.vn / Admin@123` và `user@cinema.vn / User@123` khi chạy trực tiếp, và là một bộ test xUnit
  bình thường khi chạy qua `dotnet test`.

```powershell
# From cinemabe/
dotnet test  Cinema/2-Business/Cinema.Business.Tests                # run all xUnit tests
dotnet run   --project Cinema/2-Business/Cinema.Business.Tests      # seed admin + user accounts instead

# Run a single test class or test
dotnet test Cinema/2-Business/Cinema.Business.Tests --filter "FullyQualifiedName~AuthServiceTests"
dotnet test Cinema/2-Business/Cinema.Business.Tests --filter "FullyQualifiedName=Cinema.Business.Tests.AuthServiceTests.Login_ValidCredentials_ReturnsAuthResponse"
```

### Các file test hiện có (tại thời điểm rà soát này)

Tính đến 2026-11-14, bộ business có 660 test đạt và bộ WebApiHost có 46 (một lần đếm tĩnh ngày 2026-12-12 tìm thấy 762 method `[Fact]`/`[Theory]` trong Business.Tests và 55 trong WebApiHost.Tests trước khi bung các dòng theory, vì vậy hãy chạy lại `dotnet test` để có số hiện tại). Project integration bổ sung 18 test `RequiresSqlServerFact`.

Liệt kê từ `cinemabe/Cinema/2-Business/Cinema.Business.Tests/*.cs` (liệt kê lại khi thêm file; `Program.cs` ở đó là trình seed tài khoản, xem ở trên):

| File | Phạm vi |
|---|---|
| `AuthServiceTests.cs` | Các luồng đăng nhập/xác thực |
| `AuthUserTheaterTests.cs` | Giới hạn phạm vi rạp của nhân viên khi xác thực |
| `BookingServiceTests.cs` | Logic đặt vé / khóa ghế, gồm cả việc các hạng không cho giảm giá theo phần trăm (`TierMemberWithoutProgram_PaysListPrice_NoTierPercentage`, `TierMemberWithProgram_PaysProgramPriceAlone`) |
| `BookingConfirmationTemplateTests.cs` | Dựng mẫu xác nhận đặt vé |
| `BoxOfficeTests.cs` | Luồng quầy vé / bán tại quầy |
| `ComboServiceTests.cs` | Logic combo đồ ăn & thức uống |
| `DtoValidationTests.cs` | Quy tắc kiểm tra hợp lệ của DTO |
| `EntityTests.cs` | Hành vi ở mức entity |
| `GateManagerTests.cs` | Soát vé vào cửa / quét vé |
| `LoyaltySettingServiceTests.cs` | Thiết lập quy đổi điểm tích lũy |
| `MovieCreditModelTests.cs` | Mô hình credit diễn viên/đoàn phim |
| `MovieServiceTests.cs` | Logic danh mục phim |
| `OmdbRatingsProviderTests.cs` | Tra cứu đánh giá OMDb bên ngoài và tìm kiếm tiêu đề theo IMDb-id (`SearchImdbAsync`) |
| `OperationsBoardAndIncidentTests.cs` | Bảng vận hành/sự cố |
| `PatronCategoryServiceTests.cs` | Định giá/điều kiện áp dụng của nhóm đối tượng khách |
| `PaymentCallbackTests.cs` | Xử lý callback thanh toán: tính idempotent và việc nhận IPN đồng thời, hoàn trả khi hết hạn (điểm, ghế), các trường hợp quyền sở hữu/trạng thái/số tiền bằng 0 của `InitiatePaymentAsync` (`ZeroAmountDue_FinalizesWithoutAnyGateway`) |
| `PersonManagerTests.cs` | Quản lý nhân sự diễn viên/đoàn phim |
| `PromotionProgramServiceTests.cs` | Logic chương trình khuyến mãi |
| `RoleNamesTests.cs` | Ánh xạ nhóm vai trò → vai trò |
| `RoomSeatMapTests.cs` | Chỉnh sửa sơ đồ ghế |
| `SeatNumberingTests.cs` | Đánh số/gán nhãn ghế |
| `ShowTimeServiceTests.cs` | Kiểm tra hợp lệ khi lên lịch suất chiếu |
| `SlugHelperTests.cs` | Sinh slug |
| `SplashBannerServiceTests.cs` | Tính toán "đang hoạt động" của splash banner |
| `StaffReportTests.cs` | Báo cáo của nhân viên |
| `TemplateManagerTests.cs` / `TemplateRendererTests.cs` | CRUD/dựng mẫu thông báo |
| `TicketPriceManagerTests.cs` | Logic hệ số giá vé |
| `TimeSlotManagerTests.cs` | Quản lý khung giờ |
| `VnPayGatewayTests.cs` (+ `VnPayTestHelper.cs`) | Chữ ký/phân tích của cổng VNPay |
| `ConsentRecordTests.cs` | Bản ghi đồng ý (consent) |
| `FacebookTokenValidatorTests.cs` | Kiểm tra token Facebook (mang trait `BR-AUTH-*`) |
| `HolidayTimeSlotPriceTests.cs` | Định giá theo khung giờ ngày lễ |
| `InvoiceAdminManagerTests.cs` | Thao tác hóa đơn của admin |
| `LogSanitizerTests.cs` | Làm sạch log |
| `NewsManagerTests.cs` | Quản lý tin tức |
| `NotificationTests.cs` | Thông báo |
| `TheaterManagerTests.cs` | Quản lý rạp |
| `AgeRestrictionManagerTests.cs` | CRUD giới hạn tuổi (exists, get, create, update, delete) trên store giả lập |
| `AuthProfileTests.cs` | Tính duy nhất số điện thoại của `UpdateProfile`: số điện thoại đang dùng bởi tài khoản khác bị từ chối trước khi tới database, giữ số của chính mình hoặc dùng số chưa ai dùng thì thành công |
| `InvoiceManagerTests.cs` | Các lệnh đọc hóa đơn: mặc định phân trang, bộ lọc trạng thái/ngày, quyền sở hữu (người không phải admin không đọc được hóa đơn của người khác), làm phẳng DTO của vé và đồ ăn |
| `MemberShipManagerTests.cs` | CRUD hạng thành viên cùng hành vi lọc và sắp xếp |
| `MovieTypeManagerTests.cs` | CRUD thể loại phim cùng lọc theo tên và sắp xếp |
| `NewsManagerCrudTests.cs` | CRUD tin tức cùng lọc (gồm `IsPublished`) và sắp xếp |
| `PagingHelperSearchTests.cs` | Tìm kiếm của `PagingHelper`: mặc định khi request null, trang tính từ một sang trang tính từ không của store, chuyển tiếp lọc/sắp xếp |
| `PaymentAmountsTests.cs` | Làm tròn số tiền của cổng thanh toán về đồng nguyên, và số tiền gửi sang VNPay bằng với số tiền mà callback được kiểm tra |
| `QueryablePagingExtensionsTests.cs` | Các extension phân trang `IQueryable` tính từ một và từ không |
| `RoomTypeManagerTests.cs` | CRUD loại phòng, lọc theo từ khóa/rạp, sắp xếp, kiểm tra khoảng giá trị turnover-buffer |
| `SeatTypeManagerTests.cs` | Get/update loại ghế và `EnsureDefaultsAsync` (tạo các dòng Standard/Double còn thiếu, idempotent) |
| `UserTypeManagerTests.cs` | CRUD loại người dùng cùng lọc theo tên và sắp xếp |
| `FixedClock.cs` | Helper cho test (không phải lớp test) |

`AGENTS.md` (được `CLAUDE.md` import) không liệt kê các file test, nên bảng trên là tài liệu tham chiếu.

### Test cho Web API host — `Cinema.Service.WebApiHost.Tests`

| File | Phạm vi |
|---|---|
| `ControllerArchitectureTests.cs` | Đúng ba controller, mỗi cái nằm trong nhóm Swagger riêng |
| `ControllerAuthorizationCoverageTests.cs` | Mọi HTTP action đều có `[Authorize]` (ở action hoặc controller) hoặc nằm trong `AnonymousAllowList` tường minh; một action mới không được bảo vệ sẽ làm test thất bại và nêu tên nó, một mục allow-list lỗi thời cũng vậy |
| `StaffToolsetAuthorizationTests.cs` | Ma trận vai trò cho các endpoint của nhân viên (403, không bao giờ 401) |
| `BookingHubTests.cs` | Hub khóa ghế: từ chối khóa khi đang bị giữ, unlock chỉ phát khi thật sự nhả, ngắt kết nối phát mọi ghế đang giữ |
| `PaymentControllerCallbackTests.cs` | Đúng `{RspCode, Message}` của VNPay IPN cho từng kết quả |
| `GateControllerTests.cs`, `StaffScopeTests.cs` | Quét vé cổng và giới hạn phạm vi theo rạp |
| `ImageSignatureTests.cs` | Kiểm tra chữ ký ảnh tải lên |
| `RateLimitConfigurationTests.cs` | Cấu hình rate-limit (`RateLimiting:AuthPermitLimit`) |
| `TokenRevalidatorTests.cs` | Xác thực lại token |
| `ExceptionMiddlewareTests.cs` | Ánh xạ status của middleware lưới đỡ (`AccessDeniedException` là 403, exception không xác định là 500 với thông điệp chung) |

Khi thêm một endpoint công khai được dự định là ẩn danh: thêm `Controller.Action` của nó vào `AnonymousAllowList` trong
`ControllerAuthorizationCoverageTests.cs` ngay trong cùng thay đổi, và nêu lý do khi review.

## Truy vết — từ quy tắc đến test

Mọi test chứng minh một quy tắc nghiệp vụ đều mang `[Trait("Req", "BR-xx-nn")]` (xUnit, ở mức class hoặc method) hoặc
`tag: ['@BR-xx-nn']` của Playwright. Các ID được định nghĩa trong bảng dưới đây; nội dung quy tắc nằm trong
`docs/en/01-business/business-rules.md`. Trait ở mức class khá thô: bộ lọc chọn cả class, không chỉ các
test chứng minh quy tắc đó. Lọc theo quy tắc: `dotnet test --filter "Req=BR-PAY-03"`,
`npx playwright test --grep @BR-PAY-02`.

| ID | Quy tắc | Mục | Test |
|---|---|---|---|
| `BR-PAY-01` | Thanh toán do callback quyết định; cổng của callback phải khớp với cổng của hóa đơn | business-rules s3 | `PaymentCallbackTests` |
| `BR-PAY-02` | IPN trả 200 với đúng `{RspCode, Message}` cho từng kết quả (97 sai chữ ký, 01 đơn không rõ) | s3 | `VnPayGatewayTests`, `PaymentControllerCallbackTests`, e2e `api-payment-callback.spec.ts` |
| `BR-PAY-03` | Callback idempotent, kể cả hai lần giao đồng thời: một dòng thanh toán, điểm chỉ được cộng một lần | s3 | `PaymentCallbackTests` (`..._TwoConcurrentDeliveries_...`). Tính nguyên tử của việc claim (`InvoiceStore.TryTransitionStatusAsync`) chỉ được kiểm qua mock; không có test trên database thật (được theo dõi trong `_bmad-output/implementation-artifacts/deferred-work.md`) |
| `BR-PAY-04` | Đối chiếu số tiền (số tiền VNPay x100) | s3 | `VnPayGatewayTests` |
| `BR-PAY-05` | Chỉ hóa đơn Pending mới thanh toán được; hết hạn trả lại điểm, ghế | s2 | `PaymentCallbackTests`, `BookingServiceTests` |
| `BR-SEAT-01` | Khóa ghế tạm (advisory): từ chối khi đang bị giữ, chỉ chủ khóa mới unlock, ngắt kết nối thì nhả | s1 | `BookingHubTests`, `BookingServiceTests`, e2e `user-profile-booking.spec.ts` (chỉ mở sơ đồ ghế) |
| `BR-SEAT-02` | Chống đặt trùng ở tầng DB: lần chèn thua cuộc đua bị rollback thành "just booked"; điểm đã dùng được rollback. Hai lần đặt song song cùng một ghế, hoặc các tập ghế chồng lấn, chỉ còn đúng một người thắng và không có đặt vé dở dang (cổng trong process với store giả lập, và trên SQL Server thật: unique filtered index, 20 lần đặt đồng thời một ghế, các tập ghế chồng lấn, hết hạn giữ chỗ, một lần xác nhận cho các thanh toán đồng thời) | s1, s5 | `BookingServiceTests` (`..._TwoConcurrentBookingsForSameSeat_OnlyOneSucceeds`, `..._ConcurrentBookingsWithOverlappingSeatSets_AreAllOrNothing`); `BookingIntegrityIntegrationTests` (DB thật) |
| `BR-SEAT-10` | Khách được xem sơ đồ ghế (hub mở) nhưng chỉ khách hàng đã đăng nhập mới khóa/mở khóa; giới hạn khóa tính theo người dùng trên mọi connection; 30 yêu cầu khóa mỗi phút mỗi người dùng; thời gian giữ 5 phút | s1 | `BookingHubTests`, `BookingServiceTests`, `ControllerAuthorizationCoverageTests`, e2e `api-seat-hub.spec.ts`, `user-guest-seat-hold.spec.ts` |
| `BR-AUTH-01` | Mọi endpoint đều được bảo vệ hoặc cố ý ẩn danh; lệch vai trò là 403 | s6 | `ControllerAuthorizationCoverageTests`, `StaffToolsetAuthorizationTests` |
| `BR-AUTH-02` | Khóa tài khoản khi đăng nhập, trạng thái tài khoản, 2FA | s6 | `AuthServiceTests` |

Thêm một dòng (và trait) khi một quy tắc mới có test; không dùng lại một ID cho quy tắc khác.

## Theo dõi lỗi (Defect tracking)

- Lỗi được theo dõi bằng **GitHub Issues**, không phải file văn bản (`bugs.txt` / `tasks/bugs-to-fix.txt` không được dùng).
- Nhãn: một mức độ nghiêm trọng (`sev:blocker` mất tiền hoặc dữ liệu hoặc bảo mật, `sev:major` hỏng một luồng cốt lõi,
  `sev:minor` có cách vòng, `sev:trivial` chỉ về thẩm mỹ) cùng một khu vực (`area:payment`, `area:booking`, `area:auth`,
  `area:admin`, `area:staff`, `area:user`).
- Mỗi bản sửa đi kèm một test hồi quy sẽ thất bại nếu thiếu bản sửa, gắn tag ID quy tắc mà nó bảo vệ, và commit
  hoặc PR nêu tên issue (`fixes #123`). Một bản sửa không có test phải nêu lý do trong PR.

## Frontend

- Framework: **vitest**, chạy qua builder `@angular/build:unit-test` của Angular bằng `ng test`.

```powershell
# From cinemafe/
ng test CinemaLib
ng test CinemaUser
ng test CinemaAdmin
ng test CinemaStaff
```

- CI (`.github/workflows/ci.yml`) chạy `ng test CinemaLib` có coverage (reporter `lcovonly` +
  `text-summary`), rồi `ng test CinemaUser`, `ng test CinemaAdmin` và `ng test CinemaStaff`
  không coverage; `CinemaUser`, `CinemaAdmin` và `CinemaStaff` đều được build production.
  `CinemaLib` cũng có ratchet về coverage: `coverageThresholds` trong `cinemafe/angular.json` (statements 52, branches 47,
  functions 56, lines 49 — ngay dưới mức đo được 54/49/58/51) làm `ng test CinemaLib --coverage` thất bại khi coverage giảm; hãy nâng lên khi coverage tăng, không bao giờ hạ xuống.
- CI backend chạy ba project test: `Cinema.Business.Tests` (có coverage),
  `Cinema.Service.WebApiHost.IntegrationTests` (trên SQL Server, xem bên dưới) và
  `Cinema.Service.WebApiHost.Tests` (kiến trúc controller, phân quyền theo vai trò, kiểm tra độ phủ bảo vệ endpoint,
  hợp đồng hub khóa ghế SignalR, hợp đồng IPN). Một ratchet coverage,
  `.github/scripts/check-coverage.py 73 Cinema.Business <report.xml>...`, làm build thất bại khi độ phủ dòng của
  package `Cinema.Business` xuống dưới 73% (là 63,4% khi thêm cổng này; 75,6% vào 2026-12-06 — hãy nâng con số khi
  coverage tăng, không bao giờ hạ xuống).

## Bộ QA cục bộ (không thuộc repository)

`QA-tests/` **bị git bỏ qua** (`.gitignore` dòng 21 `QA-tests/` và dòng 27 `/QA-tests/`): chỉ là nháp cục bộ, không bao giờ được commit và không bao giờ được CI chạy. Đừng dựa vào nó hoặc trích dẫn nó như độ phủ test. Bộ test được theo dõi là `e2e/` (bên dưới); CI không chạy nó. Không có lệnh `/test-flow` nào được commit:
`.claude/commands/` chỉ chứa `update-docs.md`.

## E2E trong CI (đã gỡ)

Job `e2e` đã bị gỡ khỏi `.github/workflows/ci.yml` vào 2026-12-02; CI chỉ chạy `backend`, `secrets`, `docker`, `frontend` và `db-upgrade`. Hãy chạy bộ test cục bộ trước khi push (`cd e2e && npm test`, điều kiện tiên quyết ở `e2e/README.md`). Job đã gỡ (chưa bao giờ là hệ thống flow-test `/test-flow`) khởi chạy SQL Server trong container, build và seed database, khởi động Web API cùng các dev server
`CinemaUser`/`CinemaAdmin`/`CinemaStaff`, rồi chạy bộ `e2e/` đã commit
(`npm ci && npx playwright install --with-deps chromium && npx playwright test --reporter=list,html,github`),
tải `e2e/playwright-report` và `e2e/test-results` lên làm build artifact. Bộ
`QA-tests/playwright/` bị git bỏ qua chỉ dùng cục bộ.

## Bộ E2E đã commit — `e2e/`

`e2e/` là bộ Playwright được theo dõi: **1.110 test trong 94 file** ở `e2e/tests/` tính đến 2026-12-30 (đếm bằng `npx playwright test --list`
từ `e2e/`; con số thay đổi mỗi khi thêm một spec). Lần chạy đầy đủ gần nhất dưới máy local vào ngày đó: **1.072 pass, 0 fail, 38 skip** trong 40,6 phút. Một project chromium (cộng Firefox/WebKit/mobile khi `E2E_COMPAT=1`), mỗi
tính năng một file, tiền tố file = khu vực: `api-` (18 file), `user-` (24), `admin-` (35), `staff-` (12), cùng `smoke` và `a11y-axe`. Nó chạy
stack thật, không mock, tuần tự trên một database, và mọi spec cần dữ liệu đều tạo qua API hoặc UI thật rồi xóa
lại (`tests/data.ts`). Hợp đồng để viết một spec là `e2e/AUTHORING.md`; điều kiện tiên quyết và các lệnh nằm trong `e2e/README.md`.

Một spec có thể **skip kèm lý do** khi dữ liệu seed không thể chứa fixture của nó — nhưng tuyệt đối không được pass âm thầm thay
vào đó. Lịch seed lấp kín mọi phòng cả ngày, nên một rạp ba phòng đôi khi không chứa nổi thêm một suất chiếu nằm trong cửa sổ
soát vé 30 phút của cổng; những khẳng định đó gọi `test.skip(cond, reason)` nêu rõ nguyên nhân, và `e2e/coverage/staff.md` ghi lại
điều này dưới quy tắc tương ứng (`BR-GATE-01`). Một skip được báo cáo là skip, nên vào ngày dữ liệu *có thể* chứa fixture thì quy
tắc vẫn được chứng minh.

Hai loại lỗi fixture đã tốn đủ thời gian để đáng được nêu tên. Thứ nhất, **fixture phải rơi vào đúng cửa sổ mà trang đang được
kiểm thử đọc**: `createShowTime` khi không có `dayOffset` được phép lùi sang ngày 15-17 nếu ngày gần hơn đã kín, trong khi mọi
trang công khai chỉ đọc hôm nay + 3 ngày (xem `business-rules.md`, "Cửa sổ lịch chiếu công khai") — khi đó trang hiển thị rỗng là
đúng, và spec fail vì chính fixture của nó. `createShowTimeInWindow` trong `tests/data.ts` sinh ra đúng để xử lý việc này. Thứ hai,
**ngày tháng trong spec phải được tính, không bao giờ viết cứng**: một ngày lễ gán cứng vào một ngày đã trôi qua sẽ thôi kiểm thử
một màn hình vốn chỉ liệt kê ngày lễ sắp tới, và spec xanh mà không kiểm tra gì cả.

Việc truy vết được duy trì bằng tay, một bảng cho mỗi khu vực (`e2e/coverage/{api,user,admin,staff}.md`: tính năng, quy tắc nghiệp vụ hoặc user story ->
spec -> `Covered` / `Partial` / `Gap` kèm lý do), và bằng máy: `npm run coverage` liệt kê các API action và route của app mà không
lần chạy nào chạm tới. `scripts/run-locked.mjs` lấy một khóa toàn máy để các tác giả song song không bao giờ chạy bộ test trên database dùng chung cùng lúc.
Lịch sử: job e2e của CI trước đây bắt đầu từ một database không có suất chiếu nào (nó xóa lưới đã seed, vốn lấp đầy mọi phòng cả ngày), và các spec tự tạo dữ liệu của mình; lần chạy CI đầu tiên thất bại đúng vì điều đó, cộng thêm file phiên `staff-theater.json` chỉ tồn tại trên các máy từng chạy bộ test trước đó (`global-setup.ts` giờ tạo nó). Cấu hình e2e ghim cả process test và trình duyệt vào `Asia/Ho_Chi_Minh`, múi giờ mà API đọc suất chiếu, để runner CI dùng UTC và laptop của lập trình viên dựng cùng một "hôm nay lúc 20:00" (phát hiện khi lần chạy CI đầu tiên thất bại với "A showtime cannot be scheduled in the past").

Các lỗi mà bộ test tìm ra được sửa bằng một cặp đỏ/xanh (test thất bại được hiển thị trước) và được liệt kê trong các commit của
`fix/e2e-found-bugs`: người dùng do admin tạo không đăng nhập được, `GetMovieBySlug` trả cả phim đã vô hiệu hóa, vé của `GetMyInvoices` không có
rạp hay phòng, bộ lọc theo tên chiến dịch không có tác dụng, `UpdateProfile` trả 500 khi số điện thoại đã có người dùng, bản tóm tắt thanh toán hiển thị một
mức giá khác với số tiền VNPay tính (nay là `QuoteBooking` của server), danh sách sự cố không cập nhật trực tiếp, cùng một số
chi tiết giao diện (số ngày trong báo cáo, kiểm tra phần trăm, ngày quét ở cổng, tên truy cập được của POS, vùng chạm).
Tài khoản khách hàng `khach01@cinema.vn` đến từ `sql/insert_db.sql`.

Hai spec không thể vượt qua bằng cách bỏ qua:

- `api-payment-callback.spec.ts` cần API chạy với `Payments:VnPay:TmnCode` và `HashSecret` được đặt, và
  `E2E_VNPAY_HASH_SECRET` giữ cùng secret đó (nó tự ký các IPN của mình bằng HMAC-SHA512 trên các tham số đã sắp xếp,
  mã hóa URL). Chữ ký sai phải trả 200 + `97`; một IPN đã ký cho đơn không tồn tại phải trả 200 + `01`.
  Khi chạy cục bộ nó bị bỏ qua nếu thiếu biến; khi có `CI` thì nó thất bại thay vì bỏ qua. Thiết lập e2e cục bộ (`e2e/README.md`) đặt
  một merchant dùng tạm cho cả hai phía.
- Các spec cần suất chiếu tự tạo suất chiếu của mình qua API admin thật (`e2e/tests/data.ts`: `createShowTime`, `buyTicketsViaApi`)
  và xóa sau đó, nên không cần script seed và không cần có sẵn suất chiếu sắp tới (script cũ
  `seed-future-showtime.sql`, vốn viết lại lịch sử suất chiếu, đã bị bỏ).

## Những gì chưa được bao phủ (chỉ nêu khi kiểm chứng được)

- Không có architecture test nào kiểm tra chiều tham chiếu giữa các project backend (`1-Service` đến `2-Business` đến `3-Data` đến `4-Foundation`, `AGENTS.md`), khác với số lượng controller (`ControllerArchitectureTests`). Tham chiếu ngược lên duy nhất là `Cinema.Data` đến `Cinema.Business.Contracts` (ADR-0001). Cũng được theo dõi trong `_bmad-output/implementation-artifacts/deferred-work.md`.
- Job CI `db-upgrade` (`cinemabe/sql/tests/`: `run-upgrade-harness.sh`, `seed-old-schema.sql`, `assert-after-upgrade.sql`) nâng cấp một database dựng từ `create_db.sql` cũ (commit `3656d73`) bằng `upgrade_db.sql` hiện tại, hai lần, và khẳng định các lần purge, drop và giá trị mặc định. Chạy cục bộ với `SQL_PASSWORD` (và `SQL_SERVER`, `SQL_USER`) được đặt; nó dùng database nháp `CinemaUpgradeHarness`.
- Các unit test của Business và WebApiHost dùng Moq và không cần database; hành vi phụ thuộc database được bao phủ bởi `Cinema.Service.WebApiHost.IntegrationTests` (18 test `RequiresSqlServerFact`, chạy trong CI, gồm các kiểm tra bán trùng, hết hạn giữ chỗ và nhất quán thanh toán của `BookingIntegrityIntegrationTests`) và bộ Playwright chạy cục bộ (`e2e/`; không còn là job CI). Không phải bảng hay luồng nào cũng có integration test.

## Integration test trên SQL Server thật

`cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost.IntegrationTests` chạy Web API thật trong cùng process
(`WebApplicationFactory<Program>`) trên một database dùng tạm dựng từ `sql/create_db.sql` + `sql/insert_db.sql`, và xóa nó
sau đó. Nó chứng minh những gì các bộ Moq không làm được: truy vấn EF dịch thành SQL trên schema đã commit, dữ liệu seed
truy vấn được, pipeline JWT/phân quyền hoạt động từ đầu đến cuối, và callback VNPay không bao giờ đánh dấu bất cứ thứ gì là đã thanh toán.

```powershell
# Needs a SQL Server login that can CREATE/DROP DATABASE. Without the variable every test is skipped, not failed.
$env:CINEMA_IT_SERVER_CONNECTION = "Server=.;Integrated Security=True;TrustServerCertificate=True"
dotnet test Cinema/1-Service/Cinema.Service.WebApiHost.IntegrationTests
```

CI chạy nó trong job `backend` trên một service container SQL Server. Các phát hiện từ lần chạy đầu tiên: đăng ký
yêu cầu có sẵn user type `Customer` đã seed, và tài khoản mới không đăng nhập được cho đến khi email được xác minh (cả hai nay đã được khẳng định bằng test).
Database dev không bao giờ bị đụng tới. Thêm một luồng nghiệp vụ (đặt vé, thanh toán) vào bộ này là bước tiếp theo.

## Test bảo mật và khả năng truy cập (e2e)

| Loại | Vị trí | Chạy |
|---|---|---|
| Bảo mật: fuzz, kiểm soát truy cập (IDOR), token giả mạo, IPN rác | `e2e/tests/api-security-fuzz.spec.ts` | `cd e2e && npm run test:security` |
| Khả năng sử dụng / truy cập (axe-core WCAG 2.1 A/AA) | `e2e/tests/a11y-axe.spec.ts` (`@a11y`) | `npm run test:a11y` |

Khả năng truy cập là một ratchet: vi phạm axe mức serious/critical làm test thất bại, trừ các rule id trong `KNOWN_BACKLOG`
(`link-name`, `button-name`, `label-content-name-mismatch`, phát hiện 2026-11-16). Hãy sửa chúng và thu nhỏ danh sách; không bao giờ để nó lớn thêm.
Độ tương phản màu bị loại trừ cho đến khi design token được audit. Kiểm thử xâm nhập (ví dụ OWASP ZAP) không được tự động hóa.

Phát hiện từ fuzz (2026-11-16, mức thấp, còn mở): body 400 mặc định của ASP.NET cho một số không phân tích được có nêu tên một kiểu CLR
(`... could not be converted to System.Int32. Path: $.pageIndex`). Không rò rỉ stack trace hay nội dung SQL, nên bộ fuzz
không chặn vì điều này; sửa bằng cách trả một `ProblemDetails` tùy chỉnh cho lỗi model-binding nếu việc này quan trọng.


## Các loại test — độ phủ so với phân loại chuẩn

| Loại | Vị trí | Chạy |
|---|---|---|
| Unit | `Cinema.Business.Tests`, Angular `*.spec.ts` | `dotnet test`, `ng test` |
| Smoke | `e2e/tests/smoke.spec.ts` (`@smoke`) | `cd e2e && npm run test:smoke` |
| Sanity | mọi spec e2e gắn tag `@sanity` | `npm run test:sanity` |
| Tương thích (đa trình duyệt / đa nền tảng) | `e2e/playwright.config.ts`: Firefox, WebKit, Pixel 7, iPhone 14 khi `E2E_COMPAT=1` | `npm run test:compat` (cần `npx playwright install firefox webkit`) |

Mặc định `npm test` chỉ chạy chromium để CI không bị chậm; chạy compat là tùy chọn.
