# AI Usage Log

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/ai-usage-log.md)

> Purpose: Evidence of how AI tools were used on this project, what they got wrong, how their output was checked, and which parts the author must be able to explain.
> Sources: `git log` (trailers, dates, paths) as of 2026-11-12, the audit commits cited per row, `.github/workflows/ci.yml`, `docs/en/05-process/testing.md`, `AGENTS.md`.
> Last reviewed: 2026-12-15

Everything below is derived from the repository and its git history. This document set (this log, the ADRs, the acceptance criteria, the NFRs and the diagrams) was itself drafted by an AI agent in the group E session. It is checked by the `Checked against` and `Source` citations in each file and by a hash and line-reference script run once at writing time, not by automated tests in CI. Counts are taken at commit `f20f799` (the baseline of this change; `git rev-list --count f20f799` is 502); recompute them with the commands in section 7. Anything that exists only in the author's head (the prompts typed, what was edited by hand, the licence decision) is a visible `Student input needed:` line, never a guess. Rule of thumb for reading the numbers: a `Co-Authored-By: Claude ...` trailer proves the AI co-authored that **commit**. It does not prove which individual lines are AI-written, and the absence of a trailer does not prove a commit has no AI content.

## 1. Tools and models

| Tool | Evidence | Role |
|---|---|---|
| Claude Code (CLI agent) | `Co-Authored-By: Claude ...` trailer on 379 of 502 commits at `f20f799`; `AGENTS.md` / `CLAUDE.md` are agent instruction files; `docs/` is maintained by an `/update-docs` workflow (`AGENTS.md`) | Wrote and edited code, tests, SQL and docs in the repository, ran builds and tests |
| BMAD agent framework (local, not committed) | `_bmad/` (config, `core`, `bmm`, 23 per-skill override files in `_bmad/custom/*.toml` plus `gen_model_overrides.py`), `_bmad-output/` (`implementation-artifacts/spec-*.md`, `deferred-work.md`, `planning-artifacts/`), and 29 `bmad-*` skills in `.claude/skills/` including the agent personas `bmad-agent-analyst`, `-architect`, `-dev`, `-pm`, `-ux-designer`. All three folders are git-ignored (`.gitignore:26`, `:30-31`), so they are not in the history | Structured the work as specs, builds and reviews. The group B to E specs (for example `spec-group-e-ai-log-and-design-evidence.md`) drove the audit fixes |

Models named in commit trailers (counted with `git log --format=%B | grep "^Co-Authored-By: Claude" | sort | uniq -c`):

| Trailer | Commits |
|---|---|
| Claude Sonnet 5 | 166 |
| Claude Sonnet 5.5 | 120 |
| Claude Opus 4.8 (1M context) | 67 |
| Claude Opus 5 (1M context) | 21 |
| Claude Opus 5 | 5 |
| **Total with a Claude trailer** | **379 of 502 (75.5%)** |

- History spans 2026-05-08 to 2026-11-12.
- 123 commits carry no Claude trailer, among them the first commit `ee4efc9` (2026-05-08), `bdc6ab4` ("backend init", 2026-05-24) and `d69136a` ("init fe", 2026-05-31).
- Commits are authored under two names, `VietTuong` (448) and `Phạm Viết Tường` (54). Author to confirm: both are the student's own identities.
- AI tools outside the repository: none; the author states only Claude Code was used (section 8.6).

## 2. Scope: where the AI touched the code

Counted as the number of file touches in AI-co-authored commits per path, at `f20f799` (command in section 7), top areas. `QA-tests` (348, a folder that is git-ignored today) and the root `cinemabe` (160) are left out of the table:

| Path | File touches in AI-co-authored commits |
|---|---|
| `cinemabe/Cinema/2-Business` | 1210 |
| `cinemafe/projects/CinemaAdmin` | 716 |
| `cinemafe/projects/CinemaUser` | 624 |
| `cinemafe/projects/CinemaStaff` | 615 |
| `cinemabe/Cinema/3-Data` | 614 |
| `cinemabe/Cinema/1-Service` | 460 |
| `cinemafe/projects/CinemaLib` | 440 |
| `docs` | 195 |
| `e2e` | 49 |

