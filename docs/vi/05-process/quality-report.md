# Báo cáo chất lượng code (bằng chứng TC2.4)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/quality-report.md)

> Mục đích: Các con số đo được về chất lượng code và chất lượng quy trình cho tiêu chí rubric về chất lượng code và quản lý chất lượng, kèm lệnh đã tạo ra từng con số.
> Nguồn: `git log`, `gh pr list`, lần chạy ESLint trên `cinemafe`, `.github/workflows/ci.yml`, `.github/scripts/analyzer-baseline.txt`, `.gitleaks.toml`, các lần chạy jscpd 4 được lưu trong `logs/` (bị git-ignore)
> Rà soát lần cuối: 2026-12-15

Các con số được đo ngày 2026-12-15 trên working tree của nhánh `feature/docs-code-sync-audit`. Chạy lại lệnh tương ứng để cập nhật một con số.

## 1. Lint và analyzer

| Chỉ số | Giá trị | Lệnh hoặc nguồn |
|---|---|---|
| Lỗi ESLint frontend | 0 | `cd cinemafe && npx eslint . -f json` |
| Cảnh báo ESLint frontend | 1378 trên khoảng 43.000 dòng code ứng dụng (khoảng 32 trên 1000 dòng); trần của CI là 1380 (`lint:ci`, `cinemafe/package.json`) | như trên |
| Cảnh báo analyzer backend | 632 trên khoảng 42.700 dòng C# (khoảng 15 trên 1000 dòng); CI fail khi tăng quá 5% (`.github/scripts/analyzer-baseline.txt`) | `ci.yml`, bước analyzer ratchet |
| Lỗi lint trên 1000 dòng | 0 (các cảnh báo là quy tắc style được giữ bằng ratchet: `prefer-control-flow`, nhãn a11y, `prefer-inject`) | báo cáo ESLint và analyzer |

Cảnh báo không phải lỗi, nhưng phần tồn đọng là có thật và được liệt kê là nợ D-01 trong [tech-debt.md](tech-debt.md).

## 2. Trùng lặp code (jscpd 4)

Cả hai lần chạy đều bao phủ `cinemafe/projects` và `cinemabe/Cinema`, loại trừ spec, NSwag client được sinh tự động, migration và stylesheet.

| Thiết lập | C# | TypeScript | Markup (HTML template) | Tổng |
|---|---|---|---|---|
| Tối thiểu 10 dòng và 100 token (gần với mặc định của SonarQube) | 0.7% | 2.97% | 13.93% | **3.48%** |
| Tối thiểu 8 dòng và 70 token (chặt hơn) | 1.48% | 5.85% | 16.34% | 5.21% |

Các HTML template là điểm yếu (bố cục danh sách và dialog tương tự nhau); xem nợ D-03.

## 3. Lịch sử git

| Chỉ số | Giá trị | Lệnh |
|---|---|---|
| Số tuần có ít nhất một commit | 25 trong 32 (78%), 2026-05-08 đến 2026-12-13 | `git log --no-merges --format=%ad --date=short` nhóm theo tuần |
| Các tuần không có commit | bắt đầu từ 2026-05-15, 06-05, 06-26, 07-31, 08-07, 08-14, 08-21 | như trên |
| Pull request đã merge | 131, PR đầu tiên ngày 2026-10-09 | `gh pr list --state merged` |
| PR đã merge có review GitHub được ghi nhận | 2 trong 131; 1 có comment | `gh pr list --state merged --json reviews,comments` |

Trước 2026-10-09, công việc được đưa thẳng lên các nhánh và `master` mà không qua pull request. `master` hiện chưa có branch protection (nợ D-02).

## 4. Secret và cấu hình

- `.gitleaks.toml` cùng job CI `secrets` quét toàn bộ lịch sử và chặn merge.
- `appsettings.Development.json` và `appsettings.Production.json` bị git-ignore; chuỗi kết nối và JWT secret lấy từ biến môi trường (`JWT__Secret`, `ConnectionStrings__CinemaDatabase`); ứng dụng từ chối khởi động khi khóa ký rỗng hoặc là giá trị mặc định.
- `docker-compose.yml` chứa các giá trị chỉ dùng cho dev, có ghi chú rõ như vậy.

## 5. Cấu trúc và tài liệu

- Bốn tầng backend được đánh số với quy tắc phụ thuộc được nêu rõ (ADR-0001) và một test cố định số lượng controller (ADR-0002).
- Quy ước: `AGENTS.md` và [coding-conventions.md](coding-conventions.md).
- Tài liệu bàn giao: `README.md` ở gốc, `cinemafe/README.md`, [deployment.md](deployment.md), các sơ đồ trong `docs/en/03-technical/diagrams.md`, và danh sách nợ trong [tech-debt.md](tech-debt.md).
