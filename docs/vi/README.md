# Mục lục tài liệu (Documentation Index)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../en/README.md)

> Mục đích: Mục lục cơ sở tri thức của dự án — nghiệp vụ, sản phẩm và kỹ thuật.
> Nguồn: được tạo ngày 2026-11-01 từ `cinemabe/`, `cinemafe/`, `ROADMAP.md`, `AGENTS.md` (được `CLAUDE.md` import), `.github/workflows/ci.yml`, `docker-compose.yml`.
> Rà soát lần cuối: 2026-12-12

## Bắt đầu từ đây

Mới làm quen với dự án này (người hay AI)? Đọc theo thứ tự:
1. [`03-technical/codebase-map.md`](03-technical/codebase-map.md) — mọi thứ nằm ở đâu.
2. [`01-business/business-rules.md`](01-business/business-rules.md) — hệ thống thực thi những gì và vì sao.
3. [`03-technical/architecture.md`](03-technical/architecture.md) — backend được kết nối như thế nào.
4. [`00-overview/open-questions.md`](00-overview/open-questions.md) — các khoảng trống/sai lệch đã biết, để bạn không phải tự khám phá lại.

Các tài liệu trong `01-business/` là bản tham chiếu quy tắc nghiệp vụ đầy đủ của dự án — không phải bản tóm tắt trỏ đi nơi khác.

## 00-overview

| Tệp | Mô tả |
|---|---|
| [vision.md](00-overview/vision.md) | Tầm nhìn sản phẩm — cần chủ dự án bổ sung (không suy ra được từ mã). |
| [stakeholders.md](00-overview/stakeholders.md) | Các bên liên quan — cần chủ dự án bổ sung (không suy ra được từ mã). |
| [glossary.md](00-overview/glossary.md) | Thuật ngữ nghiệp vụ + kỹ thuật → ý nghĩa → đường dẫn mã. |
| [open-questions.md](00-overview/open-questions.md) | Mọi câu hỏi chưa giải quyết/sai lệch phát hiện được khi viết các tài liệu này. |

## 01-business

| Tệp | Mô tả |
|---|---|
| [requirements.md](01-business/requirements.md) | Mỗi loại người dùng hiện có thể làm gì, theo từng năng lực, cùng các yêu cầu phi chức năng được định lượng (mục 5) kèm nguồn file:line. |
| [requirements-spec.md](01-business/requirements-spec.md) | Đặc tả yêu cầu cho báo cáo môn Kiểm thử: 28 yêu cầu `REQ-01…28` có độ ưu tiên MoSCoW, 8 use case dạng văn bản (`UC-01…08`), bảng truy vết REQ → US → AC → test. |
| [user-stories.md](01-business/user-stories.md) | Nội dung tương tự dưới dạng 28 user story (`US-01` đến `US-29`, `US-24` không dùng) với tiêu chí chấp nhận Given/When/Then (`AC-nn.n`) trích dẫn test và mã. |
| [business-rules.md](01-business/business-rules.md) | Mọi quy tắc nghiệp vụ — kiểm tra hợp lệ, định giá, máy trạng thái, giới hạn — kèm trích dẫn nơi thực thi. |
| [roles-permissions.md](01-business/roles-permissions.md) | Mô hình 3 vai trò (Admin/Customer/TheaterStaff) và quyền của từng vai trò. |
| [market-research.md](01-business/market-research.md) | So sánh với các chuỗi rạp Việt Nam và các quy định pháp lý mà quy tắc nghiệp vụ tuân theo, mỗi mục có nguồn (`UNVERIFIED` nếu không đọc được). |
| [financial-plan.md](01-business/financial-plan.md) | Cần chủ dự án bổ sung (không suy ra được từ mã). |

## 02-product

| Tệp | Mô tả |
|---|---|
| [features.md](02-product/features.md) | Mọi tính năng đã triển khai theo từng ứng dụng, kèm trạng thái so với ROADMAP.md. |
| [roadmap.md](02-product/roadmap.md) | Những gì đã xong và các hạng mục ưu tiên còn mở. |
| [ui-ux-notes.md](02-product/ui-ux-notes.md) | Màn hình, route, luồng chính, các component dùng chung của CinemaLib. |

## 03-technical

| Tệp | Mô tả |
|---|---|
| [architecture.md](03-technical/architecture.md) | Phân tầng backend, luồng request, SignalR hub, dịch vụ nền. |
| [codebase-map.md](03-technical/codebase-map.md) | Thư mục/module → trách nhiệm, "cần sửa X thì sửa ở đâu". |
| [api-spec.md](03-technical/api-spec.md) | Mọi endpoint của 3 controller: route, xác thực, request/response, lỗi. |
| [database-schema.md](03-technical/database-schema.md) | Mọi entity EF Core: trường, ràng buộc, quan hệ, chỉ mục. |
| [integrations.md](03-technical/integrations.md) | Dịch vụ bên ngoài (Google/Facebook OAuth, VNPay, OMDb, thông báo). |
| [configuration.md](03-technical/configuration.md) | Mọi biến môi trường / khóa cấu hình, mục đích, bắt buộc/tùy chọn. |
| [tech-stack.md](03-technical/tech-stack.md) | Ngôn ngữ, framework, thư viện chính kèm phiên bản. |
| [diagrams.md](03-technical/diagrams.md) | Sơ đồ Mermaid: bối cảnh hệ thống, ERD, trình tự đặt vé → VNPay IPN → xác nhận, triển khai. |
| [scope-ticketing-and-concessions.md](03-technical/scope-ticketing-and-concessions.md) | Toàn bộ phạm vi lõi hiện tại trong một tài liệu: use case, bốn sequence, ERD theo phạm vi và đặc tả bảng cho bán vé online/quầy, chọn ghế, thanh toán, soát vé và bắp nước — kèm các bảo đảm về toàn vẹn/đồng thời/chống dùng lại vé và các khoảng trống so với phạm vi. |
| [drawio/cinema.drawio](../en/03-technical/drawio/cinema.drawio) | Sơ đồ hệ thống nguồn draw.io, 36 trang (mở bằng diagrams.net). |
| [drawio/png/](../en/03-technical/drawio/png/) | Chính 36 trang đó xuất ra PNG ở tỉ lệ 2x, mỗi trang một file, vừa khổ A4 ngang, dán thẳng vào Word hoặc slide. |

