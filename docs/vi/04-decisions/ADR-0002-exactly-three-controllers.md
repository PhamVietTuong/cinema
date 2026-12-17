# ADR-0002: Đúng ba API controller, được ép buộc bằng test

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/04-decisions/ADR-0002-exactly-three-controllers.md)

- **Ngày:** 2026-10-09 (việc hợp nhất được merge bởi `52613ae`; test bảo vệ được thêm bởi `30afff5` cùng ngày). Tác giả cần xác nhận đây là ngày ra quyết định.
- **Trạng thái:** Đề xuất (bản nháp được dựng lại từ repository, chưa được tác giả xác nhận)

## Bối cảnh

- Trước 2026-10-09, host có thêm các controller riêng cho công cụ nhân viên. `14246b5` ghi "With Gate/BoxOffice/Operations/Workforce/StaffReport merged into CinemaController, there is no longer a standalone 'Staff' API group", và một loạt commit (ví dụ `74de767`, `25f1e14`) đã gộp chúng vào `CinemaController` trên nhánh `feature/single-cinema-controller`.
- Sau khi gộp, `9bec328` gỡ tài liệu Swagger riêng của staff và `beb948c` sinh lại các client NSwag.
- `AGENTS.md` hiện quy định: chỉ `CinemaController`, `IdentityController` và `PaymentController` được tồn tại, và endpoint mới đặt vào `CinemaController` dưới một `#region <Area>`.
- `ControllerArchitectureTests.OnlyThreeControllersExist` và `EveryControllerIsInItsOwnSwaggerGroup` (`cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost.Tests/ControllerArchitectureTests.cs`) làm build thất bại nếu xuất hiện controller thứ tư hoặc một controller rời khỏi nhóm Swagger của nó (`cinema`, `identity`, `payment`).

## Quyết định

Bề mặt API gồm ba controller, mỗi controller một nhóm Swagger và một client NSwag. Các endpoint của nhân viên, soát vé, quầy vé, vận hành và báo cáo nằm trong `CinemaController` theo các khối `#region`, được kiểm soát bằng các hằng số vai trò như `RoleNames.GateKeepers` và `RoleNames.Reporting`. Việc tách `CinemaController` thành các partial file cũng bị `AGENTS.md` cấm.

Tác giả cần xác nhận: vì sao các controller của nhân viên được gộp lại (ví dụ một client sinh tự động cho ứng dụng nhân viên, ít tài liệu Swagger hơn, hoặc định tuyến đơn giản hơn).

## Hệ quả

- `CinemaController.cs` là một file rất lớn (~90 action dành riêng cho admin cộng với các region theo nhóm vai trò, `docs/en/03-technical/architecture.md` mục 5), với nhiều khối `#region` (khối đầu tiên là `#region Reviews`).
- Một test bao phủ phân quyền duy nhất có thể kiểm tra mọi action (`ControllerAuthorizationCoverageTests`).
- Các client sinh tự động giữ ở con số ba (`cinema`, `identity`, `payment`) và các ứng dụng frontend dùng chung `CinemaServiceAgent` đã gộp (`4bc7c3f`).
- Tác giả cần xác nhận: một controller rất lớn là chi phí được chấp nhận hay là nợ kỹ thuật đã biết.

## Các phương án đã cân nhắc

- **Một controller cho mỗi khu vực (bố cục trước 2026-10-09).** Từng có các controller riêng cho nhân viên (Gate, BoxOffice, Operations, Workforce, StaffReport) và một nhóm Swagger `staff` độc lập với client sinh tự động riêng. Chúng được gộp bởi `74de767`, `25f1e14` và các commit xung quanh (PR `52613ae`), còn nhóm này bị gỡ ở `9bec328` và `14246b5`.
- **Tách `CinemaController` thành các partial file.** Bị `AGENTS.md` bác bỏ ("never ... split `CinemaController` into partial files"). Tác giả cần xác nhận: vì sao partial file bị loại.
