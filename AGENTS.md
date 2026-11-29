# Agent Instructions

## Current Status & Doc Map

- **Stage**: Milestone 0 (Scaffold) complete; entering **Slice 1** (schema, scanner, media pipeline, grid/lightbox viewer). See [docs/roadmap.md](docs/roadmap.md) for current deliverables.
- **Read Contracts Before Code**:
  - [docs/spec/database.md](docs/spec/database.md) — SQLite schema, pragmas, FTS5, and forward-only migrations
  - [docs/spec/public-api.md](docs/spec/public-api.md) — `folio-server` DTOs, endpoints, auth checks, and cache headers
  - [docs/spec/storage-and-media.md](docs/spec/storage-and-media.md) — `~/.folio` storage, Lightroom-style scan state machine, and `internal/media`
  - [docs/architecture.md](docs/architecture.md) & [docs/technology.md](docs/technology.md) — process boundaries, tech choices, and alternatives

## Core Principles

- Do not preserve obsolete code paths. Remove dead paths instead of adding compatibility layers or fallbacks. (SQLite schema itself uses incremental forward-only `PRAGMA user_version` migrations so curation metadata and public URLs survive upgrades.)
- Choose the simplest implementation that fully meets the current requirements. Avoid speculative abstractions, configuration, and indirection.
- Grow the system in layers. Start from the smallest version that works end to end, and add each new capability on top of a product that already works. Never trade a working product for unfinished complexity.
- Keep components modular and concerns clearly separated.
- Prefer established, well-maintained libraries when they reduce overall complexity or improve reliability. Do not reimplement common functionality without a clear reason.
- Lean on the dependencies already in the project before writing your own implementation or adding packages. Do not assume a library lacks a capability without checking its documentation and types.
- Make architectural decisions for the long term. Do not accept a stopgap that only works for now and is meant to be replaced later.
- Avoid unnecessary sub-labels and explanatory prose; let layout and structure carry the meaning.

## Product Boundaries

- Folio never modifies, moves, or deletes original media files. Removing an item removes it from the library only.
- RAW and same-name JPEG files are tracked as separate independent assets (`1:1` per physical file).
- Library metadata lives in SQLite. XMP sidecars are out of scope.
- Single local user. No accounts, cloud sync, or visitor-generated content.
- Network exposure (TLS, domains, tunnels, reverse proxies) belongs to the deployer. `folio-server` serves read-only API + pre-generated WebP media for external consumers (sites, portfolios, blogs, custom clients) on a configured address.

## Invariants

- `CGO_ENABLED=0` for every binary. Desktop builds use the Wails `purego` tag. Never add a dependency that requires cgo.
- `cmd/folio` is the only process that writes the database, `thumbs/`, or `derivatives/`.
- `cmd/folio-server` is read-only (`mode=ro`, `query_only=ON`). It never imports Wails, frontend, scanning, media decoding/encoding, or mutation code, and never generates files at request time.
- Public responses are allow-list DTOs: never expose local paths, sequential IDs, private internal tags, or raw EXIF blobs. Shooting parameters, GPS coordinates, and device serials are excluded by default and included only when explicitly opted in per collection.
- Public assets are addressed by `{token}/{uuid}/{rev}/{variant}.webp` and MUST be authorized against SQLite (`(token, uuid, rev)` belongs to an active `public` or `unlisted` collection) before reading from disk.
- Public images are pre-generated sRGB derivatives with metadata stripped. Originals are never served.
- Data dir defaults to `~/.folio` (overridable via `--data-dir` / `FOLIO_DATA_DIR`), must live on a local filesystem (not SMB/NFS/iCloud), and `thumbs/` is excluded from macOS Time Machine.
- Styles use Panda tokens from `frontend/panda.config.ts` only (`strictTokens: true`). No raw colors, sizes, or spacing.

## Layout & Package Topology

```text
cmd/folio/             desktop app (Wails v3, sole DB & cache writer)
cmd/folio-server/      public read-only HTTP server (API + derivatives, no UI)
internal/              planned flat domain packages; NEVER create common, util, or core
  ├── store/           [shared] SQLite connection, migrations, sqlc queries, read DTOs
  ├── library/         [writer] root management, scanner, xxhash move/edit state machine
  ├── media/           [writer] OS-abstracted decode/EXIF/sRGB (darwin purego ImageIO) + WebP/ThumbHash
  └── publish/         [writer] derivative generation/GC + OS service lifecycle (kardianos/service)
frontend/              Wails desktop UI (SolidJS + Panda CSS) + embed.go
build/                 Wails build assets and platform Taskfiles
docs/                  architecture, technology decisions, roadmap, and docs/spec/ contracts
```

`cmd/folio-server` may only import `internal/store` (read-only queries + allow-list DTOs) and stdlib. Never import `internal/library`, `internal/media`, `internal/publish`, `folio/frontend`, or `wailsapp` into `cmd/folio-server`.

## Commands

> **Fresh workspace note**: `frontend/embed.go` requires `frontend/dist/`. Run `pnpm --dir frontend install` and `wails3 task common:build:frontend` before running `go vet ./...`, `go test ./...`, or building `cmd/folio`.

- `wails3 dev` — desktop with hot reload
- `wails3 task build` — build desktop binary in `bin/`
- `wails3 task build:server` / `wails3 task run:server` — build/run public server (`CGO_ENABLED=0`)
- `wails3 task check` — frontend typecheck, `go vet`, and `folio-server` dependency boundary check
- `CGO_ENABLED=0 go test -tags purego ./...` — run Go unit/integration tests (`-tags purego` is required by Wails v3 `buildguard` when `CGO_ENABLED=0`)
- `wails3 task common:generate:bindings` — regenerate `frontend/bindings` after changing Wails Go services
- Never edit generated code: `frontend/bindings/`, `frontend/styled-system/`, or future `sqlc` generated files.

## Guardrails (Always / Ask First / Never)

- **Always**:
  - Read existing Go contracts, SQL schema, `docs/spec/`, and generated `.d.ts` files before changing data flow.
  - Verify APIs of fast-moving dependencies (Wails v3, Solid, Ark UI, Panda) via `go doc` or `frontend/node_modules`.
  - Regenerate bindings (`wails3 task common:generate:bindings`) after changing exposed Wails service methods and `sqlc generate` after changing SQL queries/schema.
  - Run `wails3 task check` and `CGO_ENABLED=0 go test -tags purego ./...` after code changes and report exact results.
- **Ask First**:
  - Before adding a new Go or npm dependency (confirm `CGO_ENABLED=0`, license compatibility, and why existing deps do not suffice; note `frontend/.npmrc` enforces `minimum-release-age=10080`).
  - Before changing database migrations: never modify committed `.sql` migrations; only add forward-only `00N_*.sql` files.
- **Never**:
  - Edit generated files (`frontend/bindings/`, `frontend/styled-system/`).
  - Create `internal/common`, `internal/util`, or `internal/core`.
  - Use empty `catch` blocks, ignored Go errors (`_ = ...` on closes/writes without justification), or silent fallbacks.
  - Leave dead code or compatibility shims behind; delete obsolete paths directly.

## Working Rules

- Touch only what the task requires.
- Comments explain why, not what.
- Update `docs/` (and `docs/spec/`) when a decision or contract in them changes.
