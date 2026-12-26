# Agent Instructions

## Core Principles

- Do not preserve backward compatibility. Remove obsolete paths instead of adding compatibility layers, fallbacks, or migrations.
- Choose the simplest implementation that fully meets the current requirements. Avoid speculative abstractions, configuration, and indirection.
- Grow the system in layers. Start from the smallest version that works end to end, and add each new capability on top of a product that already works. Never trade a working product for unfinished complexity.
- Keep components modular and concerns clearly separated.
- Prefer established, well-maintained libraries when they reduce overall complexity or improve reliability. Do not reimplement common functionality without a clear reason.
- Lean on the dependencies already in the project before writing your own implementation or adding packages. Do not assume a library lacks a capability without checking its documentation and types.
- Make architectural decisions for the long term. Do not accept a stopgap that only works for now and is meant to be replaced later.

## Docs Map

Each contract has a single source of truth. Read the relevant document before changing behavior, and update it when a contract changes.

- [docs/product.md](docs/product.md) — audience, LR/PS downstream workflow, product boundaries, and runtime-environment boundaries
- [docs/architecture.md](docs/architecture.md) — process boundaries, package topology, platform isolation, and frontend structure
- [docs/technology.md](docs/technology.md) — stack choices, verification targets, decision log, and alternatives
- [docs/testing.md](docs/testing.md) — Go and frontend unit, E2E, and benchmark layout, linters, and commands
- [docs/roadmap.md](docs/roadmap.md) — current status and thin vertical slices (`S1`–`S6`, plus deferred `S7+`)
- [docs/ideas.md](docs/ideas.md) — deferred and unrefined ideas outside the active roadmap
- [docs/spec/database.md](docs/spec/database.md) — per-library SQLite DSN/pragmas, `001_init.sql` schema, FTS5 `trigram` search, and migration rules
- [docs/spec/storage-and-media.md](docs/spec/storage-and-media.md) — multi-library layout, two-phase scanner state machine, ignore list, `internal/media` interfaces, previews, export, and watermarks/EXIF frames
- [docs/spec/public-api.md](docs/spec/public-api.md) — deferred (`S7+`) `folio-server` HTTP API contract
- [DESIGN.md](DESIGN.md) — Folio Design System specification, tokens, layouts, component rules, and motion guardrails

## Commands

> **Fresh workspace**: `frontend/embed.go` requires `frontend/dist/`. Run `pnpm --dir frontend install` and `wails3 task common:build:frontend` before `go vet ./...`, `go test ./...`, or building `cmd/folio`.

- `wails3 dev` — run desktop app with hot reload
- `wails3 task build` — build desktop binary in `bin/`
- `wails3 task build:server` / `wails3 task run:server` — build or run deferred public server (`CGO_ENABLED=0`)
- `wails3 task check` — frontend format/lint/typecheck/tests, `go vet`, `golangci-lint`, `go test` (`unit`, `e2e`, and `bench` compile check), and `folio-server` dependency boundary check
- `wails3 task lint` — run frontend `vp check` and `golangci-lint`
- `wails3 task test` / `wails3 task test:unit` / `wails3 task test:e2e` — run separated unit and E2E suites across Go and frontend
- `wails3 task bench` / `wails3 task bench:go` / `wails3 task bench:frontend` — compile/run Go benchmarks (`./tests/bench/...`) and frontend benchmarks (`*.bench.ts`)
- `CGO_ENABLED=0 go test -tags purego ./tests/unit/... ./tests/e2e/...` — run Go unit/integration tests (`-tags purego` is required by Wails v3 `buildguard` under `CGO_ENABLED=0`)
- `wails3 task common:generate:bindings` — regenerate `frontend/bindings/` after changing exposed Wails Go service methods
- `wails3 task sqlc:generate` — regenerate SQL query code via `tools/go.mod` after changing `sqlc` schemas or queries

## Package Topology & Import Boundaries

