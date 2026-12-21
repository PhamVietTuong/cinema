# Coverage: CinemaUser (customer app, :4202)

Hand-kept table (see `AUTHORING.md` section 7). Status: `Covered`, `Partial (why)`, `Gap (why)`.
Sources: `docs/en/02-product/features.md` (F), `docs/en/01-business/business-rules.md` (BR), `docs/en/01-business/user-stories.md` (US), the app route table (R).

## Features (features.md, CinemaUser)

| Item | Source | Spec | Status |
|---|---|---|---|
| Home / discover (hero, now-showing, recommended, theaters grid, stats, quick-booking) | F | user-home-discover | Partial (quick-booking end-to-end skips without an upcoming showtime; theaters grid and stats strip not asserted) |
| Home hero carousel (dots, arrows, 7 s auto-advance, hover pause, reduced motion), no hard-coded IMAX badge, cinema formats showcase | F | user-home-hero-formats | Covered (swipe on touch not asserted) |
| Splash banner popup (once per session) | F | user-splash-banner | Covered (the close button is a 44px target up to 768px: fixed, verified) |
| Movie browse and filters (genre, language, theater, date, status, tabs, search, paging) | F | user-movie-browse-filter | Covered |
| Movie detail + ratings and reviews | F | user-movie-detail-reviews | Covered |
| Theaters listing | F | user-theaters, user-membership-theaters-polish | Covered (map toggle, directions, empty state) |
| Promotions | F | user-promotions | Partial (copy-code test skips: no customer code program in dev DB) |
| Site footer + static pages (terms, privacy, FAQ, contact, social links, payments strip) | F | user-footer-static-pages | Covered (not run yet at authoring) |
| Membership / tiers (partial in docs) | F | user-membership, user-membership-theaters-polish | Covered (comparison table, progress bar, empty state) |
| Showtime selection | F | user-showtime-seat-selection | Covered |
| Seat selection (live seat map) | F | user-showtime-seat-selection | Covered |
| Checkout (discounts, points, combos) | F | user-booking-checkout, user-checkout-discount-points | Partial (points path skipped without theater loyalty setting) |
| Payment (VNPay sandbox) + payment-return | F | user-booking-checkout | Covered |
| Booking history / my tickets | F | user-booking-history-tickets | Covered (the e-ticket names theater and room: fixed, verified) |
| E-tickets + QR codes | F | user-booking-history-tickets, user-booking-checkout | Covered |
| Notification preferences | F | user-notification-preferences | Covered |
| Auth (login, register, forgot, reset, verify, Google, Facebook) | F | user-auth-register-verify-reset | Covered |
| Support chatbot | F | user-chatbot | Covered |
| Responsive CinemaUser | F | user-responsive-and-motion, user-booking-checkout | Covered (home "view all" links are 44px up to 768px: fixed, verified; rating stars stay on screen at 360; seat-map swipe hint and 44px seat touch area) |
| Motion polish / reduced motion | F | user-responsive-and-motion | Covered |
| Movie detail / showtime / card polish (share, calendar, inline trailer, date chips, seat tiers, sticky book bar, card ribbons + countdown) | F | user-movie-showtime-polish | Partial (not yet run against the live stack; .ics download and native share sheet not asserted; ribbon NEW/HOT depends on seed data) |
| Showtime button press, `?showTimeId=` deep link from Movies > Showtimes, empty/failed seat-map notice with retry | F | user-showtime-click-deeplink | Covered (a showtime beyond the 4-day detail window is ignored; the failed/empty seat request is stubbed because the real API cannot be made to fail on demand) |
| Route transitions (view transition, poster morph, parallax) | F | user-route-transitions | Covered (booking-step slide direction is a unit test in app.spec.ts, not e2e) |
| UX polish (search box, back-to-top, watchlist, similar movies) | F | user-home-discover, user-movie-detail-reviews | Covered |

## Routes (R)

| Item | Source | Spec | Status |
|---|---|---|---|
| `/` | R | user-home-discover | Covered |
| `/movies` | R | user-movie-browse-filter | Covered |
| `/movies/:slug` (+ legacy `:id/:slug` redirect) | R | user-movie-detail-reviews | Covered |
| `/theaters` | R | user-theaters | Covered |
| `/promotions` | R | user-promotions | Covered |
| `/membership` | R | user-membership | Covered |
| `/faq`, `/contact`, `/privacy`, `/terms` (footer static pages) | R | user-footer-static-pages | Covered |
| `/auth/login`, `/login` alias | R | user-auth-register-verify-reset | Covered |
| `/auth/register` | R | user-auth-register-verify-reset | Covered |
| `/auth/forgot-password` | R | user-auth-register-verify-reset | Covered |
| `/auth/reset-password` | R | user-auth-register-verify-reset | Covered |
| `/auth/verify-email` | R | user-auth-register-verify-reset | Covered |
| `/booking/seats` | R | user-showtime-seat-selection | Covered |
| `/booking/checkout` | R | user-booking-checkout | Covered |
| `/booking/payment-return` | R | user-booking-checkout | Covered |
| `/profile` | R | user-booking-history-tickets, user-notification-preferences | Covered |
| `**` falls back to home | R | user-discover (thin) | Covered |

