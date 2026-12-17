# Nhật ký sử dụng AI

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/ai-usage-log.md)

> Mục đích: Bằng chứng về cách các công cụ AI được dùng trong dự án này, chúng đã sai ở đâu, output được kiểm tra thế nào, và những phần nào tác giả phải giải thích được.
> Nguồn: `git log` (trailer, ngày, đường dẫn) tính đến 2026-11-12, các commit audit được dẫn trong từng dòng, `.github/workflows/ci.yml`, `docs/en/05-process/testing.md`, `AGENTS.md`.
> Rà soát lần cuối: 2026-11-12

Mọi thứ dưới đây được suy ra từ repository và lịch sử git của nó. Bộ tài liệu này (nhật ký này, các ADR, tiêu chí chấp nhận, các NFR và các sơ đồ) bản thân nó được một agent AI soạn thảo trong phiên group E. Nó được kiểm tra bằng các dẫn chứng `Checked against` và `Source` trong từng tệp và bằng một script kiểm tra hash và tham chiếu dòng chạy một lần lúc viết, không phải bằng test tự động trong CI. Các con số được lấy tại commit `f20f799` (baseline của thay đổi này; `git rev-list --count f20f799` là 502); tính lại chúng bằng các lệnh ở mục 7. Bất cứ thứ gì chỉ tồn tại trong đầu tác giả (các prompt đã gõ, phần sửa tay, quyết định về giấy phép) là một dòng `Student input needed:` hiển thị rõ, không bao giờ đoán. Quy tắc ngón tay cái khi đọc các con số: một trailer `Co-Authored-By: Claude ...` chứng minh AI đồng tác giả **commit** đó. Nó không chứng minh dòng nào cụ thể do AI viết, và việc không có trailer không chứng minh một commit không có nội dung AI.

## 1. Công cụ và mô hình

| Công cụ | Bằng chứng | Vai trò |
|---|---|---|
| Claude Code (agent CLI) | Trailer `Co-Authored-By: Claude ...` trên 379 trong 502 commit tại `f20f799`; `AGENTS.md` / `CLAUDE.md` là các tệp hướng dẫn cho agent; `docs/` được duy trì bằng quy trình `/update-docs` (`AGENTS.md`) | Viết và sửa code, test, SQL và docs trong repository, chạy build và test |
| Framework agent BMAD (cục bộ, không commit) | `_bmad/` (config, `core`, `bmm`, 23 tệp override theo từng skill trong `_bmad/custom/*.toml` cộng `gen_model_overrides.py`), `_bmad-output/` (`implementation-artifacts/spec-*.md`, `deferred-work.md`, `planning-artifacts/`), và 29 skill `bmad-*` trong `.claude/skills/` gồm các persona agent `bmad-agent-analyst`, `-architect`, `-dev`, `-pm`, `-ux-designer`. Cả ba thư mục đều bị git-ignore (`.gitignore:26`, `:30-31`), nên không có trong lịch sử | Cấu trúc hóa công việc thành spec, build và review. Các spec nhóm B đến E (ví dụ `spec-group-e-ai-log-and-design-evidence.md`) dẫn dắt các bản sửa audit |

Các mô hình được nêu trong trailer của commit (đếm bằng `git log --format=%B | grep "^Co-Authored-By: Claude" | sort | uniq -c`):

| Trailer | Số commit |
|---|---|
| Claude Sonnet 5 | 166 |
| Claude Sonnet 5.5 | 120 |
| Claude Opus 4.8 (1M context) | 67 |
| Claude Opus 5 (1M context) | 21 |
| Claude Opus 5 | 5 |
| **Tổng có trailer Claude** | **379 trong 502 (75,5%)** |

- Lịch sử trải từ 2026-05-08 đến 2026-11-12.
- 123 commit không có trailer Claude, trong đó có commit đầu tiên `ee4efc9` (2026-05-08), `bdc6ab4` ("backend init", 2026-05-24) và `d69136a` ("init fe", 2026-05-31).
- Các commit được ký dưới hai tên, `VietTuong` (448) và `Phạm Viết Tường` (54). Tác giả cần xác nhận: cả hai đều là danh tính của chính sinh viên.
- Student input needed: bất kỳ công cụ AI nào dùng ngoài repository (trợ lý chat, hoàn thành code, dịch thuật, công cụ ảnh). Git không thể cho thấy điều đó.