(A file touched by several commits is counted once per commit, so these numbers rank areas, they are not line counts.)

By activity, from commit subjects: feature work across all four layers and the three Angular apps, regenerating NSwag clients (`chore: regenerate NSwag clients ...`), the audit fix groups A to D of 2026-11-11 to 2026-11-12 (section 4), tests, CI gates, and the knowledge base under `docs/` (created by `7bd1808`, 2026-11-01, Claude Sonnet 5).

## 3. Prompts, generated code, and what the student changed

| Item | Status |
|---|---|
| Main prompts | Recovered from the author's local Claude Code transcripts on 2026-12-15 (not in the repository): see section 8.2, with counts and representative prompts. Transcripts exist only from 2026-08-29 onward; earlier sessions are not retained locally. |
| AI-generated code | Commit-level evidence only: section 2 and the trailer counts in section 1. For one commit, `git show --stat <hash>` lists exactly what the AI session changed. |
| What the student changed by hand | Partly evidenced in section 8.3 (interruptions, rejections and course corrections visible in the transcripts, and the 41 non-merge commits with no Claude trailer, counted with a command in section 8.1). Git and transcripts cannot show which individual lines were hand-edited. The author answered "no" (section 8.6). |
| Direction given to the AI | Recorded in the repository: `AGENTS.md` (policy and conventions the agent must follow, for example exactly three controllers, never hand-edit NSwag output, schema changes by hand into SQL scripts, callback-authoritative payments). These are decisions the student made and enforced. |

## 4. Defects caught in AI-assisted code (with root cause and fixing commit)

How these were found: the audit groups A to D (2026-11-11 to 2026-11-12) re-read the existing code against the business rules, fixed what did not hold, and added regression tests. "Introduced in" is the first commit that added the code, found with `git log -S"<symbol>" --reverse`, and the trailer on that commit is shown. A trailer is commit-level evidence, see the note at the top.

Every hash below was resolved with `git log` on 2026-11-12.

