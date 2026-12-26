# Architecture

This document describes Folio's process boundaries, Go package topology, platform isolation model, and desktop frontend structure. Detailed contracts live in [docs/spec/](spec/database.md); product and host-environment boundaries live in [docs/product.md](product.md).

## Processes

- **`folio` (`cmd/folio`)**: Wails v3 desktop application and sole writer of library databases and local caches. Manages library switching, folder scanning, metadata and collection edits, thumbnail and preview generation, local media streaming via Wails `AssetOptions.Middleware`, and multi-format exports with watermarks and EXIF frames.
- **`folio-server` (`cmd/folio-server`, deferred to S7+)**: Standalone read-only HTTP server for external consumers. Its minimal scaffold and dependency isolation remain in place so future publishing work does not require decoupling the desktop codebase.

## Package Topology & Dependency Rules

```text
cmd/folio/             thin desktop entrypoint (flag parsing + desktop.Run)
cmd/folio-server/      [deferred S7+] read-only HTTP server (no UI, no media/write imports)
internal/              flat domain packages (no common, util, or core packages)
  ├── desktop/         [writer] Wails v3 runtime, multi-service bindings (including SettingsService), native menu, typed events, thumbs HTTP, file logging
  │   └── native/      platform-isolated AppKit/Cocoa FFI and directory picker
  ├── store/           [shared] per-library SQLite access, migrations, sqlc queries, filter/search builder
  ├── library/         [writer] multi-library registry, root management, two-phase xxhash scanner
  ├── media/           [writer] platform-isolated decode, EXIF/XMP extraction, and image encoding
  ├── export/          [writer] pure-Go multi-format export orchestration, watermarks, and EXIF frames (S5–S6)
  └── publish/         [writer, deferred S7+] public derivative generation/GC and OS service lifecycle
tests/                 separated Go test and benchmark suites (zero `*_test.go` inside `internal/` or `cmd/`)
  ├── testkit/         shared fixtures, temporary SQLite libraries, purego test images (`darwin`)
  ├── unit/            external package tests (`package <name>_test`) mirroring `internal/`
  ├── e2e/             multi-service library lifecycle, curation, export, and media pipeline flows
  └── bench/           microbenchmarks mirroring `internal/` (`b.Loop()`, `b.ReportAllocs()`)
frontend/              Wails desktop UI (SolidJS + Panda CSS) + embed.go
  ├── theme/           split Panda CSS tokens, semantic tokens, recipes, and slot recipes (strict `kebab-case`)
  ├── src/
  │   ├── app/         root App, AppShell layout, and global shortcut handlers
  │   ├── ui/          design-system primitives (Button, Dialog, AlertDialog, Menu, Badge, Banner, Toast, TextField, Switch, StarRating, Tooltip, RadioGroup, ProgressRing, FolioMark)
  │   ├── stores/      SolidJS 2.0 context stores (library catalog state, workspace UI state, settings state)
  │   ├── features/    vertical domain slices (`commands/`, `library/`, `chrome/`, `filter/`, `grid/`, `tags/`, `batch/`, `inspector/`, `lightbox/`, `collections/`, `export/`, `settings/`) with `index.ts` public barrels
  │   ├── platform/    Wails runtime detection, typed bindings/events, window chrome sync
  │   ├── lib/         pure utilities (text truncation, EXIF formatting/override patch math, error formatting, theme transition, media queries, ThumbHash decoding, bounded thumb cache, command registry/usage/ranking)
  │   └── devtools/    design-system TokenGallery and token catalog
  └── tests/           separated Vitest 5 suites (`setup/`, `unit/`, `e2e/`, `bench/`)
build/                 Wails build assets and platform Taskfiles
```

- `cmd/folio-server` may import only `internal/store` (read-only queries and allow-list DTOs) and the Go standard library. It never imports `internal/desktop`, `internal/library`, `internal/media`, `internal/export`, `internal/publish`, `folio/frontend`, or `wailsapp` (enforced by a module-package whitelist in `wails3 task check` and `.golangci.yml` `depguard`).
- `.golangci.yml` `depguard` enforces the internal package DAG (`store`, `media`, `export`, `library`, `desktop/native`) and blocks all production packages (`cmd/`, `internal/`) from importing `folio/tests/...`.
- Core domain packages (`store`, `library`, `export`) are pure Go and platform-agnostic.

## Platform Isolation (`CGO_ENABLED=0`)

Only image decoding, file metadata extraction, and native image encoding vary by OS and sit behind Go interfaces in `internal/media` (defined in [docs/spec/storage-and-media.md](spec/storage-and-media.md)):

