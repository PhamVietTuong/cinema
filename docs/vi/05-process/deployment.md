# Triển khai (Deployment)

> 🌐 Ngôn ngữ: Tiếng Việt | [English](../../en/05-process/deployment.md)

> Mục đích: Các thông tin về build, môi trường và pipeline thực sự kiểm chứng được từ cấu hình trong repo.
> Nguồn: E:\cinema\docker-compose.yml, E:\cinema\.github\workflows\ci.yml, E:\cinema\CLAUDE.md, E:\cinema\README.md
> Rà soát lần cuối: 2026-12-15

## Pipeline CI/CD: các cổng chất lượng (`ci.yml`)

`.github/workflows/ci.yml` định nghĩa một workflow GitHub Actions (`name: CI`) chạy khi có PR vào `master` và khi push vào `master` hoặc `staging`;
gồm năm job sau (không có job `e2e`: nó đã bị gỡ ngày 2026-12-02, nên hãy chạy bộ Playwright trong `e2e/` ở máy local trước khi push, xem `docs/en/05-process/testing.md`):

| Job | Công việc |
|---|---|
| `backend` | `dotnet build -c Release` trên `Cinema.sln` (bật analyzer qua `cinemabe/Directory.Build.props`), **ratchet cảnh báo analyzer**, kiểm toán lỗ hổng NuGet, `dotnet test` trên `Cinema.Business.Tests` (kèm coverage), `Cinema.Service.WebApiHost.Tests` và `Cinema.Service.WebApiHost.IntegrationTests` (chạy với một service container `mssql/server:2022-latest`), ratchet coverage 73% của `Cinema.Business`, artifact `backend-coverage`. |
| `secrets` | gitleaks quét **toàn bộ lịch sử git** với `.gitleaks.toml` (các luật mặc định + danh sách cho phép các false positive đã được ghi nhận). Chặn merge từ 2026-12-06 (lần chạy cuối trên master sạch). |
| `docker` | `docker build ./cinemabe` (chỉ build, không push) để Dockerfile hỏng làm fail PR. |
| `frontend` | `npm ci --legacy-peer-deps`, `npm run lint:ci`, `npm audit --audit-level=high`, build `CinemaLib`, `ng test` cho cả bốn project, build production ba app, artifact `frontend-coverage`. |
| `db-upgrade` (15 phút) | service `mssql/server:2022-latest`; `cinemabe/sql/tests/run-upgrade-harness.sh` dựng `create_db.sql` CŨ từ lịch sử git (commit `3656d73`, cần `fetch-depth: 0`), seed các dòng gift-card / vé trẻ em / consent, chạy `upgrade_db.sql` hai lần và kiểm tra kết quả, nhờ đó các khối có bảo vệ mang tính phá hủy được kiểm thử. |

### Ratchet (con số chỉ được giảm)

| Cổng | Mốc cơ sở (2026-11-12) | Mức tăng cho phép | Vị trí |
|---|---|---|---|
| Cảnh báo ESLint | 0 (27-12-2026; trước đây 1,380) | không: `--max-warnings 0` fail khi có bất kỳ cảnh báo hay lỗi nào | `lint:ci` trong `cinemafe/package.json`. Mọi luật đều ở mức `error`; toàn bộ tồn đọng mà cái trần này từng giữ (prefer-control-flow, prefer-inject, no-explicit-any, prefer-standalone, a11y) đã được xử lý hết. |
| Cảnh báo analyzer .NET | 632 (mã compiler + analyzer CA/CS/IDE/SYSLIB, đã khử trùng lặp) | mốc cơ sở + 5% (giới hạn 663) | `.github/scripts/analyzer-baseline.txt`, được kiểm tra bởi `.github/scripts/check-warnings.py`, script này cũng fail khi không parse được cảnh báo nào và in thông báo khi số lượng thấp hơn mốc cơ sở (hãy hạ file này). Các luật hàng đầu: CS8618 467, CA1725 37, CA1716 23, CA1305 21 (một phần). CA1707 (593 tên xUnit dạng `Method_Scenario_Expected`) bị tắt cho các project `*Tests` trong `cinemabe/.editorconfig`. |
| Line coverage của `Cinema.Business` | 73% (đo được 75.6% ngày 2026-12-06) | không | `check-coverage.py` |

### Các cổng chỉ để tham khảo (chưa làm fail build)

| Cổng | Trạng thái hiện tại | Chuyển sang chặn khi |
|---|---|---|
| Kiểm toán NuGet (`dotnet list package --vulnerable --include-transitive`) | đang mở: `Microsoft.AspNetCore.Http.Connections` 1.2.0 (High) và `Microsoft.AspNetCore.WebUtilities` 2.3.0 (Moderate), cả hai là phụ thuộc bắc cầu trong WebApiHost; phát hiện mức High được theo dõi trong `_bmad-output/implementation-artifacts/deferred-work.md` | báo cáo sạch: gỡ `continue-on-error` ở bước này |
| npm audit (`--audit-level=high`) | đang mở: 67 advisory (25 high, 3 critical), phần lớn là phụ thuộc bắc cầu của build/tooling | thoát với mã 0: gỡ `continue-on-error` ở bước này |

