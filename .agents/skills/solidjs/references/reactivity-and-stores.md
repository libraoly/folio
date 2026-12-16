# Reactivity, Effects, Lifecycle & Stores (Solid 2.0)

## Imports & Removed Subpaths

```ts
import {
  createSignal,
  createMemo,
  createEffect,
  createRoot,
  createStore,
  createProjection,
  snapshot,
  reconcile,
  merge,
  omit,
  untrack,
  flush,
  isEqual,
  onSettled,
  onFlush,
  onCleanup,
  deep,
  createRenderEffect,
  createTrackedEffect,
  createReaction,
  runWithOwner,
  getOwner,
  resolve,
  NotReadyError,
} from 'solid-js'
```

Old subpaths are removed:
- `solid-js/web` → `@solidjs/web`
- `solid-js/store` → `solid-js`
- `solid-js/h` → `@solidjs/h`
- `solid-js/html` → `@solidjs/html`
- `solid-js/universal` → `@solidjs/universal`

`solid-js` no longer provides `solid-js/jsx-runtime`; configure `"jsxImportSource": "@solidjs/web"` (or `"@solidjs/h"` for hyperscript JSX) in `tsconfig.json`.

---

## Signals & Memos

```ts
// Plain signal
const [count, setCount] = createSignal(0)
count() // read by calling
setCount(1) // queues; read returns previous committed value until flush
setCount((c) => c + 1) // updater form

// Readonly derived
const doubled = createMemo(() => count() * 2)
doubled()

// Writable derived ("writable memo" — resets when props.initial changes)
const [value, setValue] = createSignal(() => props.initial)

// Options
createSignal(0, { ownedWrite: true }) // allow writes from inside owned scope
createSignal(0, { unobserved: () => cleanup() }) // fires when subscriber count drops to zero
createMemo(fn, { lazy: true }) // defer first compute until read; autodispose when unobserved
createMemo(fn, { equals: (a, b) => a.id === b.id })
```

**Reads lag writes until flush:**

```ts
setCount(1)
count() // still 0
flush()
count() // 1
```

Updates batch automatically per microtask (`batch` is removed); call `flush()` when imperative code or tests need committed values synchronously.

---

## Effects & Lifecycle

### Two-Argument `createEffect`

The single-argument form is removed and raises `MISSING_EFFECT_FN`. `compute` tracks reactive reads; `apply` runs untracked side effects and optionally returns a cleanup function.

```ts
createEffect(
  () => count(), // compute (tracks)
  (value, prev) => {
    // apply (untracked)
    el.title = String(value)
    return () => {
      // optional cleanup before next apply and on disposal
    }
  },
)

// With error handling
createEffect(() => fetchData(id()), {
  effect: (data) => render(data),
  error: (err, cleanup) => console.error(err),
})

// Skip initial run (run on next change only)
createEffect(
  () => count(),
  (v) => log(v),
  { defer: true },
)
```

### Memo Gating (Effects Never Compare)

When `compute` re-runs, `apply` (and its previous cleanup) runs again even if `compute` returned an equal value. To skip unchanged values, read a `createMemo` in `compute` so the memo's `equals` (default `===`) stops the re-run:

```ts
const active = createMemo(() => status() === 'active')
createEffect(
  () => active(),
  (isActive) => {
    // runs only when `active` flips
  },
)
```

### `onSettled` and `onFlush`

`onSettled` schedules work once after current activity settles and replaces `onMount` + `onCleanup` for component-level setup-and-teardown:

```ts
// Component body: runs after first reactive settle, cleans up on dispose
onSettled(() => {
  const id = setInterval(tick, 1000)
  return () => clearInterval(id)
})
```

`onSettled` also works inside event handlers to defer work until the triggered transition settles (do not return a cleanup from an unowned `onSettled`, or dev throws `SETTLED_CLEANUP_UNOWNED`).

For component-level setup/teardown, use `onSettled` with a returned cleanup rather than `onCleanup` directly. `onCleanup` is reserved for reactive computations (inside `createMemo` / `createEffect` compute or custom primitive internals).

