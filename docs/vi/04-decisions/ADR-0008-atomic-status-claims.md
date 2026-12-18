# ADR-0008: Các thay đổi trạng thái có tranh chấp là một câu lệnh UPDATE có điều kiện duy nhất

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0008-atomic-status-claims.md)

- **Ngày:** 2026-11-11 đến 2026-11-12 (`d1cb811`, `a3806cd`, `dfdcc2c`). Tác giả cần xác nhận đây là ngày ra quyết định.
- **Trạng thái:** Đã chấp nhận. Lý do và các phương án thay thế đã được tác giả rà soát và xác nhận ngày 2026-12-15. Ngày ra quyết định ở trên được lấy từ git và chưa được xác nhận riêng.

## Bối cảnh

- Nhiều luồng có khoảng hở đọc-rồi-ghi mà hai request có thể cùng lọt qua: một callback thanh toán trùng lặp hoặc chạy đua, hai đơn đặt vé cùng tiêu một số điểm tích lũy (hoặc số dư thẻ quà tặng, nay đã gỡ), hai máy quét cùng cho một vé vào, và bộ đếm lượt dùng khuyến mãi. Thông điệp commit mô tả các bản sửa; ví dụ `d1cb811`: "only the claim winner applies loyalty/payment side effects; the expiry job skips invoices it lost".
- Các bản sửa đều dùng cùng một dạng, một `ExecuteUpdateAsync` mà mệnh đề `WHERE` mang trạng thái cũ mong đợi, với số dòng bị ảnh hưởng là kết luận:
  - `InvoiceStore.TryTransitionStatusAsync` (`cinemabe/Cinema/3-Data/Cinema.Data/Stores/InvoiceStore.cs:234`) giành quyền chuyển `Pending` sang `Paid` hoặc `Cancelled`.
  - `InvoiceStore.TryAdmitTicketAsync` (`InvoiceStore.cs:222`) cho một vé vào đúng một lần.
  - `UserStore.TryDeductPointsAsync` chỉ trừ điểm khi còn đủ. (Sau đó có thêm `GiftCardStore.TryDrawBalanceAsync` cho số dư thẻ quà tặng; thẻ quà tặng đã bị gỡ ngày 2026-11-14.)
  - `PromotionProgramStore.TryReserveUseAsync` chỉ giữ một lượt dùng khuyến mãi khi `MaxUsage` còn cho phép (sửa đổi 2026-11-16; trước đây là `IncrementUsedCountAsync`, chạy khi hóa đơn chuyển sang Paid).
- Bên gọi chạy việc giành quyền trong một transaction và rollback nếu thua (`BookingManager.cs:1189` (giành Paid), `:2096` (giành Cancelled); `InvoiceAdminManager.cs:79`).

## Quyết định

Khi hai bên ghi có thể tranh cùng một dòng, người thắng được quyết định bởi một câu lệnh `UPDATE` có điều kiện duy nhất ở tầng dữ liệu, không phải bởi một lần đọc rồi ghi trong manager. Chỉ người thắng áp dụng các tác dụng phụ (điểm tích lũy, dòng thanh toán, hoàn kho). Người thua nhận một kết quả tường minh (`AlreadyConfirmed`, `NotPending`, "already used", "Not enough loyalty points.").

**Lý do (đã được tác giả xác nhận):** một `UPDATE` có điều kiện quyết định bên thắng một cách nguyên tử ngay trong cơ sở dữ liệu, nên nó vẫn đúng khi có hai instance server và dễ suy luận. Số dòng bị ảnh hưởng chính là kết quả phân xử, và chỉ bên thắng mới áp dụng các tác dụng phụ.

## Hệ quả

- Kết quả nghiệp vụ cho các callback đồng thời là xác định và được ghi lại (`business-rules.md` mục 3).
- Việc giành quyền chỉ được kiểm thử qua mock. Không có test nào trên cơ sở dữ liệu thật chứng minh `UPDATE ... WHERE` hoạt động như ý; `docs/en/05-process/testing.md` (quy tắc BR-PAY-03) nêu khoảng trống này.
- Sửa đổi 2026-11-16: `MaxUsage` của khuyến mãi từng là ví dụ về một lần ghi không dùng mẫu này (việc kiểm tra chạy lúc đặt vé nhưng `UsedCount` chỉ tăng khi hóa đơn chuyển Paid, nên các đơn đang xử lý có thể vượt trần, một giới hạn được chấp nhận vào thời điểm đó). Kiểm thử trên trình duyệt cho thấy hai đơn Pending cùng lấy lượt dùng cuối của một mã dùng một lần và cả hai đều được thanh toán, nên nay lượt dùng được giữ bằng một UPDATE có điều kiện khi đơn được tạo và được trả lại khi đơn bị hủy hoặc hết hạn (`business-rules.md` mục 5).
- Các lỗi 2, 4 và 8 trong `docs/en/05-process/ai-usage-log.md` là những trường hợp dẫn tới mẫu này.

## Các phương án đã cân nhắc

- **Đọc, kiểm tra, rồi ghi trong manager.** Trạng thái trước `d1cb811`, `a3806cd` và `dfdcc2c`; nó để hai request cùng lọt qua một phép kiểm tra.
- **Khóa trong tiến trình.** Được dùng cho việc đặt vé (`SemaphoreSlim` theo suất chiếu và phòng, ADR-0004) nhưng không dùng cho thanh toán, điểm tích lũy hay check-in: nó không bảo vệ được hai instance server. Lý do (đã xác nhận): một khóa cục bộ trong tiến trình không thể bảo vệ hai instance server.
- **EF concurrency token, hoặc mức cô lập transaction mạnh hơn.** Không thấy trong repository. Lý do (đã xác nhận): concurrency token và mức cô lập cao hơn phức tạp hơn và lộ ra dưới dạng exception, trong khi `UPDATE` có điều kiện chỉ trả về một số dòng đơn giản.
