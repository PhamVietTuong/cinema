# UI / UX Notes

> 🌐 Language: English | [Tiếng Việt](../../vi/02-product/ui-ux-notes.md)

> Purpose: Screen inventory, routing structure, key user flows, and shared CinemaLib components across the three Angular apps.
> Sources: cinemafe/projects/{CinemaUser,CinemaAdmin,CinemaStaff,CinemaLib}, E:\cinema\CLAUDE.md
> Last reviewed: 2026-12-21

## Apps & routing structure

| App | Prefix | Port | Root routing file | Top-level guard |
|---|---|---|---|---|
| CinemaUser | `app` | 4202 | `app.routes.ts` | `authGuard` on `booking`, `profile` |
| CinemaAdmin | `app` | 4201 | `app.routes.ts` | `authGuard` + `adminGuard` on everything except `/auth/login`, `/forbidden` |
| CinemaStaff | `staff` | 4203 | `app.routes.ts` | `authGuard` + `roleGuard(STAFF_APP_ROLES)`; per-section `roleGuard` (gate/reports/POS) |
| CinemaLib | `cl` | — | shared library, no routes | — |

### CinemaUser route tree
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
Movie detail uses a friendly slug (`shared/movie-route.ts`); a legacy `:legacyId/:legacySlug` route redirects to `:slug`.

### CinemaAdmin route tree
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
Each of these is one lazy `NgModule` with its own internal route list, mounted via a `path: ''` pass-through entry — not one `.module.ts` per page. The entry's `canMatch` guards only match the first URL segments the module owns (`features/modules/admin-areas.ts`; a new route must be listed there) and repeat the auth/Admin check (`admin-access.guard.ts`), so a browser downloads a feature chunk only for a page it is about to show.

### CinemaStaff route tree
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
Current roles are exactly `Admin`, `Customer`, `TheaterStaff` (see business doc); the staff-facing `*_ROLES` constants `STAFF_APP_ROLES`, `SELLER_ROLES` and `GATE_KEEPER_ROLES` resolve to `Admin,TheaterStaff` (so there is no role-level split between a gate keeper and a seller), while `REPORTING_ROLES`, `APPROVER_ROLES` and `STOCK_APPROVER_ROLES` are `Admin` only.

## Key user flows

### CinemaUser — browse → book → pay
1. **Home** (`discover/home`) — now-showing/coming-soon, promotions banner, theaters; first non-`/booking`/`/auth` navigation shows a splash-banner popup (once per browser session, via `sessionStorage`).
2. **Movie detail** (`discover/movies/movie-detail`) — friendly slug URL; star rating + threaded comments (pending admin moderation before public visibility).
3. **Showtime selection** (`booking/booking-page`).
4. **Seat selection** (`booking/booking-selection`) — shared `seat-map` component + `seat-lock-session.service.ts`, live via SignalR (`/hubs/booking`). A guest sees other customers' holds live; clicking a seat shows a sign-in / register invitation (`data-testid="guest-login-prompt"`, responsive, 44px touch targets) that returns to the same showtime.
5. **Checkout** (`booking/booking-checkout`) — discounts, loyalty points, food/drink combos; surfaces out-of-stock errors for food/combo items.
6. **Payment** — redirect to VNPay sandbox; **payment-return** page polls `GetInvoice` for ~30s (IPN-authoritative, not redirect-authoritative — see root `CLAUDE.md`).
7. **Profile** — booking history, ticket view (QR via the shared `cl-qr-code`), notification preferences.

### CinemaAdmin — catalog & operations management
- **Catalog**: Movies / Theaters (with nested tabs: rooms, room types, seat types, food, combos, time slots, ticket prices, loyalty, patron categories, holidays) / Showtimes / Users — standard list + dialog CRUD pattern, each with its own list component + `*.dialog.ts`.
- **Operations**: comment moderation, invoices, promotion programs (with banner upload), splash banners, audit log — all admin-only.
- **Reports**: sales/occupancy/KPI charts; CSV export is generated client-side from the JSON response (no backend file endpoint).

