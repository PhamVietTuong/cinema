# CinemaStaff coverage (owner: staff- specs)

Status: `Covered`, `Partial (why)` or `Gap (why)`. Kept by hand, one row changed in the same change as its spec.
Sources: `docs/en/02-product/features.md` (CinemaStaff), `docs/en/01-business/business-rules.md` section 8, `roles-permissions.md`, `user-stories.md` (US-14..19, 26, 27), staff `app.routes.ts`.

## Features (features.md, CinemaStaff table)

| Item | Source | Spec | Status |
|---|---|---|---|
| Login | features.md | staff-login-home-profile | Covered |
| Home | features.md | staff-login-home-profile | Covered |
| Gate: ticket scan | features.md, US-16 | staff-gate-scan | Covered |
| Gate: lookup | features.md, US-17 | staff-gate-lookup | Covered |
| Counter sale (POS) | features.md, US-14 | staff-counter-sale | Covered |
| Schedule board | features.md, US-18 | staff-schedule-board | Covered |
| Incidents (report/list/detail, seat/room block) | features.md, US-19 | staff-incidents | Covered |
| Sales reports | features.md, US-26 | staff-sales-reports | Covered |
| Audit log (staff-facing) | features.md, US-27 | staff-audit-log | Covered |
| Responsive CinemaStaff | features.md | staff-responsive | Covered |
| Profile | app.routes | staff-login-home-profile | Covered |
| Real-time StaffHub notifications | roles-permissions section 4 | staff-realtime | Covered (IncidentRaised proven on the wire, and the open incident list updates without a reload: fixed, verified) |

## Routes (CinemaStaff app.routes.ts)

| Item | Source | Spec | Status |
|---|---|---|---|
| /auth/login, /login alias | routes | staff-login-home-profile, staff-auth-screens | Covered |
| /forbidden | routes | staff-roles-and-theater-scoping | Covered |
| /home | routes | staff-login-home-profile | Covered |
| /profile | routes | staff-login-home-profile | Covered |
| /gate | routes | staff-gate-scan, staff-gate-lookup | Covered |
| /pos | routes | staff-counter-sale | Covered |
| /schedule | routes | staff-schedule-board | Covered |
| /incidents, /incidents/:id | routes | staff-incidents | Covered |
| /reports | routes | staff-sales-reports | Covered |
| /audit-log | routes | staff-audit-log | Covered |
| ** fallback to login | routes | staff-login-home-profile | Covered |

## Business rules (business-rules.md section 8 / roles-permissions.md)

| Item | Source | Spec | Status |
|---|---|---|---|
| BR-STAFF-01 Block seat/room = Approvers (Admin) only, 403 for theater staff | BR s8 | staff-incidents | Covered |
| BR-STAFF-02 Resolve-with-unblock Approvers only | BR s8, AC-19.3 | staff-incidents | Covered |
| BR-STAFF-03 Reports capped at 92 days; end before start rejected | BR s8, AC-26.2 | staff-sales-reports | Covered |
| BR-STAFF-04 Reports/audit log Admin only (Reporting composite) | roles-permissions | staff-roles-and-theater-scoping, staff-sales-reports | Covered |
| BR-STAFF-05 Theater staff pinned to own theater (403 cross-theater) | roles-permissions | staff-roles-and-theater-scoping | Covered |
| BR-STAFF-06 Customer refused in staff app (UI + API 403) | roles-permissions | staff-roles-and-theater-scoping | Covered |
| BR-STAFF-07 Price override Approvers only | AC-14.7 | staff-counter-sale | Covered (UI control hidden for staff, API 403, Admin lowers price, raising is 400) |
| BR-GATE-01 Admit once, atomic; second scan AlreadyUsed with who/when | AC-16.1, 16.5, 16.8 | staff-gate-scan, staff-gate-lookup, staff-counter-sale | Covered. The three admit assertions skip, with the reason, when the seeded schedule leaves no room free within the gate's 30-minute admit window, so they prove admission on a day the theater can host the fixture and never pass silently on a day it cannot |
| BR-GATE-02 Unknown/invoice code is NotFound | AC-16.2 | staff-gate-scan | Covered |
| BR-GATE-03 Wrong theater refused, reveals nothing | AC-16.4 | staff-gate-scan | Covered |
| BR-GATE-04 Admit window 30 min before start to end (TooEarly/Expired) | AC-16.6 | staff-gate-scan | Partial (TooEarly proven; Expired needs a past showtime, which CreateShowTime refuses) |
| BR-GATE-05 Age prompt from MinAge 13, ticket not used until confirmed | AC-16.7 | staff-gate-scan | Covered |
| BR-GATE-06 K-rated guardian banner; ID-check patron banner | AC-16.7 | staff-gate-scan | Partial (K-rated guardian banner covered; ID-check patron banner not: buyTicketsViaApi picks no-ID-check categories) |
| BR-GATE-07 Showtime filter mismatch = WrongShowTime | AC-16.5 | staff-gate-scan | Covered (the gate screen asks for today's board in wall-clock time: fixed) |
| BR-GATE-08 Every scan outcome audited | AC-16.8, AC-27.3 | staff-audit-log | Partial (gate scan of an unknown code audited; every outcome not asserted per outcome) |
| BR-GATE-09 Lookup groups per invoice, masks phone; needs code or phone | AC-17.1, 17.2 | staff-gate-lookup | Covered |
| BR-POS-01 Counter sale creates Paid invoice with tenders | AC-14.1 | staff-counter-sale | Covered |
| BR-POS-02 Cash shortfall rejected, overpay gives change | AC-14.3 | staff-counter-sale | Covered |
| BR-POS-03 Sold/blocked seat rejected | AC-14.5 | staff-counter-sale, staff-incidents | Covered (sold and blocked seat refused; seat gone from GetSeats and the POS map; CinemaUser seat-map UI not driven) |
| BR-POS-04 Member lookup by phone, unknown phone error | AC-15.1, 15.2 | staff-counter-sale | Covered |
| BR-POS-05 Food stock decrement | features.md | staff-counter-sale | Gap (this build tracks no stock: TrackInventory=false everywhere and no inventory endpoint, nothing to decrement) |
| BR-SCHED-01 Board lists rooms/showtimes with sold/capacity | AC-18.1 | staff-schedule-board | Covered |
| BR-INC-01 Reporting creates Open incident, blocks nothing | AC-19.1 | staff-incidents | Covered |
| BR-INC-02 Seat must belong to room | AC-19.2 | staff-incidents | Covered |
| BR-INC-03 Resolving twice rejected (400) | AC-19.4 | staff-incidents | Covered |
| BR-AUD-01 Audit log newest first, filterable by action/date | AC-27.1 | staff-audit-log | Covered |

## User stories

| Item | Source | Spec | Status |
|---|---|---|---|
| US-14 Counter sale | user-stories | staff-counter-sale | Covered |
| US-15 Customer lookup by phone | user-stories | staff-counter-sale | Covered |
| US-16 Gate scan | user-stories | staff-gate-scan | Covered |
| US-17 Manual ticket lookup | user-stories | staff-gate-lookup | Covered |
| US-18 Schedule board | user-stories | staff-schedule-board | Covered |
| US-19 Report an incident | user-stories | staff-incidents | Covered |
| US-26 Reports (staff app, Admin) | user-stories | staff-sales-reports | Covered |
| US-27 Audit log | user-stories | staff-audit-log | Covered |