### Những gì cố ý KHÔNG làm

- **Không có job deploy hay release**: không push image, không có bước deploy lên môi trường, không có đánh phiên bản/gắn tag. Trong repo không có đích triển khai nào.
- **Không có giám sát hay cảnh báo**: không có gì theo dõi API đang chạy (endpoint health `/health` có nhưng không ai poll nó), không có theo dõi lỗi, không chuyển log đi nơi khác, không có cảnh báo khi thanh toán thất bại hay lỗi IPN.
- **Không sửa hàng loạt tồn đọng lint hay analyzer** - chỉ đặt ratchet để nó không thể tăng.
- Cài đặt repository GitHub (branch protection) không được repo thay đổi; xem khuyến nghị trong `workflow.md`.

## Staging trên Windows Server, không dùng Docker

Tên miền: **`cinema-ute.ap.vn`** (BKNS, mua ngày 2026-12-19). HTTPS qua Let's Encrypt (win-acme). Không dùng Docker trên server. Mọi thứ cần thiết nằm trong `deploy/windows/`; runbook đầy đủ là `deploy/windows/README.md`.

- `deploy/windows/setup-server.ps1`: chuẩn bị một lần (Windows 10 hoặc Server; múi giờ `SE Asia Standard Time`, IIS kèm WebSockets, URL Rewrite, ARR, ASP.NET Core 9 Hosting Bundle, SQL Server Express, cơ sở dữ liệu `Cinema` từ `cinemabe/sql`, các site IIS, secret trên app pool, OpenSSH, tường lửa, win-acme cho HTTPS). Tự nhận diện Windows 10 vs Server để cài IIS đúng cách.
- `.github/workflows/deploy.yml`: sau một lần chạy `CI` xanh trên `staging` (hoặc chạy tay; `master` dành cho production và không được deploy), build một bản release (publish API, ba ứng dụng Angular với `--base-href /`, `/admin/`, `/staff/`, các script SQL) và cài nó qua SSH. Không hoạt động cho tới khi biến repository `DEPLOY_ENABLED` là `true`. Job dùng GitHub environment `staging`, nên mỗi lần deploy hiện lên như một deployment, và nó gắn tag `deploy-<release id>`.
- `deploy/windows/deploy-release.ps1`: giải nén, chụp bản đang chạy vào `C:\cinema\previous`, mirror bản release vào `C:\cinema\api` và `C:\cinema\web\*` (giữ nguyên `appsettings.Staging.json`, `web.config` của API, `logs`, `uploads`), kiểm tra health, tự động rollback; giữ 2 bản release; nó không bao giờ đụng vào database (backup và chạy `upgrade_db.sql` bằng tay, xem `deploy/windows/README.md`). `rollback.ps1 -Previous` hoặc `-ReleaseId` khôi phục bằng tay.
- `.github/workflows/uptime.yml`: thăm dò `/health/ready` mỗi 5 phút và mở hoặc đóng một issue `incident`.
- Bố cục: CinemaUser ở `https://cinema-ute.ap.vn/`, CinemaAdmin ở `/admin/`, CinemaStaff ở `/staff/`, API nằm sau cùng domain đó qua một reverse proxy cho `/api`, `/hubs`, `/uploads`, `/seed-assets`, `/health`. Proxy bỏ đi `/api` đầu tiên (các ứng dụng gọi `/api/api/<Controller>/...` vì `apiUrl` là `/api` và các client sinh tự động thêm `/api/`), nên URL IPN của VNPay là `https://cinema-ute.ap.vn/api/api/Payment/PaymentCallback?provider=VNPay`. `staffAppUrl` production trong CinemaAdmin giờ là `/staff`.
- Giới hạn: một server, một tiến trình API. HTTPS được win-acme tự động gia hạn. Các script đã được kiểm tra cú pháp và những phần chạy được ngoài server đã được test; các bước trên server chưa được chạy (xem README, mục 7).

`docker-compose.yml` và `cinemabe/Dockerfile` vẫn còn để dùng ở máy local, và job `docker` vẫn build image; chúng không thuộc phần triển khai lên server.

## Stack local/dev: `docker-compose.yml`

```yaml
services:
  db:       # mssql/server:2022-latest, SA password hardcoded for dev, port 1433, healthcheck (sqlcmd SELECT 1)
  db-init:  # same image; waits for db healthy, creates DB if missing, runs create -> upgrade -> insert ONLY if the schema is absent
  api:      # build: ./cinemabe, depends_on db-init completing, port 5102:8080
```

