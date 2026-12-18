# ADR-0001: Four numbered backend layers, dependencies only point downward

> 🌐 Language: English | [Tiếng Việt](../../vi/04-decisions/ADR-0001-four-layer-dependency-rule.md)

- **Date:** Author to confirm the decision date. First evidence in git: `bdc6ab4` (2026-05-24, "backend init"), which creates the `1-Service`, `2-Business`, `3-Data`, `4-Foundation` project folders.
- **Status:** Accepted. The rationale and the alternatives were reviewed and confirmed by the author on 2026-12-15. The decision date above is taken from git and is not separately confirmed.

## Context

- The backend (`cinemabe/Cinema.sln`) is split into four numbered folders: `1-Service` (Web API host and generated clients), `2-Business` (managers, DTOs, contracts), `3-Data` (entities, stores, EF Core), `4-Foundation` (logging).
- `AGENTS.md` states the rule: never reference a higher-numbered layer from a lower one; DTOs stay in `Cinema.Business.DTO`, entities in `Cinema.Data.Entities`.
- One narrow exception exists in the project files: `Cinema.Data` references `Cinema.Business.Contracts` (`cinemabe/Cinema/3-Data/Cinema.Data/Cinema.Data.csproj:5`) so that layer 3 can implement `ITokenService` (`JwtTokenService`). `docs/en/03-technical/architecture.md` sections 1 and 2 record it.
- A search of the test projects on 2026-11-12 found no test that asserts the direction of project references. It is held in place by the `ProjectReference` entries themselves and by review.

## Decision

The dependency direction is `1-Service` to `2-Business` to `3-Data` to `4-Foundation`, and a lower layer never references a higher one. Business code reaches storage only through the store interfaces in `Cinema.Data.Contracts`, and the host composes everything in `Program.cs`.

**Rationale (confirmed by the author):** the layers separate the API host, the business rules and data access. Managers can be unit-tested with mocked stores and no database, and the storage technology can change without touching business logic.

## Consequences

- Managers are unit-tested with mocked stores and no database (`docs/en/05-process/testing.md`; the CI comment says "no database required").
- The `Cinema.Data` to `Cinema.Business.Contracts` reference is a deliberate hole in the strict rule. Adding another upward reference would compile without any test failing.
- Open question: whether to add an architecture test for the project-reference direction, as exists for the controller count (ADR-0002).

## Alternatives considered

- **The same projects without numbered layer folders.** The first backend commit `bdc6ab4` moved the existing projects into `1-Service` to `4-Foundation` (the commit shows them as renames), so an unnumbered layout is what the layering replaced. Rationale (confirmed): a single unlayered project mixes business rules with EF Core and controller code, so managers cannot be tested in isolation; the numbered folders make the allowed direction visible in the solution tree.
- **A strict one-way rule with no exception.** Not what the code does: `Cinema.Data` references `Cinema.Business.Contracts` for `ITokenService` (`Cinema.Data.csproj:5`). Trade-off: the exception is narrow (one interface, `ITokenService`) and was accepted rather than introducing another contract project; its cost is that no test stops a second upward reference.

## Open gap

- No automated test checks the project-reference direction, unlike the controller count (ADR-0002). It is also listed under the known gaps in `docs/en/05-process/testing.md`.
