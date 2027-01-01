# Ghi chú UI / UX

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/02-product/ui-ux-notes.md)

> Mục đích: Danh mục màn hình, cấu trúc định tuyến, các luồng người dùng chính, và các component CinemaLib dùng chung giữa ba app Angular.
> Nguồn: cinemafe/projects/{CinemaUser,CinemaAdmin,CinemaStaff,CinemaLib}, E:\cinema\CLAUDE.md
> Rà soát lần cuối: 2026-12-21

## Các app & cấu trúc định tuyến

| App | Prefix | Cổng | File routing gốc | Guard cấp cao nhất |
|---|---|---|---|---|
| CinemaUser | `app` | 4202 | `app.routes.ts` | `authGuard` trên `booking`, `profile` |
| CinemaAdmin | `app` | 4201 | `app.routes.ts` | `authGuard` + `adminGuard` trên mọi route trừ `/auth/login`, `/forbidden` |
| CinemaStaff | `staff` | 4203 | `app.routes.ts` | `authGuard` + `roleGuard(STAFF_APP_ROLES)`; `roleGuard` theo từng khu vực (gate/reports/POS) |
| CinemaLib | `cl` | — | thư viện dùng chung, không có route | — |

### Cây route của CinemaUser
```
/login            -> redirect to /auth/login
/auth/*           login, register, forgot-password, reset-password, verify-email   (public)
/booking/seats     \
/booking/checkout   > authGuard
/booking/payment-return /
/profile           authGuard
/                  discover: home | movies | movies/:slug | theaters | promotions | membership  (public, matched last)
/**                -> redirect to /
```
Trang chi tiết phim dùng slug thân thiện (`shared/movie-route.ts`); route cũ `:legacyId/:legacySlug` chuyển hướng sang `:slug`.

### Cây route của CinemaAdmin
```
/login             -> redirect to /auth/login
/auth/login        public
/forbidden         where adminGuard sends non-admins (outside the guarded tree, to avoid a redirect loop)
/                  authGuard + adminGuard
  ''               homeRedirectGuard -> /dashboard (Admin) or /forbidden (everyone else)
  profile
  (OverviewModule)    dashboard, reports, movies, movies/:id/cast, users
  (TheatersModule)    theaters, theaters/:id
  (ShowTimesModule)   showtimes
  (CatalogAdminModule) age-restrictions, holidays, memberships, movie-types, news, promotion-campaigns, templates, user-types
  (OperationsModule)   audit-log, comments, invoices, promotion-programs, splash-banners
/**                -> /auth/login
```
Mỗi mục trên là một `NgModule` lazy với danh sách route nội bộ riêng, được gắn qua một mục chuyển tiếp `path: ''` — không phải mỗi trang một file `.module.ts`. Guard `canMatch` của mỗi mục chỉ khớp những segment URL đầu tiên mà module đó sở hữu (`features/modules/admin-areas.ts`; route mới phải được khai báo ở đó) và kiểm tra lại đăng nhập/quyền Admin (`admin-access.guard.ts`), nên trình duyệt chỉ tải chunk của trang sắp hiển thị.

### Cây route của CinemaStaff
```
/login             -> redirect to /auth/login
/auth/login        public
/forbidden         where roleGuard sends users without a staff role
/                  authGuard + roleGuard(STAFF_APP_ROLES)
  ''               homeRedirectByRole -> /home (Admin and TheaterStaff both land here today)
  home, profile
  gate/*           roleGuard(GATE_KEEPER_ROLES)   — gate-page, gate-scan, gate-lookup
  reports/*        roleGuard(REPORTING_ROLES)     — sales-reports
  ''  (reports.routes)  roleGuard(REPORTING_ROLES) — audit-log
  schedule/*, incidents/*   — no extra section guard (approver-only screens self-guard)
  ''  (pos.routes)      roleGuard(SELLER_ROLES)   — counter POS
/**                -> /auth/login
```
Các vai trò hiện tại đúng là `Admin`, `Customer`, `TheaterStaff` (xem tài liệu nghiệp vụ); các hằng `*_ROLES` phía nhân viên `STAFF_APP_ROLES`, `SELLER_ROLES` và `GATE_KEEPER_ROLES` đều resolve thành `Admin,TheaterStaff` (nên không có phân tách theo vai trò giữa người soát vé và người bán vé), còn `REPORTING_ROLES`, `APPROVER_ROLES` và `STOCK_APPROVER_ROLES` chỉ là `Admin`.