| # | Defect | Root cause (as stated in the fixing commit or visible in its diff) | Introduced in | Fixed in | Regression test |
|---|---|---|---|---|---|
| 1 | The unsigned Sandbox payment gateway was registered in every environment, including Production | `Program.cs` registered `SandboxPaymentGateway` unconditionally; a callback or confirm was not required to come from the gateway that owns the invoice, so an unsigned Sandbox callback could finalize an invoice. Fix: register Sandbox only in Development or with `Payments:EnableSandbox=true`; require the resolved gateway to own the invoice. | `3c92257` 2026-07-19 (Claude Opus 4.8) | `0f83416` | `PaymentCallbackTests.HandlePaymentCallbackAsync_SandboxCallbackOnVnPayInvoice_IsRejected_NoWrites`, `ConfirmPaymentAsync_InvoiceOwnedByUnavailableProvider_DoesNotFallBackToSandbox` |
| 2 | Duplicate payment callbacks (or a callback racing the expiry job) could apply loyalty points and the payment row twice | The Pending to Paid / Pending to Cancelled change was a read-then-write, not atomic. Fix: `InvoiceStore.TryTransitionStatusAsync` (a conditional `UPDATE ... WHERE Status = Pending`), finalize inside a transaction, only the claim winner applies side effects, the expiry job skips invoices it lost. | `FinalizePaidInvoiceAsync` first added in `3c92257` (Claude Opus 4.8) | `d1cb811` | `PaymentCallbackTests.HandlePaymentCallbackAsync_LosesTheClaimRace_ReturnsAlreadyConfirmed_NoSideEffects`, `PaymentCallbackTests.HandlePaymentCallbackAsync_TwoConcurrentDeliveries_ApplyTheSideEffectsExactlyOnce` (added in `12bd355`) |
| 3 | A 6-digit two-factor code could be guessed without limit; disabled accounts could still sign in through some paths; the last active Admin could be demoted or deleted | 2FA failures were not counted toward the login lockout; sign-in paths did not check `User.Status`; no guard on the last Admin. Fix: wrong codes share the lockout and burn the code at the threshold, `EnsureAccountActive` on every sign-in path, `EnsureAnotherActiveAdminRemainsAsync`. | 2FA first added in `f8acfc7` 2026-07-10 (Claude Opus 4.8); the status check and last-Admin guard are new code in the fix | `ab9058b` | `AuthServiceTests.VerifyTwoFactor_FiveWrongCodes_LocksAccountAndBurnsTheCode`, `Login_DisabledAccount_ThrowsUnauthorized_NoToken`, `DeleteUser_LastActiveAdmin_Throws_AndStaysActive` |
| 4 | Loyalty points and gift-card balance could be overspent by two concurrent bookings; auto-apply promotions ignored `MaxUsage` and movie scope | Points and gift-card spend were read-modify-write; the auto-apply candidate filter did not check the usage cap or the program's movie. Fix: atomic conditional `UPDATE ... WHERE Points >= n` / `Balance >= a`, filters added. | Points redemption first added in `4ea1e63` 2026-07-19 (Claude Opus 4.8); gift cards in `d5ab544` 2026-07-25 (Claude Opus 4.8) | `a3806cd` | `BookingServiceTests.CreateBookingAsync_PointsAlreadySpentByAConcurrentBooking_IsRejectedAndRolledBack`, `..._GiftCardAlreadyDrawnByAConcurrentBooking_...`, `..._AutoApplyProgramAtItsUsageCap_IsNotApplied`, `..._AutoApplyProgramScopedToAnotherMovie_IsNotApplied` |
| 5 | VNPay rejected a repeated payment attempt, timestamps were wrong in the payment URL, and the 15-minute reaper could cancel an invoice whose payment was still in flight | `vnp_TxnRef` was reused across attempts (VNPay rejects a reused reference), `vnp_CreateDate`/`vnp_ExpireDate` were not in GMT+7, the reaper had no grace for a started payment. Fix: per-attempt TxnRef, GMT+7 timestamps, an extra 15-minute `_paymentGrace`, API runs in GMT+7. | `vnp_TxnRef` first added in `3c92257` (Claude Opus 4.8); reaper in `ed1a067` 2026-07-05 (Claude Opus 4.8) | `5cca599` | `PaymentCallbackTests.ExpireStalePendingBookingsAsync_GivesAnInFlightPaymentTheExtraGraceWindow` |
| 6 | The admin status override and invoice delete did not give back what a Pending booking had reserved (seats, redeemed points, gift-card balance, food stock) | The override changed `Status` only; reversal logic lived inside `BookingManager`. Fix: extract `InvoiceLifecycle`, constrained atomic transitions, restore reservations on cancel and delete. | `UpdateStatusAsync` first in `a9c19d6` 2026-06-13 (no Claude trailer) | `0862cb2` | `InvoiceAdminManagerTests.UpdateStatus_PendingToCancelled_FreesSeatsAndRestoresReservations`, `Delete_PendingInvoice_RestoresPointsAndGiftCard` |
| 7 | The VNPay IPN answered with a generic body, so VNPay never saw success and retried for up to 50 minutes; the callback amount was never compared with the invoice | The IPN endpoint returned `{message}` / `{error}` for every provider. Fix: `VnPayGateway.BuildIpnResponse` maps outcomes to the required `{"RspCode","Message"}` JSON (00/01/02/04/97/99) and `ParseCallback` validates `vnp_Amount`. The commit subject calls the fix "spec-compliant". | `3c92257` (Claude Opus 4.8) | `2df415b` 2026-10-23 | `PaymentControllerCallbackTests`, `VnPayGatewayTests` (pinned later in `9dcb577`) |
| 8 | Admin ticket check-in could admit one ticket twice under a race; the promotion `UsedCount` could lose increments; the payment-return page did not show the cancelled state | Check-in and `UsedCount += 1` were read-modify-write. Fix: `InvoiceStore.TryAdmitTicketAsync` (conditional `UPDATE ... WHERE IsUsed = 0`) and `PromotionProgramStore.IncrementUsedCountAsync` (`UsedCount + 1` in SQL). | `ValidateTicketAsync` first in `a7784e1` 2026-07-10 (Claude Opus 4.8); `UsedCount += 1` first in `3bcc898` 2026-07-05 (Claude Opus 4.8) | `dfdcc2c` | `PaymentCallbackTests.ValidateTicketAsync_LosingTheAdmitRace_ReportsAlreadyUsed`, `HandlePaymentCallbackAsync_ValidPayment_CountsThePromotionUseWithAnAtomicIncrement` |
| 9 | The advisory seat lock was not enforced for a booking with no `ConnectionId`, a re-lock renewed the hold forever, and the hub broadcast "unlocked" even when nothing was released | Enforcement was skipped when the client sent no connection id; `LockSeat` overwrote the timestamp; `UnlockSeat` returned nothing. Fix in the diff: enforce always, `AddOrUpdate` that keeps the original lock time, `UnlockSeat` returns whether it removed the caller's own lock. | Seat lock first in `bdc6ab4` 2026-05-24 ("backend init", no Claude trailer). Not attributed to the AI by the trailer evidence | `5901ccf` | `BookingServiceTests.CreateBookingAsync_NoConnectionId_RejectsSeatHeldByAnyone`, `LockSeat_ReLockBySameConnection_DoesNotRenewTheHoldWindow`, `BookingHubTests.UnlockSeat_ByANonOwner_BroadcastsNothing` |
| 10 | The AI-written knowledge base described the code incorrectly (`GetShowTime` auth, `StaffHub` events, the `ConfirmEmail` rate-limit policy, `GetAuditLog` range, controller line count, `Seat.Kind`/Aisle and others) | The docs generated on 2026-11-01 (`7bd1808`, Claude Sonnet 5) were not checked claim by claim against the code. Fix: each claim re-verified at the cited code. | `7bd1808` 2026-11-01 (Claude Sonnet 5) | `6aa0b9a`, `f20f799` | None (documentation). Verified by re-reading the cited code |

