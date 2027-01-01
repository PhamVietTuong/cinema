# CinemaAdmin coverage (owner: admin- specs)

Status: `Covered`, `Partial (why)` or `Gap (why)`. Sources: `docs/en/02-product/features.md` (CinemaAdmin), `business-rules.md` (BR),
`user-stories.md` (US/AC), `roles-permissions.md`, the route table in `cinemafe/projects/CinemaAdmin/src/app`.

## Features (features.md, CinemaAdmin section)

| Item | Source | Spec | Status |
|---|---|---|---|
| Search box in long dropdowns (`cl-select-search`, all apps) | features.md | admin-select-search | Covered |
| Dashboard | features.md | admin-dashboard | Covered |
| Movies management (CRUD, rich-text synopsis, image upload) | features.md | admin-movies-crud | Covered (a deactivated movie answers 404 on its public slug: fixed, verified) |
| Movie cast and crew page | features.md | admin-movies-crud | Covered |
| Theaters management list + create/edit/delete | features.md | admin-theater-info | Covered |
| Theater tab: info | features.md | admin-theater-info | Covered (detail form save gives no success toast: UX gap) |
| Theater tab: rooms + seat map editor | features.md | admin-theater-rooms-seatmap | Covered |
| Theater tab: room types | features.md | admin-theater-room-types | Partial (create/validation/delete and price-override dialog opening covered; saving an override through the UI dialog is a Gap - the dialog stayed open in the dev run, override stored via API instead) |
| Theater tab: seat types | features.md | admin-theater-seat-types | Covered |
| Theater tab: food and drink | features.md | admin-theater-food | Covered |
| Theater tab: merchandise (souvenirs; ProductKind.Merchandise, kind select, Combo refused) | features.md, business-rules.md (Concession catalog) | admin-theater-merchandise | Covered |
| Theater tab: combos | features.md | admin-theater-combos | Covered |
| Food and drink stock count (track stock + quantity on hand, ledger `Adjust`, admin-only exact quantity) | features.md, BR-FOOD-01 (food ordering and stock) | admin-food-stock | Covered |
| Theater tab: time slots | features.md | admin-theater-time-slots | Covered |
| Theater tab: ticket prices | features.md | admin-theater-ticket-prices | Covered |
| Theater tab: loyalty | features.md | admin-theater-loyalty | Covered |
| Theater tab: patron categories | features.md | admin-theater-patron-categories | Covered |
| Theater tab: staff | features.md | admin-theater-staff | Covered |
| Theater tab: holidays (holiday slot pricing) | features.md | admin-theater-holidays | Covered |
| Showtimes management (week board, create/edit/delete) | features.md | admin-showtimes | Covered |
| Users management (list, search, role, lock) | features.md | admin-users | Partial (create/edit/lock covered, including the admin-created account signing in at once; last-admin rule and role change to staff are Gaps) |
| Reports (sales/occupancy/KPI) + client-side CSV | features.md | admin-reports-csv | Covered (CSV, ranges and the exact 31-day row count: fixed, verified) |
| Ref data: age restrictions | features.md | admin-ref-age-restrictions | Covered |
| Ref data: holidays | features.md | admin-ref-holidays | Covered |
| Ref data: memberships | features.md | admin-ref-memberships | Covered |
| Ref data: movie types | features.md | admin-ref-movie-types | Covered |
| Ref data: news | features.md | admin-ref-news | Covered |
| Ref data: user types | features.md | admin-ref-user-types | Covered |
| Ref data: promotion campaigns | features.md | admin-ref-promotion-campaigns | Covered (the name filter works: fixed, verified) |
| Notification templates (+ live preview) | features.md | admin-notification-templates | Covered |
| Comment moderation | features.md | admin-comment-moderation | Partial (no comment can be created: needs a watched past showtime; only empty state, API false-on-unknown and 403 are tested) |
| Invoices (list, status, void) | features.md | admin-invoices | Covered |
| Invoices: theater column + theater filter | features.md | admin-invoice-theater-filter | Covered (legacy null-theater rows are not tested: a row cannot be created without a theater through the API) |
| Promotion programs (+ banner upload, scope) | features.md | admin-promotion-programs | Covered (a percent above 100 shows an error on its step: fixed, verified) |
| Splash banners | features.md | admin-splash-banners | Covered |
| Audit log viewer | features.md | admin-audit-log | Covered |
| Responsive admin (<=768 card list, no h-scroll, touch >= 44px) | features.md | admin-dark-mode-and-responsive + per-list responsive blocks | Covered |
| Dark mode toggle | features.md | admin-dark-mode-and-responsive | Covered |

