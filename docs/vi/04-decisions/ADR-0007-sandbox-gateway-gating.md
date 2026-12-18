# ADR-0007: Cổng thanh toán Sandbox chỉ tồn tại trong Development hoặc khi được bật tường minh

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0007-sandbox-gateway-gating.md)

- **Ngày:** 2026-11-11 (`0f83416`). Tác giả cần xác nhận đây là ngày ra quyết định.
- **Trạng thái:** Đã chấp nhận. Lý do và các phương án thay thế đã được tác giả rà soát và xác nhận ngày 2026-12-15. Ngày ra quyết định ở trên được lấy từ git và chưa được xác nhận riêng.

## Bối cảnh

- `SandboxPaymentGateway` chấp nhận các callback không có chữ ký và các xác nhận đồng bộ. Nó tồn tại để lập trình viên có thể đặt vé mà không cần tài khoản merchant thật.
- Cho đến `0f83416`, cổng này được đăng ký ở mọi môi trường (được đưa vào bởi `3c92257`, 2026-07-19). Do đó một callback Sandbox không chữ ký có thể tới được một host production, và một callback hay xác nhận không bị yêu cầu phải đến từ cổng sở hữu hóa đơn.
- Hiện nay `Program.cs` chỉ đăng ký nó khi `builder.Environment.IsDevelopment()` hoặc cài đặt `Payments:EnableSandbox` là `true` (`Program.cs`, ký hiệu `sandboxPaymentsEnabled`). `docs/en/03-technical/configuration.md` ghi lại cài đặt này (mặc định `false`).
- `HandlePaymentCallbackAsync` và `ConfirmPaymentAsync` yêu cầu cổng được phân giải phải sở hữu hóa đơn, nên một callback Sandbox không chữ ký không bao giờ có thể chốt một hóa đơn VNPay.
- Có hai nơi bật nó ngoài Development một cách có chủ đích: lần chạy e2e (ban đầu cả job e2e của CI, đã gỡ ngày 2026-12-02, xem phần cập nhật bên dưới) và stack demo docker-compose (`Payments__EnableSandbox: "true"`).
- Cập nhật 2026-12-12: job `e2e` của CI đã bị gỡ ngày 2026-12-02. Hiện nay những nơi bật ngoài Development là lần chạy e2e cục bộ (`e2e/README.md` export `Payments__EnableSandbox=true`) và `docker-compose.yml`.

## Quyết định

Cổng Sandbox mặc định tắt và phải được bật bằng cấu hình. Quyền sở hữu hóa đơn của cổng được kiểm tra ở mọi callback và xác nhận, bên cạnh chữ ký.

**Lý do (đã được tác giả xác nhận):** Sandbox tồn tại để lần chạy e2e và các buổi demo hoạt động được mà không cần tài khoản merchant thật. Nó mặc định tắt để một callback không chữ ký không bao giờ tới được một bản triển khai thật. Câu hỏi còn mở: liệu bản demo compose có nên giữ nó bật hay không, và liệu có muốn một cảnh báo khi khởi động hoặc từ chối chạy khi nó được bật cùng với `ASPNETCORE_ENVIRONMENT=Production` hay không.

## Hệ quả

- Một host Production với cấu hình mặc định không có cổng Sandbox; các thiết lập e2e cục bộ và compose phải bật công tắc, và tài liệu dặn không bao giờ bật nó trên triển khai thật.
- Các test hồi quy: `PaymentCallbackTests.HandlePaymentCallbackAsync_SandboxCallbackOnVnPayInvoice_IsRejected_NoWrites`, `ConfirmPaymentAsync_InvoiceOwnedByUnavailableProvider_DoesNotFallBackToSandbox`.
- Bộ phân giải cổng không bao giờ trao ra một cổng chưa được cấu hình (`6c31db5`), nên thiếu cấu hình VNPay sẽ trả lỗi riêng theo nhà cung cấp.
- Vấn đề này được phát hiện bởi đợt audit, không phải do người dùng báo cáo; xem lỗi 1 trong `docs/en/05-process/ai-usage-log.md`.

## Các phương án đã cân nhắc

- **Luôn đăng ký cổng Sandbox.** Trạng thái cho đến `0f83416`; nó để một callback không chữ ký tới được host production.
- **Không bao giờ đăng ký nó, và test bằng một stub.** Không thấy trong repository. Lý do (đã xác nhận): một stub sẽ an toàn hơn nhưng không thể trình diễn toàn bộ luồng thanh toán; lần chạy e2e cục bộ và bản demo compose dựa vào việc Sandbox có sẵn sau công tắc.
- **Chọn nó chỉ bằng `Payments:Provider`.** Cài đặt đó chỉ chọn cổng mặc định (`docs/en/03-technical/configuration.md`); nó không đăng ký cổng nào.
