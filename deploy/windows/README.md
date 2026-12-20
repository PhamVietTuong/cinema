# Deploying to a Windows Server (no Docker)

Domain: **`cinema-ute.ap.vn`** — HTTPS via Let's Encrypt (win-acme).

Layout on the server:

| URL | What | How |
|---|---|---|
| `https://cinema-ute.ap.vn/` | CinemaUser | IIS site `cinema-web`, folder `C:\cinema\web\user` |
| `https://cinema-ute.ap.vn/admin/` | CinemaAdmin | IIS application, built with `--base-href /admin/` |
| `https://cinema-ute.ap.vn/staff/` | CinemaStaff | IIS application, built with `--base-href /staff/` |
| `/api`, `/hubs`, `/uploads`, `/seed-assets`, `/health` | Web API | IIS site `cinema-api` on `127.0.0.1:5102` (in-process, ASP.NET Core 9), reached through a URL Rewrite + ARR reverse proxy (`/api/...` loses its first `/api`, see section 6) |
| SQL Server Express | database `Cinema` | same machine, local connections only, login `cinema_app` |

Everything the apps call is relative (`/api`, `/hubs`), so no frontend setting depends on the domain.

## 1. Buy the server and point the domain

- Windows 10 (or Windows Server 2022/2019), 2 vCPU, **4 GB RAM or more** (SQL Server Express plus IIS plus the API), 40 GB disk, a fixed public IPv4. Windows 10 IIS has a 10 concurrent connection limit (fine for demo/user study).
- In the provider firewall allow inbound TCP 80, 443 and 22 (SSH for deployments) and 3389 (remote desktop, ideally from your IP only). Do not open 1433.
- Point the domain `cinema-ute.ap.vn` to the server's public IP: add an **A record** in the BKNS DNS panel (`cinema-ute.ap.vn → <server IP>`). Wait for DNS propagation (check with `nslookup cinema-ute.ap.vn`).

## 2. Prepare it once

1. Remote-desktop in, open PowerShell as Administrator, copy the folder `deploy\windows` and `cinemabe\sql` to the server (for example to `C:\cinema\deploy` and `C:\cinema\sql`).
2. Run, with the domain:
   `powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\setup-server.ps1 -PublicHost cinema-ute.ap.vn`
   Add `-EnableSandboxPayments` for a demo or user-study server that has no VNPay account (the Sandbox gateway approves unsigned callbacks: never on a server that takes real money). Add `-VnPayTmnCode ... -VnPayHashSecret ...` for the VNPay sandbox or live credentials.
3. Save the secrets from `C:\cinema\secrets-DO-NOT-COMMIT.txt`, then delete the file.
4. **Set up HTTPS** (after DNS has propagated — `nslookup cinema-ute.ap.vn` returns the server IP):
   ```powershell
   & "C:\Program Files\win-acme\wacs.exe" --source manual --host cinema-ute.ap.vn --store certificatestore --installation iis --siteid 0 --accepttos --emailaddress admin@cinema-ute.ap.vn
   ```
   win-acme gets a Let's Encrypt certificate, binds it to the IIS site, and creates a scheduled task for auto-renewal (every 60 days). Verify: browse to `https://cinema-ute.ap.vn/` — the padlock should appear.
5. Create an SSH key pair on your own machine (`ssh-keygen -t ed25519 -f cinema_deploy`). Put the public key in `C:\ProgramData\ssh\administrators_authorized_keys` on the server and fix its permissions: `icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"`.
6. Reboot once, then browse to `https://cinema-ute.ap.vn/`: IIS should answer (an empty site until the first deployment).

## 3. Connect GitHub

Repository **Settings > Secrets and variables > Actions**:

| Kind | Name | Value |
|---|---|---|
| Variable | `DEPLOY_ENABLED` | `true` |
| Variable | `DEPLOY_HOST` | `cinema-ute.ap.vn` |
| Variable | `DEPLOY_USER` | `Administrator` (or the account you set up SSH for) |
| Secret | `DEPLOY_SSH_KEY` | contents of the private key file `cinema_deploy` |

Create the environment **staging** under Settings > Environments (optionally with a required reviewer for a manual approval step).

From then on every green CI run on `staging` triggers `.github/workflows/deploy.yml`, or run it by hand from the Actions tab (`workflow_dispatch`).

## 4. What a deployment does

1. Builds a release on GitHub: API (`dotnet publish`), the three Angular apps, `upgrade_db.sql`, the scripts. Release id `r<run>-<short sha>`.
2. Copies the zip to `C:\cinema\incoming` and runs `deploy-release.ps1`: extract to `C:\cinema\releases\<id>` (the zip in `incoming` is deleted right after, also when the deploy fails), stop the app pool, snapshot the live files into `C:\cinema\previous`, mirror the release into the live folders `C:\cinema\api` and `C:\cinema\web\*` (never touching `appsettings.Staging.json`, the API `web.config`, `logs` and `uploads`), start the pool, then check `/health/ready` and the site. The database is **never touched** by a deploy (see "Upgrading the database by hand").
3. If the check fails the script restores the snapshot by itself, checks that it is healthy too (and logs an error if not), and the workflow fails. Otherwise the workflow tags `deploy-<id>` and shows a deployment in the repository's Environments.
4. The 2 newest releases are kept under `C:\cinema\releases`, plus the `previous` snapshot, so a rollback is instant.

