# Documentation Index

> 🌐 Language: English | [Tiếng Việt](../vi/README.md)

> Purpose: Index of this project's knowledge base — business, product, and technical.
> Sources: generated 2026-11-01 from `cinemabe/`, `cinemafe/`, `ROADMAP.md`, `AGENTS.md` (imported by `CLAUDE.md`), `.github/workflows/ci.yml`, `docker-compose.yml`.
> Last reviewed: 2026-12-12

## Start here

New to this project (human or AI)? Read, in order:
1. [`03-technical/codebase-map.md`](03-technical/codebase-map.md) — where things live.
2. [`01-business/business-rules.md`](01-business/business-rules.md) — what the system enforces and why.
3. [`03-technical/architecture.md`](03-technical/architecture.md) — how the backend is wired.
4. [`00-overview/open-questions.md`](00-overview/open-questions.md) — known gaps/discrepancies, so you don't rediscover them.

The `01-business/` docs are the complete business-rule reference for this project — not a summary pointing elsewhere.

## 00-overview

| File | Description |
|---|---|
| [vision.md](00-overview/vision.md) | Product vision — owner input needed (not derivable from code). |
| [stakeholders.md](00-overview/stakeholders.md) | Who's involved — owner input needed (not derivable from code). |
| [glossary.md](00-overview/glossary.md) | Domain + technical terms → meaning → code path. |
| [open-questions.md](00-overview/open-questions.md) | All unresolved questions/discrepancies found while writing these docs. |

## 01-business

| File | Description |
|---|---|
| [requirements.md](01-business/requirements.md) | What each user type can currently do, by capability, plus quantified non-functional requirements (section 5) with file:line sources. |
| [requirements-spec.md](01-business/requirements-spec.md) | Requirements specification for the Software Testing course report: 28 requirements `REQ-01…28` with MoSCoW priority, 8 textual use cases (`UC-01…08`), and a REQ → US → AC → test traceability table. |
| [user-stories.md](01-business/user-stories.md) | The same, as 28 user stories (`US-01` to `US-29`, `US-24` unused) with Given/When/Then acceptance criteria (`AC-nn.n`) citing tests and code. |
| [business-rules.md](01-business/business-rules.md) | Every business rule — validations, pricing, state machines, limits — with enforcement citations. |
| [roles-permissions.md](01-business/roles-permissions.md) | The 3-role model (Admin/Customer/TheaterStaff) and what each can do. |
| [market-research.md](01-business/market-research.md) | Benchmarks against Vietnamese chains and the legal rules the business rules follow, each with its source (`UNVERIFIED` where it could not be read). |
| [financial-plan.md](01-business/financial-plan.md) | Owner input needed (not derivable from code). |

## 02-product

| File | Description |
|---|---|
| [features.md](02-product/features.md) | Every implemented feature per app, with status vs. ROADMAP.md. |
| [roadmap.md](02-product/roadmap.md) | What is done and the open priority items. |
| [ui-ux-notes.md](02-product/ui-ux-notes.md) | Screens, routes, key flows, shared CinemaLib components. |

## 03-technical

| File | Description |
|---|---|
| [architecture.md](03-technical/architecture.md) | Backend layering, request flow, SignalR hubs, background services. |
| [codebase-map.md](03-technical/codebase-map.md) | Folder/module → responsibility, "where to change X." |
| [api-spec.md](03-technical/api-spec.md) | Every endpoint on the 3 controllers: route, auth, request/response, errors. |
| [database-schema.md](03-technical/database-schema.md) | Every EF Core entity: fields, constraints, relationships, indexes. |
| [integrations.md](03-technical/integrations.md) | External services (Google/Facebook OAuth, VNPay, OMDb, notifications). |
| [configuration.md](03-technical/configuration.md) | Every env var / config key, purpose, required/optional. |
| [tech-stack.md](03-technical/tech-stack.md) | Languages, frameworks, key libraries with versions. |
| [diagrams.md](03-technical/diagrams.md) | Mermaid diagrams: system context, ERD, booking to VNPay IPN to confirmation sequence, deployment. |
| [scope-ticketing-and-concessions.md](03-technical/scope-ticketing-and-concessions.md) | The current core scope in one dossier: use cases, four sequences, a scoped ERD and the table specification for online and counter ticket sales, seat selection, payment, gate scan and concessions — plus the integrity/concurrency/no-reuse guarantees and the gaps against that scope. |
| [drawio/cinema.drawio](03-technical/drawio/cinema.drawio) | draw.io source diagram of the system, 36 pages (open in diagrams.net). |
| [drawio/png/](03-technical/drawio/png/) | The same 36 pages exported as PNG at 2x, one file per page, each sized to fill a landscape A4, ready to drop into Word or slides. |

