# Deploying to a Windows Server (no Docker)

Layout on the server, behind one IP address on port 80:

| URL | What | How |
|---|---|---|
| `http://<ip>/` | CinemaUser | IIS site `cinema-web`, folder `C:\cinema\current\web\user` |
| `http://<ip>/admin/` | CinemaAdmin | IIS application, built with `--base-href /admin/` |
| `http://<ip>/staff/` | CinemaStaff | IIS application, built with `--base-href /staff/` |
| `/api`, `/hubs`, `/uploads`, `/seed-assets`, `/health` | Web API | IIS site `cinema-api` on `127.0.0.1:5102` (in-process, ASP.NET Core 9), reached through a URL Rewrite + ARR reverse proxy (`/api/...` loses its first `/api`, see section 6) |
| SQL Server Express | database `Cinema` | same machine, local connections only, login `cinema_app` |

Everything the apps call is relative (`/api`, `/hubs`), so no frontend setting depends on the IP address.

## 1. Buy the server

- Windows Server 2022 (or 2019), 2 vCPU, **4 GB RAM or more** (SQL Server Express plus IIS plus the API), 40 GB disk, a fixed public IPv4.
- In the provider firewall allow inbound TCP 80 and 22 (SSH for deployments) and 3389 (remote desktop, ideally from your IP only). Do not open 1433.

## 2. Prepare it once

1. Remote-desktop in, open PowerShell as Administrator, copy the folder `deploy\windows` and `cinemabe\sql` to the server (for example to `C:\cinema\deploy` and `C:\cinema\sql`).
2. Run, with the public IP:
   `powershell -ExecutionPolicy Bypass -File C:\cinema\deploy\setup-server.ps1 -PublicHost <ip>`
   Add `-EnableSandboxPayments` for a demo or user-study server that has no VNPay account (the Sandbox gateway approves unsigned callbacks: never on a server that takes real money). Add `-VnPayTmnCode ... -VnPayHashSecret ...` for the VNPay sandbox or live credentials.
3. Save the secrets from `C:\cinema\secrets-DO-NOT-COMMIT.txt`, then delete the file.
4. Create an SSH key pair on your own machine (`ssh-keygen -t ed25519 -f cinema_deploy`). Put the public key in `C:\ProgramData\ssh\administrators_authorized_keys` on the server and fix its permissions: `icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"`.
5. Reboot once, then browse to `http://<ip>/`: IIS should answer (an empty site until the first deployment).

## 3. Connect GitHub

Repository **Settings > Secrets and variables > Actions**:

| Kind | Name | Value |
|---|---|---|
| Variable | `DEPLOY_ENABLED` | `true` |
| Variable | `DEPLOY_HOST` | the server IP |
| Variable | `DEPLOY_USER` | `Administrator` (or the account you set up SSH for) |
| Secret | `DEPLOY_SSH_KEY` | contents of the private key file `cinema_deploy` |

Create the environment **staging** under Settings > Environments (optionally with a required reviewer for a manual approval step).

From then on every green CI run on `master` triggers `.github/workflows/deploy.yml`, or run it by hand from the Actions tab (`workflow_dispatch`).

## 4. What a deployment does

1. Builds a release on GitHub: API (`dotnet publish`), the three Angular apps, `upgrade_db.sql`, the scripts. Release id `r<run>-<short sha>`.
2. Copies the zip to `C:\cinema\incoming` and runs `deploy-release.ps1`: extract to `C:\cinema\releases\<id>`, link uploads and logs from `C:\cinema\data`, back up the database to `C:\cinema\backups` (last 5 kept), run `upgrade_db.sql`, stop the app pool, repoint `C:\cinema\current` (a junction), start it, then check `/health/ready` and the site.
3. If the check fails the script restores the previous release by itself, checks that one is healthy too (and logs an error if not), and the workflow fails. Otherwise the workflow tags `deploy-<id>` and shows a deployment in the repository's Environments.
4. The 5 newest releases are kept, so a rollback is instant.

A rollback restores the program files only. If a release made a non-additive schema change, restore the newest `.bak` from `C:\cinema\backups` as well.

Manual rollback on the server: `powershell -File C:\cinema\deploy\rollback.ps1` lists releases, then `-ReleaseId r41-9f3c2ab` switches to one. The database upgrade scripts are additive and are not undone.

## 5. Monitoring

- `/health` (liveness) and `/health/ready` (includes the database) are served by the API.
- `.github/workflows/uptime.yml` probes `/health/ready` every 5 minutes (GitHub's minimum; runs can be delayed). A failure opens one `incident` issue, so GitHub e-mails the owner; recovery closes it.
- Logs: `C:\cinema\data\logs` (API, daily files), `C:\cinema\data\logs\deploy.log` and `releases.log` (deployments). IIS request logs are in `C:\inetpub\logs`.

## 6. Known limits

- **HTTP only.** An IP address cannot get a trusted certificate. Passwords and tokens travel unencrypted, so use this for a demo and a user study, not with real customers. Buy a domain and add a Let's Encrypt certificate (win-acme) before real use; then set `AllowedOrigins__0` to the https URL.
- VNPay must be able to call `http://<ip>/api/api/Payment/PaymentCallback?provider=VNPay`; set that IPN URL in the VNPay portal. The doubled `/api` is deliberate: the production apps use `apiUrl: '/api'` and the generated clients add `/api/<Controller>/...`, so `user.web.config` strips the first `/api` before proxying (`/api/api/Cinema/X` reaches the API as `/api/Cinema/X`). Google and Facebook sign-in need an https origin and are expected not to work on a bare IP.
- The API sits behind a loopback reverse proxy; `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true` (set by `setup-server.ps1`) makes it use the visitor's address from `X-Forwarded-For` for rate limiting and for VNPay. Re-running `setup-server.ps1` keeps existing IIS sites and leaves `Payments__EnableSandbox` unchanged unless you pass `-EnableSandboxPayments`.
- A single server and a single API process: the seat lock is process-local (ADR-0004).
- Production logging also writes EF Core SQL commands at Information level; lower `Serilog:MinimumLevel:Override:Microsoft.EntityFrameworkCore` before a long run to keep the disk from filling.

## 7. What was verified and what was not

Checked on a development machine on 2026-12-15: the PowerShell files parse; the SQL runner (UTF-8, `GO` batches, idempotent second run) created a scratch database with 43 tables and 387 movies and was dropped afterwards; the published API starts in `Production` from environment variables and answers `/health`, `/health/ready` and an API call with 200; the Angular apps build with `--base-href`; both workflows are valid YAML.

**Not run anywhere yet:** `setup-server.ps1` (Windows features, ARR, SQL Express install, IIS sites, OpenSSH), `deploy-release.ps1`, `rollback.ps1`, the IIS rewrite rules, SignalR through ARR, and the GitHub deploy job. Expect to fix small things on the first run; do it on the server, step by step, before the demo.
