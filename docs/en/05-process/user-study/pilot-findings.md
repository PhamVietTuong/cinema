# Pilot findings (author walk-through, not part of the participant count)

> Purpose: Issues the author found by walking the customer tasks C1-C4 alone in a real browser at 360 px, before round 1. These are not user-study results and are not counted as participants.
> Sources: Playwright run on 2026-12-16 against the local dev stack (screenshots in `.local/tasks/pilot-*.png`, git-ignored)
> Last reviewed: 2026-12-16

Scope reached: C1 (register, login, movie list), C2 (movie page, date tabs, showtimes), C3 (ticket quantity, seat map), start of C4 (checkout page). S1-S3 and A1-A2 were not walked.

## Blockers for running the study

| # | Finding | Impact | Action |
|---|---|---|---|
| P1 | Checkout offers only VNPay and shows an empty QR placeholder; `Payments:EnableSandbox` is `false` in `appsettings.json` | C4 cannot be completed on a server without a reachable VNPay IPN URL or the Sandbox gateway | Study server: set `-EnableSandboxPayments` in `setup-server.ps1`, or run VNPay with a public IPN URL. Test C4 end to end before round 1 |
| P2 | Registering sends a verification e-mail and the account cannot log in until verified (`Verify your Cinema email`) | C1 "create an account" cannot finish when SMTP is off | Give every participant a ready account on the card, or set SMTP; reword C1 as "sign in with the account on the card" |
| P3 | The seeded `user@cinema.vn` password in the dev DB does not match the documented one | Wasted time on the first login | Create dedicated study accounts and keep them off the seeded ones |

## Usability issues at 360 px

| # | Finding | Where | Severity |
|---|---|---|---|
| U1 | The seat map is wider than the screen: seats 9 and up are cut off at the right edge | Booking panel, seat grid | High: C3 |
| U2 | Seats are 28 x 28 px, below the 44 px touch-target rule | Seat grid | Medium: C3 |
| U3 | The floating chat button and the scroll-up button sit on top of seats and content | Every page | Medium |
| U4 | The star rating row and the hint "Hãy xem phim này trước khi đánh giá..." run past the right edge | Movie page | Low |
| U5 | The booking panel asks for the ticket quantity first and the seat map is far below; the sticky bar says "Chọn thêm 2 ghế" but not where to look | Booking panel | Medium: C3 |
| U6 | Some inputs and links on login and register are under 44 px | Login, register | Low |

No page-level horizontal scroll and no JavaScript errors were seen on the pages visited.

## Cleanup

The test account created for the walk-through was deleted from the dev DB; it created no invoice. Held seats expire by themselves.
