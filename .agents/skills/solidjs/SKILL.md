---
name: solidjs
description: Complete SolidJS 2.0 (solid-js 2.x, @solidjs/web 2.x) guide covering core reactivity, stores, async computations, actions, optimistic UI, control flow, DOM/SSR, 1.x-to-2.0 migration, testing, and all 76 dev, attribution, and SSR diagnostic codes. Use whenever writing, reviewing, migrating, testing, or debugging SolidJS components, stores, hooks, effects, JSX, or Loading/Errored/For/Show/Repeat/Reveal flows, or whenever a console warning, test failure, or @solidjs/diagnostics artifact reports a [CODE] such as STRICT_READ_UNTRACKED, REACTIVE_WRITE_IN_OWNED_SCOPE, LOADING_ON_OUTSIDE_HOLD, UNCOMMITTED_INPUT_OVERWRITTEN, SILENT_HOLD, or HOT_SCOPE_*.
---

# SolidJS 2.0

Solid is not React, and 2.0 is not 1.x. Pattern-matching from either is the dominant bug source. Every reactive primitive below is a `solid-js` export unless noted; DOM and SSR entries (`render`, `hydrate`, `Portal`, `dynamic`, `Dynamic`, `renderToString`, `renderToStream`, `isServer`, `isDev`) live in `@solidjs/web`.

## 1. Version Pin & Source Verification

In Folio (`frontend/package.json`), this skill targets `solid-js` `2.0.x`, `@solidjs/web` `2.0.x`, `@solidjs/vite-plugin` `3.x` (Rust/Oxc compiler), and `@solidjs/testing-library` `1.0.0-rc.2`.

When verifying exact signatures or options, read the installed sources directly instead of guessing:

- Core exports & types: `frontend/node_modules/solid-js/types/index.d.ts` (and `client/*.d.ts`)
- Web runtime & JSX types: `frontend/node_modules/@solidjs/web/types/index.d.ts`
- Upstream cheatsheet: `frontend/node_modules/solid-js/CHEATSHEET.md`
- Diagnostic code catalog: `frontend/node_modules/solid-js/diagnostics.json`

## 2. Core Rules (Read Before Generating Code)

1. **Props pass values; children read `props.x` without destructuring.**
   - Call accessors at the JSX boundary (`<Counter value={count()} />`, not `<Counter value={count} />`), unless intentionally forwarding a documented getter (`getValue={() => count()}`).
   - Read `props.value` in JSX, memos, or effect computes. Destructuring (`function C({ value })`) reads once at mount and breaks reactivity.
2. **`createEffect(compute, apply)` always takes two functions.**
   - `compute` tracks reactive reads and returns a value; `apply` runs untracked side effects and may return a cleanup function.
   - Effects never compare values: `apply` (and the previous cleanup) re-runs whenever `compute` re-runs, even if `compute` returned an equal value. Gate unchanged values with `createMemo` inside `compute`.
3. **Stores mutate through the draft.**
   - Use `setStore(s => { s.user.name = 'B' })`. Never mutate the proxy outside a setter (`STORE_WRITE_OUTSIDE_SETTER`), never pass 1.x path setters or `produce`, and never pass an `async` callback to `setStore` (`ASYNC_STORE_SETTER`).
4. **Reads lag writes until flush.**
   - `setX(1); x()` returns the previous value until the microtask drains or `flush()` runs. Call `flush()` in unit tests before asserting.
5. **No writes inside owned scopes.**
   - Writing signals/stores or calling `refresh()` or `action()` from a component body, memo, or effect compute throws in dev (`REACTIVE_WRITE_IN_OWNED_SCOPE`). `untrack` does not exempt writes because the guard checks the ambient owner.
   - Write from event handlers, `onSettled`, or `action()`. Use `onFlush(() => setOpen(false))` inside event handlers or effect callbacks to land a write outside another update's async hold (never `queueMicrotask` or `setTimeout`).
6. **No top-level reactive reads in component bodies or flow callbacks.**
   - `<For>`, `<Show>`, and `<Match>` callbacks are owners, not tracking scopes: reading their accessor argument at the top of the callback freezes at the initial value (`STRICT_READ_UNTRACKED`). Read accessors in JSX, a memo, or an effect compute.
   - Never wrap a read in `untrack()` to silence `STRICT_READ_UNTRACKED` — that hides the warning while keeping the stale value. Hooks and adapters take `() => T` accessors and read them inside their own memos and effects (`useThing(() => props.id)`).
