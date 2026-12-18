# ADR-0006: Các API client được NSwag sinh tự động và không bao giờ sửa tay

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0006-generated-nswag-clients.md)

- **Ngày:** Tác giả cần xác nhận. Bằng chứng đầu tiên trong git: script sinh code có từ `bdc6ab4` (2026-05-24); các lần sinh lại xuất hiện xuyên suốt lịch sử (`git log --grep="NSwag"`).
- **Trạng thái:** Đã chấp nhận. Lý do và các phương án thay thế đã được tác giả rà soát và xác nhận ngày 2026-12-15. Ngày ra quyết định ở trên được lấy từ git và chưa được xác nhận riêng.

## Bối cảnh

- Backend phơi ra ba tài liệu OpenAPI, mỗi nhóm controller một tài liệu (`cinema`, `identity`, `payment`). `cinemabe/Cinema/1-Service/Cinema.Service.Clients/Generator/GenerateNswag.ps1` và ba file `*.nswag` sinh ra cả các client C# (`Cinema.Service.Clients/**`) lẫn các service Angular (`cinemafe/projects/CinemaLib/src/lib/services/*-http.service.ts`).
- `AGENTS.md`: không bao giờ sửa tay các file sinh tự động; sinh lại bằng script, chạy từ chính thư mục `Generator/` của nó và khi Web API host đã dừng, nếu không sẽ lỗi đường dẫn hoặc khóa file.
- Mỗi thay đổi hợp đồng đều kéo theo một commit sinh lại, ví dụ `30d81f5` (tích điểm theo rạp), `c546da0` (endpoint review/tìm kiếm), `ad67d30` (sau khi gỡ Cancel Booking).

## Quyết định

Frontend và mọi client .NET chỉ gọi API thông qua các client sinh tự động. Một thay đổi ở controller, DTO hoặc enum được đưa tới các client bằng việc sinh lại, trong một commit riêng `chore(...): regenerate NSwag clients`.

**Lý do (đã được tác giả xác nhận):** sinh code giữ hợp đồng Angular và C# đồng bộ với các controller, nên DTO và enum không phải gõ hai lần.

## Hệ quả

- Kiểu dữ liệu và giá trị enum ở frontend đến từ backend, nên một trường DTO bị đổi tên sẽ làm build Angular thất bại lúc biên dịch thay vì lúc chạy.
- Các file sinh tự động tạo ra diff lớn và phải được sinh lại mỗi khi endpoint hoặc DTO thay đổi; một client cũ sẽ gọi hợp đồng cũ. Không có gì trong CI sinh lại và so sánh chúng. Câu hỏi còn mở: có nên làm vậy hay không.
- Các bảng tra enum sang nhãn cho các enum sinh tự động được tập trung trong `cinema.model.ts` của `CinemaLib` (`AGENTS.md`).
- Việc sinh lại cần dừng host và một thư mục làm việc cụ thể, là một bước thủ công thêm.

## Các phương án đã cân nhắc

- **HTTP service và kiểu DTO viết tay trong từng ứng dụng.** Không thấy trong repository. Lý do (đã xác nhận): service viết tay nhanh hơn lúc đầu nhưng sẽ lệch khỏi các controller khi API thay đổi.
- **Một tài liệu và một client cho toàn bộ API.** Repository từng dùng một tài liệu `staff` riêng cho đến khi `14246b5` gỡ nó, và giữ `cinema`, `identity`, `payment` là các tài liệu riêng. Lý do (đã xác nhận): ba tài liệu tương ứng với ba controller và cho ra ba client nhỏ hơn.
