# ADR-0004: Khóa ghế trong bộ nhớ mang tính tham khảo, với unique index trong cơ sở dữ liệu là bảo đảm thực sự

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0004-in-memory-seat-lock-plus-db-unique-index.md)

- **Ngày:** Tác giả cần xác nhận. Bằng chứng đầu tiên trong git: khóa trong bộ nhớ có từ `bdc6ab4` (2026-05-24); index cơ sở dữ liệu được thêm bởi `333e8d8` (2026-07-25).
- **Trạng thái:** Đã chấp nhận. Lý do và các phương án thay thế đã được tác giả rà soát và xác nhận ngày 2026-12-15. Ngày ra quyết định ở trên được lấy từ git và chưa được xác nhận riêng.

## Bối cảnh

- Trong lúc một khách hàng chọn ghế, những người khác đang xem cùng suất chiếu phải thấy được ghế nào đang bị giữ. `BookingHub` (`/hubs/booking`) phát `SeatLocked` và `SeatUnlocked`, dựa trên các trường `ConcurrentDictionary` static trong `SeatLockRegistry`, được gọi qua `BookingManager` (`business-rules.md` mục 1). Backend không có Redis, distributed cache hay distributed lock ở bất kỳ đâu.
- Trạng thái đó mất khi khởi động lại và không được chia sẻ giữa các instance server.
- `333e8d8` nêu lý do của cơ chế thứ hai: "so two server instances can't double-sell a seat (the in-memory semaphore only guards one process)". Nó thêm `InvoiceTicket.IsActive` và một filtered unique index trên các dòng `(ShowTimeId, RoomId, SeatId)` đang hoạt động (`IX_InvoiceTicket_ActiveSeat`, `cinemabe/sql/create_db.sql:723`).
- Một vi phạm index được chuyển thành `SeatUnavailableException` và hiển thị là "One or more selected seats were just booked by someone else." sau khi transaction rollback.

## Quyết định

Hai tầng với hai nhiệm vụ khác nhau:

1. Một khóa tham khảo trong bộ nhớ tiến trình, thời hạn 8 phút (nâng từ 5 ngày 2026-12-21), không được gia hạn bằng cách khóa lại (`SeatLockRegistry._seatLockTtl`), tối đa 20 khóa mỗi người dùng và 30 yêu cầu khóa mỗi phút mỗi người dùng, chỉ người dùng đã đăng nhập mới lấy được, cộng với một `SemaphoreSlim` cho mỗi cặp suất chiếu-phòng để tuần tự hóa thao tác kiểm tra-rồi-chèn trong một tiến trình. Nó cải thiện trải nghiệm nhưng không bảo đảm gì giữa các instance.
2. Một unique index trong cơ sở dữ liệu trên các vé đang hoạt động. Đây là bảo đảm duy nhất chống đặt trùng ghế giữa các instance.

**Lý do (đã được tác giả xác nhận):** khóa tham khảo chỉ để người xem thấy trực tiếp các ghế đang bị giữ, nên nó cần nhanh và được đẩy qua SignalR, không cần bền vững. Tính đúng đắn đến từ unique index trong cơ sở dữ liệu, nên việc mất khóa khi khởi động lại không thể gây bán trùng ghế. Mô hình triển khai dự kiến là một instance server duy nhất; nếu có nhiều instance thì chỉ phần hiển thị ghế đang giữ theo thời gian thực là khác nhau.

## Hệ quả

- Tính đúng đắn không phụ thuộc vào khóa; mất khóa chỉ khiến việc đặt vé thất bại muộn, với thông báo "just booked".
- Một khóa hết hạn bị loại bỏ khi đọc hoặc bởi đợt quét một phút của `PendingBookingReaper` (đợt quét này phát `SeatUnlocked`), nên một ghế giữ cũ hiển thị tối đa khoảng một phút (`business-rules.md` mục 1).
- Trong triển khai nhiều instance, khóa sẽ không được chia sẻ, nên người xem trên các instance khác nhau sẽ không thấy các ghế giữ của nhau. Index vẫn ngăn được việc bán trùng.
- Một đơn đặt vé chưa thanh toán giữ ghế 15 phút (30 phút khi việc thanh toán đã bắt đầu) cho đến khi reaper hủy, đây là một bộ đếm thời gian riêng dựa trên DB (`PendingBookingReaper.cs:14-15`).
- Lỗi `5901ccf` (xem `docs/en/05-process/ai-usage-log.md`) đã vá ba lỗ hổng trong chính khóa: không thực thi khi thiếu `ConnectionId`, gia hạn bằng cách khóa lại, và phát sai thông báo mở khóa.

## Các phương án đã cân nhắc

- **Chỉ dùng khóa trong tiến trình.** Đây là trạng thái cho đến `333e8d8`, commit nói rằng semaphore trong bộ nhớ "only guards one process"; index cơ sở dữ liệu được thêm để bù phần đó.
- **Khóa phân tán hoặc cache dùng chung (Redis, `IDistributedCache`).** Không có gì như vậy trong backend (`business-rules.md` mục 1). Lý do (đã xác nhận): nó thêm hạ tầng phải chạy và vận hành cho một tính năng mà tính đúng đắn vốn đã dựa vào index của cơ sở dữ liệu.
- **Chỉ khóa bằng cơ sở dữ liệu, không có khóa tham khảo.** Không thấy trong repository. Lý do (đã xác nhận): chỉ dùng cơ sở dữ liệu thì ngăn được đặt trùng nhưng không cho phản hồi trực tiếp trên sơ đồ ghế, đó là lý do khóa tham khảo tồn tại.