## Business rules (BR)

| Item | Source | Spec | Status |
|---|---|---|---|
| Seat lock 5 min advisory, shown locked to other viewers (SignalR) | BR booking | user-showtime-seat-selection | Covered |
| Aisle cells are not bookable | BR booking | user-showtime-seat-selection | Partial (test skips: no dev room with aisles and doubles)|
| Double seats booked together | BR booking | user-showtime-seat-selection | Partial (test skips: no dev room with aisles and doubles) |
| Seat-kind gating by patron category | BR pricing | user-showtime-seat-selection | Covered |
| Max seats per booking | BR (theater setting) | user-showtime-seat-selection | Covered |
| Online booking starts Pending; only Pending can be paid | BR booking | user-booking-checkout | Covered |
| Pending hold 15 min / hold timer; Pay disabled on expiry | BR booking | user-booking-checkout | Covered |
| Callback-authoritative payment (redirect never marks Paid) | BR payment | user-booking-checkout | Covered |
| VNPay amount x100, IPN contract | BR payment | user-booking-checkout (+ api-payment-callback) | Covered |
| Age attestation (MinAge >= 13) required at checkout | BR consent | user-booking-checkout | Covered |
| Out-of-stock item or combo is hidden from the booking page | BR booking (food ordering and stock) | user-booking-checkout | Partial (hiding covered with a stubbed list; the server stock-error banner is a coverage gap: no theater tracks inventory on this database, so the case cannot be produced) |
| One promotion per invoice, no tier percentage | BR promotions | user-checkout-discount-points, user-membership | Covered |
| Loyalty points redeem limits (min of request, balance, amount) | BR promotions | user-checkout-discount-points | Partial (loyalty-point stepper skipped: needs a theater with a loyalty setting; code validity stubbed, no customer code in dev DB) |
| Zero-amount checkout skips gateway | BR payment | none | Gap (needs a 100% code or full points) |
| Account lockout 5 failures / 15 min | BR auth | user-auth-register-verify-reset | Covered |
| Same error for unknown account and wrong password | BR auth | user-auth-register-verify-reset | Covered |
| Social login present | BR auth | user-auth-register-verify-reset | Partial (button presence only; no real Google/Facebook round trip) |
| Promotional-email consent default off | BR consent | user-notification-preferences | Covered |
| Splash banner active rule | BR | user-splash-banner | Covered |
| Reviews watch-gated (403 read-only UI) | BR reviews | user-movie-detail-reviews | Covered |
| Score 1-10, comment 1-2000, replies one level, own edit/delete | BR reviews | user-movie-detail-reviews | Covered |
| Customers cannot cancel a Pending booking | US-09 AC-09.4 | user-booking-history-tickets | Covered |

## User stories (US)

| Item | Source | Spec | Status |
|---|---|---|---|
| US-01 Register or sign in | US | user-auth-register-verify-reset | Covered |
| US-02 Two-factor | US | none: needs a mailbox for the code | Gap (out of reach for UI e2e) |
| US-03 Browse movies | US | user-movie-browse-filter, user-movie-detail-reviews | Covered |
| US-04 Find theaters and showtimes | US | user-theaters, user-showtime-seat-selection | Covered |
| US-05 Live seat map | US | user-showtime-seat-selection | Covered |
| US-05 Guest sees live holds, signs in to hold a seat (BR-SEAT-10) | US | user-guest-seat-hold | Covered |
| US-06 Discounts and loyalty points | US | user-checkout-discount-points | Partial (loyalty-point stepper skipped: needs a theater with a loyalty setting; code validity stubbed, no customer code in dev DB) |
| US-07 Pay through the gateway | US | user-booking-checkout | Covered |
| US-08 Honest pending state after redirect | US | user-booking-checkout | Covered |
| US-09 Seat hold expiry | US | user-booking-checkout | Covered |
| US-10 Rate and review | US | user-movie-detail-reviews | Covered |
| US-11 Splash banner | US | user-splash-banner | Covered |
| US-12 Booking history and e-tickets | US | user-booking-history-tickets | Covered |
| US-13 Notification preferences | US | user-notification-preferences | Covered |