Reading the table honestly:

- Rows 1, 2, 3, 4, 5, 7, 8 and 10 trace to commits that carry a Claude trailer. Row 9 traces to a commit without one, and row 6 to a commit without one, so those two are defects found in the audit, not demonstrated AI errors.
- The audit itself was also AI-assisted (the fixing commits carry Claude Sonnet 5.5 trailers). The independent check on that is the regression tests, which fail without the fix, and the CI gates in section 5.
- Review passes found further gaps in AI output: `20e672b` (group B test gaps), `4e0c51e` (group C: analyzer ratchet, db-init marker, pinned gitleaks), `f20f799` (group D doc corrections). The review findings themselves are not committed. Student input needed: where the review findings are kept, if you want them cited.

## 5. How AI output is controlled

What the repository itself shows (each item can be checked):

1. **Policy given to the agent up front.** `AGENTS.md` lists hard rules the agent must follow, for example the three-controller rule (`ControllerArchitectureTests.OnlyThreeControllersExist`), never hand-edit NSwag output, layer dependency direction, callback-authoritative payments, and never commit secrets.
2. **Tests that fail without the fix.** `docs/en/05-process/testing.md` ("Defect tracking"): every fix lands with a regression test tagged with the rule it protects (`[Trait("Req", "BR-xx-nn")]`). Section 4 lists them per defect.
3. **Automated gates on every push and pull request** (`.github/workflows/ci.yml`): backend build plus the analyzer warning ratchet, `dotnet test` for both test projects, a 73% line-coverage floor for `Cinema.Business` (75.6% measured on 2026-12-06), frontend lint ratchet, unit tests and production builds for all three apps, a Docker image build, and a DB upgrade harness (the Playwright e2e job was removed from CI on 2026-12-02; it runs locally).
4. **Secret hygiene.** `.gitleaks.toml` plus a `gitleaks` CI job scanning full history (blocking since 2026-12-06); `appsettings.Development.json` is git-ignored (`.gitignore:18`); `AGENTS.md` forbids committing secrets. The committed `ci.yml` and `docker-compose.yml` use throw-away values only.
5. **Cross-check against official documentation.** Evidence: `2df415b` rebuilt the VNPay IPN handling against VNPay's published `{RspCode, Message}` contract, and `docs/en/03-technical/integrations.md` records the sandbox test procedure. Student input needed: which other vendor documents (VNPay, Google/Facebook OAuth, Twilio, OMDb) you read yourself before accepting AI output.
6. **Documentation kept in step with code.** `AGENTS.md` requires the matching `docs/` file to change in the same change; group D (`6aa0b9a`) re-verified every claim.
7. **Review before merge.** Audit groups were followed by review commits (`20e672b`, `4e0c51e`, `f20f799`).
8. **BMAD model policy** (local files, not committed). `_bmad/custom/bmad-build.toml:1-2` states: Opus for important work (planning, review), Sonnet for everything else, generated by `_bmad/custom/gen_model_overrides.py`; line 14 sends review, audit and judge subagents to `opus` and search, read and summarize subagents to `sonnet`. The commit trailers show both families in use (section 1). Student input needed: whether the policy was applied to every session, since the trailers alone cannot show that.