## Các luồng người dùng chính

### CinemaUser — duyệt phim → đặt vé → thanh toán
1. **Home** (`discover/home`) — phim đang chiếu/sắp chiếu, banner khuyến mãi, các rạp; lần điều hướng đầu tiên không phải `/booking`/`/auth` sẽ hiện popup splash-banner (một lần mỗi phiên trình duyệt, qua `sessionStorage`).
2. **Chi tiết phim** (`discover/movies/movie-detail`) — URL slug thân thiện; đánh giá sao + bình luận phân cấp (chờ admin kiểm duyệt trước khi hiển thị công khai).
3. **Chọn suất chiếu** (`booking/booking-page`).
4. **Chọn ghế** (`booking/booking-selection`) — component `seat-map` dùng chung + `seat-lock-session.service.ts`, cập nhật trực tiếp qua SignalR (`/hubs/booking`). Khách thấy trực tiếp ghế khách hàng khác đang giữ; bấm vào ghế sẽ hiện lời mời đăng nhập / đăng ký (`data-testid="guest-login-prompt"`, responsive, vùng chạm 44px) và quay lại đúng suất chiếu.
5. **Checkout** (`booking/booking-checkout`) — giảm giá, điểm tích lũy, combo bắp nước; hiển thị lỗi hết hàng cho các mặt hàng đồ ăn/combo.
6. **Thanh toán** — chuyển hướng sang sandbox VNPay; trang **payment-return** poll `GetInvoice` trong ~30 giây (IPN-authoritative, không phải redirect-authoritative — xem `CLAUDE.md` gốc).
7. **Hồ sơ** — lịch sử đặt vé, xem vé (QR qua `cl-qr-code` dùng chung), tùy chọn thông báo.

### CinemaAdmin — quản lý danh mục & vận hành
- **Danh mục (Catalog)**: Phim / Rạp (với các tab lồng nhau: phòng, loại phòng, loại ghế, đồ ăn, combo, khung giờ, giá vé, tích điểm, nhóm đối tượng khách, ngày lễ) / Suất chiếu / Người dùng — mẫu CRUD danh sách + dialog chuẩn, mỗi mục có component danh sách riêng + `*.dialog.ts`.
- **Vận hành (Operations)**: kiểm duyệt bình luận, hóa đơn, chương trình khuyến mãi (kèm tải banner lên), splash banner, nhật ký kiểm toán (audit log) — tất cả chỉ dành cho admin.
- **Báo cáo (Reports)**: biểu đồ doanh số/tỷ lệ lấp đầy/KPI; xuất CSV được sinh ở phía client từ phản hồi JSON (không có endpoint file ở backend).

### CinemaStaff — luồng quầy vé / soát vé
- **Bán vé tại quầy (POS)**: `pos.component.ts` — báo giá rồi bán vé (luôn ra hóa đơn Paid trực tiếp, không bao giờ để lại hóa đơn Pending), dùng lại sơ đồ ghế dùng chung (`room-seat-picker`) và các service lõi `counter-cart`/`counter-summary`/`counter-tender-panel`.
- **Soát vé (Gate)**: `gate-scan` (quét QR; một lần quét bị từ chối vẫn là HTTP 200 kèm lý do `Outcome`) và `gate-lookup` (tìm vé đã thanh toán của hôm nay theo mã hóa đơn hoặc số điện thoại).
- **Sự cố / chặn ghế**: báo cáo/liệt kê/xem chi tiết sự cố; `BlockSeat`/`BlockRoom`, và xử lý-kèm-gỡ-chặn, yêu cầu vai trò `Approvers` (chỉ Admin); người không phải approver không có đường thay thế bằng PIN.
- **Bảng lịch (Schedule board)**: các phòng/suất chiếu hôm nay + trạng thái, được tải khi mở trang và tải lại khi Admin đổi rạp trên topbar; không có đẩy trực tiếp (`StaffHub` chỉ gửi `IncidentRaised`).