`onFlush` keeps a write out of another update's async hold: it runs once right after the pending flush and never waits on async work. Call `onFlush` only from event handlers and effect callbacks (dev warns `ON_FLUSH_IN_OWNED_SCOPE` in a body or computation; never substitute `queueMicrotask` or `setTimeout`).

```ts
const select = (id: string) => {
  onFlush(() => setOpen(false)) // closes now even if onSelect triggers async navigation
  props.onSelect?.(id)
}
```

### Reactive Control Utilities

```ts
untrack(() => count()) // deliberate one-time snapshot without subscribing (never use to silence STRICT_READ_UNTRACKED)
flush() // drain queued updates synchronously
isEqual(a, b) // default equality helper (replaces equalFn)
```

---

## Stores & Projections

Stores live in `solid-js` and use draft-first setters by default (`produce`, `createMutable`, `modifyMutable`, and 1.x path setters are removed).

```ts
const [store, setStore] = createStore({ user: { name: 'A' }, list: [] as string[] })

// Draft-first setter (canonical)
setStore((s) => {
  s.user.name = 'B'
  s.list.push('x')
})

// Return a value when mutation is awkward (e.g., filter/remove).
// Arrays replace by index + length; objects shallow-diff at the top level.
// Returning new containers causes container-path subscribers to re-run (see IMMUTABLE_UPDATE_IN_STORE).
setStore((s) => ({ ...s, list: s.list.filter((x) => x !== 'x') }))

// Reconcile server data into a sub-tree while preserving object identity by key
setStore((s) => {
  reconcile(serverTodos, 'id')(s.todos)
})
```

### Derived Stores

Mirroring the `createMemo` / `createSignal(fn)` split:

```ts
// Readonly derived store with keyed reconciliation
const items = createProjection(async () => api.list(), [], { key: 'id' })

// Writable derived store
const [cache, setCache] = createStore(
  (draft) => {
    draft.x = compute()
  },
  { x: 0 },
)
```

Note on `undefined`: in `merge(...)` and store setters, explicit `undefined` is a real value and overrides defaults rather than being skipped.

---

## Advanced & Escape Hatches

Reach for these only when the named situation applies; standard application code uses the APIs above.

```ts
// Reactive cleanup inside a computation — runs before the next compute and on disposal.
// Timing: a run that never committed cleans up when superseded (so an AbortController aborted here,
// registered before the first await, cancels an unfinished fetch); the committed run stays live
// until its replacement lands. Never await that cleanup inside the replacing transition (deadlock).
onCleanup(() => controller.abort())

// Deep tracking — only when an effect must react to *any* nested store change.
// Default store tracking is property-level (preferred).
createEffect(
  () => deep(store),
  (snap) => save(snap),
)

// Plain (non-reactive) deep copy of a store for serialization or test assertions.
// Inside reactive scopes, prefer reading individual fields.
JSON.stringify(snapshot(store))

// Render-phase synchronous effect — for DOM bindings that must run during render.
createRenderEffect(
  () => props.title,
  (v) => {
    el.title = v
  },
)

// Single-callback effect that may re-run in async situations (rare; prefer createEffect).
createTrackedEffect(() => log(count()))

// One-shot tracked callback for custom reactive scheduling.
const track = createReaction(() => doWork())
track(() => count())

// Owned reactive scope for tests, libraries, or non-render entry points.
// Owned by parent scope by default; disposes when parent disposes.
createRoot((dispose) => {
  const [count, setCount] = createSignal(0)
  // ...
  dispose()
})

// Detach a root from its parent (module singletons, external integrations only).
runWithOwner(null, () => {
  /* ... */
})

// Capture and restore an owner across an async boundary in library code.
const owner = getOwner()
runWithOwner(owner, () => {
  /* ... */
})

// Await settlement of a reactive expression in imperative code or tests.
const v = await resolve(() => user())

// Signal "not ready" through the reactive graph (library authors).
throw new NotReadyError()
```
