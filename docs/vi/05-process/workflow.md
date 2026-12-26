# Quy trình làm việc

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/workflow.md)

> Mục đích: Quy trình và cách làm việc của nhóm (sprint, review, các buổi họp).
> Nguồn: `AGENTS.md` (phần Git), `.github/workflows/ci.yml`. Nhịp sprint và các buổi review không thể suy ra từ repository.
> Rà soát lần cuối: 2026-11-12

## Quy trình Git (từ `AGENTS.md`)

- Chạy `git fetch` + `git pull` trước khi tạo branch; làm việc trên `feature/<name>`; merge vào `master` khi tính năng hoàn tất; hỏi xem có mở PR hay không sau khi xong một tính năng.
- Commit ở mỗi mốc biên dịch được, không gộp cả task thành một commit khổng lồ.
- Ảnh chụp màn hình sinh ra lưu vào `E:\cinema\.local\tasks`, log chạy/serve/QA lưu vào `E:\cinema\.local\logs` (cả hai đều bị git bỏ qua).

Cần chủ dự án cung cấp: nhịp sprint, các buổi review và ai là người duyệt merge (repository không ghi lại những điều này).

## Các cổng chất lượng mà một PR phải vượt qua

CI (`.github/workflows/ci.yml`) chạy build backend + test + analyzer ratchet, lint ratchet frontend + test + build,
build Docker image, gitleaks (chặn merge), và (chỉ mang tính thông tin) kiểm tra phụ thuộc. Xem `deployment.md` để biết các mức baseline.
Ratchet chỉ được giảm: khi một PR làm giảm số cảnh báo ESLint hoặc analyzer, hãy hạ baseline trong cùng PR đó
(`.github/scripts/analyzer-baseline.txt`). Frontend không còn ratchet nào — `lint:ci` không cho phép bất kỳ cảnh báo nào.

## Branch protection đề xuất cho `master` (là thiết lập của GitHub, repo không tự áp dụng)

- Yêu cầu pull request trước khi merge, với **1 review phê duyệt**.
- Yêu cầu các status check phải đạt: `Backend (build + test)`, `Frontend (lint + test + build)`,
  `Docker image (build only, no push)`. Check `E2E (Playwright)` không còn tồn tại (job đã bị xóa 2026-12-02): **hãy gỡ nó khỏi
  danh sách required checks của branch trên GitHub**, nếu không mọi pull request sẽ chờ mãi một status không bao giờ được báo. Thêm `Secret scan (gitleaks)` khi nó đã ở chế độ chặn.
- Yêu cầu branch phải cập nhật mới nhất trước khi merge; cấm force push và xóa branch.

## Chưa bao gồm

Release/deploy, giám sát (monitoring) và cảnh báo (alerting) chưa tồn tại (xem `deployment.md`).

## Liên quan
- Xem [[../../../CLAUDE.md]] để biết quy trình mặc định của AI coding agent (explorer → planner → code → tests → tester → reviewer) và quy ước git feature-branch của dự án này.