7. **DOM attributes, classes, events, and inputs.**
   - Use lowercase HTML attributes (`tabindex`), camelCase events (`onClick`), and array/object `class` (`class={['card', { active: isActive() }]}`). `on:`, `oncapture:`, `attr:`, `bool:`, `use:`, and `classList` on native elements are compile errors.
   - Event handler expressions bind once (`onClick={cond() ? a : b}` picks once at mount); branch inside a stable handler (`onClick={e => (cond() ? a : b)(e)}`).
   - Editable `<input>` / `<textarea>` elements use a draft signal updated in `onInput` and committed in `onChange`/submit (`UNCOMMITTED_INPUT_OVERWRITTEN`). When rejecting characters in `onInput`, also write `e.currentTarget.value = next` because an unchanged signal will not revert the DOM.
8. **Hydration adoption.**
   - Adopted async computes run once during hydration with fake `Promise`/`fetch` that never settle just to track reads; never store a promise or `import()` created inside a compute in a long-lived cache.

## 3. 1.x → 2.0 Quick Corrections

| Wrong (1.x) | Right (2.0) |
| --- | --- |
| `import { createStore } from 'solid-js/store'` | `import { createStore } from 'solid-js'` |
| `import { render } from 'solid-js/web'` | `import { render } from '@solidjs/web'` |
| `"jsxImportSource": "solid-js"` | `"jsxImportSource": "@solidjs/web"` |
| `createEffect(fn)` / `createEffect(on(dep, fn))` | `createEffect(() => dep(), (v, prev) => fn(v))` |
| `onMount(fn)` | `onSettled(() => { setup(); return cleanup })` |
| `createResource(id, fetchX)` / `.loading` / `.error` / `refetch` | `createMemo(() => fetchX(id()))` + `<Loading>` / `isPending` / `<Errored>` / `refresh(d)` |
| `<Suspense>` / `<SuspenseList>` / `<ErrorBoundary>` | `<Loading>` / `<Reveal>` / `<Errored fallback={(err, reset) => ...}>` |
| `<Index each={xs}>` / `indexArray` | `<For each={xs} keyed={false}>` / `mapArray` |
| `batch(fn)` | automatic microtask batching; `flush()` to drain immediately |
| `startTransition` / `useTransition` | built-in transitions: `action(...)`, `isPending`, optimistic APIs |
| `createComputed` | `createMemo`, split `createEffect`, or `createSignal(fn)` |
| `mergeProps` / `splitProps` / `unwrap` | `merge` / `omit` / `snapshot` |
| `produce` / `createMutable` / `modifyMutable` | draft setters are the default in `createStore` |
| `createSelector` | `createProjection` (or `createStore(fn)`) |
| `<Ctx.Provider value={v}>` | `<Ctx value={v}>` |
| `classList={{ a: x() }}` | `class={{ a: x() }}` or `class={['base', { a: x() }]}` |
| `use:dir={x}` / `attr:` / `bool:` / `on:` / `tabIndex` | `ref={dir(x)}` / plain attributes / `onClick` / `tabindex` |
| `onError` / `catchError` / `resetErrorBoundaries` | `<Errored>` (heals automatically) or `createEffect(c, { effect, error })` |
| `observable(s)` | `createEffect` to push out; `createMemo(() => from(source))` to read |

## 4. Primitives to Reach For

| Primitive | Role |
| --- | --- |
| `createSignal(0)` / `createSignal(() => props.initial)` | plain signal / writable derived value |
| `createMemo(() => fetchX(id()))` | readonly derived value (Promise/AsyncIterable suspends under `<Loading>`) |
| `createProjection(async () => api.list(), [], { key: 'id' })` | readonly derived store with keyed reconciliation |
| `createStore(draft => ..., seed)` | writable derived store |
| `createOptimistic(val)` / `createOptimisticStore(fn, [])` | optimistic state that reverts when the transition settles |
| `action(function* (x) { write(); yield api.put(x); refresh(d) })` | transition-coordinated async mutation |
| `until(() => confirmed(), { timeout })` | Promise resolving when predicate becomes truthy; `yield` inside `action` |
| `isPending(() => d())` / `latest(() => d())` | in-flight change check / peek at in-flight value during transition |
| `createDeferred(() => fetchRows(p()))` | memo that keeps previous value on refetch while `isPending` flips |
| `refresh(d)` / `affects(d); refresh(d)` | quiet revalidation / reload marked as pending |
| `<Loading on={id()}>` `<Errored>` `<Reveal>` `<Repeat>` `<For>` | async boundary (`on` re-arms it), error boundary, sibling order, range list, keyed list |