## 2. Phạm vi: AI đã đụng vào code ở đâu

Tính bằng số lần chạm tệp trong các commit có AI đồng tác giả theo từng đường dẫn, tại `f20f799` (lệnh ở mục 7), các khu vực hàng đầu. `QA-tests` (348, thư mục hiện bị git-ignore) và `cinemabe` ở gốc (160) được bỏ khỏi bảng:

| Đường dẫn | Số lần chạm tệp trong các commit có AI đồng tác giả |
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

(Một tệp được nhiều commit chạm vào được đếm một lần cho mỗi commit, nên các con số này dùng để xếp hạng các khu vực, không phải số dòng code.)

Theo loại hoạt động, từ tiêu đề commit: phát triển tính năng xuyên cả bốn tầng và ba ứng dụng Angular, sinh lại NSwag client (`chore: regenerate NSwag clients ...`), các nhóm sửa audit A đến D từ 2026-11-11 đến 2026-11-12 (mục 4), test, các cổng CI, và cơ sở tri thức trong `docs/` (được tạo bởi `7bd1808`, 2026-11-01, Claude Sonnet 5).

## 3. Prompt, code do AI sinh, và những gì sinh viên đã thay đổi

| Hạng mục | Trạng thái |
|---|---|
| Các prompt chính | Student input needed: các prompt bạn thực sự đã gõ. Chúng không được lưu trong repository; bản ghi phiên của Claude Code nằm ngoài nó và không được commit. Nhật ký này không dựng lại các prompt. |
| Code do AI sinh | Chỉ có bằng chứng ở mức commit: mục 2 và số liệu trailer ở mục 1. Với một commit, `git show --stat <hash>` liệt kê chính xác những gì phiên AI đã thay đổi. |
| Những gì sinh viên đã sửa tay | Student input needed: output AI nào bạn đã sửa, bác bỏ hoặc viết lại, và vì sao. Git cho thấy mọi commit dưới tên bạn, nên không thể tách các chỉnh sửa của bạn khỏi của AI. |
| Chỉ dẫn đưa cho AI | Được ghi trong repository: `AGENTS.md` (chính sách và quy ước agent phải theo, ví dụ đúng ba controller, không bao giờ sửa tay output NSwag, thay đổi schema thủ công vào các script SQL, thanh toán do callback quyết định). Đây là các quyết định sinh viên đã đưa ra và thực thi. |

## 4. Lỗi được phát hiện trong code do AI hỗ trợ (kèm nguyên nhân gốc và commit sửa)

Cách tìm ra chúng: các nhóm audit A đến D (2026-11-11 đến 2026-11-12) đọc lại code hiện có đối chiếu với các quy tắc nghiệp vụ, sửa những gì không đúng, và thêm test hồi quy. "Introduced in" là commit đầu tiên thêm đoạn code đó, tìm bằng `git log -S"<symbol>" --reverse`, và trailer của commit đó được hiển thị. Trailer là bằng chứng ở mức commit, xem ghi chú ở đầu tài liệu.

Mọi hash dưới đây đã được tra bằng `git log` ngày 2026-11-12.

