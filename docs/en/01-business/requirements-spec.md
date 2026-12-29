# Requirements specification (REQ, use cases, traceability)

> 🌐 Language: English | [Tiếng Việt](../../vi/01-business/requirements-spec.md)

> Purpose: Requirements specification following the Software Testing course report template: requirements with `REQ-nn` codes and priorities, textual use cases, and a REQ → US → AC → test traceability table.
> Sources: `docs/en/01-business/requirements.md`, `docs/en/01-business/user-stories.md`, `docs/en/01-business/business-rules.md`, `e2e/coverage/*.md`, `docs/en/03-technical/drawio/cinema.drawio` (page 1: use case diagram for the whole system, page 2 by role; UC-06 is page 10 and UC-08 page 11, and both also appear as frames F and G of the combined sequence sheet on page 4)
> Last reviewed: 2026-12-21

This document adds no new features: each `REQ` groups one or more existing `US-nn` from [user-stories.md](user-stories.md) (with their acceptance criteria `AC-nn.n`). The non-functional part reuses `NFR-01…20` from [requirements.md](requirements.md) section 5.

## 1. Priority scale

Uses MoSCoW, ranked by the risk if the system lacks that function:

| Level | Meaning | Examples |
|---|---|---|
| **Must** | Without it tickets cannot be sold, or money/data is lost | Seat booking, payment, ticket scanning |
| **Should** | Needed for real operations but a temporary workaround exists | Reports, audit log, 2FA |
| **Could** | Convenience, does not affect revenue | Splash banner, movie reviews |

Won't (not built, recorded in user-stories.md section "Explicitly out of scope"): refunds/cancellation of `Paid` tickets, customers cancelling their own `Pending` booking, cash drawer closing, timekeeping, inventory.

## 2. Functional requirements

The **Testing** column: *UT* = backend unit test (`Cinema.Business.Tests`), *E2E* = Playwright/API in `e2e/tests`. *Gap* = a criterion is not protected by any test (see the corresponding AC).

| Code | Requirement | Role | Priority | User story | Testing |
|---|---|---|---|---|---|
| REQ-01 | Register, log in with password/Google/Facebook, forgot and reset password, lock the account after 5 wrong attempts | Customer | Must | US-01 | UT + E2E (`api-auth`, `api-identity-auth`, `user-auth-register-verify-reset`) |
| REQ-02 | Two-factor authentication (6-digit code, valid for 5 minutes) | Customer | Should | US-02 | UT. AC-02.5: social login skips 2FA (acknowledged, not fixed). 2FA can only be turned on/off through the `SetTwoFactor` API, there is no screen for it yet |
| REQ-03 | Browse now-showing/upcoming movies, movie details, OMDb rating | Customer | Must | US-03 | UT + E2E (`api-public-catalog`) |
| REQ-04 | View theaters and showtimes per movie | Customer | Must | US-04 | UT + E2E |
| REQ-05 | Real-time seat map, lock/unlock seats (SignalR) | Customer | Must | US-05 | UT + E2E (`api-seat-hub`) |
| REQ-06 | Discount codes, loyalty points, read-only quote (writes no data) | Customer | Should | US-06 | UT + E2E (`api-booking-quote`, `api-loyalty-points`, `api-promotions`) |
| REQ-07 | Pay through a gateway (VNPay/Sandbox); only a signed IPN sets an invoice to `Paid` | Customer | Must | US-07 | UT + E2E (`api-payment-callback`, `api-payment-flow`) |
| REQ-08 | Return page after payment: shows "pending", never a fake confirmation | Customer | Must | US-08 | UT (backend) + E2E (`user-booking-checkout`); polling loop in `payment-return.component.ts` |
| REQ-09 | Automatic expiry of held seats (15 minutes, +15 if payment has started) | Customer / system | Must | US-09 | UT + E2E (`api-booking-lifecycle`) |
| REQ-10 | Rate and comment on a movie after watching it | Customer | Could | US-10 | UT + E2E (`api-reviews`) |
| REQ-11 | Splash banner shown once per session | Customer | Could | US-11 | UT. AC-11.4 has no test for two banners active at the same time |
| REQ-12 | Booking history, e-ticket, confirmation email/SMS | Customer | Must | US-12 | UT + E2E (`api-my-invoices`) |
| REQ-13 | Notification preferences (booking/promotion/reminder) | Customer | Could | US-13 | UT. **Gap**: AC-13.3, AC-13.4 (the flags are stored but no code reads them) |
| REQ-14 | Box-office sale: quote, cash/card split, discount by an Approver | Staff (Seller) | Must | US-14 | UT + E2E (`staff-counter-sale`) |
| REQ-15 | Look up a customer by phone number to attach loyalty points | Staff (Seller) | Should | US-15 | UT |
| REQ-16 | Gate QR scan: Admitted/NotFound/NotPaid/WrongTheater/WrongShowTime/AlreadyUsed/TooEarly/Expired/AgeCheckRequired | Staff (GateKeeper) | Must | US-16 | UT + E2E (`api-gate`, `staff-gate-scan`) |
| REQ-17 | Manual ticket lookup by invoice code/phone number | Staff (GateKeeper) | Should | US-17 | UT + E2E (`staff-gate-lookup`) |
| REQ-18 | The theater's daily schedule board | Staff | Could | US-18 | UT + E2E (`staff-schedule-board`) |
| REQ-19 | Report and handle incidents; lock/unlock seats and rooms (needs an Approver) | Staff | Should | US-19 | UT + E2E (`staff-incidents`) |
| REQ-20 | CRUD for catalogs: movies, theaters, rooms, seat types, price tables, showtimes | Admin | Must | US-20 | UT + E2E (`admin-*`) |
| REQ-21 | Promotion programs (fixed/percentage, auto-applied) | Admin | Should | US-21 | UT + E2E (`admin-promotion-programs`) |
| REQ-22 | Loyalty point rate per theater | Admin | Could | US-22 | UT + E2E (`admin-theater-loyalty`) |
| REQ-23 | Comment moderation (approve/reject/delete) | Admin | Should | US-23 | E2E (`admin-comment-moderation`). **Gap**: AC-23.5, no unit test yet |
| REQ-24 | View and override invoice status (constrained transitions) | Admin | Should | US-25 | UT + E2E (`admin-invoices`) |
| REQ-25 | Revenue, occupancy and KPI reports (up to 92 days) | Admin | Should | US-26 | UT + E2E (`staff-sales-reports`, `admin-reports-csv`) |
| REQ-26 | Audit log (filter by action, date, user, theater) | Admin | Should | US-27 | UT + E2E (`admin-audit-log`) |
| REQ-27 | Manage splash banners and notification templates | Admin | Could | US-28 | UT + E2E (`admin-splash-banners`, `admin-notification-templates`) |
| REQ-28 | Manage accounts and permissions; the last Admin cannot be deleted | Admin | Must | US-29 | UT + E2E (`admin-users`, `api-roles-matrix`) |

