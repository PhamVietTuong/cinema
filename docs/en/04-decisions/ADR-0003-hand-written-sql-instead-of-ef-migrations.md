# ADR-0003: Schema changes are hand-written SQL scripts, not EF Core migrations

> 🌐 Language: English | [Tiếng Việt](../../vi/04-decisions/ADR-0003-hand-written-sql-instead-of-ef-migrations.md)

- **Date:** 2026-08-30 (`7065d9c` removes the last migration). Author to confirm that this is the decision date.
- **Status:** Accepted. The rationale and the alternatives were reviewed and confirmed by the author on 2026-12-15. The decision date above is taken from git and is not separately confirmed.

## Context

- On 2026-07-26 `fc55b29` adopted EF Core migrations with an `InitialBaseline`, because the two hand-written scripts "had to be kept in sync by hand" (its words). Both scripts were made to stamp `__EFMigrationsHistory` with the baseline.
- On 2026-08-30 `7065d9c` dropped the `RoomTypeThreeDSupport` migration and moved its two columns and data fixes into `create_db.sql`, `upgrade_db.sql` and `insert_db.sql`. The folder `cinemabe/Cinema/3-Data/Cinema.Data/Migrations/` now holds only the baseline and the model snapshot.
- `AGENTS.md` states the current rule: schema changes go by hand into `cinemabe/sql/create_db.sql` and `upgrade_db.sql`, applied directly to the dev DB; never `dotnet ef migrations add`.
- `create_db.sql` drops and recreates tables; `upgrade_db.sql` is written to be idempotent (`IF NOT EXISTS` guards). `docker-compose.yml` runs create, upgrade and seed only on an empty database, and a marker table `dbo.__DbInit` stops a restart from wiping data.

## Decision

The SQL scripts in `cinemabe/sql/` are the source of truth for the schema. The Fluent configurations in `Cinema.Data/Configurations/` describe the same model and are kept in sync by hand. New `DateTime` columns become SQL `datetime` through `CinemaContext.OnModelCreating`, not by per-column mapping.

**Rationale (confirmed by the author):** hand-written scripts give exact control over the schema: filtered indexes such as `IX_InvoiceTicket_ActiveSeat`, Vietnamese seed data, and an idempotent `upgrade_db.sql` that runs the same way in docker-compose and in CI. Migrations made those harder to express.

## Consequences

- `7065d9c` itself records a cost: the EF model snapshot no longer describes the two columns the scripts created, so a future `migrations add` would emit an `AddColumn` for columns that already exist and that diff would need deleting by hand.
- Every schema change touches two scripts plus the entity and its configuration, and must be applied to the dev database by hand. Nothing in CI checks that the scripts and the model agree. Open question: whether such a check is wanted.
- Database-only features such as the seat-uniqueness filtered index are plain SQL in the scripts (index `IX_InvoiceTicket_ActiveSeat` in `create_db.sql`).

## Alternatives considered

- **EF Core migrations.** Adopted on 2026-07-26 by `fc55b29` (with an `InitialBaseline` and the scripts stamping `__EFMigrationsHistory`), then abandoned for new changes by `7065d9c` on 2026-08-30. The baseline migration and snapshot are still in `Cinema.Data/Migrations/`.
- **Hand-written scripts only, the state before `fc55b29`.** It is the option chosen again; `fc55b29` records its known weakness ("had to be kept in sync by hand").
- Rationale for dropping migrations after a month (confirmed): the scripts were already needed for Docker and CI, and filtered indexes and seed data were awkward to express as migrations. Cost: two scripts plus the entity and configuration must be edited by hand for every change.