## Routes (app.routes.ts + module route lists)

| Item | Source | Spec | Status |
|---|---|---|---|
| /auth/login, /login alias, /forbidden, /** fallback | app.routes.ts | admin-auth-and-permissions (+ existing admin-auth-guards) | Covered |
| / (homeRedirectGuard), /profile | app.routes.ts | admin-auth-and-permissions | Partial (/profile only renders; no profile-edit flow) |
| /dashboard /reports /movies /movies/:id/cast /users | overview.module | admin-auth-and-permissions (reachable) + feature specs | Covered |
| /theaters /theaters/:id | theaters.module | admin-auth-and-permissions (reachable) + admin-theater-* specs | Covered |
| /showtimes | show-times.module | admin-auth-and-permissions (reachable) + admin-showtimes | Covered |
| /age-restrictions /movie-types /memberships /user-types /holidays /news /templates /promotion-campaigns | catalog-admin.module | admin-auth-and-permissions + admin-ref-* | Covered |
| /invoices /comments /audit-log /promotion-programs /splash-banners | operations.module | admin-auth-and-permissions + feature specs | Covered |
| Non-admin (Customer) refused on every admin route | roles-permissions.md | admin-auth-and-permissions | Covered |

## User stories / acceptance criteria enforced on an admin screen

| Item | Source | Spec | Status |
|---|---|---|---|
| AC-20.1 movie gets unique slug (numeric suffix when taken) | user-stories | admin-movies-crud | Covered |
| AC-20.2 deleting a movie deactivates it | user-stories | admin-movies-crud | Covered (soft delete; the public slug of a deactivated movie answers 404) |
| AC-20.3 showtime shorter than runtime / room under maintenance rejected | user-stories | admin-showtimes | Covered |
| AC-20.5 overlap and turnover buffer rejected | user-stories | admin-showtimes | Covered |
| AC-20.6 patron category duplicate name+seat type rejected | user-stories | admin-theater-patron-categories | Covered |
| AC-20.7 holiday multiplier replaces weekday matrix (pricing config) | user-stories | admin-theater-holidays, admin-theater-ticket-prices | Covered |
| AC-20.8 category without price row for a room class | user-stories | admin-theater-room-types | Partial (price override dialog covered in admin-theater-room-types; the customer-side refusal is a user/api spec) |
| AC-20.9 non-admin gets 403 on catalog writes | user-stories | admin-auth-and-permissions | Covered |
| AC-21.2/21.3 promotion validation (auto+code, percent range, dates, duplicate code) | user-stories | admin-promotion-programs | Covered |
| AC-22.1..22.3 loyalty rates default/override/reset/invalid | user-stories | admin-theater-loyalty | Covered |
| AC-23.1..23.3 comment approve/reject/delete (+replies) | user-stories | admin-comment-moderation | Gap (a comment cannot be created without a past paid showtime) |
| AC-25.1..25.6 invoice status override and delete rules | user-stories | admin-invoices | Covered |
| AC-26.1..26.5 reports, client-side CSV (92-day cap proved at API level: it belongs to the Staff report endpoints, the admin screen has no cap) | user-stories | admin-reports-csv | Partial (cap not enforced by the admin screen) |
| AC-27.1 audit log newest first, filterable | user-stories | admin-audit-log | Covered |
| AC-28.1/28.2 splash banner trim, date/link/image validation | user-stories | admin-splash-banners | Covered |
| AC-28.4 notification template tokens | user-stories | admin-notification-templates | Covered |
| AC-29.1..29.4 user theater scoping, duplicate email, last admin protected | user-stories | admin-users, admin-theater-staff | Partial (theater pin, duplicate e-mail, lock covered; last-active-admin protection not exercised so the only admin is never locked) |
| BR 92-day report range message | business-rules | admin-reports-csv | Covered |
| BR append-only enums / holiday pricing | business-rules | admin-theater-holidays | Covered |
