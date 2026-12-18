# Sổ đăng ký nợ kỹ thuật

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/tech-debt.md)

> Mục đích: Các khoản nợ kỹ thuật đã biết, mỗi mục kèm rủi ro và kế hoạch, để người bảo trì mới thấy được phần nào được cố ý để dang dở.
> Nguồn: `docs/en/05-process/quality-report.md`, `docs/en/05-process/testing.md`, ADR-0001 đến ADR-0008, `docs/en/00-overview/open-questions.md`, `.github/workflows/ci.yml`
> Rà soát lần cuối: 2026-12-15

Mỗi mục nêu điều gì sai, vì sao nó quan trọng và cách sửa dự kiến. "Kế hoạch" là một hướng đi, không phải một mốc thời gian đã cam kết: chủ dự án đặt mức ưu tiên.

| ID | Nợ | Rủi ro | Kế hoạch |
|---|---|---|---|
| D-01 | 1378 cảnh báo ESLint frontend và 632 cảnh báo analyzer backend, chỉ được kìm lại bằng ratchet | Nhiễu che khuất các vấn đề mới; cảnh báo nhãn a11y là những thiếu sót thật về khả năng tiếp cận | Sửa theo từng quy tắc: bắt đầu với nhãn a11y, rồi `prefer-control-flow` (sửa cơ học), rồi `prefer-inject`. Hạ con số ratchet sau mỗi đợt, không bao giờ nâng lên |
| D-02 | `master` không có branch protection và chỉ 2 trong 131 PR đã merge có review GitHub được ghi nhận | Thay đổi chưa được review có thể vào `master` | Bật branch protection với yêu cầu review; đăng kết quả `/code-review` thành một PR review cho mọi PR mới |
| D-03 | Các HTML template trùng lặp khoảng 14% số dòng (bố cục danh sách và dialog) | Một bản sửa phải lặp lại ở nhiều template | Tách thành component dùng chung trong `CinemaLib` khi một template được động đến, như `AGENTS.md` đã yêu cầu cho UI dùng bởi hai ứng dụng trở lên |
| D-04 | Không có test nào kiểm tra chiều phụ thuộc giữa các tầng (ADR-0001) | Một tham chiếu project mới theo chiều ngược lên vẫn compile mà không có test nào fail | Thêm một architecture test trên các tham chiếu `.csproj`, giống test đếm số controller |
| D-05 | CI không kiểm tra rằng các script SQL khớp với EF model, cũng không kiểm tra NSwag client có cập nhật hay không (ADR-0003, ADR-0006) | Sai lệch schema hoặc client bị phát hiện muộn | Thêm một bước CI sinh lại client và fail khi có diff; thêm một smoke test so sánh script với model |
| D-06 | Khóa ghế là cục bộ theo tiến trình, nên chỉ hỗ trợ một instance API (ADR-0004) | Khi scale out sẽ mất hiển thị giữ ghế trực tiếp (index của DB vẫn ngăn bán trùng) | Chỉ chuyển khóa sang một kho dùng chung nếu thực sự cần nhiều hơn một instance |
| D-07 | Các claim trạng thái nguyên tử chỉ được test bằng mock (ADR-0008, quy tắc BR-PAY-03 trong `testing.md`) | Câu `UPDATE` có điều kiện chưa được chứng minh trên database thật | Thêm integration test trên container SQL Server mà job backend của CI đã khởi động sẵn |
| D-08 | `CinemaController` rất lớn (ADR-0002) | Chậm khi điều hướng và review | Chi phí được chấp nhận của quy tắc ba controller; giữ cấu trúc `#region` gọn gàng |
| D-09 | Không có tệp `LICENSE` ở gốc repository | Điều khoản tái sử dụng không rõ ràng | Chủ dự án chọn một giấy phép |
| D-10 | Không có môi trường deploy nào ngoài Docker cục bộ và các bản build CI (`deployment.md`) | Không có môi trường staging để trình diễn | Đưa stack compose lên một host staging công khai nếu có |
| D-11 | Các cột và thành viên enum không dùng còn sót lại từ các tính năng đã gỡ bỏ (xem `history.md`: `Invoice.FoodStatus`, `RoleNames.StockApprovers`, các giá trị enum được giữ chỗ) | Gây khó hiểu cho người đọc mới | Gỡ bỏ trong một thay đổi schema riêng khi an toàn cho dữ liệu hiện có |
