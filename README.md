# Folio

A local-first desktop photo curation library built for finished Lightroom and Photoshop outputs. Organize independent multi-library catalogs without copying or altering originals, edit metadata and flat tags, curate ordered collections, and export to JPEG, PNG, HEIC, or WebP with watermarks and EXIF shooting-parameter frames.

## Current Status

- **Stage**: Milestone 0 and documentation restructure complete (Wails v3 + SolidJS + Panda CSS shell, deferred `/healthz` server scaffold, cross-platform Taskfiles, and single-source-of-truth specs).
- **Next**: **S1** — multi-library directory setup, `001_init.sql` + `sqlc`, two-phase `xxhash` scanner, macOS `purego` `ImageIO` native JPEG/PNG thumbnail spike, and justified virtual grid viewer.
- See [docs/roadmap.md](docs/roadmap.md) for the active S1–S6 slice roadmap and deferred S7+ publishing plan.

## Architecture at a Glance

```text
Local / External Photo Folders (never modified)
        │  read-only two-phase scan + xxhash + decode
        ▼
  cmd/folio (Wails v3 Desktop App — sole writer)
        ├── ~/.folio/config.json              (global settings & library registry)
        └── <libraryDir>/                     (per-library self-contained directory)
              ├── library.json                (library metadata)
              ├── library.db                  (SQLite WAL + FTS5 trigram)
              └── thumbs/                     (native JPEG/PNG cache, Time Machine excluded)
        │
        └── Pure-Go export pipeline (S5–S6) → JPEG / PNG / HEIC / WebP
            (metadata stripped, text/logo watermarks, EXIF border frames)

  cmd/folio-server [Deferred S7+] — standalone read-only HTTP server scaffold
```

## Prerequisites

- **Go**: `1.26+` (all binaries build with `CGO_ENABLED=0`)
- **Node / pnpm**: `pnpm` (see [frontend/package.json](frontend/package.json))
- **Wails v3 CLI**: `v3.1.0` (`wails3`)
- **Platform**: macOS 12+ primary target (platform-agnostic core; Windows and Linux stay buildable)
- **S1 additions (upcoming)**: `sqlc`, `golangci-lint`, `vitest`

## Quick Start

> **Important**: `frontend/embed.go` embeds `frontend/dist/`, while `.gitignore` excludes generated `frontend/bindings/` and `frontend/styled-system/`. On a fresh clone, build the frontend once before running `go vet`, `go test`, or building `cmd/folio`.

```bash
# 1. Install frontend dependencies
pnpm --dir frontend install

# 2. Generate Wails bindings + Panda tokens and build frontend/dist/
wails3 task common:build:frontend

# 3. Run the desktop app in dev mode (Vite hot reload + Wails)
wails3 dev

# 4. Run verification checks (frontend typecheck, go vet, folio-server boundary check)
wails3 task check

# 5. Run Go tests with pure-Go constraints (-tags purego required by Wails v3 when CGO_ENABLED=0)
CGO_ENABLED=0 go test -tags purego ./...

# 6. Build or run the deferred read-only server scaffold (defaults to 127.0.0.1:8787)
wails3 task run:server
```

## Documentation Map

| Document | Purpose |
| :--- | :--- |
| [AGENTS.md](AGENTS.md) | Commands, package import boundaries, hard constraints, and AI/contributor guardrails |
| [docs/product.md](docs/product.md) | Audience, LR/PS downstream workflow, product boundaries, and runtime-environment boundaries |
| [docs/architecture.md](docs/architecture.md) | Process boundaries, package topology, platform isolation, and desktop frontend structure |
| [docs/technology.md](docs/technology.md) | Stack choices, verification targets, decision log, and alternatives |
| [docs/roadmap.md](docs/roadmap.md) | Current status, S1–S6 thin vertical slices, and deferred S7+ publishing work |
| [docs/ideas.md](docs/ideas.md) | Deferred and unrefined ideas outside the active S1–S6 roadmap |
| [docs/spec/database.md](docs/spec/database.md) | Per-library SQLite DSN/pragmas, `001_init.sql` schema, FTS5 `trigram` search, and migration rules |
| [docs/spec/storage-and-media.md](docs/spec/storage-and-media.md) | Multi-library layout, two-phase scanner, ignore list, `internal/media`, previews, export, and watermarks/EXIF frames |
| [docs/spec/public-api.md](docs/spec/public-api.md) | Deferred (`S7+`) `folio-server` HTTP API contract |