- **macOS (`//go:build darwin`)**: First-milestone implementation using `ebitengine/purego` to call macOS `ImageIO` and `CoreGraphics` for wide-gamut PNG/HEIC/RAW decoding, EXIF/XMP extraction, sRGB color conversion, and native JPEG/PNG/HEIC encoding.
- **Non-macOS (`!darwin`)**: Builds without cgo behind the same `internal/media` interfaces, with pure-Go JPEG/PNG/WebP encoding baseline and room to plug in native or pure-Go/WASM decoders later.
- **Cross-platform compositing**: Resizing, filename templating, text/logo watermarks, and EXIF border frame rendering run in pure Go across all platforms.

## Multi-Library Data Architecture

Folio separates global application config from per-library state:

- **Global app dir (`~/.folio/`, overridable via `--data-dir` / `FOLIO_DATA_DIR`)**: Stores `config.json` (global settings, registered/recent library paths, active library) and the auto-created default library under `libraries/default/`.
- **Per-library dir (`<libraryDir>/`)**: Each library is self-contained with its own `library.json`, `library.db`, and `thumbs/` cache (plus deferred `derivatives/`). Background jobs (scan, thumbnail, export) run at the application level alongside library sessions: switching the active UI library does not cancel in-flight jobs on the previous library; each session keeps its own SQLite pool open until its jobs finish and closes when idle or on app exit.

Exact schemas, SQLite connection rules, scan state transitions, ignore lists, and cache policies are specified in [docs/spec/database.md](spec/database.md) and [docs/spec/storage-and-media.md](spec/storage-and-media.md).

## Frontend

- Single Wails desktop frontend in `frontend/` using `pnpm`, Vite+ (Vite 8 / Rolldown, Vitest 5, Oxlint, Oxfmt), TypeScript 7.0, SolidJS 2.0 (`@solidjs/vite-plugin`), `@kobalte/core`, `@lucide/solid`, and Panda CSS (`@pandacss/vite`, `strictTokens: true`, neutral monochrome palette and recipes split under `frontend/theme/` and assembled by `frontend/panda.config.ts`).
- `frontend/src/` enforces downward layer boundaries via `@/` and `@bindings/` path aliases and Oxlint `no-restricted-imports` overrides (`lib/` → pure utilities including `thumbhash.ts` and `thumb-cache.ts`; `ui/` → stateless design-system primitives encapsulating `@kobalte/core`; `platform/` → Wails runtime and typed event/service bindings; `stores/` → SolidJS 2.0 context stores including `settings.store.ts`; `features/` → vertical slices importing sibling features only through public `index.ts` barrels with `@/features/*/*` disallowed; `app/` → root shell and command shortcut attachment; `devtools/` → `TokenGallery`).
- Oxlint enforces strict `kebab-case` file naming across `frontend/theme/`, `frontend/src/`, and `frontend/tests/` (`unicorn/filename-case`), disallows cyclic imports (`import/no-cycle`), bans `@tests/*` imports from `frontend/src/`, and restricts test and benchmark files to `frontend/tests/` (`unit-node`, `unit-dom`, `e2e`, `bench` Vitest 5 projects).
- Pure-TypeScript justified virtual grid (unit-tested with Vitest) with density control and ThumbHash (`thumbhash`) placeholders; Lightbox viewer backed by cached sRGB previews; inspector panel for metadata, flat tags, and EXIF overrides; collection management with drag-and-drop ordering; export dialog with live watermark and EXIF frame preview.
- Navigation uses a view stack (`push` / `present` / `window`) keeping background views alive while hidden. A single command registry (`lib/command-registry`, `lib/command-usage`, `lib/command-ranking`) drives the context-aware `Cmd+K` palette (with sub-views, Frecency/Query Affinity ranking, and entity actions), keyboard shortcuts, and context menus.
- State uses SolidJS 2.0 signals, stores, and `createContext` providers directly without a router or external state library.

## Contracts & Planning

- Product scope & boundaries: [docs/product.md](product.md)
- Database contract: [docs/spec/database.md](spec/database.md)
- Storage, scanning, media & export contract: [docs/spec/storage-and-media.md](spec/storage-and-media.md)
- Deferred public API contract: [docs/spec/public-api.md](spec/public-api.md)
- Testing & benchmarking architecture: [docs/testing.md](testing.md)
- Tech choices & decision log: [docs/technology.md](technology.md)
- Slice roadmap: [docs/roadmap.md](roadmap.md)
- Deferred ideas backlog: [docs/ideas.md](ideas.md)