Total: **28 requirements** = 12 Must (REQ-01, 03, 04, 05, 07, 08, 09, 12, 14, 16, 20, 28), 10 Should (REQ-02, 06, 15, 17, 19, 21, 23, 24, 25, 26), 6 Could (REQ-10, 11, 13, 18, 22, 27).

**Untested or partially tested** areas: REQ-13 (two gap criteria), REQ-23 (no unit test), REQ-11 (one scenario missing), REQ-08 (no dedicated frontend unit test for the polling loop). These should go into the "out of test scope / risks" section of the test plan.

## 3. Non-functional requirements

The values and `file:line` sources of each `NFR-nn` are in [requirements.md](requirements.md) sections 5.1 and 5.2.

| Group | Code | Priority | Notes |
|---|---|---|---|
| Security (rate limit, account lockout, JWT, password hashing, password length) | NFR-01 to NFR-07 | Must | `api-security-fuzz`, UT `AuthServiceTests` |
| Data integrity (seat locking, holds, unique ticket index) | NFR-08 to NFR-11 | Must | Preventing double-booked seats is the biggest risk |
| Operations (gate window, report limit, reminders, time zone) | NFR-12, 13, 16, 17 | Should | Theater time zone `Asia/Ho_Chi_Minh` |
| Performance (OMDb 3-second timeout, pages of at most 100 rows) | NFR-14, 15 | Should | k6 scenarios in `performance/` |
| Build quality (coverage ≥ 73%, analyzer/lint warning ceilings) | NFR-18 to NFR-20 | Should | Checked in CI |

Metrics that have not been measured (see requirements.md section 5.3) are not estimated here.

## 4. Use cases

Use case diagram: `docs/en/03-technical/drawio/cinema.drawio`, page 1 (page 2 arranges the same use cases by role); UC-06 has its own sequence on page 10 and UC-08 on page 11, and both also appear as frames F and G of the combined sequence sheet on page 4. Below are the textual specifications for the 8 most important flows. The `AC-nn.n` criteria codes point back to [user-stories.md](user-stories.md).

Note on roles: the system has only 3 roles (`Admin`, `TheaterStaff`, `Customer`). "Seller", "GateKeeper" and "Approver" are permission groups in `RoleNames.cs`, not roles: `Sellers` and `GateKeepers` = `Admin,TheaterStaff`, `Approvers` = `Admin` only (see [roles-permissions.md](roles-permissions.md)).

### UC-01 Book and pay online (REQ-05, 06, 07, 08, 09, 12)

