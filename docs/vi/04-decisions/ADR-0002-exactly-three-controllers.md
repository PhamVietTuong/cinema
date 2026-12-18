# ADR-0002: Đúng ba API controller, được ép buộc bằng test

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0002-exactly-three-controllers.md)

- **Ngày:** 2026-10-09 (việc hợp nhất được merge bởi `52613ae`; test bảo vệ được thêm bởi `30afff5` cùng ngày). Tác giả cần xác nhận đây là ngày ra quyết định.
- **Trạng thái:** Đã chấp nhận. Lý do và các phương án thay thế đã được tác giả rà soát và xác nhận ngày 2026-12-15. Ngày ra quyết định ở trên được lấy từ git và chưa được xác nhận riêng.

## Bối cảnh

- Trước 2026-10-09, host có thêm các controller riêng cho công cụ nhân viên. `14246b5` ghi "With Gate/BoxOffice/Operations/Workforce/StaffReport merged into CinemaController, there is no longer a standalone 'Staff' API group", và một loạt commit (ví dụ `74de767`, `25f1e14`) đã gộp chúng vào `CinemaController` trên nhánh `feature/single-cinema-controller`.
- Sau khi gộp, `9bec328` gỡ tài liệu Swagger riêng của staff và `beb948c` sinh lại các client NSwag.
- `AGENTS.md` hiện quy định: chỉ `CinemaController`, `IdentityController` và `PaymentController` được tồn tại, và endpoint mới đặt vào `CinemaController` dưới một `#region <Area>`.
- `ControllerArchitectureTests.OnlyThreeControllersExist` và `EveryControllerIsInItsOwnSwaggerGroup` (`cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost.Tests/ControllerArchitectureTests.cs`) làm build thất bại nếu xuất hiện controller thứ tư hoặc một controller rời khỏi nhóm Swagger của nó (`cinema`, `identity`, `payment`).

## Quyết định

Bề mặt API gồm ba controller, mỗi controller một nhóm Swagger và một client NSwag. Các endpoint của nhân viên, soát vé, quầy vé, vận hành và báo cáo nằm trong `CinemaController` theo các khối `#region`, được kiểm soát bằng các hằng số vai trò như `RoleNames.GateKeepers` và `RoleNames.Reporting`. Việc tách `CinemaController` thành các partial file cũng bị `AGENTS.md` cấm.

**Lý do (đã được tác giả xác nhận):** gom các endpoint theo khu vực vào các khối `#region` trong một controller giúp mỗi ứng dụng có đúng một client sinh tự động cho mỗi nhóm Swagger, ít tài liệu API hơn, và một chỗ duy nhất để kiểm tra độ bao phủ phân quyền. Một test ép buộc số lượng controller.

## Hệ quả

- `CinemaController.cs` là một file rất lớn (~90 action dành riêng cho admin cộng với các region theo nhóm vai trò, `docs/en/03-technical/architecture.md` mục 5), với nhiều khối `#region` (khối đầu tiên là `#region Reviews`).
- Một test bao phủ phân quyền duy nhất có thể kiểm tra mọi action (`ControllerAuthorizationCoverageTests`).
- Các client sinh tự động giữ ở con số ba (`cinema`, `identity`, `payment`) và các ứng dụng frontend dùng chung `CinemaServiceAgent` đã gộp (`4bc7c3f`).
- Đánh đổi: `CinemaController.cs` rất lớn. Đây được chấp nhận là cái giá để giữ ba client và một test bao phủ phân quyền; việc điều hướng trong file dựa vào các khối `#region`.

## Các phương án đã cân nhắc

- **Một controller cho mỗi khu vực (bố cục trước 2026-10-09).** Từng có các controller riêng cho nhân viên (Gate, BoxOffice, Operations, Workforce, StaffReport) và một nhóm Swagger `staff` độc lập với client sinh tự động riêng. Chúng được gộp bởi `74de767`, `25f1e14` và các commit xung quanh (PR `52613ae`), còn nhóm này bị gỡ ở `9bec328` và `14246b5`.
- **Tách `CinemaController` thành các partial file.** Bị `AGENTS.md` bác bỏ ("never ... split `CinemaController` into partial files"). Lý do (đã xác nhận): partial file chỉ trải cùng một class lớn ra nhiều file, không tách bạch hơn được gì và không thay đổi client sinh tự động.