| # | Lỗi | Nguyên nhân gốc (như nêu trong commit sửa hoặc thấy trong diff của nó) | Introduced in | Fixed in | Test hồi quy |
|---|---|---|---|---|---|
| 1 | Cổng thanh toán Sandbox không ký được đăng ký ở mọi môi trường, kể cả Production | `Program.cs` đăng ký `SandboxPaymentGateway` vô điều kiện; callback hoặc confirm không bị yêu cầu phải đến từ cổng sở hữu hóa đơn, nên một callback Sandbox không ký có thể chốt một hóa đơn. Cách sửa: chỉ đăng ký Sandbox trong Development hoặc khi `Payments:EnableSandbox=true`; yêu cầu cổng được resolve phải sở hữu hóa đơn. | `3c92257` 2026-07-19 (Claude Opus 4.8) | `0f83416` | `PaymentCallbackTests.HandlePaymentCallbackAsync_SandboxCallbackOnVnPayInvoice_IsRejected_NoWrites`, `ConfirmPaymentAsync_InvoiceOwnedByUnavailableProvider_DoesNotFallBackToSandbox` |
| 2 | Callback thanh toán trùng lặp (hoặc callback chạy đua với job hết hạn) có thể cộng điểm thưởng và dòng thanh toán hai lần | Việc đổi Pending sang Paid / Pending sang Cancelled là đọc-rồi-ghi, không nguyên tử. Cách sửa: `InvoiceStore.TryTransitionStatusAsync` (một `UPDATE ... WHERE Status = Pending` có điều kiện), chốt hóa đơn trong transaction, chỉ bên thắng claim mới áp dụng side effect, job hết hạn bỏ qua các hóa đơn nó thua. | `FinalizePaidInvoiceAsync` được thêm lần đầu trong `3c92257` (Claude Opus 4.8) | `d1cb811` | `PaymentCallbackTests.HandlePaymentCallbackAsync_LosesTheClaimRace_ReturnsAlreadyConfirmed_NoSideEffects`, `PaymentCallbackTests.HandlePaymentCallbackAsync_TwoConcurrentDeliveries_ApplyTheSideEffectsExactlyOnce` (thêm trong `12bd355`) |
| 3 | Mã hai yếu tố 6 chữ số có thể bị đoán không giới hạn; tài khoản bị vô hiệu hóa vẫn có thể đăng nhập qua một số đường; Admin hoạt động cuối cùng có thể bị hạ quyền hoặc xóa | Lỗi 2FA không được tính vào khóa đăng nhập; các đường đăng nhập không kiểm tra `User.Status`; không có chốt chặn cho Admin cuối cùng. Cách sửa: mã sai dùng chung bộ đếm khóa và hủy mã khi chạm ngưỡng, `EnsureAccountActive` trên mọi đường đăng nhập, `EnsureAnotherActiveAdminRemainsAsync`. | 2FA được thêm lần đầu trong `f8acfc7` 2026-07-10 (Claude Opus 4.8); việc kiểm tra trạng thái và chốt chặn Admin cuối cùng là code mới trong bản sửa | `ab9058b` | `AuthServiceTests.VerifyTwoFactor_FiveWrongCodes_LocksAccountAndBurnsTheCode`, `Login_DisabledAccount_ThrowsUnauthorized_NoToken`, `DeleteUser_LastActiveAdmin_Throws_AndStaysActive` |
| 4 | Điểm thưởng và số dư thẻ quà tặng có thể bị tiêu quá bởi hai booking đồng thời; khuyến mãi tự áp dụng bỏ qua `MaxUsage` và phạm vi phim | Việc tiêu điểm và thẻ quà tặng là đọc-sửa-ghi; bộ lọc ứng viên tự áp dụng không kiểm tra giới hạn lượt dùng hay phim của chương trình. Cách sửa: `UPDATE ... WHERE Points >= n` / `Balance >= a` có điều kiện và nguyên tử, thêm các bộ lọc. | Đổi điểm được thêm lần đầu trong `4ea1e63` 2026-07-19 (Claude Opus 4.8); thẻ quà tặng trong `d5ab544` 2026-07-25 (Claude Opus 4.8) | `a3806cd` | `BookingServiceTests.CreateBookingAsync_PointsAlreadySpentByAConcurrentBooking_IsRejectedAndRolledBack`, `..._GiftCardAlreadyDrawnByAConcurrentBooking_...`, `..._AutoApplyProgramAtItsUsageCap_IsNotApplied`, `..._AutoApplyProgramScopedToAnotherMovie_IsNotApplied` |
| 5 | VNPay từ chối lần thanh toán lặp lại, dấu thời gian trong URL thanh toán sai, và reaper 15 phút có thể hủy hóa đơn mà thanh toán vẫn đang xử lý | `vnp_TxnRef` bị dùng lại giữa các lần thử (VNPay từ chối tham chiếu dùng lại), `vnp_CreateDate`/`vnp_ExpireDate` không ở GMT+7, reaper không có thời gian gia hạn cho thanh toán đã bắt đầu. Cách sửa: TxnRef riêng cho mỗi lần thử, dấu thời gian GMT+7, thêm `_paymentGrace` 15 phút, API chạy ở GMT+7. | `vnp_TxnRef` được thêm lần đầu trong `3c92257` (Claude Opus 4.8); reaper trong `ed1a067` 2026-07-05 (Claude Opus 4.8) | `5cca599` | `PaymentCallbackTests.ExpireStalePendingBookingsAsync_GivesAnInFlightPaymentTheExtraGraceWindow` |
| 6 | Việc admin ghi đè trạng thái và xóa hóa đơn không trả lại những gì một booking Pending đã giữ (ghế, điểm đã dùng, số dư thẻ quà tặng, tồn kho đồ ăn) | Việc ghi đè chỉ đổi `Status`; logic đảo ngược nằm trong `BookingManager`. Cách sửa: tách `InvoiceLifecycle`, các chuyển trạng thái nguyên tử có ràng buộc, khôi phục phần đã giữ khi hủy và xóa. | `UpdateStatusAsync` lần đầu trong `a9c19d6` 2026-06-13 (không có trailer Claude) | `0862cb2` | `InvoiceAdminManagerTests.UpdateStatus_PendingToCancelled_FreesSeatsAndRestoresReservations`, `Delete_PendingInvoice_RestoresPointsAndGiftCard` |
| 7 | VNPay IPN trả về body chung chung, nên VNPay không bao giờ thấy thành công và thử lại tới 50 phút; số tiền trong callback không bao giờ được so với hóa đơn | Endpoint IPN trả `{message}` / `{error}` cho mọi nhà cung cấp. Cách sửa: `VnPayGateway.BuildIpnResponse` ánh xạ kết quả sang JSON `{"RspCode","Message"}` theo yêu cầu (00/01/02/04/97/99) và `ParseCallback` kiểm tra `vnp_Amount`. Tiêu đề commit gọi bản sửa là "spec-compliant". | `3c92257` (Claude Opus 4.8) | `2df415b` 2026-10-23 | `PaymentControllerCallbackTests`, `VnPayGatewayTests` (được cố định sau đó trong `9dcb577`) |
| 8 | Check-in vé của admin có thể cho cùng một vé vào hai lần khi có race; `UsedCount` của khuyến mãi có thể mất lượt tăng; trang quay lại sau thanh toán không hiện trạng thái đã hủy | Check-in và `UsedCount += 1` là đọc-sửa-ghi. Cách sửa: `InvoiceStore.TryAdmitTicketAsync` (`UPDATE ... WHERE IsUsed = 0` có điều kiện) và `PromotionProgramStore.IncrementUsedCountAsync` (`UsedCount + 1` trong SQL). | `ValidateTicketAsync` lần đầu trong `a7784e1` 2026-07-10 (Claude Opus 4.8); `UsedCount += 1` lần đầu trong `3bcc898` 2026-07-05 (Claude Opus 4.8) | `dfdcc2c` | `PaymentCallbackTests.ValidateTicketAsync_LosingTheAdmitRace_ReportsAlreadyUsed`, `HandlePaymentCallbackAsync_ValidPayment_CountsThePromotionUseWithAnAtomicIncrement` |
| 9 | Khóa ghế tư vấn không được thực thi với booking không có `ConnectionId`, việc khóa lại gia hạn việc giữ mãi mãi, và hub broadcast "unlocked" ngay cả khi không có gì được giải phóng | Việc thực thi bị bỏ qua khi client không gửi connection id; `LockSeat` ghi đè dấu thời gian; `UnlockSeat` không trả về gì. Cách sửa trong diff: luôn thực thi, `AddOrUpdate` giữ nguyên thời điểm khóa ban đầu, `UnlockSeat` trả về việc nó có gỡ khóa của chính người gọi hay không. | Khóa ghế lần đầu trong `bdc6ab4` 2026-05-24 ("backend init", không có trailer Claude). Không được quy cho AI theo bằng chứng trailer | `5901ccf` | `BookingServiceTests.CreateBookingAsync_NoConnectionId_RejectsSeatHeldByAnyone`, `LockSeat_ReLockBySameConnection_DoesNotRenewTheHoldWindow`, `BookingHubTests.UnlockSeat_ByANonOwner_BroadcastsNothing` |
| 10 | Cơ sở tri thức do AI viết mô tả code không chính xác (auth của `GetShowTime`, sự kiện `StaffHub`, policy rate-limit của `ConfirmEmail`, phạm vi `GetAuditLog`, số dòng của controller, `Seat.Kind`/Aisle và những thứ khác) | Docs sinh ra ngày 2026-11-01 (`7bd1808`, Claude Sonnet 5) không được kiểm tra từng khẳng định với code. Cách sửa: từng khẳng định được kiểm chứng lại tại code được dẫn. | `7bd1808` 2026-11-01 (Claude Sonnet 5) | `6aa0b9a`, `f20f799` | Không có (tài liệu). Được xác minh bằng cách đọc lại code được dẫn |