## Component dùng chung (CinemaLib) — dùng bởi từ 2 app trở lên

Theo quy tắc trong `CLAUDE.md` gốc ("menus/shell/topbar/pills/dialogs/tables/seat map used by 2+ apps = ONE configurable CinemaLib component, never copy-paste per app"), các component sau nằm trong `projects/CinemaLib/src/lib/components/`:

| Component | Đường dẫn | Được dùng bởi |
|---|---|---|
| Sơ đồ ghế | `seat-map/` (`seat-map.component.ts`, `seat-selection.ts`) | CinemaUser (khách đặt vé) và CinemaStaff (`room-seat-picker` bọc nó cho bán vé tại quầy) |
| Khung app (App shell) | `shell/app-shell.component.ts` | Root shell của Admin + Staff (CinemaUser có topbar riêng) |
| Form đăng nhập / snackbar | `components/auth` (`login-form`), `snackbar` | Dùng chung giữa các app |
| Dialog | `dialogs/` — `confirm.dialog`, `reason.dialog`, `trailer.dialog`, `dialog.service.ts` | Dùng chung giữa các app |
| Table base | `table/base-table.component.ts`, `base-reactive.component.ts` | Các trang danh sách của CinemaAdmin + CinemaStaff |
| Filter bar | `filter-bar/filter-bar.component.ts` (+ `audit-log-filter-fields.ts`) | Audit-log của Admin; audit-log, danh sách sự cố và báo cáo doanh số của Staff |
| Ô tìm trong dropdown | `select-search/select-search.component.ts` (`<cl-select-search />` đặt làm phần tử con đầu tiên của `mat-select`; ô tìm hiện khi có từ 8 lựa chọn (`SEARCHABLE_FROM`, dùng chung với filter pills), so khớp theo chữ hiển thị, không phân biệt hoa thường và dấu, và chỉ ẩn lựa chọn nên giá trị, validation và `multiple` vẫn hoạt động). Đặt vào mọi `mat-select` liệt kê dữ liệu; danh sách cố định ngắn (trạng thái, mức độ) không cần | Admin, Staff và User: mọi bộ lọc, dialog và picker liệt kê rạp, phim, phòng, ghế, suất chiếu, thể loại, ...; cả trong filter bar |
| Filter pills | `filter-pills/filter-pills.component.ts` (cùng `FilterBarField[]` + FormGroup với filter bar; popover trên desktop, bottom sheet ở <=768px; thêm `html.cfp-sheet-open`) | Danh sách phim của CinemaUser |
| Status pill | `status-pill/status-pill.component.ts` | Các huy hiệu trạng thái của Admin + Staff (trạng thái hóa đơn/sự cố) |
| Thẻ vé (Ticket card) | `ticket/ticket-card.component.ts` | Chỉ biên lai POS của CinemaStaff (`core/pos-receipt.component`) |
| Mã QR | `qr/qr-code.component.ts` | `booking-checkout`, `payment-return` và `profile` của CinemaUser (các trang soát vé không dùng cái nào) |
| KPI card | `kpi-card/` (các biến thể default, stub và compact; tùy chọn `delta` % + `deltaLabel` cho dòng thay đổi ▲▼) | Dashboard + reports của Admin, sales-reports của Staff |
| Directive | `directives/drag-scroll.directive.ts` (`cinemaDragScroll`), `directives/thousands-input.directive.ts` | Các helper input/cuộn dùng chung |
| Pipe | `pipes/vnd.pipe.ts` (định dạng VND), `pipes/server-utc.pipe.ts` | Tất cả các app |
| Định dạng giá | `price/` | Hiển thị tiền tệ của Admin + User |
| Trạng thái rỗng (Empty state) | `empty-state/` | Các view danh sách/rỗng của Admin + Staff + User |
| Trang Forbidden | `forbidden/` | Các route `/forbidden` của Admin + Staff |
| Phần hồ sơ dùng chung | `profile/` | Các trang hồ sơ của User + Staff |
| Biểu đồ cột (Bar chart) | `bar-chart/` | Reports của Admin + sales-reports của Staff |