```text
cmd/folio/             thin desktop entrypoint (flag parsing + desktop.Run)
cmd/folio-server/      [deferred S7+] read-only HTTP server
internal/              flat domain packages; never create common, util, or core
  ├── desktop/         [writer] Wails v3 runtime, multi-service bindings, typed events, thumbs HTTP, native/
  ├── store/           [shared] SQLite access, migrations, sqlc queries, search/filter builder
  ├── library/         [writer] multi-library registry, root management, two-phase scanner
  ├── media/           [writer] platform-isolated decode, metadata extraction, and encoding
  ├── export/          [writer] pure-Go multi-format export, watermarks, and EXIF frames
  └── publish/         [writer, deferred S7+] public derivatives and OS service lifecycle
tests/                 separated Go test and benchmark suites (zero `*_test.go` in `cmd/` or `internal/`)
  ├── testkit/         shared fixtures and purego Darwin test helpers
  ├── unit/            external `_test` unit suites mirroring `internal/`
  ├── e2e/             multi-service library lifecycle, curation, export, and media pipeline flows
  └── bench/           Go 1.24+ `b.Loop()` microbenchmarks mirroring `internal/`
frontend/              Wails desktop UI (SolidJS + Panda CSS in theme/ and src/{app,ui,stores,features,platform,lib,devtools}/) + embed.go + tests/{setup,unit,e2e,bench}/
build/                 Wails build assets and platform Taskfiles
```

- `cmd/folio-server` may import only `internal/store` and the Go standard library. Never import `internal/desktop`, `internal/library`, `internal/media`, `internal/export`, `internal/publish`, `folio/frontend`, or `wailsapp` into `cmd/folio-server`.
- Production code never imports `folio/tests/...` or `@tests/*`. Cross-feature frontend imports must go through feature `index.ts` barrels (`@/features/<slice>`).

## Hard Constraints

- **`CGO_ENABLED=0`** for every Go binary. Desktop builds use the Wails `purego` tag. Never add a dependency that requires cgo.
- **Generated code is read-only**: never edit `frontend/bindings/`, `frontend/styled-system/`, or `sqlc` generated files.
- **Strict design tokens**: frontend styles use Panda tokens from `frontend/panda.config.ts` and `frontend/theme/` only (`strictTokens: true`). No raw colors, sizes, or spacing.
- **Strict frontend `kebab-case` & test isolation**: every file in `frontend/src/`, `frontend/theme/`, and `frontend/tests/` uses `kebab-case` (`xxx-yyy.zzz.ts`, enforced by Oxlint `unicorn/filename-case`). All tests and benchmarks live under `tests/` (Go) and `frontend/tests/` (frontend), never inside `cmd/`, `internal/`, or `frontend/src/`.
- **Forward-only SQLite migrations**: SQLite schema changes use numbered `00N_*.sql` migrations so user curation data persists; never modify committed migration files.

## Ask First

- Adding any Go or npm dependency (confirm `CGO_ENABLED=0`, license compatibility, and why existing deps do not suffice; `frontend/pnpm-workspace.yaml` enforces `minimumReleaseAge: 10080`).
- Adding or modifying database migrations.

## Always

- Verify APIs of Wails v3, SolidJS 2.0, `@kobalte/core`, Panda CSS, and Vite+ via `go doc` or `frontend/node_modules` instead of guessing.
- Regenerate Wails bindings after changing exposed Go methods and re-run `sqlc generate` after SQL changes.
- Run `wails3 task check` and `CGO_ENABLED=0 go test -tags purego ./...` after code changes and report exact results.
- Update `DESIGN.md` only when the design system itself changes (tokens, component rules, layouts, motion guardrails). Feature behavior and slice deliverables belong in `docs/roadmap.md` and `docs/spec/`, never in `DESIGN.md`.
- Keep `frontend/src/ui/` primitives generic: expose generic props and variants (such as `tone`, `size`, `variant`) and keep business logic, copy, and feature-specific composition in `frontend/src/features/`.
- Record dependency, library, and architecture decisions in the `docs/technology.md` Decision Log with the date, the choice, the reason, and the rejected alternatives.

## Never

- Use empty `catch` blocks or ignore Go errors (`_ = ...` on writes/closes without justification).
- Create `internal/common`, `internal/util`, or `internal/core`.

## Style

- Touch only what the task requires.
- Comments explain why, not what.
- Write documentation in plain, restrained engineering prose: state facts, contracts, and behavior directly, then stop.
- Avoid corporate or marketing buzzwords (such as `robust`, `seamless`, `leverage`, `delve`, `harness`, `streamline`, `empower`, `crucial`, or 下钻, 闭环, 抓手, 赋能, 底座) and overly casual wording or filler.
- Avoid formulaic AI writing patterns: no forced rule-of-three triads, no `"Not only ... but also ..."` constructions, no summary or future-outlook sign-offs, and no ornamental em-dashes or bolding.