## 04-decisions

| Tệp | Mô tả |
|---|---|
| [template.md](04-decisions/template.md) | Mẫu ADR cho các quyết định kỹ thuật trong tương lai. |
| [ADR-0001](04-decisions/ADR-0001-four-layer-dependency-rule.md) | Bốn tầng backend đánh số, phụ thuộc chỉ hướng xuống. |
| [ADR-0002](04-decisions/ADR-0002-exactly-three-controllers.md) | Đúng ba API controller, được thực thi bằng một test. |
| [ADR-0003](04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md) | Thay đổi schema là các script SQL viết tay, không dùng EF Core migration. |
| [ADR-0004](04-decisions/ADR-0004-in-memory-seat-lock-plus-db-unique-index.md) | Khóa ghế tư vấn (advisory) trong bộ nhớ, chỉ mục duy nhất của cơ sở dữ liệu mới là bảo đảm thật sự. |
| [ADR-0005](04-decisions/ADR-0005-callback-authoritative-payments.md) | Chỉ callback server-to-server có chữ ký mới được đánh dấu hóa đơn Paid. |
| [ADR-0006](04-decisions/ADR-0006-generated-nswag-clients.md) | API client được NSwag sinh tự động, không bao giờ sửa tay. |
| [ADR-0007](04-decisions/ADR-0007-sandbox-gateway-gating.md) | Cổng thanh toán Sandbox chỉ tồn tại trong Development hoặc khi được bật tường minh. |
| [ADR-0008](04-decisions/ADR-0008-atomic-status-claims.md) | Các thay đổi trạng thái có tranh chấp là một câu lệnh UPDATE có điều kiện duy nhất. |

Các ADR là bản nháp được dựng lại từ repository; những gì chỉ tác giả mới xác nhận được đều được đánh dấu `Author to confirm`.

## 05-process

| Tệp | Mô tả |
|---|---|
| [workflow.md](05-process/workflow.md) | Quy trình Git (từ `AGENTS.md`) và các cổng chất lượng CI; chỉ cần chủ dự án bổ sung về nhịp sprint và các buổi review. |
| [coding-conventions.md](05-process/coding-conventions.md) | Các quy ước được thực thi + quan sát được (trích dẫn `CLAUDE.md`). |
| [testing.md](05-process/testing.md) | Framework test, cách chạy test, phạm vi bao phủ. |
| [ai-usage-log.md](05-process/ai-usage-log.md) | Công cụ và mô hình AI đã dùng, phạm vi, lỗi phát hiện trong mã do AI hỗ trợ kèm commit sửa, quy trình kiểm soát đầu ra, các module mà tác giả phải giải thích được. |
| [user-study/plan.md](../en/05-process/user-study/plan.md) | Thiết kế thực nghiệm với người dùng thật: nhóm đối tượng, tác vụ, chỉ số, phiếu SUS, phiếu quan sát, bảng dữ liệu trống, script `analyze.py` và chỉ mục bằng chứng từng buổi (`evidence-index.md`). Chưa có kết quả. Bộ này là một thư mục làm việc duy nhất trong `docs/en/05-process/user-study/`, không nhân bản sang `docs/vi/` (các phiếu cho người tham gia đã viết bằng tiếng Việt). |
| [quality-report.md](05-process/quality-report.md) | Số liệu đo được về lint, trùng lặp mã, lịch sử Git, quét secret, kèm lệnh đo cho từng mục. |
| [tech-debt.md](05-process/tech-debt.md) | Nợ kỹ thuật đã biết, rủi ro và kế hoạch xử lý từng mục. |
| [deployment.md](05-process/deployment.md) | Pipeline CI (`.github/workflows/ci.yml`), Docker Compose; hiện chưa có pipeline phát hành/triển khai. |
| [history.md](05-process/history.md) | Nhật ký công việc chỉ thêm vào (append-only), mới nhất trước: những gì đã bị gỡ hoặc thay đổi trong hệ thống, lý do, và pull request hoặc commit. Các tài liệu khác chỉ mô tả hệ thống hiện tại. |

## 06-meeting-notes

| Tệp | Mô tả |
|---|---|
| [README.md](06-meeting-notes/README.md) | Quy ước đặt tên cho biên bản họp sau này (`YYYY-MM-DD-meeting-topic.md`). Chưa ghi nhận biên bản nào. |

---

`docs/` được commit vào git (cơ sở tri thức sống). Chạy `/update-docs` sau mỗi phiên làm việc thay đổi mã hoặc logic nghiệp vụ để giữ tài liệu luôn cập nhật.