A rollback restores the program files only. If a release made a non-additive schema change, restore the backup you took by hand before upgrading as well.

Manual rollback on the server: `powershell -File C:\cinema\deploy\rollback.ps1` lists what can be restored; `-Previous` restores the snapshot taken before the last deploy, `-ReleaseId r41-9f3c2ab` restores one of the kept releases. The database upgrade scripts are additive and are not undone.

### Upgrading the database by hand

The deploy never changes the schema on its own (the `cinema_app` login has no rights to create or restore databases, and `upgrade_db.sql` can delete legacy data). When a release changes `cinemabe/sql/upgrade_db.sql`, do this on the server **before** deploying, as an administrator:

1. Back up (the commands create `C:\cinema\backups` if it is missing and let the SQL Server service write to it; run them one line at a time):
   ```powershell
   New-Item -ItemType Directory -Force C:\cinema\backups | Out-Null
   icacls C:\cinema\backups /grant 'NT SERVICE\MSSQL$SQLEXPRESS:(OI)(CI)M'
   sqlcmd -S .\SQLEXPRESS -E -C -b -Q "BACKUP DATABASE [Cinema] TO DISK = N'C:\cinema\backups\Cinema-before-upgrade.bak' WITH INIT"
   ```
   `-C` trusts the server certificate (ODBC Driver 18 refuses the self-signed one otherwise). `WITH INIT` overwrites the previous file of that name, so rename it first if you want to keep it.
2. Copy the new `upgrade_db.sql` to `C:\cinema\sql` and run it: `sqlcmd -S .\SQLEXPRESS -E -C -d Cinema -f 65001 -b -i C:\cinema\sql\upgrade_db.sql` (the script is idempotent; `-b` stops at the first error).
3. Deploy. If the new code needs a column that is missing, the health check fails and the files roll back.

## 5. Monitoring

- `/health` (liveness) and `/health/ready` (includes the database) are served by the API.
- `.github/workflows/uptime.yml` probes `/health/ready` every 5 minutes (GitHub's minimum; runs can be delayed). A failure opens one `incident` issue, so GitHub e-mails the owner; recovery closes it.
- Logs: `C:\cinema\data\logs` (API, daily files), `C:\cinema\data\logs\deploy.log` and `releases.log` (deployments). IIS request logs are in `C:\inetpub\logs`.

## 6. Known limits

- **HTTPS via Let's Encrypt** (win-acme, auto-renewed). `AllowedOrigins__0` is `https://cinema-ute.ap.vn`. IIS should have an HTTP→HTTPS redirect rule (win-acme adds one by default; verify that `http://cinema-ute.ap.vn` redirects to `https://`).
- VNPay must be able to call `https://cinema-ute.ap.vn/api/api/Payment/PaymentCallback?provider=VNPay`; set that IPN URL in the VNPay portal. The doubled `/api` is deliberate: the production apps use `apiUrl: '/api'` and the generated clients add `/api/<Controller>/...`, so `user.web.config` strips the first `/api` before proxying (`/api/api/Cinema/X` reaches the API as `/api/Cinema/X`). Google and Facebook sign-in now work with the HTTPS origin.
- The API sits behind a loopback reverse proxy; `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true` (set by `setup-server.ps1`) makes it use the visitor's address from `X-Forwarded-For` for rate limiting and for VNPay. Re-running `setup-server.ps1` keeps existing IIS sites and leaves `Payments__EnableSandbox` unchanged unless you pass `-EnableSandboxPayments`.
- A single server and a single API process: the seat lock is process-local (ADR-0004).
- Production logging also writes EF Core SQL commands at Information level; lower `Serilog:MinimumLevel:Override:Microsoft.EntityFrameworkCore` before a long run to keep the disk from filling.

## 7. What was verified and what was not

Checked on a development machine on 2026-12-15: the PowerShell files parse; the SQL runner (UTF-8, `GO` batches, idempotent second run) created a scratch database with 43 tables and 387 movies and was dropped afterwards; the published API starts in `Production` from environment variables and answers `/health`, `/health/ready` and an API call with 200; the Angular apps build with `--base-href`; both workflows are valid YAML.

**Not run anywhere yet:** `setup-server.ps1` (Windows features, ARR, SQL Express install, IIS sites, OpenSSH), `deploy-release.ps1`, `rollback.ps1`, the IIS rewrite rules, SignalR through ARR, and the GitHub deploy job. Expect to fix small things on the first run; do it on the server, step by step, before the demo.