Đọc bảng một cách trung thực:

- Các dòng 1, 2, 3, 4, 5, 7, 8 và 10 truy về các commit có trailer Claude. Dòng 9 truy về một commit không có trailer, và dòng 6 cũng vậy, nên hai dòng đó là lỗi tìm thấy trong audit, không phải lỗi AI đã được chứng minh.
- Bản thân audit cũng có AI hỗ trợ (các commit sửa có trailer Claude Sonnet 5.5). Cách kiểm tra độc lập đối với điều đó là các test hồi quy, vốn fail nếu thiếu bản sửa, và các cổng CI ở mục 5.
- Các đợt review tìm thấy thêm lỗ hổng trong output của AI: `20e672b` (khoảng trống test nhóm B), `4e0c51e` (nhóm C: analyzer ratchet, db-init marker, gitleaks được ghim phiên bản), `f20f799` (nhóm D: sửa tài liệu). Bản thân các phát hiện review không được commit. Student input needed: các phát hiện review được lưu ở đâu, nếu bạn muốn dẫn chúng.

## 5. Cách kiểm soát output của AI

Những gì chính repository cho thấy (mỗi mục có thể kiểm tra):

1. **Chính sách đưa cho agent từ đầu.** `AGENTS.md` liệt kê các quy tắc cứng agent phải theo, ví dụ quy tắc ba controller (`ControllerArchitectureTests.OnlyThreeControllersExist`), không bao giờ sửa tay output NSwag, chiều phụ thuộc giữa các tầng, thanh toán do callback quyết định, và không bao giờ commit secret.
2. **Test fail nếu thiếu bản sửa.** `docs/en/05-process/testing.md` ("Defect tracking"): mỗi bản sửa đi kèm một test hồi quy được gắn thẻ quy tắc nó bảo vệ (`[Trait("Req", "BR-xx-nn")]`). Mục 4 liệt kê chúng theo từng lỗi.
3. **Các cổng tự động trên mỗi lần push và pull request** (`.github/workflows/ci.yml`): build backend cộng analyzer warning ratchet, `dotnet test` cho cả hai project test, ngưỡng line-coverage 73% cho `Cinema.Business` (đo được 75,6% ngày 2026-12-06), frontend lint ratchet, unit test và production build cho cả ba ứng dụng, build Docker image, và một DB upgrade harness (job Playwright e2e đã bị gỡ khỏi CI ngày 2026-12-02; nó chạy cục bộ).
4. **Vệ sinh secret.** `.gitleaks.toml` cùng job CI `gitleaks` quét toàn bộ lịch sử (chặn merge từ 2026-12-06); `appsettings.Development.json` bị git-ignore (`.gitignore:18`); `AGENTS.md` cấm commit secret. `ci.yml` và `docker-compose.yml` đã commit chỉ dùng các giá trị dùng một lần.
5. **Đối chiếu với tài liệu chính thức.** Bằng chứng: `2df415b` dựng lại việc xử lý VNPay IPN theo hợp đồng `{RspCode, Message}` do VNPay công bố, và `docs/en/03-technical/integrations.md` ghi lại quy trình test sandbox. Student input needed: bạn đã tự đọc những tài liệu nhà cung cấp nào khác (VNPay, Google/Facebook OAuth, Twilio, OMDb) trước khi chấp nhận output của AI.
6. **Tài liệu luôn đi cùng code.** `AGENTS.md` yêu cầu tệp `docs/` tương ứng phải thay đổi trong cùng một thay đổi; nhóm D (`6aa0b9a`) đã kiểm chứng lại mọi khẳng định.
7. **Review trước khi merge.** Các nhóm audit được theo sau bởi các commit review (`20e672b`, `4e0c51e`, `f20f799`).
8. **Chính sách mô hình BMAD** (tệp cục bộ, không commit). `_bmad/custom/bmad-build.toml:1-2` nêu: Opus cho công việc quan trọng (lập kế hoạch, review), Sonnet cho mọi thứ còn lại, được sinh bởi `_bmad/custom/gen_model_overrides.py`; dòng 14 chuyển các subagent review, audit và judge sang `opus` và các subagent tìm kiếm, đọc và tóm tắt sang `sonnet`. Trailer của commit cho thấy cả hai họ mô hình đều được dùng (mục 1). Student input needed: chính sách có được áp dụng cho mọi phiên hay không, vì chỉ trailer thì không thể cho thấy điều đó.