### CinemaStaff — box office / gate flows
- **Counter sale (POS)**: `pos.component.ts` — quote then sell a ticket (always resolves to a Paid invoice directly, never leaves a Pending one), reuses the shared seat map (`room-seat-picker`) and `counter-cart`/`counter-summary`/`counter-tender-panel` core services.
- **Gate**: `gate-scan` (QR scan; a refused scan is still HTTP 200 with an `Outcome` reason) and `gate-lookup` (find today's paid tickets by invoice code or phone).
- **Incidents / blocking**: report/list/detail an incident; `BlockSeat`/`BlockRoom`, and resolve-with-unblock, require the `Approvers` role (Admin only); non-approvers have no PIN-based alternate path.
- **Schedule board**: today's rooms/showtimes + status, loaded when the page opens and reloaded when an Admin switches the topbar theater; there is no live push (`StaffHub` only sends `IncidentRaised`).

## Shared components (CinemaLib) — used by 2+ apps

Per root `CLAUDE.md`'s rule ("menus/shell/topbar/pills/dialogs/tables/seat map used by 2+ apps = ONE configurable CinemaLib component, never copy-paste per app"), the following live in `projects/CinemaLib/src/lib/components/`:

| Component | Path | Used by |
|---|---|---|
| Seat map | `seat-map/` (`seat-map.component.ts`, `seat-selection.ts`) | CinemaUser (customer booking) and CinemaStaff (`room-seat-picker` wraps it for counter sales) |
| App shell | `shell/app-shell.component.ts` | Admin + Staff root shells (CinemaUser has its own topbar) |
| Login form / snackbar | `components/auth` (`login-form`), `snackbar` | Shared across apps |
| Dialogs | `dialogs/` — `confirm.dialog`, `reason.dialog`, `trailer.dialog`, `dialog.service.ts` | Shared across apps |
| Table base | `table/base-table.component.ts`, `base-reactive.component.ts` | CinemaAdmin + CinemaStaff list pages |
| Filter bar | `filter-bar/filter-bar.component.ts` (+ `audit-log-filter-fields.ts`) | Admin audit-log; Staff audit-log, incident list and sales reports |
| Select search | `select-search/select-search.component.ts` (`<cl-select-search />` as the first child of a `mat-select`; the search box appears from 8 options (`SEARCHABLE_FROM`, shared with the filter pills), matches the visible text ignoring case and accents, and only hides options, so the value, validation and `multiple` keep working). Put it in every `mat-select` that lists data; short fixed lists (status, severity) do not need it | Admin, Staff and User: every filter, dialog and picker that lists theaters, movies, rooms, seats, show times, genres, ...; also inside the filter bar |
| Filter pills | `filter-pills/filter-pills.component.ts` (same `FilterBarField[]` + FormGroup as the filter bar; popover on desktop, bottom sheet <=768px; adds `html.cfp-sheet-open`) | CinemaUser movie list |
| Status pill | `status-pill/status-pill.component.ts` | Admin + Staff status badges (invoice/incident states) |
| Ticket card | `ticket/ticket-card.component.ts` | CinemaStaff POS receipt (`core/pos-receipt.component`) only |
| QR code | `qr/qr-code.component.ts` | CinemaUser `booking-checkout`, `payment-return` and `profile` (the gate pages use neither) |
| KPI card | `kpi-card/` (default, stub and compact variants; optional `delta` % + `deltaLabel` for a ▲▼ change line) | Admin dashboard + reports, Staff sales-reports |
| Directives | `directives/drag-scroll.directive.ts` (`cinemaDragScroll`), `directives/thousands-input.directive.ts` | Shared input/scroll helpers |
| Pipes | `pipes/vnd.pipe.ts` (VND formatting), `pipes/server-utc.pipe.ts` | All apps |
| Price formatting | `price/` | Admin + User currency display |
| Empty state | `empty-state/` | Admin + Staff + User list/empty views |
| Forbidden page | `forbidden/` | Admin + Staff `/forbidden` routes |
| Profile shared bits | `profile/` | User + Staff profile pages |
| Bar chart | `bar-chart/` | Admin reports + Staff sales-reports |

## Shared services & state (CinemaLib)

- **Seat lock**: `services/seat-lock-session.service.ts` — sole client of the backend's SignalR seat-hold broadcasts (`booking-hub.service.ts`); shared between CinemaUser and CinemaStaff.
- **Staff live updates**: `services/staff-hub.service.ts` — SignalR for staff-side live state (schedule board, incidents).
- **Theming**: `theme/theme.service.ts` — single shared theme service; dark/light toggle is wired in all three apps: `AppShellComponent.toggleTheme()` (CinemaAdmin, CinemaStaff) and `CinemaUser`'s `app.ts` `toggleTheme()`; each app calls `ThemeService.init()` at startup (`app.module.ts` / `app.ts`).
- **NgRx stores actually mounted**: per `app.module.ts` in each app —
  - CinemaUser: `StoreModule.forRoot({ auth: authReducer, movies: moviesReducer })`
  - CinemaAdmin: `StoreModule.forRoot({ auth, movies, searchState: searchReducer, loading: loadingReducer })`
  - CinemaStaff: `StoreModule.forRoot({ auth, movies, searchState: searchReducer, loading: loadingReducer })`
  - `store/index.ts` re-exports `auth`, `movies` (per-feature folders) plus the legacy `reducers/`/`actions/`/`selectors/` folder's `searchReducer`, notification actions/effects, and `loadingReducer`.
- **Enum label lookups**: centralized in `cinema.model.ts` (per the project's "centralize enum label lookups" convention) — new admin dropdowns should look there before inlining a label map.

## Notable UX details

- **Legacy URL compatibility**: CinemaUser's `:legacyId/:legacySlug` movie route exists purely to redirect old links to the new `:slug` route.
- **Splash banner**: dismissed state tracked per banner `Id` in `sessionStorage`, so it reappears once per browser session or when a new banner is activated.
- **Payment pending state**: `payment-return` showing "Payment pending" after ~30s is expected behavior (not a bug) when VNPay's IPN hasn't reached the backend yet — see root `CLAUDE.md`.
- **Payment not completed state**: when the redirect carries a `vnp_ResponseCode` other than `00` (the customer pressed cancel at VNPay, the card was declined), `payment-return` shows "Payment not completed" at once instead of polling. The code is display-only: nothing is marked Paid or cancelled, and the Pending invoice keeps its seats and redeemed points until it is paid or the reaper expires it (15 min, or 30 min once a payment was started).