## 5. Diagnostics Triage

Dev and observe builds print `[CODE] message`, an owner chain (`in <App> › <List> › effect`, matching `event.ownerPath`), and a source site (`at src/File.tsx:18:3`, matching `event.loc`). Browser JSX binding warnings also log the target DOM element as a second console argument.

- `error` codes indicate broken runtime behavior; `warn` codes indicate structural bugs or real performance/responsiveness cost; `info` codes are leads or metrics.
- Fix the cause; never suppress a warning with `untrack()`, dummy timers, or `try/catch` around reactive reads.
- With `@solidjs/vite-plugin`'s `diagnostics` option or `@solidjs/diagnostics`, capture evidence via `POST /__solid/diagnostics` (`begin`, `active`, `whyDidRun`, `costs`, `end`) or `captureArtifact` and inspect `solid-js/attribution` (`feedback()`, `costs()`).

## 6. Folio Frontend & Testing Conventions

- `frontend/tsconfig.json` sets `"jsx": "preserve"` and `"jsxImportSource": "@solidjs/web"`. Import `type { JSX, ValidComponent, ComponentProps } from '@solidjs/web'`.
- Keep `frontend/src/ui/` generic (`omit(props, ...)` from `'solid-js'`, `cx(...)` from `'styled-system/css'`); keep domain state in `frontend/src/stores/` (factory + default-less `createContext<T>()` + `<Ctx value={store}>`); keep `frontend/src/lib/` pure without Solid UI or Wails imports.
- **Unit tests (`vp test` with `happy-dom` and `@solidjs/testing-library`)**:
  - Wrap reactive primitive and store tests in `createRoot((dispose) => ...)` and dispose in `afterEach`.
  - Call `flush()` after state writes before reading signals or DOM assertions.
  - Call `cleanup()` in `afterEach` for component tests; use `renderRef` (not deprecated `renderDirective`) for ref callbacks and `testEffect` for async effect sequences.

## 7. Reference Index

Load the matching reference file when working in that area:

- [references/reactivity-and-stores.md](references/reactivity-and-stores.md) — imports, signals, memos, two-arg `createEffect`, `onSettled`, `onFlush`, `createStore`, `createProjection`, `reconcile`, `snapshot`, `deep`, `createRoot`, `runWithOwner`, and advanced escape hatches.
- [references/async-and-actions.md](references/async-and-actions.md) — async computations, `<Loading>` + `on` boundaries, `isPending`, `latest`, `createDeferred`, `from`, `refresh`, `affects`, `action`, `until`, `createOptimistic`, and `createOptimisticStore`.
- [references/components-dom-and-ssr.md](references/components-dom-and-ssr.md) — props, `merge`/`omit`, `<For>`/`<Repeat>`/`<Show>`/`<Switch>`/`<Match>`/`<Errored>`/`<Reveal>`/`dynamic()`, context, `lazy`/`lazyModule`, refs & two-phase directives, attributes, inputs, `class` rules, SSR/hydration, full 1.x migration tables, and testing recipes.
- [references/diagnostics-reactivity.md](references/diagnostics-reactivity.md) — 33 codes for tracking mistakes, writes in owned scopes, ownership/lifecycle leaks, API misuse, `<Loading>` boundaries, and hard failures (`STRICT_READ_UNTRACKED`, `REACTIVE_WRITE_IN_OWNED_SCOPE`, `LOADING_ON_OUTSIDE_HOLD`, ...).
- [references/diagnostics-performance.md](references/diagnostics-performance.md) — 21 codes from the attribution engine for graph fan-out/fan-in, leaks, wasted recomputes, waterfalls, silent/long holds, abandoned flights, `feedback()`/`costs()`, and `captureArtifact` verification.
- [references/diagnostics-ssr-and-dom.md](references/diagnostics-ssr-and-dom.md) — 22 codes for SSR boundaries, hydration, server error sanitization, streaming, `useHead`, and DOM/input/nesting errors (`UNCOMMITTED_INPUT_OVERWRITTEN`, `INVALID_HTML_NESTING`, ...).