## Service & state dùng chung (CinemaLib)

- **Khóa ghế**: `services/seat-lock-session.service.ts` — client duy nhất của các broadcast giữ ghế qua SignalR của backend (`booking-hub.service.ts`); dùng chung giữa CinemaUser và CinemaStaff.
- **Cập nhật trực tiếp cho nhân viên**: `services/staff-hub.service.ts` — SignalR cho trạng thái trực tiếp phía nhân viên (bảng lịch, sự cố).
- **Theme**: `theme/theme.service.ts` — một theme service dùng chung duy nhất; nút chuyển dark/light được nối ở cả ba app: `AppShellComponent.toggleTheme()` (CinemaAdmin, CinemaStaff) và `toggleTheme()` trong `app.ts` của `CinemaUser`; mỗi app gọi `ThemeService.init()` khi khởi động (`app.module.ts` / `app.ts`).
- **Các NgRx store thực sự được gắn**: theo `app.module.ts` của từng app —
  - CinemaUser: `StoreModule.forRoot({ auth: authReducer, movies: moviesReducer })`
  - CinemaAdmin: `StoreModule.forRoot({ auth, movies, searchState: searchReducer, loading: loadingReducer })`
  - CinemaStaff: `StoreModule.forRoot({ auth, movies, searchState: searchReducer, loading: loadingReducer })`
  - `store/index.ts` re-export `auth`, `movies` (các thư mục theo feature) cùng `searchReducer`, các notification action/effect và `loadingReducer` của thư mục cũ `reducers/`/`actions/`/`selectors/`.
- **Tra cứu nhãn enum**: tập trung trong `cinema.model.ts` (theo quy ước "centralize enum label lookups" của dự án) — các dropdown admin mới nên xem ở đó trước khi viết map nhãn inline.

## Các chi tiết UX đáng chú ý

- **Tương thích URL cũ**: route phim `:legacyId/:legacySlug` của CinemaUser tồn tại thuần túy để chuyển hướng các liên kết cũ sang route `:slug` mới.
- **Splash banner**: trạng thái đã đóng được theo dõi theo `Id` của từng banner trong `sessionStorage`, nên nó xuất hiện lại một lần mỗi phiên trình duyệt hoặc khi một banner mới được kích hoạt.
- **Trạng thái chờ thanh toán**: `payment-return` hiện "Payment pending" sau ~30 giây là hành vi đúng như mong đợi (không phải lỗi) khi IPN của VNPay chưa tới được backend — xem `CLAUDE.md` gốc.
- **Trạng thái thanh toán chưa hoàn tất**: khi redirect mang theo `vnp_ResponseCode` khác `00` (khách bấm hủy ở VNPay, thẻ bị từ chối), `payment-return` hiện "Payment not completed" ngay lập tức thay vì poll. Mã này chỉ để hiển thị: không có gì bị đánh dấu Paid hay hủy, và hóa đơn Pending vẫn giữ ghế và điểm đã dùng cho đến khi được thanh toán hoặc reaper làm nó hết hạn (15 phút, hoặc 30 phút khi đã bắt đầu thanh toán).
