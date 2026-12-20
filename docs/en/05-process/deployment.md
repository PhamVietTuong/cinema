# Deployment

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/deployment.md)

> Purpose: Build, environment, and pipeline facts that are actually verifiable from config in the repo.
> Sources: E:\cinema\docker-compose.yml, E:\cinema\.github\workflows\ci.yml, E:\cinema\CLAUDE.md, E:\cinema\README.md
> Last reviewed: 2026-12-15

## CI/CD pipeline: quality gates (`ci.yml`)

`.github/workflows/ci.yml` defines a GitHub Actions workflow (`name: CI`) triggered on PR to `master` or `staging` and on push to `master` or `staging`;
with these five jobs (there is no `e2e` job: it was removed on 2026-12-02, so run the Playwright suite in `e2e/` locally before pushing, see `docs/en/05-process/testing.md`):

| Job | What it does |
|---|---|
| `backend` | `dotnet build -c Release` on `Cinema.sln` (analyzers on via `cinemabe/Directory.Build.props`), the **analyzer warning ratchet**, the NuGet vulnerability audit, `dotnet test` on `Cinema.Business.Tests` (with coverage), `Cinema.Service.WebApiHost.Tests` and `Cinema.Service.WebApiHost.IntegrationTests` (against a `mssql/server:2022-latest` service container), the 73% `Cinema.Business` coverage ratchet, `backend-coverage` artifact. |
| `secrets` | gitleaks over the **full git history** with `.gitleaks.toml` (default rules + an allow-list of documented false positives). Blocking since 2026-12-06 (master's last run was clean). |
| `docker` | `docker build ./cinemabe` (build only, no push) so a broken Dockerfile fails the PR. |
| `frontend` | `npm ci --legacy-peer-deps`, `npm run lint:ci`, `npm audit --audit-level=high`, builds `CinemaLib`, `ng test` for all four projects, production builds of the three apps, `frontend-coverage` artifact. |
| `db-upgrade` (15 min) | `mssql/server:2022-latest` service; `cinemabe/sql/tests/run-upgrade-harness.sh` builds the OLD `create_db.sql` from git history (commit `3656d73`, needs `fetch-depth: 0`), seeds gift-card / child-ticket / consent rows, runs `upgrade_db.sql` twice and asserts the result, so the destructive guarded blocks are tested. |

### Ratchets (numbers may only go down)

| Gate | Baseline (2026-11-12) | Allowed growth | Where |
|---|---|---|---|
| ESLint warnings | 1,380 | none: `--max-warnings 1380` fails on any new warning | `cinemafe/package.json` `lint:ci`; lower the number whenever the count drops. Errors always fail. Top rules: 719 prefer-control-flow, 437 prefer-inject, 159 no-explicit-any, 60 prefer-standalone. |
| .NET analyzer warnings | 632 (compiler + analyzer codes CA/CS/IDE/SYSLIB, de-duplicated) | baseline + 5% (limit 663) | `.github/scripts/analyzer-baseline.txt`, checked by `.github/scripts/check-warnings.py`, which also fails when it parses no warnings and prints a notice when the count is below the baseline (lower the file). Top rules: CS8618 467, CA1725 37, CA1716 23, CA1305 21 (partial). CA1707 (593 xUnit `Method_Scenario_Expected` names) is switched off for `*Tests` projects in `cinemabe/.editorconfig`. |
| `Cinema.Business` line coverage | 73% (75.6% measured 2026-12-06) | none | `check-coverage.py` |

### Informational gates (do not fail the build yet)

| Gate | Current state | Flip to blocking when |
|---|---|---|
| NuGet audit (`dotnet list package --vulnerable --include-transitive`) | open: `Microsoft.AspNetCore.Http.Connections` 1.2.0 (High) and `Microsoft.AspNetCore.WebUtilities` 2.3.0 (Moderate), both transitive in the WebApiHost; the High finding is tracked in `_bmad-output/implementation-artifacts/deferred-work.md` | the report is clean: remove `continue-on-error` on the step |
| npm audit (`--audit-level=high`) | open: 67 advisories (25 high, 3 critical), mostly build/tooling transitives | exits 0: remove `continue-on-error` on the step |

### What is deliberately NOT done

- **No deploy or release job**: no image push, no deploy-to-environment step, no versioning/tagging. There is no deploy target in the repo.
- **No monitoring or alerting**: nothing watches the running API (health endpoint `/health` exists, nothing polls it), no error tracking, no log shipping, no alerts on failed payments or IPN errors.
- **No mass fix of the lint or analyzer backlog** - only ratcheted so it cannot grow.
- GitHub repository settings (branch protection) are not changed by the repo; see the recommendation in `workflow.md`.

## Staging on a Windows Server, without Docker

Domain: **`cinema-ute.ap.vn`** (BKNS, purchased 2026-12-19). HTTPS via Let's Encrypt (win-acme). No Docker on the server. Everything needed is in `deploy/windows/`; the full runbook is `deploy/windows/README.md`.

- `deploy/windows/setup-server.ps1`: one-time preparation (Windows 10 or Server; time zone `SE Asia Standard Time`, IIS with WebSockets, URL Rewrite, ARR, ASP.NET Core 9 Hosting Bundle, SQL Server Express, the `Cinema` database from `cinemabe/sql`, IIS sites, secrets on the app pool, OpenSSH, firewall, win-acme for HTTPS). Auto-detects Windows 10 vs Server for IIS installation.
- `.github/workflows/deploy.yml`: after a green `CI` run on `staging` (or by hand; `master` is reserved for production and is not deployed), builds a release (API publish, three Angular apps with `--base-href /`, `/admin/`, `/staff/`, SQL scripts) and installs it over SSH. Inactive until the repository variable `DEPLOY_ENABLED` is `true`. The job uses the GitHub environment `staging`, so each deploy shows as a deployment, and it tags `deploy-<release id>`.
- `deploy/windows/deploy-release.ps1`: extract, snapshot the live files to `C:\cinema\previous`, mirror the release into `C:\cinema\api` and `C:\cinema\web\*` (keeping `appsettings.Staging.json`, the API `web.config`, `logs`, `uploads`), health check, automatic rollback; keeps 2 releases; the database is upgraded by hand unless `-UpgradeDatabase` is passed (then it also backs up, 2 `.bak` kept, and runs `upgrade_db.sql`). `rollback.ps1 -Previous` or `-ReleaseId` restores by hand.
- `.github/workflows/uptime.yml`: probes `/health/ready` every 5 minutes and opens or closes an `incident` issue.
- Layout: CinemaUser at `https://cinema-ute.ap.vn/`, CinemaAdmin at `/admin/`, CinemaStaff at `/staff/`, the API behind the same domain through a reverse proxy for `/api`, `/hubs`, `/uploads`, `/seed-assets`, `/health`. The proxy strips the first `/api` (the apps call `/api/api/<Controller>/...` because `apiUrl` is `/api` and the generated clients add `/api/`), so the VNPay IPN URL is `https://cinema-ute.ap.vn/api/api/Payment/PaymentCallback?provider=VNPay`. The production `staffAppUrl` in CinemaAdmin is now `/staff`.
- Limits: one server, one API process. HTTPS is auto-renewed by win-acme. Scripts were syntax-checked and the pieces that run off a server were tested; the server steps have not run yet (see the README, section 7).

`docker-compose.yml` and `cinemabe/Dockerfile` still exist for local use, and the `docker` job still builds the image; they are not part of the server deployment.

## Local/dev stack: `docker-compose.yml`

```yaml
services:
  db:       # mssql/server:2022-latest, SA password hardcoded for dev, port 1433, healthcheck (sqlcmd SELECT 1)
  db-init:  # same image; waits for db healthy, creates DB if missing, runs create -> upgrade -> insert ONLY if the schema is absent
  api:      # build: ./cinemabe, depends_on db-init completing, port 5102:8080
```

`docker compose up -d` is the whole first-time setup. `db-init` records completion in a `dbo.__DbInit` marker table. Marker present: only the idempotent `upgrade_db.sql` runs.
No marker and no schema: create -> upgrade -> insert, then the marker is written last. No marker but the schema exists (legacy
volume or a failed earlier init): `create_db.sql` (which drops tables) is never run; only `upgrade_db.sql`, then the marker.
Every probe fails the container if `sqlcmd` fails (e.g. wrong password). A half-built database is reset with
`docker compose down -v`. The SA password is `${CINEMA_DB_PASSWORD}` (default: the dev value), used by `db`, `db-init` and `api`.
`Payments__EnableSandbox: "true"` is set for the local demo only (off by default outside Development).

The frontend apps are **not** part of `docker-compose.yml` — they're run separately with `ng serve`.

Notable values baked into `docker-compose.yml` (dev-only, explicitly commented as such):
- `JWT__Secret`: `"compose-dev-signing-key-not-for-production-change-me-1234567890"` — comment says
  "override for any real deployment."
- `AllowedOrigins__0`/`__1`/`__2`: `http://localhost:4202` (CinemaUser), `4201` (CinemaAdmin), `4203` (CinemaStaff).
- `cinemabe/Dockerfile`: multi-stage, `dotnet/sdk:9.0` publish (Release) -> `dotnet/aspnet:9.0` runtime, port 8080, `ENV TZ=Asia/Ho_Chi_Minh` (the container's time zone, matching `Business:TimeZoneId` in `docs/en/03-technical/configuration.md`); built by the CI `docker` job (no push). Logs go to `/app/logs/` (compose mounts the named volume `cinema-logs` there so they persist).

## Manual build/run commands (from CLAUDE.md, no CI/CD wrapper)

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

## Environments

Only two environment profiles are evidenced in the repo:

- **Local dev** — `appsettings.Development.json` (git-ignored, holds real connection
  string/JWT secret per developer machine) or `docker-compose.yml`'s hardcoded dev values.
- **CI** — `.github/workflows/ci.yml`'s throw-away SQL Server service password (`Cinema_CI_Pwd_123!`), used only for the duration of the `backend` and `db-upgrade` jobs.

- **Staging** — Windows 10 at `cinema-ute.ap.vn` (BKNS domain, purchased 2026-12-19). `ASPNETCORE_ENVIRONMENT=Staging`, VNPay **sandbox** (test card, no real money). HTTPS via Let's Encrypt. Secrets (connection string, JWT, OAuth, VNPay sandbox credentials) live in the git-ignored `appsettings.Staging.json` (template: `appsettings.Staging.example.json`); `ASPNETCORE_ENVIRONMENT=Staging` is set by `deploy/windows/web/api.web.config`. Never committed. Frontend is built with `ng build <App> --configuration staging` (`environment.staging.ts`; production uses `environment.prod.ts`). See `deploy/windows/README.md` and `deploy/huong-dan-deploy.html`.
- **Production** — same infrastructure, switch `ASPNETCORE_ENVIRONMENT=Production`, use real VNPay merchant credentials (`PayUrl` → `vnpayment.vn`), create `appsettings.Production.json` with production `PayUrl`. Requires a VNPay merchant contract.