Những gì repository không thể cho thấy, và tác giả phải tự nêu:

- Student input needed: checklist review mà cá nhân bạn áp dụng cho một diff của AI (bạn đọc gì, chạy gì trước khi commit).
- Student input needed: kiểm tra giấy phép. Không có tệp `LICENSE` ở gốc repository và không có đợt rà soát giấy phép nào cho code do AI gợi ý hay cho các dependency được thêm vào được ghi lại. Hãy nêu rõ bạn đã kiểm tra chưa (ví dụ giấy phép của các package NuGet và npm mà AI đã thêm, và liệu code sinh ra có được chép từ nguồn có giấy phép hay không).
- Student input needed: xác nhận rằng không có dữ liệu cá nhân, thông tin xác thực hay dữ liệu khách hàng thật nào được dán vào prompt. Phía repository đã được bao phủ bởi mục 4 (không có gì nhạy cảm được commit), nhưng prompt không nằm trong repository.

## 6. Các module sinh viên phải giải thích được

Các module này chứa nhiều logic do AI viết nhất và các lỗi ở mục 4. Tác giả phải giải thích được từng cái mà không cần AI: nó đảm bảo điều gì, bảo vệ bất biến nào, và nó hỏng ra sao.

| Module | Ở đâu | Vì sao quan trọng |
|---|---|---|
| Claim trạng thái hóa đơn nguyên tử | `InvoiceStore.TryTransitionStatusAsync` (`cinemabe/Cinema/3-Data/Cinema.Data/Stores/InvoiceStore.cs:181`), dùng tại `BookingManager.cs:1086`, `:1856`, `InvoiceAdminManager.cs:71` | Ngăn side effect thanh toán bị lặp (lỗi 2, 6) |
| Xử lý callback thanh toán | `BookingManager.HandlePaymentCallbackAsync`, `VnPayGateway` (chữ ký, số tiền x100, `BuildIpnResponse`), `PaymentController.PaymentCallback` | Đường đi của tiền và hợp đồng `{RspCode, Message}` (lỗi 1, 7) |
| Reaper booking Pending và thời gian gia hạn | `PendingBookingReaper.cs:12-13`, `BookingManager.cs:1831` | Vì sao một ghế có thể bị giữ tới 30 phút (lỗi 5) |
| Khóa ghế và cổng đặt vé | `BookingManager.LockSeat/UnlockSeat/IsSeatLocked` (`:1883` trở đi), `BookingHub`, unique index `IX_InvoiceTicket_ActiveSeat` (`cinemabe/sql/create_db.sql`) | Khóa tư vấn trong bộ nhớ so với đảm bảo của DB (lỗi 9) |
| Khóa đăng nhập và 2FA | `AuthManager.LoginAsync`, `VerifyTwoFactorAsync` (`:42-43`, `:221`), `PasswordHasher` (PBKDF2, 100000 vòng lặp, `PasswordHasher.cs:14`) | Bảo mật tài khoản (lỗi 3) |
| Tiêu điểm và thẻ quà tặng một cách nguyên tử | `UserStore.TryDeductPointsAsync`, `GiftCardStore.TryDrawBalanceAsync`, `BookingManager.CreateBookingAsync` | Lỗi 4 |
| Quét vé tại cổng | `GateManager.EvaluateScanAsync` (`GateManager.cs`), `InvoiceStore.TryAdmitTicketAsync` (`InvoiceStore.cs:169`) | Chín kết quả quét (một cho vào, tám từ chối) cộng việc cho vào nguyên tử (lỗi 8) |
| Công thức tính giá | `BookingManager.BuildSeatPricingContextAsync` | Ma trận ngày lễ so với ngày thường, các khoản phụ thu cố định |
| Độ bao phủ bảo vệ endpoint | `ControllerAuthorizationCoverageTests`, `StaffToolsetAuthorizationTests` | Vì sao một endpoint mới làm CI fail trừ khi được bảo vệ hoặc nằm trong allow-list |

Student input needed: bạn hiện có thể tự giải thích được những mục nào, và còn cần học những mục nào.

## 7. Tái tạo các con số

Chạy tại commit baseline `f20f799` (HEAD trước các commit tài liệu nhóm E). Tại một HEAD muộn hơn, các con số bao gồm các commit được thêm từ đó.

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
