# Agent Instructions

## Docs Map

Each contract has a single source of truth. Read the relevant document before changing behavior, and update it when a contract changes.

- [docs/product.md](docs/product.md) — audience, LR/PS downstream workflow, product boundaries, and runtime-environment boundaries
- [docs/architecture.md](docs/architecture.md) — process boundaries, package topology, platform isolation, and frontend structure
- [docs/technology.md](docs/technology.md) — stack choices, verification targets, decision log, and alternatives
- [docs/roadmap.md](docs/roadmap.md) — current status and thin vertical slices (`S1`–`S6`, plus deferred `S7+`)
- [docs/ideas.md](docs/ideas.md) — deferred and unrefined ideas outside the active roadmap
- [docs/spec/database.md](docs/spec/database.md) — per-library SQLite DSN/pragmas, `001_init.sql` schema, FTS5 `trigram` search, and migration rules
- [docs/spec/storage-and-media.md](docs/spec/storage-and-media.md) — multi-library layout, two-phase scanner state machine, ignore list, `internal/media` interfaces, previews, export, and watermarks/EXIF frames
- [docs/spec/public-api.md](docs/spec/public-api.md) — deferred (`S7+`) `folio-server` HTTP API contract

## Commands

> **Fresh workspace**: `frontend/embed.go` requires `frontend/dist/`. Run `pnpm --dir frontend install` and `wails3 task common:build:frontend` before `go vet ./...`, `go test ./...`, or building `cmd/folio`.

- `wails3 dev` — run desktop app with hot reload
- `wails3 task build` — build desktop binary in `bin/`
- `wails3 task build:server` / `wails3 task run:server` — build or run deferred public server (`CGO_ENABLED=0`)
- `wails3 task check` — frontend typecheck, `go vet`, and `folio-server` dependency boundary check
- `CGO_ENABLED=0 go test -tags purego ./...` — run Go unit/integration tests (`-tags purego` is required by Wails v3 `buildguard` under `CGO_ENABLED=0`)
- `wails3 task common:generate:bindings` — regenerate `frontend/bindings/` after changing exposed Wails Go service methods
- `sqlc generate` — regenerate SQL query code after changing `sqlc` schemas or queries

## Package Topology & Import Boundaries

```text
cmd/folio/             desktop app (Wails v3, sole writer)
cmd/folio-server/      [deferred S7+] read-only HTTP server
internal/              flat domain packages; never create common, util, or core
  ├── store/           [shared] SQLite access, migrations, sqlc queries, search/filter builder
  ├── library/         [writer] multi-library registry, root management, two-phase scanner
  ├── media/           [writer] platform-isolated decode, metadata extraction, and encoding
  ├── export/          [writer] pure-Go multi-format export, watermarks, and EXIF frames
  └── publish/         [writer, deferred S7+] public derivatives and OS service lifecycle
frontend/              Wails desktop UI (SolidJS + Panda CSS) + embed.go
build/                 Wails build assets and platform Taskfiles
```

- `cmd/folio-server` may import only `internal/store` and the Go standard library. Never import `internal/library`, `internal/media`, `internal/export`, `internal/publish`, `folio/frontend`, or `wailsapp` into `cmd/folio-server`.

## Hard Constraints

- **`CGO_ENABLED=0`** for every Go binary. Desktop builds use the Wails `purego` tag. Never add a dependency that requires cgo.
- **Generated code is read-only**: never edit `frontend/bindings/`, `frontend/styled-system/`, or `sqlc` generated files.
- **Strict design tokens**: frontend styles use Panda tokens from `frontend/panda.config.ts` only (`strictTokens: true`). No raw colors, sizes, or spacing.
- **Forward-only SQL migrations**: never modify committed `00N_*.sql` files; add a new numbered migration instead.
- **No dead paths**: remove obsolete code instead of keeping compatibility layers or silent fallbacks.

## Guardrails

- **Ask First**:
  - Before adding a Go or npm dependency (confirm `CGO_ENABLED=0`, license compatibility, and why existing deps do not suffice; `frontend/.npmrc` enforces `minimum-release-age=10080`).
  - Before adding or modifying database migrations.
- **Always**:
  - Verify APIs of Wails v3, SolidJS, Ark UI, and Panda CSS via `go doc` or `frontend/node_modules` instead of guessing.
  - Regenerate Wails bindings after changing exposed Go methods and re-run `sqlc generate` after SQL changes.
  - Run `wails3 task check` and `CGO_ENABLED=0 go test -tags purego ./...` after code changes and report exact results.
- **Never**:
  - Use empty `catch` blocks or ignore Go errors (`_ = ...` on writes/closes without justification).
  - Create `internal/common`, `internal/util`, or `internal/core`.
- **Style**:
  - Touch only what the task requires; prefer the simplest implementation that meets current requirements.
  - Comments explain why, not what.
  - Write documentation in plain, restrained engineering prose without marketing/corporate buzzwords or casual filler.
