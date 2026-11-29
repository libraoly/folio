# Folio

A local-first media manager and gallery publisher. Index and curate your local photo folders with minimal footprint, and serve selected collections through a standalone, read-only HTTP API and pre-generated WebP media server—private and metadata-safe by default.

## Current Status

- **Stage**: Milestone 0 complete (Wails v3 + SolidJS + Panda CSS shell, `/healthz` public server, cross-platform Taskfiles).
- **Next**: Slice 1 — SQLite schema & migrations, Lightroom-style scanner, `internal/media` pipeline (`ImageIO` on macOS + `gen2brain/webp`), and justified virtual grid viewer.
- See [docs/roadmap.md](docs/roadmap.md) for the live milestone checklist and acceptance targets.

## Architecture at a Glance

```text
Local / External Photo Folders (never modified)
        │  read-only scan + xxhash + decode
        ▼
  cmd/folio (Wails v3 Desktop App — sole writer)
        ├── ~/.folio/library.db        (SQLite WAL + FTS5)
        ├── ~/.folio/thumbs/           (HiDPI desktop cache, Time Machine excluded)
        └── ~/.folio/derivatives/      (stripped sRGB WebP: sm / md / lg)
                │  mode=ro + query_only=ON
                ▼
  cmd/folio-server (Read-only HTTP API + WebP delivery, OS user service)
        └── JSON DTOs + immutable WebP assets → External sites, portfolios, blogs, apps
```

## Prerequisites

- **Go**: `1.26+` (all binaries build with `CGO_ENABLED=0`)
- **Node / pnpm**: `pnpm` (see [frontend/package.json](frontend/package.json))
- **Wails v3 CLI**: `v3.1.0` (`wails3`)
- **Platform**: macOS 12+ primary target (Windows and Linux stay buildable)
- **Slice 1 additions (upcoming)**: `sqlc` for typed SQL codegen, `golangci-lint` for Go linting

## Quick Start

> **Important**: `frontend/embed.go` embeds `frontend/dist/`, while `.gitignore` excludes generated `frontend/bindings/` and `frontend/styled-system/`. On a fresh clone, build the frontend once before running `go vet`, `go test`, or building `cmd/folio`.

```bash
# 1. Install frontend dependencies
pnpm --dir frontend install

# 2. Generate Wails bindings + Panda tokens and build frontend/dist/
wails3 task common:build:frontend

# 3. Run the desktop app in dev mode (Vite hot reload + Wails)
wails3 dev

# 4. Build and run the standalone read-only HTTP server (defaults to 127.0.0.1:8787)
wails3 task run:server

# 5. Run verification checks (frontend typecheck, go vet, folio-server boundary check)
wails3 task check

# 6. Run Go tests with pure-Go constraints (-tags purego required by Wails v3 when CGO_ENABLED=0)
CGO_ENABLED=0 go test -tags purego ./...
```

## Documentation Map

| Document | Purpose |
| :--- | :--- |
| [AGENTS.md](AGENTS.md) | Engineering invariants, boundaries, commands, and AI/contributor guardrails |
| [docs/roadmap.md](docs/roadmap.md) | Active milestone status, deliverables checklist, and Slice acceptance criteria |
| [docs/architecture.md](docs/architecture.md) | System processes, storage layout (`~/.folio`), scanning, media pipeline, and UI architecture |
| [docs/technology.md](docs/technology.md) | Stack decisions, trade-offs, Slice 1 benchmarks, and deferred alternatives |
| [docs/spec/database.md](docs/spec/database.md) | SQLite connection pragmas, schema contract, FTS5 sync, and migration rules |
| [docs/spec/public-api.md](docs/spec/public-api.md) | `folio-server` endpoints, DTO schemas, authorization, caching, and error format |
| [docs/spec/storage-and-media.md](docs/spec/storage-and-media.md) | `~/.folio` layout, scanner state machine, `internal/media` contracts, and derivative GC |
