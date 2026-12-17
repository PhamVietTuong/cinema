# ADR-0003: Thay đổi schema là các script SQL viết tay, không dùng EF Core migrations

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md)

- **Ngày:** 2026-08-30 (`7065d9c` xóa migration cuối cùng). Tác giả cần xác nhận đây là ngày ra quyết định.
- **Trạng thái:** Đề xuất (bản nháp được dựng lại từ repository, chưa được tác giả xác nhận)

## Bối cảnh

- Ngày 2026-07-26, `fc55b29` áp dụng EF Core migrations với một `InitialBaseline`, vì hai script viết tay "had to be kept in sync by hand" (nguyên văn của commit). Cả hai script đều được sửa để ghi dấu baseline vào `__EFMigrationsHistory`.
- Ngày 2026-08-30, `7065d9c` bỏ migration `RoomTypeThreeDSupport` và chuyển hai cột cùng các bản sửa dữ liệu của nó vào `create_db.sql`, `upgrade_db.sql` và `insert_db.sql`. Thư mục `cinemabe/Cinema/3-Data/Cinema.Data/Migrations/` hiện chỉ còn baseline và model snapshot.
- `AGENTS.md` nêu quy tắc hiện hành: thay đổi schema được viết tay vào `cinemabe/sql/create_db.sql` và `upgrade_db.sql`, áp dụng trực tiếp lên DB dev; không bao giờ chạy `dotnet ef migrations add`.
- `create_db.sql` xóa và tạo lại các bảng; `upgrade_db.sql` được viết để idempotent (có các guard `IF NOT EXISTS`). `docker-compose.yml` chỉ chạy create, upgrade và seed trên cơ sở dữ liệu trống, và một bảng đánh dấu `dbo.__DbInit` ngăn việc khởi động lại xóa mất dữ liệu.

## Quyết định

Các script SQL trong `cinemabe/sql/` là nguồn sự thật của schema. Các cấu hình Fluent trong `Cinema.Data/Configurations/` mô tả cùng một model và được giữ đồng bộ bằng tay. Các cột `DateTime` mới trở thành SQL `datetime` thông qua `CinemaContext.OnModelCreating`, không qua ánh xạ theo từng cột.

Tác giả cần xác nhận: vì sao dự án rời bỏ migrations sau khi đã áp dụng chúng (thông điệp commit của `7065d9c` giải thích cách làm, không giải thích lý do).

## Hệ quả

- Bản thân `7065d9c` ghi nhận một chi phí: EF model snapshot không còn mô tả hai cột mà các script đã tạo, nên một lần `migrations add` trong tương lai sẽ sinh `AddColumn` cho các cột đã tồn tại và phần diff đó phải được xóa bằng tay.
- Mỗi thay đổi schema đụng tới hai script cộng với entity và cấu hình của nó, và phải được áp dụng vào cơ sở dữ liệu dev bằng tay. Không có gì trong CI kiểm tra việc các script và model khớp nhau. Tác giả cần xác nhận có muốn thêm kiểm tra hay không.
- Các tính năng chỉ có ở cơ sở dữ liệu như filtered index đảm bảo ghế duy nhất là SQL thuần trong các script (index `IX_InvoiceTicket_ActiveSeat` trong `create_db.sql`).

## Các phương án đã cân nhắc

- **EF Core migrations.** Được áp dụng ngày 2026-07-26 bởi `fc55b29` (cùng một `InitialBaseline` và các script ghi dấu `__EFMigrationsHistory`), rồi bị bỏ cho các thay đổi mới bởi `7065d9c` ngày 2026-08-30. Migration baseline và snapshot vẫn còn trong `Cinema.Data/Migrations/`.
- **Chỉ dùng script viết tay, trạng thái trước `fc55b29`.** Đây là phương án được chọn lại; `fc55b29` ghi nhận điểm yếu đã biết của nó ("had to be kept in sync by hand").
- Tác giả cần xác nhận: vì sao migrations bị bỏ sau một tháng, vì repository cho thấy cái gì đã thay đổi chứ không cho thấy lý do.