## 04-decisions

| File | Description |
|---|---|
| [template.md](04-decisions/template.md) | ADR template for future technical decisions. |
| [ADR-0001](04-decisions/ADR-0001-four-layer-dependency-rule.md) | Four numbered backend layers, dependencies only point downward. |
| [ADR-0002](04-decisions/ADR-0002-exactly-three-controllers.md) | Exactly three API controllers, enforced by a test. |
| [ADR-0003](04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md) | Schema changes are hand-written SQL scripts, not EF Core migrations. |
| [ADR-0004](04-decisions/ADR-0004-in-memory-seat-lock-plus-db-unique-index.md) | Advisory in-memory seat lock, database unique index as the real guarantee. |
| [ADR-0005](04-decisions/ADR-0005-callback-authoritative-payments.md) | Only the signed server-to-server callback can mark an invoice Paid. |
| [ADR-0006](04-decisions/ADR-0006-generated-nswag-clients.md) | API clients are generated by NSwag, never edited by hand. |
| [ADR-0007](04-decisions/ADR-0007-sandbox-gateway-gating.md) | The Sandbox payment gateway exists only in Development or when explicitly enabled. |
| [ADR-0008](04-decisions/ADR-0008-atomic-status-claims.md) | Contended state changes are single conditional UPDATE statements. |

The ADRs are drafts reconstructed from the repository; each marks what only the author can confirm as `Author to confirm`.

## 05-process

| File | Description |
|---|---|
| [workflow.md](05-process/workflow.md) | Git workflow (from `AGENTS.md`) and CI quality gates; owner input needed only for sprint cadence and review ceremonies. |
| [coding-conventions.md](05-process/coding-conventions.md) | Enforced + observed conventions (cites `CLAUDE.md`). |
| [testing.md](05-process/testing.md) | Test frameworks, how to run tests, what's covered. |
| [ai-usage-log.md](05-process/ai-usage-log.md) | AI tools and models used, scope, defects caught in AI-assisted code with fixing commits, output-control process, modules the author must be able to explain. |
| [user-study/plan.md](05-process/user-study/plan.md) | User study design for the real-user experiment: groups, tasks, metrics, SUS form, observation sheet, empty data tables, the `analyze.py` script and the per-session evidence index (`evidence-index.md`). No results yet. The kit is one working folder, not mirrored in `docs/vi/` (its participant forms are already in Vietnamese). |
| [quality-report.md](05-process/quality-report.md) | Measured lint, duplication, Git-history, secret-scan numbers with the command for each. |
| [tech-debt.md](05-process/tech-debt.md) | Known technical debt, risk and plan per item. |
| [deployment.md](05-process/deployment.md) | CI pipeline (`.github/workflows/ci.yml`), Docker Compose; no release/deploy pipeline exists today. |
| [history.md](05-process/history.md) | Append-only work log, newest first: what was removed or changed in the system, why, and the pull request or commit. The other docs describe only the current system. |

## 06-meeting-notes

| File | Description |
|---|---|
| [README.md](06-meeting-notes/README.md) | Naming convention for future meeting notes (`YYYY-MM-DD-meeting-topic.md`). None recorded yet. |

---

`docs/` is committed to git (the living knowledge base). Run `/update-docs` after any session that changes code or business logic to keep it current.