What the repository cannot show, and the author must state:

- The review checklist the author applies is evidenced by standing instructions in section 8.5. Student input needed: confirm it matches what you actually do.
- Licence check: done on 2026-12-15 for the dependency list, result in section 8.4. The point below about the missing `LICENSE` file stays open. Original note: No `LICENSE` file exists in the repository root and no licence review of AI-suggested code or of added dependencies is recorded. State whether you checked (for example the licences of NuGet and npm packages the AI added, and whether any generated code was copied from a licensed source).
- Prompt hygiene: the author's transcripts were scanned on 2026-12-15, result in section 8.4. Original note: confirmation that no personal data, credentials or real customer data were pasted into prompts. The repository side is covered by item 4 (nothing sensitive is committed), but prompts are not in the repository.

## 6. Modules the student must be able to explain

These carry the most AI-written logic and the defects in section 4. The author should be able to explain each without the AI: what it guarantees, which invariant it protects, and how it fails.

| Module | Where | Why it matters |
|---|---|---|
| Atomic invoice status claim | `InvoiceStore.TryTransitionStatusAsync` (`cinemabe/Cinema/3-Data/Cinema.Data/Stores/InvoiceStore.cs:181`), used at `BookingManager.cs:1086`, `:1856`, `InvoiceAdminManager.cs:71` | Prevents double payment side effects (defects 2, 6) |
| Payment callback handling | `BookingManager.HandlePaymentCallbackAsync`, `VnPayGateway` (signature, amount x100, `BuildIpnResponse`), `PaymentController.PaymentCallback` | Money path and the `{RspCode, Message}` contract (defects 1, 7) |
| Pending-booking reaper and grace | `PendingBookingReaper.cs:12-13`, `BookingManager.cs:1831` | Why a seat can stay held up to 30 minutes (defect 5) |
| Seat lock and booking gate | `BookingManager.LockSeat/UnlockSeat/IsSeatLocked` (`:1883` onward), `BookingHub`, unique index `IX_InvoiceTicket_ActiveSeat` (`cinemabe/sql/create_db.sql`) | Advisory in-memory lock versus the DB guarantee (defect 9) |
| Login lockout and 2FA | `AuthManager.LoginAsync`, `VerifyTwoFactorAsync` (`:42-43`, `:221`), `PasswordHasher` (PBKDF2, 100000 iterations, `PasswordHasher.cs:14`) | Account security (defect 3) |
| Atomic spend of points and gift cards | `UserStore.TryDeductPointsAsync`, `GiftCardStore.TryDrawBalanceAsync`, `BookingManager.CreateBookingAsync` | Defect 4 |
| Gate scan | `GateManager.EvaluateScanAsync` (`GateManager.cs`), `InvoiceStore.TryAdmitTicketAsync` (`InvoiceStore.cs:169`) | Nine scan outcomes (one admit, eight denials) plus an atomic admit (defect 8) |
| Pricing formula | `BookingManager.BuildSeatPricingContextAsync` | Holiday versus weekday matrix, flat surcharges |
| Endpoint guard coverage | `ControllerAuthorizationCoverageTests`, `StaffToolsetAuthorizationTests` | Why a new endpoint fails CI unless guarded or allow-listed |

