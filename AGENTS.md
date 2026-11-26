# Agent Instructions

## Core Principles

- Do not preserve backward compatibility. Remove obsolete paths instead of adding compatibility layers, fallbacks, or migrations.
- Choose the simplest implementation that fully meets the current requirements. Avoid speculative abstractions, configuration, and indirection.
- Grow the system in layers. Start from the smallest version that works end to end, and add each new capability on top of a product that already works. Never trade a working product for unfinished complexity.
- Keep components modular and concerns clearly separated.
- Prefer established, well-maintained libraries when they reduce overall complexity or improve reliability. Do not reimplement common functionality without a clear reason.
- Lean on the dependencies already in the project before writing your own implementation or adding packages. Do not assume a library lacks a capability without checking its documentation and types.
- Make architectural decisions for the long term. Do not accept a stopgap that only works for now and is meant to be replaced later.
- Avoid unnecessary sub-labels and explanatory prose; let layout and structure carry the meaning.

## Product Boundaries

- Folio never modifies, moves, or deletes original media files. Removing an item removes it from the library only.
- Library metadata lives in SQLite. XMP sidecars are out of scope.
- Single local user. No accounts, cloud sync, or visitor-generated content.
- Network exposure (TLS, domains, tunnels, reverse proxies) belongs to the deployer. `folio-server` only listens on a configured address.

## Invariants

- `CGO_ENABLED=0` for every binary. Desktop builds use the Wails `purego` tag. Never add a dependency that requires cgo.
- `cmd/folio` is the only process that writes the database or the derivative cache.
- `cmd/folio-server` is read-only. It never imports Wails, frontend, scanning, or mutation code, and never generates files at request time.
- Public responses are allow-list DTOs: no local paths, sequential IDs, GPS, private tags, or original EXIF. Public assets are addressed by share token + asset UUID.
- Public images are pre-generated derivatives with metadata stripped. Originals are never served.
- Styles use Panda tokens from `frontend/panda.config.ts` only. No raw colors, sizes, or spacing.

## Layout

```text
cmd/folio/            desktop app (Wails)
cmd/folio-server/     public read-only HTTP server (API + derivatives, no UI)
internal/             flat domain packages; no common, util, or core
frontend/             Wails desktop UI (SolidJS + Panda CSS) + embed.go
build/                Wails build assets and platform Taskfiles
docs/architecture.md  architecture decisions
```

## Commands

- `wails3 dev` — desktop with hot reload
- `wails3 build` — desktop binary in `bin/`
- `wails3 task build:server` / `wails3 task run:server` — public server
- `wails3 task check` — typecheck, `go vet`, dependency boundary check
- `frontend/` must be built before `go build ./cmd/folio`; `frontend/embed.go` requires `frontend/dist/`.
- Never edit generated code: `frontend/bindings`, `frontend/styled-system`.

## Working Rules

- Read contracts before data flow: Go types and interfaces, SQL schema, generated bindings, `.d.ts` files.
- Verify APIs of fast-moving dependencies (Wails v3, Solid, Ark UI, Panda) with `go doc` or the types in `frontend/node_modules`.
- Surface errors explicitly. No empty catch blocks, ignored Go errors, or silent fallbacks.
- Touch only what the task requires. Delete obsolete code instead of leaving it behind.
- Comments explain why, not what.
- Update `docs/architecture.md` when a decision in it changes.
