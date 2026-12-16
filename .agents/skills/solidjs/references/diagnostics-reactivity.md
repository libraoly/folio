# Diagnostics: Reactivity, Ownership, Writes, Boundaries & Hard Failures

## Table of Contents

- [Locating a Finding](#locating-a-finding)
- [Tracking Mistakes](#tracking-mistakes) (`STRICT_READ_UNTRACKED`, `PENDING_ASYNC_UNTRACKED_READ`, `UNTRACKED_READ_AFTER_AWAIT`, `PENDING_ASYNC_FORBIDDEN_SCOPE`, `CAUGHT_REACTIVE_READ`)
- [Write & Imperative Placement Mistakes](#write--imperative-placement-mistakes) (`REACTIVE_WRITE_IN_OWNED_SCOPE`, `ASYNC_STORE_SETTER`, `OPTIMISTIC_WRITE_BEFORE_LOAD`, `OPTIMISTIC_WRITE_WHILE_LOADING`, `STORE_WRITE_OUTSIDE_SETTER`, `STORE_WRITE_THROUGH_LOADING`, `ACTION_CALLED_IN_OWNED_SCOPE`, `FLUSH_IN_EFFECT_CALLBACK`, `FLUSH_IN_ACTION`)
- [Ownership & Lifecycle Mistakes](#ownership--lifecycle-mistakes) (`NO_OWNER_EFFECT`, `NO_OWNER_BOUNDARY`, `NO_OWNER_CLEANUP`, `CLEANUP_IN_FORBIDDEN_SCOPE`, `SETTLED_CLEANUP_UNOWNED`, `ON_FLUSH_IN_OWNED_SCOPE`, `RUN_WITH_DISPOSED_OWNER`)
- [API Misuse](#api-misuse) (`MISSING_EFFECT_FN`, `PRIMITIVE_IN_EFFECT_CALLBACK`, `PRIMITIVE_IN_FORBIDDEN_SCOPE`, `INVALID_REFRESH_TARGET`, `INVALID_AFFECTS_TARGET`, `SYNC_NODE_RECEIVED_ASYNC`)
- [Loading Boundaries](#loading-boundaries) (`ASYNC_OUTSIDE_LOADING_BOUNDARY`, `LOADING_ON_OUTSIDE_HOLD`, `LOADING_ON_ACCESSOR`)
- [Hard Failures](#hard-failures) (`REACTIVITY_HALTED`, `SETTLE_WALK_UNINITIALIZED_SOURCE`, `INVARIANT_VIOLATION`)

---

## Locating a Finding

Console diagnostics print `[CODE] message`, an `in` owner chain (root first: `<Name>` for components, `name` option or `effect`/`computed` for computations), and an `at` source site (`file:line:col`, written when the compiler's `sourceNames` `locations` option is active):

```text
[HOT_SCOPE_TIME] effect "effect" spent 12.4ms of compute inside one 1000ms window ...
  in <App> › <TodoList> › <TodoRow> › effect
  at src/components/TodoRow.tsx:18:3
```

- Missing `in` line means the subject has no named owner (top-level scope or unowned primitive — the finding itself for `NO_OWNER_*`).
- Captured `@solidjs/diagnostics` artifacts carry the same chain in `event.ownerPath` and source location in `event.loc`.
- In a browser, a report about a compiled JSX binding effect also logs the target element as a second console argument.
- Why-chains (`attribution.enable()` from `solid-js/attribution`) print collapsed console groups showing the root write and `ChangeRecord.origin` (e.g. `click on button#next "Next →"`, `effect "syncTitle"`, `action "save"`, or `outside the reactive system`).
- Severity `error` indicates broken behavior; `warn` indicates code that works but is structurally wrong or expensive. Do not suppress diagnostics you do not understand.

---

## Tracking Mistakes

### STRICT_READ_UNTRACKED

A reactive value was read outside any tracking scope (for example destructured props or a signal called in a component body). The read captured the current value once and will never update.

Move the read to where the value is used inside a tracking scope:

- **Rendered**: read in JSX (`<h1>{props.title}</h1>`).
- **Derived**: use a function (`const total = () => props.price * props.qty`) or `createMemo`.
- **Input to async data**: read in compute (`createMemo(() => fetchUser(props.id))`).
- **Passed to a hook or primitive**: pass an accessor (`useThing(() => props.id)`), not `useThing(props.id)`. Hooks and library adapters take `() => T` (or `T | (() => T)`) and read inside their own memos and effects.
- **Seed of local editable state**: `createSignal(() => props.initial)` resets when the source changes.
- **Initial value of an uncontrolled form control**: `defaultValue={props.initial}`.
- **Side effect**: `createEffect(() => props.id, (id) => ...)`.
- **Event handler**: read inside the handler (`onClick={() => save(props.id)}`). If the warning cites an event handler expression (`onClick={selected() ? a : b}` or `onClick={makeHandler(id())}`), move the read inside the handler (`onClick={() => (selected() ? a() : b())}`) because handler bindings are evaluated once at mount.
- **Flow callback argument (`<For>`, `<Show>`, `<Match>`)**: read the accessor inside JSX, a memo, or an effect — not at the top of the callback body.
- **Imperative object config (client, chart, actor)**: build in a `createMemo` over reads so it rebuilds, or apply changes in a `createEffect`.
- **Deliberate one-time snapshot**: `untrack(() => props.value)` is only for an intentional fixed snapshot and is unsafe for async-derived props (which may throw `NotReadyError` or hold a stale committed value). **Never** wrap a read in `untrack()` just to silence `STRICT_READ_UNTRACKED` — that hides the warning while keeping the stale-value bug.

### PENDING_ASYNC_UNTRACKED_READ

Same shape as `STRICT_READ_UNTRACKED`, except the value was a pending async computation with no value yet. Move the read into JSX, a `createMemo`, or a `createEffect` compute function so tracking can suspend and resume.

### UNTRACKED_READ_AFTER_AWAIT

An `async` computation read a signal, memo, or store property for the first time after an `await`. Only reads before the first `await` are tracked, so the computation keeps its old result when that value changes. Capture the read in a local variable before the first `await`. Do not wrap in `untrack()` to silence it. (Dev-only and V8-only: follows reads into helpers, `.then` callbacks, and awaited utilities; `async function*` bodies are not covered.)

### PENDING_ASYNC_FORBIDDEN_SCOPE

A pending async value was read inside `createTrackedEffect` or `onSettled`, which cannot suspend and throws. Switch to two-argument `createEffect(compute, apply)` and place the async read in `compute`.

### CAUGHT_REACTIVE_READ

A computation wrapped a reactive read in `try/catch` and caught `NotReadyError` (used to suspend to `<Loading>` or hold a transition) or a source error (routed to `<Errored>` / `createEffect`'s `error` arm), returning a substitute value. That masks initial loads, hides errors, bakes substitutes into SSR, and stops firing once status propagation bypasses re-execution. Remove the `try/catch`; use `isPending(source)`, `latest(() => ...)`, `<Loading>`, `<Errored>`, or `createEffect` `error`. An interop boundary that must catch should re-throw `NotReadyError`: `catch (e) { if (e instanceof NotReadyError) throw e; ... }`.

---

## Write & Imperative Placement Mistakes

### REACTIVE_WRITE_IN_OWNED_SCOPE

A signal/store write or `refresh()` ran inside an owned scope (component body or computation). Pure scopes must not trigger state mutations. Move the write to an event handler, `action()`, or `onSettled` / effect `apply` phase (`untrack` does not bypass this because the guard checks the ambient owner). Only pass `{ ownedWrite: true }` for deliberate internal state initialization.

### ASYNC_STORE_SETTER

A store setter callback returned a `Promise` (`setStore(async d => ...)` or calling an `async` helper). A store setter is a synchronous transaction whose draft closes on return, dropping writes after the first `await`. Move the async workflow into `action(function* ...)` and run synchronous `setStore` calls between `yield` points. (Signals may still hold Promises.)

### OPTIMISTIC_WRITE_BEFORE_LOAD

An optimistic setter (`createOptimistic(async fn)` or `createOptimisticStore(fn, seed)`) ran before its source's first answer landed (the seed does not count). Dev throws and makes no guess. Disable the control until the source loads or queue pending items in a separate outbox list.

### OPTIMISTIC_WRITE_WHILE_LOADING

An optimistic setter ran while an already-loaded source was loading a new question due to an input change: the optimistic guess sits on the previous answer and will be replaced when the new answer lands. Render the control inside the source's `<Loading>`, disable it while pending, or keep pending changes in a separate list until the new answer arrives.

### STORE_WRITE_OUTSIDE_SETTER

A store proxy was mutated directly outside its setter (`store.n = 5`, `store.items.push(x)`, `delete store.user`), so the write was ignored. Wrap mutations in the draft setter: `setStore((s) => { s.n = 5 })`.

### STORE_WRITE_THROUGH_LOADING

A store setter wrote through a property holding a child store that has not landed its first answer yet (`setOuter(s => { s.child.x = 9 })`). The write is dropped because the child's contents do not exist yet. Write after the inner store loads, or replace the whole key: `setOuter((s) => { s.child = { ...next } })`.

### ACTION_CALLED_IN_OWNED_SCOPE

An `action()` was invoked inside a component body or computation. Actions are imperative entry points — call them from event handlers or other imperative code.

### FLUSH_IN_EFFECT_CALLBACK

`flush()` was called inside an effect callback, where a flush is already running (no-op). Usually the fix is deleting `flush()`; if a post-flush drain is genuinely needed, defer with `queueMicrotask(() => flush())`.

### FLUSH_IN_ACTION

`flush()` was called inside an `action` body (throws in dev; skipped in prod). An action's writes are held by its transaction until settlement so reads inside the body observe consistent committed pre-action state; draining mid-action would detach subsequent writes. Delete the `flush()` call and observe results after the action resolves.

---

## Ownership & Lifecycle Mistakes

### NO_OWNER_EFFECT

An effect was created outside any reactive owner (no component, no `createRoot`). Create it inside a component or `createRoot`, or attach with `runWithOwner` so it can be disposed.

### NO_OWNER_BOUNDARY

A boundary was created outside any reactive context. Create it under a component or `createRoot`, or attach with `runWithOwner`.

### NO_OWNER_CLEANUP

`onCleanup` was called outside any reactive owner, so the callback will never execute. Register it under an owner.

### CLEANUP_IN_FORBIDDEN_SCOPE

`onCleanup` was called inside `createTrackedEffect`, `onSettled`, or a `ref` callback. Return a cleanup function from `onSettled` / `createTrackedEffect` instead; for refs, register cleanup in the owned factory that returns the ref.

### SETTLED_CLEANUP_UNOWNED

`onSettled` returned a cleanup while running in an unowned scope (event handler, tracked effect, ref callback, or another `onSettled`), so the cleanup cannot run (throws in dev; dropped in prod). Register setup-and-teardown `onSettled` helpers in the component body.

### ON_FLUSH_IN_OWNED_SCOPE

`onFlush` was called inside a component body or computation; it is only for event handlers and effect callbacks. Use `onSettled` for post-first-settle component work.

### RUN_WITH_DISPOSED_OWNER

`runWithOwner` received an already-disposed owner (for example captured across an `await` past unmount), leaking anything created inside. Re-capture the owner at call time or guard with `isDisposed()`.

---

## API Misuse

### MISSING_EFFECT_FN

`createEffect(fn)` with a single argument is not supported in Solid 2.0. Split into `createEffect(() => signal(), (value) => doWork(value))`, use `createMemo` for derived values, or call a one-shot function directly.

### PRIMITIVE_IN_EFFECT_CALLBACK

A memo, effect, or root was created without an owner inside an effect `apply` callback, cleanup, or `ref` callback (where there is no ambient owner). Create memos/effects in the `compute` phase, in the factory returning the ref, or attach via `runWithOwner`. (Creating a plain `createSignal` alone does not trigger this.)

### PRIMITIVE_IN_FORBIDDEN_SCOPE

Reactive primitives were created inside `createTrackedEffect` or owner-backed `onSettled`. Hoist primitive creation to the component body.

### INVALID_REFRESH_TARGET

`refresh()` received a wrapper function or derived property read instead of a Solid source accessor or refreshable store. Pass the original source.

### INVALID_AFFECTS_TARGET

`affects()` expects a Solid source accessor or store node, with at most one optional property key (keys are only valid on store targets).

### SYNC_NODE_RECEIVED_ASYNC

A computation/effect configured with `sync: true` returned a `Promise` or `AsyncIterable`. Remove `sync: true` to use async-aware behavior, or unwrap before returning.

---

## Loading Boundaries

### ASYNC_OUTSIDE_LOADING_BOUNDARY

On the client, an async value was read outside `<Loading>` during mount (root mount waits without a fallback). Wrap pending content in `<Loading fallback={...}>`. During SSR, reading a `ssrSource: "client"` source outside `<Loading>` throws — wrap in `<Loading>` or configure `loadingValue` / `seedLoadingValue`.

### LOADING_ON_OUTSIDE_HOLD

`<Loading on={...}>` re-armed, but the same pending source is also read outside the `<Loading>` boundary, holding the outer frame so the fallback can never appear. Move the outside read inside `<Loading>` so one hold owns the data (or read `latest(...)` in `on` if an immediate fallback beside the held frame is intentionally desired).

### LOADING_ON_ACCESSOR

`<Loading on={...}>` received a function (`on={route}` or `on={() => route()}`), which is never called or tracked. Pass the read value (`on={route()}` or `on={[query(), page()]}`).

---

## Hard Failures

### REACTIVITY_HALTED

An earlier uncaught error halted the reactive system so subsequent updates are ignored. Do not debug `REACTIVITY_HALTED` itself — find and fix the original error printed above it (check its `in <App> › ...` owner path) or contain it with `<Errored>`.

### SETTLE_WALK_UNINITIALIZED_SOURCE

Internal consistency check reported in dev when the runtime attempts to settle a source before it has produced a value or error. Do not patch over it with `flush()` or suppressions; keep the full diagnostic and reduce a reproduction for an upstream report.

### INVARIANT_VIOLATION

Internal reactive system contradiction — not user error. Report upstream with a reproduction rather than silently working around it.
