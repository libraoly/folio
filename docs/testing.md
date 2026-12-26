# Testing and Benchmarking Architecture

Folio separates all tests and benchmarks from production source directories across both Go and the frontend. Production packages (`cmd/`, `internal/`, `frontend/src/`) never contain test files, benchmark files, or test-only dependencies.

## Go (`tests/`)

### Layout

```text
tests/
  ├── testkit/         shared fixtures, temporary SQLite libraries, purego test images (`darwin`)
  ├── unit/            external package tests (`package <name>_test`) mirroring `internal/`
  │   ├── store/
  │   ├── media/
  │   ├── export/
  │   ├── library/
  │   └── desktop/
  │       └── native/
  ├── e2e/             multi-service library lifecycle, curation, export, and media pipeline flows
  └── bench/           microbenchmarks mirroring `internal/` (`b.Loop()`, `b.ReportAllocs()`)
      ├── store/
      ├── media/
      ├── export/
      ├── library/
      └── desktop/
```

### Rules and Linters

- All Go tests and benchmarks live under `tests/`. Zero `*_test.go` files exist under `cmd/` or `internal/`.
- `.golangci.yml` enables `testpackage`, `thelper`, and `usetesting`. Tests must use external `_test` packages (`package store_test`), helpers must call `t.Helper()`, and temporary directories or environment variables must use `t.TempDir()` and `t.Setenv()`.
- `.golangci.yml` configures `depguard` (`no-test-imports-in-prod`) so production packages cannot import `folio/tests/...`, alongside package DAG restrictions for `cmd/folio-server`, `internal/store`, `internal/media`, `internal/export`, `internal/library`, and `internal/desktop/native`.
- Every Go test, vet, lint, and benchmark command runs with `CGO_ENABLED=0` and `-tags purego`.
- `build/config.yml` and `build/Taskfile.yml` ignore `tests/` during dev watches and packaging.

### Benchmarks (`b.Loop()`)

- Go benchmarks under `tests/bench/` use Go 1.24+ `b.Loop()` and call `b.ReportAllocs()`.
- Compare baseline and candidate runs with `benchstat`:

```bash
CGO_ENABLED=0 go test -tags purego -bench=. -benchmem -count=6 ./tests/bench/... > old.txt
CGO_ENABLED=0 go test -tags purego -bench=. -benchmem -count=6 ./tests/bench/... > new.txt
benchstat old.txt new.txt
```

### Commands

- `wails3 task test:unit:go` — run Go unit tests under `./tests/unit/...`
- `wails3 task test:e2e:go` — run Go end-to-end tests under `./tests/e2e/...`
- `wails3 task bench:go` — run all Go benchmarks under `./tests/bench/...` (or invoke `CGO_ENABLED=0 go test -tags purego -run=^$ -bench=<pattern> -benchmem ./tests/bench/...` directly for filtered runs)
- `wails3 task check` also compiles `./tests/bench/...` (`-run=^$`) and runs `./tests/unit/... ./tests/e2e/...`.

## Frontend (`frontend/tests/`)

### Layout

```text
frontend/tests/
  ├── setup/           DOM test setup (`dom-setup.ts`) and shared test helpers (`photo-grid-helpers.ts`)
  ├── unit/            unit tests mirroring `frontend/src/{app,devtools,features,lib,platform,stores,ui}`
  ├── e2e/             full `<App>` workflow tests (`*.e2e.test.{ts,tsx}`)
  └── bench/           pure-TypeScript microbenchmarks (`*.bench.ts`)
```

### Vitest 5 Projects (`frontend/vite.config.ts`)

Vitest 5 configures four isolated projects in `frontend/vite.config.ts`:

| Project | Environment | Included files | Benchmarks |
| :--- | :--- | :--- | :--- |
| `unit-node` | `node` | `tests/unit/**/*.test.ts` (excluding `*.dom.test.ts`) | disabled |
| `unit-dom` | `happy-dom` | `tests/unit/**/*.test.tsx`, `tests/unit/**/*.dom.test.ts` | disabled |
| `e2e` | `happy-dom` | `tests/e2e/**/*.e2e.test.{ts,tsx}` | disabled |
| `bench` | `node` | `tests/bench/**/*.bench.ts` | enabled (`tests/bench/**/*.bench.ts`) |

- Pure TypeScript unit tests run in `unit-node` without DOM setup overhead. Tests in `.ts` files that access DOM or browser APIs use the `*.dom.test.ts` suffix so they route to `unit-dom`.
- `frontend/tests/setup/dom-setup.ts` stubs `/wails/*` `fetch` calls, resets `@tanstack/solid-hotkeys` singletons after each test, and wraps `happy-dom`'s `Element.prototype.textContent` setter so numeric `0` values coerce to `'0'` instead of clearing child text nodes.

### Guardrails

- Zero `*.test.*` or `*.bench.*` files live inside `frontend/src/`.
- Oxlint enforces strict `kebab-case` filenames (`unicorn/filename-case`), rejects cyclic imports (`import/no-cycle`), bans `@tests/*` and `@tests/**` imports inside `frontend/src/**`, restricts cross-feature imports to feature `index.ts` barrels (`@/features/*/*` banned), and limits the `vitest` plugin to `frontend/tests/**`.
- Note for `unit-dom` and `e2e`: Panda CSS token generation requires CSS assets built via `vite` when styles are checked, and `vitest` benchmark execution requires `--project 'bench (bench)' --run` under Vitest 5.

### Commands

- `pnpm --dir frontend run test:unit` / `wails3 task test:unit:frontend` — run `unit-node` and `unit-dom`
- `pnpm --dir frontend run test:e2e` / `wails3 task test:e2e:frontend` — run `e2e`
- `pnpm --dir frontend run test` / `wails3 task test` — run unit and E2E suites across Go and frontend
- `pnpm --dir frontend run bench` / `wails3 task bench:frontend` — run frontend microbenchmarks
- `wails3 task bench` — compile Go benchmarks and run frontend benchmarks (`wails3 task bench:go` runs Go benchmarks)
