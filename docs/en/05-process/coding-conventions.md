# Coding Conventions

> 🌐 Language: English | [Tiếng Việt](../../vi/05-process/coding-conventions.md)

> Purpose: Enforced and observed coding conventions for the backend and frontend.
> Sources: E:\cinema\CLAUDE.md, E:\cinema\cinemabe\.editorconfig, E:\cinema\cinemafe\eslint.config.js, E:\cinema\cinemafe\.editorconfig, E:\cinema\cinemafe\.prettierrc
> Last reviewed: 2026-11-12

Most conventions in this repo are documented in `AGENTS.md` at the repo root (imported by `CLAUDE.md`). This page cites
those directly and adds what's enforced by config files that `CLAUDE.md` doesn't spell out.

## Already documented in CLAUDE.md (cited, not re-derived)

| Rule | Where in AGENTS.md |
|---|---|
| Always use block statements `{ }`, never one-liner control-flow bodies | "Policy" / "Conventions that differ from defaults" |
| Never add a 4th controller — stay at `CinemaController`, `IdentityController`, `PaymentController` | "Policy" / "Conventions that differ from defaults" |
| No partial controller files — one `CinemaController.cs` with `#region` blocks | "Policy" / "Conventions that differ from defaults" |
| Layer dependency direction — higher-numbered layers (`1-Service` > `2-Business` > `3-Data` > `4-Foundation`) must never reference a higher-numbered layer from a lower one (sole exception: `Cinema.Data` -> `Cinema.Business.Contracts` for `ITokenService`, ADR-0001) | "Policy" |
| Controllers use try/catch + `LogProvider.Current` pattern (`{GetType().Name}.{Method} being awakened…` on entry, `Fatal` on exception, `StatusCode(500, e.Message)`) | "Policy" / "Conventions that differ from defaults" |
| All list/search endpoints take `PagingSearchDTO` in the body via POST, return `DefaultSearchResults<T>`; filters via `search.Filters.GetGuid("key")` etc. | "Policy" / "Conventions that differ from defaults" |
| Query efficiency: `AsNoTracking()` on reads, avoid N+1, project columns, filter/count/page at the DB | "Conventions that differ from defaults" |
| Don't hand-edit NSwag-generated files (`Cinema.Service.Clients/**`, `*-http.service.ts`) | "Policy" / "Conventions that differ from defaults" |
| Datetime mapping — new entities pick up SQL `datetime` (not `datetime2`) automatically | "Conventions that differ from defaults" |
| Schema changes go through hand-edited `create_db.sql`/`upgrade_db.sql`, never `dotnet ef migrations add` (user memory rule, consistent with current repo practice) | — (memory rule; also noted in root `CLAUDE.md`) |
| Use `nameof(X)` instead of a hand-typed string literal when the string is meant to match a type/class/method name (user memory rule) | — |
| NSwag enum→label lookups belong in `CinemaLib`'s `cinema.model.ts`, never inline in a feature component (user memory rule) | — |
| Shared UI used by 2+ Angular apps belongs in one configurable `CinemaLib` component, never copy-pasted (user memory rule) | — |
| Single shared `AuditLog` table for all logging needs, never a new table per feature | "Policy" / "Conventions that differ from defaults" |

## From `.editorconfig` (`cinemabe/.editorconfig`) — not mentioned in CLAUDE.md

```ini
root = true
[*]
charset = utf-8
end_of_line = crlf
insert_final_newline = true
trim_trailing_whitespace = true
indent_style = space

[*.cs]
indent_size = 4
csharp_style_namespace_declarations = file_scoped:suggestion
csharp_style_var_when_type_is_apparent = true:suggestion
dotnet_sort_system_directives_first = true
dotnet_style_require_accessibility_modifiers = for_non_interface_members:suggestion

[*.{json,yml,yaml,csproj,props}]
indent_size = 2

[*.sql]
indent_size = 4

# last section of the real file (excerpt): xUnit names are Method_Scenario_Expected
[**/*Tests/**.cs]
dotnet_diagnostic.CA1707.severity = none
```

- Line endings are **CRLF**, UTF-8, with a trailing newline and trailing whitespace trimmed, repo-wide.
- C# files: 4-space indent, **file-scoped namespaces** preferred, `var` preferred when the type is
  apparent from the right-hand side, `System.*` usings sorted first, explicit accessibility
  modifiers required on non-interface members.