`docker compose up -d` là toàn bộ thiết lập lần đầu. `db-init` ghi nhận việc hoàn tất trong bảng đánh dấu `dbo.__DbInit`. Có marker: chỉ chạy `upgrade_db.sql` (idempotent).
Không có marker và không có schema: create -> upgrade -> insert, rồi marker được ghi sau cùng. Không có marker nhưng schema đã tồn tại (volume cũ
hoặc một lần init trước đó bị lỗi): `create_db.sql` (script xóa bảng) không bao giờ được chạy; chỉ chạy `upgrade_db.sql`, rồi ghi marker.
Mọi bước dò (probe) đều làm container fail nếu `sqlcmd` lỗi (vd sai mật khẩu). Một cơ sở dữ liệu dựng dở được reset bằng
`docker compose down -v`. Mật khẩu SA là `${CINEMA_DB_PASSWORD}` (mặc định: giá trị dev), được dùng bởi `db`, `db-init` và `api`.
`Payments__EnableSandbox: "true"` chỉ được đặt cho bản demo local (mặc định tắt ngoài môi trường Development).

Các app frontend **không** nằm trong `docker-compose.yml` — chúng được chạy riêng bằng `ng serve`.

Các giá trị đáng chú ý được cài cứng trong `docker-compose.yml` (chỉ dành cho dev, có chú thích rõ):
- `JWT__Secret`: `"compose-dev-signing-key-not-for-production-change-me-1234567890"` — chú thích ghi
  "override for any real deployment."
- `AllowedOrigins__0`/`__1`/`__2`: `http://localhost:4202` (CinemaUser), `4201` (CinemaAdmin), `4203` (CinemaStaff).
- `cinemabe/Dockerfile`: nhiều giai đoạn, publish `dotnet/sdk:9.0` (Release) -> runtime `dotnet/aspnet:9.0`, cổng 8080, `ENV TZ=Asia/Ho_Chi_Minh` (múi giờ của container, khớp với `Business:TimeZoneId` trong `docs/en/03-technical/configuration.md`); được build bởi job `docker` của CI (không push). Log đi vào `/app/logs/` (compose gắn named volume `cinema-logs` vào đó để chúng được giữ lại).

## Lệnh build/chạy thủ công (từ CLAUDE.md, không có lớp bọc CI/CD)

Backend (`cinemabe/`):

```powershell
dotnet build Cinema.sln
dotnet run   --project Cinema/1-Service/Cinema.Service.WebApiHost   # http://localhost:5102, https://localhost:7068
dotnet test  Cinema/2-Business/Cinema.Business.Tests
dotnet run   --project Cinema/2-Business/Cinema.Business.Tests      # seed admin + user accounts
```

Frontend (`cinemafe/`):

```powershell
npm install
ng serve CinemaUser                  # http://localhost:4202
ng serve CinemaAdmin                 # http://localhost:4201
ng serve CinemaStaff                 # http://localhost:4203
ng build  CinemaUser --configuration production
ng build  CinemaLib                  # rebuild the library after changes
```

## Môi trường

Chỉ có hai profile môi trường được chứng thực trong repo:

- **Local dev** — `appsettings.Development.json` (bị git-ignore, chứa chuỗi kết nối/JWT secret thật theo từng máy lập trình viên) hoặc các giá trị dev cài cứng trong `docker-compose.yml`.
- **CI** — mật khẩu SQL Server dùng một lần trong `.github/workflows/ci.yml` (`Cinema_CI_Pwd_123!`), chỉ dùng trong thời gian chạy các job `backend` và `db-upgrade`.

- **Staging** — Windows 10 tại `cinema-ute.ap.vn` (tên miền BKNS, mua ngày 2026-12-19). `ASPNETCORE_ENVIRONMENT=Staging`, VNPay **sandbox** (thẻ test, không tiền thật). HTTPS qua Let's Encrypt. Secret (connection string, JWT, OAuth, VNPay sandbox) nằm trong `appsettings.Staging.json` (git-ignored; file mẫu `appsettings.Staging.example.json`); `ASPNETCORE_ENVIRONMENT=Staging` đặt bởi `deploy/windows/web/api.web.config`. Không bao giờ commit. Frontend build bằng `ng build <App> --configuration staging` (`environment.staging.ts`; production dùng `environment.prod.ts`). Xem `deploy/windows/README.md` và `deploy/huong-dan-deploy.html`.
- **Production** — cùng hạ tầng, đổi `ASPNETCORE_ENVIRONMENT=Production`, dùng VNPay merchant thật (`PayUrl` → `vnpayment.vn`), tạo `appsettings.Production.json` với `PayUrl` production. Cần hợp đồng merchant VNPay.
