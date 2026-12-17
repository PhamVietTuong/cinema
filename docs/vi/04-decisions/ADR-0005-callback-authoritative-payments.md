# ADR-0005: Chỉ callback server-to-server có chữ ký mới được đánh dấu hóa đơn là Paid

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0005-callback-authoritative-payments.md)

- **Ngày:** Tác giả cần xác nhận. Bằng chứng đầu tiên trong git: gateway seam ở `3c92257` (2026-07-19); hợp đồng IPN được làm đúng đặc tả bởi `2df415b` (2026-10-23).
- **Trạng thái:** Đề xuất (bản nháp được dựng lại từ repository, chưa được tác giả xác nhận)

## Bối cảnh

- Trình duyệt của khách hàng được chuyển hướng quay lại từ cổng thanh toán, nhưng trình duyệt không đáng tin: một URL chuyển hướng có thể bị giả mạo hoặc phát lại.
- `AGENTS.md` nêu quy tắc: VNPay (và các cổng khác) là callback-authoritative; chỉ IPN hoặc webhook có chữ ký mới được đánh dấu hóa đơn là Paid, không bao giờ là việc chuyển hướng của trình duyệt. Phản hồi IPN phải đúng là `{"RspCode": "..", "Message": ".."}` nếu không VNPay sẽ thử lại trong 50 phút.
- Trong code: `VnPayGateway.VerifyPaymentAsync` luôn trả lời "not confirmed" (`cinemabe/Cinema/2-Business/Cinema.Business/Payments/VnPayGateway.cs:85-86`). `PaymentController.PaymentCallback` là `[AllowAnonymous]` và chỉ tin chữ ký HMAC-SHA512, mã tham chiếu đơn hàng và số tiền (`BookingManager.HandlePaymentCallbackAsync`, `business-rules.md` mục 3).
- Trang quay về của frontend poll `GetInvoice` (2 giây, 15 lần) và hiển thị "payment pending" nếu IPN chưa đến (`POLL_INTERVAL_MS` và `MAX_ATTEMPTS` trong `payment-return.component.ts`).
- Trước `2df415b`, IPN trả về một body chung chung, nên VNPay không bao giờ thấy thành công và thử lại, và số tiền không được so sánh với hóa đơn.

## Quyết định

Một hóa đơn chỉ trở thành `Paid` thông qua `PaymentCallback` tới `HandlePaymentCallbackAsync`, sau khi kiểm tra chữ ký của chính cổng thanh toán và kiểm tra số tiền. Câu trả lời IPN cho VNPay là JSON `RspCode`/`Message` chính xác, HTTP 200 kể cả khi có lỗi nội bộ (`RspCode` 99), để cổng thanh toán không thử lại dồn dập. Callback chỉ được chấp nhận khi cổng thanh toán được phân giải là cổng sở hữu hóa đơn (`Invoice.PaymentMethod`).

Tác giả cần xác nhận: vì sao quy tắc này được áp dụng (ví dụ yêu cầu của chính VNPay, hoặc một đợt review bảo mật) và ai đã phê duyệt.

## Hệ quả

- Khách hàng có thể thấy "payment pending" cho một đơn đặt vé đã thanh toán nếu VNPay không tới được server (sandbox cần một tunnel công khai, `ngrok http 5102`, được đặt trong cổng VNPay mỗi lần nó khởi động lại).
- Một khoản thanh toán được xác nhận sau khi hóa đơn đã bị reaper hủy sẽ nhận `RspCode` 02 và không có vé, đó là lý do reaper thêm 15 phút gia hạn khi việc thanh toán đã bắt đầu (`BookingManager._paymentGrace`, khai báo ở `BookingManager.cs:2057`, dùng ở `:2066`).
- Các test cố định hợp đồng này: `PaymentControllerCallbackTests`, `VnPayGatewayTests.BuildIpnResponse_PinsTheExactRspCodeForEveryOutcome`, và spec e2e đã commit `api-payment-callback.spec.ts` (`docs/en/05-process/testing.md`, quy tắc BR-PAY-02).
- Tính idempotent và đồng thời được xử lý bởi ADR-0008.

## Các phương án đã cân nhắc

- **Tin vào chuyển hướng của trình duyệt hoặc một xác nhận đồng bộ.** Vẫn còn, chỉ cho cổng Sandbox (`ConfirmPayment`, `SandboxPaymentGateway`), vì vậy Sandbox bị kiểm soát (ADR-0007); `VerifyPaymentAsync` của cổng thật luôn từ chối.
- **Một phản hồi callback chung cho mọi nhà cung cấp.** Điều code đã làm trước `2df415b`; VNPay không bao giờ thấy thành công và thử lại.
- **Các cổng khác.** Chỉ VNPay và cổng Sandbox dành cho dev nằm sau seam `IPaymentGateway`.
- Tác giả cần xác nhận: vì sao việc poll hóa đơn trên trang quay về được chọn thay vì cách hiển thị kết quả khác.
