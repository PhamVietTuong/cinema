# Code quality report (TC2.4 evidence)

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/quality-report.md)

> Purpose: Measured code-quality and process-quality numbers for the rubric criterion on code quality and quality management, with the command that produced each number.
> Sources: `git log`, `gh pr list`, `cinemafe` ESLint run, `.github/workflows/ci.yml`, `.github/scripts/analyzer-baseline.txt`, `.gitleaks.toml`, jscpd 4 runs saved in `logs/` (git-ignored)
> Last reviewed: 2026-12-15

Numbers were measured on 2026-12-15 at the working tree of branch `feature/docs-code-sync-audit`. Re-run the command to refresh a number.

## 1. Lint and analyzers

| Measure | Value | Command or source |
|---|---|---|
| Frontend ESLint errors | 0 | `cd cinemafe && npx eslint . -f json` |
| Frontend ESLint warnings | 1378 over about 43,000 lines of app code (about 32 per 1000); the CI ceiling is 1380 (`lint:ci`, `cinemafe/package.json`) | same |
| Backend analyzer warnings | 632 over about 42,700 lines of C# (about 15 per 1000); CI fails above 5% growth (`.github/scripts/analyzer-baseline.txt`) | `ci.yml`, analyzer ratchet step |
| Lint errors per 1000 lines | 0 (warnings are style rules kept as a ratchet: `prefer-control-flow`, a11y labels, `prefer-inject`) | ESLint and analyzer reports |

Warnings are not errors, but the backlog is real and is listed as debt D-01 in [tech-debt.md](tech-debt.md).

## 2. Duplication (jscpd 4)

Both runs cover `cinemafe/projects` and `cinemabe/Cinema`, excluding specs, generated NSwag clients, migrations and stylesheets.

| Setting | C# | TypeScript | Markup (HTML templates) | Total |
|---|---|---|---|---|
| Minimum 10 lines and 100 tokens (close to SonarQube defaults) | 0.7% | 2.97% | 13.93% | **3.48%** |
| Minimum 8 lines and 70 tokens (stricter) | 1.48% | 5.85% | 16.34% | 5.21% |

The HTML templates are the weak spot (similar list and dialog layouts); see debt D-03.

## 3. Git history

| Measure | Value | Command |
|---|---|---|
| Weeks with at least one commit | 25 of 32 (78%), 2026-05-08 to 2026-12-13 | `git log --no-merges --format=%ad --date=short` grouped by week |
| Weeks without a commit | starting 2026-05-15, 06-05, 06-26, 07-31, 08-07, 08-14, 08-21 | same |
| Merged pull requests | 131, first on 2026-10-09 | `gh pr list --state merged` |
| Merged PRs with a recorded GitHub review | 2 of 131; 1 with a comment | `gh pr list --state merged --json reviews,comments` |

Before 2026-10-09 work went straight to branches and `master` without pull requests. `master` has no branch protection yet (debt D-02).

## 4. Secrets and configuration

- `.gitleaks.toml` plus the `secrets` CI job scan the full history and block the merge.
- `appsettings.Development.json` and `appsettings.Production.json` are git-ignored; connection strings and the JWT secret come from environment variables (`JWT__Secret`, `ConnectionStrings__CinemaDatabase`); the app refuses to start with an empty or default signing key.
- `docker-compose.yml` contains dev-only values, commented as such.

## 5. Structure and documentation

- Four numbered backend layers with a stated dependency rule (ADR-0001) and a test that fixes the controller count (ADR-0002).
- Conventions: `AGENTS.md` and [coding-conventions.md](coding-conventions.md).
- Hand-over documents: root `README.md`, `cinemafe/README.md`, [deployment.md](deployment.md), the diagrams in `docs/en/03-technical/diagrams.md`, and the debt list in [tech-debt.md](tech-debt.md).
