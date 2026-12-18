# ADR-0002: Exactly three API controllers, enforced by a test

> 🌐 Language: English | [Tiếng Việt](../../vi/04-decisions/ADR-0002-exactly-three-controllers.md)

- **Date:** 2026-10-09 (consolidation merged by `52613ae`; guard test added by `30afff5` the same day). Author to confirm that this is the decision date.
- **Status:** Accepted. The rationale and the alternatives were reviewed and confirmed by the author on 2026-12-15. The decision date above is taken from git and is not separately confirmed.

## Context

- Before 2026-10-09 the host had further controllers for the staff tools. `14246b5` says "With Gate/BoxOffice/Operations/Workforce/StaffReport merged into CinemaController, there is no longer a standalone 'Staff' API group", and a series of commits (for example `74de767`, `25f1e14`) merged them into `CinemaController` on the branch `feature/single-cinema-controller`.
- After the merge, `9bec328` removed the separate staff Swagger document and `beb948c` regenerated the NSwag clients.
- `AGENTS.md` now says: only `CinemaController`, `IdentityController` and `PaymentController` may exist, and new endpoints go into `CinemaController` under a `#region <Area>`.
- `ControllerArchitectureTests.OnlyThreeControllersExist` and `EveryControllerIsInItsOwnSwaggerGroup` (`cinemabe/Cinema/1-Service/Cinema.Service.WebApiHost.Tests/ControllerArchitectureTests.cs`) fail the build if a fourth controller appears or a controller leaves its Swagger group (`cinema`, `identity`, `payment`).

## Decision

The API surface is three controllers, one per Swagger group and one NSwag client each. Staff, gate, box-office, operations and reporting endpoints live in `CinemaController` in `#region` blocks, gated by role constants such as `RoleNames.GateKeepers` and `RoleNames.Reporting`. Splitting `CinemaController` into partial files is also disallowed by `AGENTS.md`.

**Rationale (confirmed by the author):** grouping endpoints by area in `#region` blocks inside one controller gives each app exactly one generated client per Swagger group and fewer API documents, and one place to check authorization coverage. A test enforces the count.

## Consequences

- `CinemaController.cs` is a very large file (~90 admin-gated actions plus the role-composite regions, `docs/en/03-technical/architecture.md` section 5), with many `#region` blocks (the first is `#region Reviews`).
- A single authorization-coverage test can check every action (`ControllerAuthorizationCoverageTests`).
- The generated clients stay at three (`cinema`, `identity`, `payment`) and the frontend apps share the merged `CinemaServiceAgent` (`4bc7c3f`).
- Trade-off: `CinemaController.cs` is very large. It is accepted as the cost of keeping three clients and one authorization-coverage test; navigation relies on the `#region` blocks.

## Alternatives considered

- **One controller per area (the layout before 2026-10-09).** Separate staff controllers existed (Gate, BoxOffice, Operations, Workforce, StaffReport) and a standalone `staff` Swagger group with its own generated client. They were merged by `74de767`, `25f1e14` and the commits around them (PR `52613ae`) and the group was removed in `9bec328` and `14246b5`.
- **Splitting `CinemaController` into partial files.** Rejected by `AGENTS.md` ("never ... split `CinemaController` into partial files"). Rationale (confirmed): partial files only spread the same large class over several files, with no gain in separation and no change to the generated client.