| Item | Content |
|---|---|
| Primary actor | Customer. Secondary actors: VNPay gateway, notification system (email/SMS) |
| Preconditions | Logged in; the showtime is still valid; seats are still available |
| Main flow | 1. Pick a showtime, view the seat map. 2. Lock seats (visible to everyone, held for 5 minutes; a guest sees the holds live but must sign in before a seat can be picked). 3. Choose food, enter a discount code or points; view the quote. 4. Create the booking; the invoice is in `Pending` status. 5. Start payment, get redirected to VNPay. 6. VNPay calls the signed IPN; the invoice becomes `Paid`, points are awarded. 7. The browser returns, the page checks the invoice and shows the ticket with its QR; the confirmation email/SMS is sent |
| Alternative flows | 2a. Seat is locked by someone else: refused (AC-05.2). 4a. Two people book the same seat: the loser gets "just booked by someone else" (AC-05.7). 4b. The points were already used by another booking: "Not enough loyalty points." (AC-06.5). 5a. Amount due is 0: the invoice is `Paid` immediately, no gateway call (AC-07.8). 6a. Wrong signature: IPN returns `RspCode` 97, nothing changes (AC-07.3). 6b. Wrong amount: `RspCode` 04 (AC-07.4). 6c. IPN sent twice: processed only once, `RspCode` 02 (AC-07.5). 7a. Customer cancels at VNPay: shows "Payment not completed", no polling (AC-08.0). 7b. IPN has not arrived: polling every 2 seconds × 15 times, then shows "pending" (AC-08.1) |
| Postconditions | Success: invoice `Paid`, ticket has a QR, points awarded exactly once. Failure or abandonment: after 15 minutes (30 if payment has started) the invoice is cancelled and the seats, points, food stock and promo-code usage are released (AC-09.1, AC-09.2) |
| Rules | Only the signed IPN sets `Paid`; the browser has no authority to confirm (AC-08.2). The IPN always returns HTTP 200 in the exact `{"RspCode","Message"}` shape (AC-07.6) |

### UC-02 Log in with two-factor authentication (REQ-01, 02)

| Item | Content |
|---|---|
| Primary actor | Customer |
| Preconditions | Email-confirmed account, 2FA enabled (via the `SetTwoFactor` API, no UI yet), not locked |
| Main flow | 1. Enter the correct email and password. 2. The system issues no token yet; it sends a 6-digit code (valid for 5 minutes) by email, and by SMS if there is a phone number (AC-02.1). 3. Enter the correct code. 4. Receive the token; the code is consumed (AC-02.2) |
| Alternative flows | 1a. Wrong password or account does not exist: the same 401 message "Invalid credentials." (AC-01.5). 1b. Account is locked: reports the lock even if the password is correct (AC-01.6). 3a. Code wrong, already used, or expired: 401 "Invalid or expired code." (AC-02.3). 3b. 5 wrong attempts in total (password and code share one counter): locked for 15 minutes, the current code is discarded (AC-02.4). 1c. Account `Inactive`/`Banned`: "This account is disabled." (AC-01.7) |
| Postconditions | Success: 24-hour token; the failure counter is reset. Failure: the counter increases, possibly locked for 15 minutes |
| Notes | Google/Facebook login does not ask for 2FA (AC-02.5, acknowledged) |

### UC-03 Box-office sale (REQ-14, 15)

| Item | Content |
|---|---|
| Primary actor | Staff with the Seller role (Approver when a discount is needed) |
| Preconditions | Logged in to the Staff app; the showtime belongs to the staff member's theater and has not ended |
| Main flow | 1. Pick the showtime and seats. 2. (Optional) enter a phone number to attach a member (AC-15.1). 3. Quote (writes no data, AC-14.2). 4. Enter cash/card covering the full amount. 5. Submit: creates a `Paid` invoice with its payments in one transaction (AC-14.1); returns change if overpaid (AC-14.3) |
| Alternative flows | 1a. Seat already sold, locked, or held by another counter: refused (AC-14.5). 1b. Showtime ended or belongs to another theater: 400 or 403 (AC-14.6). 3a. Empty cart, duplicate seats: refused (AC-14.4). 4a. Insufficient payment: refused, nothing saved (AC-14.3). 4b. Not an Approver but overrides the price: 403; an Approver can only lower, not raise, and this goes into the audit (AC-14.7). 2a. No customer account: phone number not found (AC-15.2); redeeming points without a member attached: refused (AC-15.3) |
| Postconditions | A box-office `Paid` invoice; a walk-in customer earns no points and receives no email (AC-14.8) |

### UC-04 Scan tickets at the gate (REQ-16, 17)