Student input needed: which of these you can explain unaided today, and which you still need to study.

## 7. Reproducing the numbers

Run at the baseline commit `f20f799` (the HEAD before the group E documentation commits). At a later HEAD the numbers include the commits added since.

```bash
B=f20f799
git rev-list --count $B                                                       # 502 commits
git log $B --grep="^Co-Authored-By: Claude" --format=%H | wc -l               # 379 commits with a Claude trailer
git log $B --format=%B | grep "^Co-Authored-By: Claude" | sort | uniq -c | sort -rn   # per model (one trailer per commit)
git log $B --format=%ad --date=short | sort | sed -n '1p;$p'                  # 2026-05-08 .. 2026-11-12
git log $B --format='%an' | sort | uniq -c                                    # author names: 448 and 54
# section 2 path table (file touches in AI-co-authored commits)
git log $B --grep="^Co-Authored-By: Claude" --name-only --format= \
  | sed -E 's#^((cinemabe/Cinema/[^/]+|cinemafe/projects/[^/]+|[^/]+)).*#\1#' | sort | uniq -c | sort -rn | head -14
# first commit that added a symbol, with its trailer
git log -S"FinalizePaidInvoiceAsync" --reverse --format='%h %ad %s | %(trailers:key=Co-Authored-By,valueonly)' --date=short -- cinemabe | head -1
```

## 8. Update 2026-12-15 (evidence added after the 2026-11-12 baseline)

The numbers in sections 1, 2 and 4 are as of `f20f799`; this section adds what was measured or recovered later. Where a number differs from section 1, this section is newer.

### 8.1 Current commit counts (HEAD on 2026-12-15)

| Measure | Value | Command |
|---|---|---|
| Non-merge commits | 650 | `git log --no-merges --format=%h \| wc -l` |
| Claude trailers | 609 (93.7%) | `git log --no-merges --format=%B \| grep -c "^Co-Authored-By: Claude"` |
| Commits with no Claude trailer | 41 | `git log --no-merges --format='%h' --grep='Co-Authored-By: Claude' --invert-grep` |
| History span | 2026-05-08 to 2026-12-13 | `git log --no-merges --format=%ad --date=short \| sort \| sed -n '1p;$p'` |
| Author names (non-merge) | `VietTuong` (650) | `git log --no-merges --format=%an \| sort \| uniq -c` |

Trailers by model: Claude Sonnet 5.5 352, Sonnet 5 161, Opus 4.8 (1M context) 67, Opus 5 (1M context) 21, Opus 5 5, Opus 5.5 3. The jump from 75.5% to 93.7% is partly a counting difference (merge commits are excluded here), so compare with section 1 only with care.

### 8.2 Prompts the author typed (recovered from local transcripts)

- 581 typed prompts across 59 Claude Code sessions, from 2026-08-29 to 2026-12-15 (15 in August, 380 in November, 186 in December). Earlier sessions are not retained on the author's machine, so May to August is covered by git only.
- Extraction: user-role text messages in the project's session transcripts, excluding tool results and system text. The transcripts are not committed.
- Representative prompts (Vietnamese, shortened): "giúp tôi check project này cần bảo mật gì nữa be và fe" (2026-11-21, a security review request); "tại admin site, 1 bộ phim có nhiều diễn viên ... giúp tôi design 1 page mới giành riêng cho diễn viên" (2026-11-27, a feature request); "ở showtime hiện tại 8:00 đến 23:00, tôi nghĩ chúng ta nên full time 24h" (2026-11-27, a business-rule change); "bạn viết test xong thì nên test tất cả ko phải viết xong để đó" (2026-12-01, a correction to the agent); "scan code và check mọi thứ đúng với doc, sau đó review xem đúng hết chưa" (2026-12-12, the request that started the docs audit); "trong quá trình check chỗ nào sai or thiếu update vào docs ngay" (2026-12-13).

