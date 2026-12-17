# ADR-0001: Bốn tầng backend được đánh số, phụ thuộc chỉ hướng xuống dưới

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0001-four-layer-dependency-rule.md)

- **Ngày:** Tác giả cần xác nhận ngày ra quyết định. Bằng chứng đầu tiên trong git: `bdc6ab4` (2026-05-24, "backend init"), commit tạo các thư mục project `1-Service`, `2-Business`, `3-Data`, `4-Foundation`.
- **Trạng thái:** Đề xuất (bản nháp được dựng lại từ repository, chưa được tác giả xác nhận)

## Bối cảnh

- Backend (`cinemabe/Cinema.sln`) được chia thành bốn thư mục đánh số: `1-Service` (Web API host và các client sinh tự động), `2-Business` (managers, DTOs, contracts), `3-Data` (entities, stores, EF Core), `4-Foundation` (logging).
- `AGENTS.md` nêu quy tắc: không bao giờ tham chiếu tầng có số cao hơn từ tầng có số thấp hơn; DTO nằm trong `Cinema.Business.DTO`, entity nằm trong `Cinema.Data.Entities`.
- Có một ngoại lệ hẹp trong các file project: `Cinema.Data` tham chiếu `Cinema.Business.Contracts` (`cinemabe/Cinema/3-Data/Cinema.Data/Cinema.Data.csproj:5`) để tầng 3 có thể triển khai `ITokenService` (`JwtTokenService`). `docs/en/03-technical/architecture.md` mục 1 và 2 có ghi lại ngoại lệ này.
- Một lần tìm trong các test project vào 2026-11-12 không thấy test nào kiểm tra hướng tham chiếu giữa các project. Quy tắc này chỉ được giữ bởi chính các khai báo `ProjectReference` và bởi việc review.

## Quyết định

Hướng phụ thuộc là `1-Service` đến `2-Business` đến `3-Data` đến `4-Foundation`, và tầng thấp hơn không bao giờ tham chiếu tầng cao hơn. Code nghiệp vụ chỉ truy cập lưu trữ thông qua các interface store trong `Cinema.Data.Contracts`, và host ghép nối mọi thứ trong `Program.cs`.

Tác giả cần xác nhận: vì sao chọn cách phân tầng này (ví dụ khả năng test với store giả lập, như các unit test dùng Moq gợi ý, hoặc do yêu cầu của môn học). Repository không ghi lại lý do.

## Hệ quả

- Các manager được unit test với store giả lập và không cần cơ sở dữ liệu (`docs/en/05-process/testing.md`; chú thích trong CI ghi "no database required").
- Tham chiếu `Cinema.Data` tới `Cinema.Business.Contracts` là một lỗ hổng có chủ đích trong quy tắc nghiêm ngặt. Thêm một tham chiếu ngược lên tầng trên khác vẫn biên dịch được mà không test nào thất bại.
- Tác giả cần xác nhận: có nên thêm một architecture test cho hướng tham chiếu project hay không, giống như test đã có cho số lượng controller (ADR-0002).

## Các phương án đã cân nhắc

- **Cùng các project nhưng không có thư mục tầng đánh số.** Commit backend đầu tiên `bdc6ab4` đã chuyển các project có sẵn vào `1-Service` đến `4-Foundation` (commit hiển thị chúng dưới dạng đổi tên), nên bố cục không đánh số chính là thứ mà việc phân tầng đã thay thế. Tác giả cần xác nhận: vì sao bố cục đánh số được ưu tiên hơn.
- **Quy tắc một chiều nghiêm ngặt, không có ngoại lệ.** Không phải điều code đang làm: `Cinema.Data` tham chiếu `Cinema.Business.Contracts` cho `ITokenService` (`Cinema.Data.csproj:5`). Tác giả cần xác nhận: vì sao không chuyển `ITokenService` xuống tầng thấp hơn.

## Khoảng trống còn mở

- Không có test tự động nào kiểm tra hướng tham chiếu giữa các project, không như số lượng controller (ADR-0002). Điều này cũng được liệt kê trong các khoảng trống đã biết tại `docs/en/05-process/testing.md`.