| Item | Content |
|---|---|
| Primary actor | Staff with the GateKeeper role |
| Preconditions | The customer has an e-ticket (QR) or an invoice code/phone number |
| Main flow | 1. Scan the QR. 2. The system checks the ticket is `Paid`, still valid, for the right theater, not yet used, and inside the admission window (default 30 minutes before showtime). 3. Result `Admitted` with movie, room, seat; the ticket is marked used by the scanner (AC-16.1). 4. Every scan is audited (AC-16.8) |
| Alternative flows | Unknown or empty code: NotFound (AC-16.2). Invoice unpaid, ticket voided: NotPaid (AC-16.3). Another theater: WrongTheater, no information leaked (AC-16.4). Already scanned: AlreadyUsed with time and scanner (AC-16.5). More than 30 minutes early: TooEarly; past the end time: Expired (AC-16.6). Age-restricted movie from 13: AgeCheckRequired until confirmed (AC-16.7). Two scanners at once: only one Admitted (AC-16.8). QR unreadable: manual lookup by code or phone number, the phone number is masked (AC-17.1) |
| Postconditions | A ticket is used exactly once; there is an audit row for every result |

### UC-05 Release seats when payment is abandoned (REQ-09)

| Item | Content |
|---|---|
| Primary actor | The system (`PendingBookingReaper`, runs every 1 minute) |
| Preconditions | There is an expired `Pending` invoice: 15 minutes, or 30 minutes if payment has started |
| Main flow | 1. Find expired invoices. 2. Cancel the invoice. 3. Release the seats, refund the points used, restore food stock, return the promotion-code usage (AC-09.1, AC-06.8) |
| Alternative flows | The invoice was just paid at the moment of the scan: skipped (AC-09.3). A late IPN within the grace period can still confirm (AC-09.2) |
| Postconditions | The seats can be sold again; the customer has no manual cancel button (AC-09.4) |

### UC-06 Admin overrides invoice status (REQ-24)

| Item | Content |
|---|---|
| Primary actor | Admin |
| Preconditions | The invoice exists; it needs handling outside the normal flow |
| Main flow | 1. Open the invoice. 2. Pick the new status. 3. `Pending → Cancelled`: releases seats, points, stock (AC-25.1). `Pending → Paid`: adds a payment row, awards points exactly once (AC-25.2) |
| Alternative flows | `Paid → Cancelled`: voids the tickets but refunds neither points nor gateway money (AC-25.3). Reopening a closed invoice: refused, nothing written (AC-25.4). Two simultaneous changes: the loser gets an error and a rollback (AC-25.5) |
| Postconditions | The status changes atomically; there is no refund mechanism |

### UC-07 Admin schedules a showtime (REQ-20)

| Item | Content |
|---|---|
| Primary actor | Admin |
| Preconditions | The movie is active; the room is not under maintenance |
| Main flow | 1. Pick the movie, room, start and end time. 2. The system checks the duration, that the date falls within the release period, no overlap with another showtime, enough cleaning gap between showtimes, and that the room supports 3D if it is a 3D showtime. 3. Save the showtime; the price comes from the price matrix, the holiday multiplier wins over the weekday multiplier, and the 3D surcharge is added afterwards (AC-20.7) |
| Alternative flows | Showtime shorter than the movie duration, movie discontinued, outside the release dates, room under maintenance: refused (AC-20.3). Overlapping showtime or insufficient gap: refused (AC-20.5). Exactly on the release date or end date: allowed (AC-20.4). Non-Admin user: 403 (AC-20.9) |
| Postconditions | The showtime appears for customers; a customer booking a ticket class that has no price in that room type is refused (AC-20.8) |

### UC-08 Report and handle an incident (REQ-19)

| Item | Content |
|---|---|
| Primary actor | Staff (any). Secondary actor: Approver |
| Preconditions | Logged in to the Staff app |
| Main flow | 1. Staff reports an incident (seat, room, projector, audio, safety…); the incident is `Open`, nothing is locked yet (AC-19.1). 2. An Approver locks the seat or room; a double seat locks both halves and returns the list of affected tickets, without cancelling any ticket automatically (AC-19.5). 3. The Approver resolves the incident and may unlock |
| Alternative flows | Seat does not belong to the room: refused (AC-19.2). Non-Approver locks/unlocks: 403; locking an aisle seat or an already-locked seat: 400; seat of another theater: 403 (AC-19.3). Resolving a second time: 400; incident of another theater: 403 (AC-19.4) |
| Postconditions | The incident is in the resolved state; lock actions are audited |

## 5. Traceability table

One REQ traces to its story, criteria, and tests. This table feeds the "Requirements" slide and the "Test results" section of the report.

| REQ | US | AC count | Use case | Main test (example) |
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

The remaining REQs (03, 04, 10 to 13, 18, 21 to 23, 25 to 28) are traced through the "User story" column in section 2: open `user-stories.md` at `US-nn` to see each `AC-nn.n` and its tests. The per-app e2e matrices are in `e2e/coverage/*.md`.

When adding or changing a requirement: edit `user-stories.md` first, then update the matching REQ row and (if it is a main flow) the use case here.