### 8.3 What the prompts show about control

- The author sets scope and business decisions (for example the 24-hour showtime window, the removal of features recorded in `history.md`), and sends the agent back when work is incomplete (the 2026-12-01 correction about running the tests it wrote).
- 13 prompts are tool-use interruptions (`[Request interrupted by user for tool use]`), where the author stopped the agent before an action ran.
- About 69 prompts mention testing, 45 checking and 20 the browser. Several ask the agent to re-verify in a real browser ("please open browser validate chắc chắn nó work", 2026-11-20).
- Limit: this shows direction and correction, not line-level edits. It does not show which code the author wrote unaided.

### 8.4 Licence and prompt-hygiene checks (done 2026-12-15)

- Frontend: all 36 direct dependencies and dev dependencies in `cinemafe/package.json` that are installed in `node_modules` report a permissive licence in their own `package.json`: MIT 33, Apache-2.0 2, 0BSD 1.
- Backend: 33 distinct NuGet packages are referenced in the `.csproj` files, mostly Microsoft, Serilog, NSwag, xunit and Moq. Two need a note: `FluentAssertions` is pinned at 7.2.0 (the 7.x line is Apache-2.0; 8.x moved to a commercial licence, so do not upgrade without checking) and `Moq` is 4.20.72 (the version after the SponsorLink telemetry was removed). The NuGet licences were not machine-checked package by package.
- Still open: there is no `LICENSE` file at the repository root.
- Prompt hygiene: the 581 prompts were searched for password and secret assignments, connection strings and long hex strings. No password, secret or connection string was found. Four prompts contain an email address (the author's own test account and the seeded `admin@cinema.vn`), and one contains a VNPay sandbox return URL with an invoice id from a test payment. No real customer data was found. This covers typed prompts only, not file contents the agent read.

### 8.5 Review practices the author has put in standing instructions

These are recorded in the author's persistent agent memory and in `AGENTS.md`, so the agent applies them on every task:

- Run the CI jobs locally and get green before any push (lint and analyzer ratchets, coverage floor).
- Browser-test every UI change at 360 px with screenshots, not only unit tests.
- Every new feature ships with its own e2e spec and a coverage-matrix row.
- Run a code review on every pull request created.
- Delete the test rows created in the dev database after testing.
- Update the matching `docs/` file in the same change as a business rule, endpoint or schema change.

Student input needed: confirm that you follow these when reading an AI diff, and add anything you check that is not listed.

### 8.6 Author's statements (2026-12-15)

Recorded as the author answered them, without additions.

1. **AI tools used:** only Claude Code. No other AI tool, inside or outside the repository.
2. **Who wrote the code:** the author states that the AI (Claude Code) wrote all of the code, and that the author's own change was to the wording of commit messages. This replaces the author's earlier remark the same day that a few early commits were written by hand: the "by hand" part was the commit message, not the code. This also explains why 41 of 650 non-merge commits carry no `Co-Authored-By: Claude` trailer: the trailer was lost or removed when the message was rewritten, so a missing trailer does not mean the code was written without AI. Therefore section 1's trailer counts are a lower bound on AI involvement. The 12 no-trailer commits dated on or before 2026-08-29 (`ee4efc9`, `bdc6ab4`, `d69136a`, `a9c19d6`, `69b3149`, `ff0d5b1`, `6b51e58`, `e2adf6b`, `9588dad`, `67eb4f8`, `502a31a`, `0e0d4ce`) fall before the retained session transcripts (section 8.2), so for them git is the only evidence. The author states no AI output was rewritten by hand.
3. **Modules in section 6:** the author states they can go through all of them and remember them. This is a statement of intent to study, not a claim of unaided explanation today.
4. **Licence:** the author decided not to add a `LICENSE` file. The repository has none.