- JSON/YAML/csproj/props: 2-space indent. SQL: 4-space indent.

Frontend formatting: `cinemafe/.editorconfig` sets UTF-8, 2-space indent, final newline and trimmed trailing whitespace for all files, single quotes for `*.ts` (plus the IntelliJ `ij_typescript_use_double_quotes = false` hint), and switches off the line-length limit and whitespace trimming for `*.md`. `cinemafe/.prettierrc` sets `printWidth` 100, `singleQuote` true and the `angular` parser for `*.html`. `prettier` is a devDependency (`cinemafe/package.json`) but no npm script or CI step runs it, so both files act as IDE/editor settings; CI enforces only ESLint (below).

## From `cinemafe/eslint.config.js` — not mentioned in CLAUDE.md

- Flat config (`tseslint.config(...)`), extends `eslint:recommended`, `typescript-eslint:recommended`,
  and `angular-eslint` (`tsRecommended` for `.ts`, `templateRecommended` + `templateAccessibility`
  for `.html`).
- Ignored entirely: `dist/**`, `out-tsc/**`, `coverage/**`, `node_modules/**`, `.angular/**`, `**/*.spec.ts`.
- Also ignored (generated, never hand-edited): `projects/CinemaLib/src/lib/services/*-http.service.ts`
  (NSwag) and `projects/CinemaLib/src/lib/svg/**` (icon barrel from `npm run generate-icons`).
- Component/directive selector prefixes are enforced: `app`, `cl`, `staff` (components, kebab-case) and
  `app`, `cl`, `staff`, `cinema` (attribute directives, camelCase; `cinema` covers the legacy `cinemaDragScroll` and `cinemaThousands`).
- **Severity policy** (explicit comment in the file): linting was introduced against an existing
  codebase with a large backlog of pre-existing violations (current per-rule counts are in `deployment.md`'s quality-gates table; the counts in the file's own comment are stale). Rules that were driven to zero are `error`; rules with
  a backlog that is "a refactor of its own" are kept at `warn` so CI stays meaningful without being
  permanently red:
  - `warn`: `@angular-eslint/template/prefer-control-flow` (`*ngIf`/`*ngFor` → `@if`/`@for`),
    `@angular-eslint/template/label-has-associated-control` (a11y),
    `@angular-eslint/prefer-inject` (constructor DI → `inject()`),
    `@typescript-eslint/no-explicit-any` (leaned on at the NSwag/store boundary),
    `@angular-eslint/prefer-standalone` (both app shells are `standalone: false` by design),
    `@angular-eslint/template/click-events-have-key-events`,
    `@angular-eslint/template/interactive-supports-focus`,
    `@angular-eslint/template/no-negated-async` (7 hits — rewrite isn't behaviorally equivalent
    everywhere; see the file's comment).
  - `error`: everything else in the extended rule sets, plus `@typescript-eslint/no-unused-vars`
    (with `argsIgnorePattern`/`varsIgnorePattern: '^_'`, `caughtErrors: 'none'`, `ignoreRestSiblings: true`
    to allow `const { secret, ...rest } = obj`).
  - Every rule is now an `error`: the backlog those warn-level rules once held (1,378 warnings at its peak) was cleared in full,
    so nothing in the workspace is allowed to warn.
- One scoped exception, written out in `eslint.config.js`: `@angular-eslint/prefer-standalone` is `off` for
  `projects/CinemaAdmin/src/app/features/modules/**`. Those pages are declared by `OverviewModule`,
  `TheatersModule`, `ShowTimesModule`, `OperationsModule` and `CatalogAdminModule` so that `SharedModule` is named once and every page inherits it;
  standalone has no equivalent, since a standalone component reads only its own `imports`. The rule stays on
  for the app shells, CinemaUser, CinemaStaff and CinemaLib, which are standalone and must remain so.
- CI (`.github/workflows/ci.yml`) runs `npm run lint:ci` (`eslint . --max-warnings 0`): any violation at all fails the build.
  A rule that turns noisy is a conversation about the rule — reintroducing a `--max-warnings` budget is how the backlog came back last time.

See the Frontend formatting paragraph above for `cinemafe/.editorconfig` and `cinemafe/.prettierrc`.
