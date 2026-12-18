# Technical debt register

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/tech-debt.md)

> Purpose: Known technical debt, each item with its risk and a plan, so a new maintainer can see what is deliberately unfinished.
> Sources: `docs/en/05-process/quality-report.md`, `docs/en/05-process/testing.md`, ADR-0001 to ADR-0008, `docs/en/00-overview/open-questions.md`, `.github/workflows/ci.yml`
> Last reviewed: 2026-12-15

Each item says what is wrong, why it matters and the intended fix. "Plan" is a direction, not a committed date: the owner sets priority.

| ID | Debt | Risk | Plan |
|---|---|---|---|
| D-01 | 1378 frontend ESLint warnings and 632 backend analyzer warnings, held down only by ratchets | Noise hides new problems; a11y label warnings are real accessibility gaps | Fix by rule: start with a11y labels, then `prefer-control-flow` (mechanical), then `prefer-inject`. Lower the ratchet number with each batch, never raise it |
| D-02 | `master` has no branch protection and only 2 of 131 merged PRs carry a recorded GitHub review | Unreviewed changes can reach `master` | Enable branch protection with a required review; post the `/code-review` result as a PR review for every new PR |
| D-03 | HTML templates duplicate about 14% of their lines (list and dialog layouts) | A fix has to be repeated in several templates | Extract shared `CinemaLib` components when a template is touched, as `AGENTS.md` already requires for UI used by two or more apps |
| D-04 | No test checks the layer dependency direction (ADR-0001) | A new upward project reference compiles without any test failing | Add an architecture test over the `.csproj` references, like the controller-count test |
| D-05 | CI does not check that the SQL scripts match the EF model, nor that the NSwag clients are current (ADR-0003, ADR-0006) | Schema or client drift is found late | Add a CI step that regenerates the clients and fails on a diff; add a script-versus-model smoke test |
| D-06 | Seat locks are process-local, so only one API instance is supported (ADR-0004) | Scaling out would lose the live seat-hold display (the DB index still prevents double sale) | Move the lock to a shared store only if more than one instance is ever needed |
| D-07 | Atomic status claims are tested only with mocks (ADR-0008, `testing.md` rule BR-PAY-03) | The conditional `UPDATE` is not proven against a real database | Add integration tests against the SQL Server container that the CI backend job already starts |
| D-08 | `CinemaController` is very large (ADR-0002) | Slow to navigate and review | Accepted cost of the three-controller rule; keep the `#region` structure tidy |
| D-09 | No `LICENSE` file at the repository root | Unclear terms of reuse | Owner to choose a licence |
| D-10 | No deployment target beyond local Docker and CI builds (`deployment.md`) | No staging environment to demonstrate | Publish the compose stack to a public staging host if one is available |
| D-11 | Unused columns and enum members left from removed features (see `history.md`: `Invoice.FoodStatus`, `RoleNames.StockApprovers`, reserved enum values) | Confusing to new readers | Remove in a dedicated schema change when it is safe for existing data |
