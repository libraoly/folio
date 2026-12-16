# Async Computations, Transitions, Actions & Optimistic UI (Solid 2.0)

## Async Computations

`createResource` is removed in Solid 2.0. Any computation (`createMemo`, `createSignal(fn)`, `createStore(fn)`, `createProjection`) that returns a `Promise` or `AsyncIterable` is async-aware: reading its result before it resolves suspends to the nearest enclosing `<Loading>` boundary.

```tsx
const user = createMemo(() => fetchUser(id()))

// Initial load suspends to <Loading>; errors flow to <Errored> or effect's error arm.
<Errored fallback={(err, reset) => <button onClick={reset}>Retry: {String(err())}</button>}>
  <Loading fallback={<Spinner />} on={id()}>
    {isPending(() => user()) ? 'Updating...' : user().name}
  </Loading>
</Errored>
```

Important async rules:
- Track all reactive inputs **before the first `await`** in an `async` compute (`UNTRACKED_READ_AFTER_AWAIT`).
- Never wrap reactive reads in `try/catch` to substitute fallbacks (`CAUGHT_REACTIVE_READ`); use `isPending`, `latest`, `<Loading>`, or `<Errored>`.
- Never read a pending async value inside `createTrackedEffect` or `onSettled` (`PENDING_ASYNC_FORBIDDEN_SCOPE`).

---

## `<Loading>` Boundaries & `on` Semantics

Once a `<Loading>` boundary has rendered its children, a later refetch keeps the rendered content visible and holds the write until the new data lands (use `isPending` for stale-while-revalidate indicators). Children stay alive behind the fallback when `<Loading>` swaps to `fallback`.

Use the optional `on` prop when a navigation or identity change should re-arm the boundary to show its `fallback` again:

```tsx
// Re-arms when route() changes; refetches of the same route stay inline.
<Loading fallback={<Skeleton />} on={route()}>
  <Page />
</Loading>

// Multiple dependencies: pass an array of read values (never pass accessors like on={route}).
<Loading fallback={<Skeleton />} on={[query(), page()]}>
  <Results />
</Loading>
```

Key `on` behaviors:
- `on` is a **dependency list**, not a key: its value is not compared; any change to a source it reads makes the boundary stop waiting on current content and show `fallback` if something inside it is pending (nothing happens if nothing inside is pending).
- Pass values (`on={id()}`), not accessors (`on={id}` or `on={() => id()}` triggers `LOADING_ON_ACCESSOR` and never re-arms).
- **Fallback follows the frame**: it lands with the change that caused it — immediately when nothing else holds that frame, or together with the rest of the new page during a held navigation.
- **No outside hold on the same data**: if the same pending data is also read outside `<Loading>`, the outer frame waits on it and the fallback can never appear (`LOADING_ON_OUTSIDE_HOLD`). Move the outside read inside `<Loading>` so one hold owns the data.
- **Naming what is loading inside the fallback**: read `latest(() => id())` in the fallback, because `id()` still holds the old committed value until the new data lands.
- **Display-ahead caveat**: `on={latest(() => id())}` shows the fallback immediately beside an otherwise held frame; this is an escape hatch, not the standard pattern.
- **Boundary scoping**: wrap the data-dependent slot in `<Loading>`, not the outer app chrome (header, sidebar, nav), so layout stays mounted during loading.

---

## Readiness & Transition Helpers

### `isPending(fn)`

Reports `true` while a value **change** for what `fn` reads is in flight (an input changed, or `affects()` declared a pending change). Unlike 1.x `.loading`, a bare `refresh()` or poll re-asks the same question silently without flipping `isPending`.

- Place `isPending(() => user())` inside the `<Loading>` boundary that owns `user()` on initial load (`isPending` participates in `<Loading>` like reading `user()`). It can sit outside `<Loading>` when it only reads upstream state that is never initially unready.

### `latest(fn)`

Peeks at the in-flight target value of a held write during a transition while the rest of the UI stays on the committed value:

```tsx
const currentOrNextId = latest(() => id())
```

### `createDeferred(fn)`

Like React's `useDeferredValue`: after its first answer lands, a refetch keeps the previous value on screen instead of holding the rest of the UI; `isPending(() => rows())` still reports the in-flight refetch.

```ts
const rows = createDeferred(() => fetchRows(period()))
```

---

## External Push Sources (`from`)

`from()` adapts push sources into an async-aware source inside a `createMemo`:
- Accepts a subscribe function `(next, error, complete) => unsubscribe`, an Observable (`Symbol.observable`), or an `AsyncIterable` (streamed as-is).
- Re-running or disposing closes the previous subscription immediately.
- Transform values in a downstream memo, not inside a `for await` body. If you must `for await` a stream inside an async compute, wrap it in `from()` so re-runs abort it.
- SSR: renders its first yielded value, then the client resubscribes after hydration.

```ts
const price = createMemo(() => from(ticker(symbol())))
const label = createMemo(() => format(price()))
```

---

## Refreshing & Invalidation (`refresh`, `affects`)

Call `refresh` and `affects` only from event handlers, effect callbacks, or actions (calling `refresh` in an owned scope triggers `REACTIVE_WRITE_IN_OWNED_SCOPE`). Pass the original source accessor or refreshable store (`INVALID_REFRESH_TARGET`, `INVALID_AFFECTS_TARGET`).

```ts
// Quiet reload (isPending remains false; UI updates silently when fresh data lands)
refresh(user)

// Pending reload (flips isPending(() => user()) while refetching)
affects(user)
refresh(user)

// Mark a specific key on a store node as pending
affects(todo, 'updatedAt')
```

---

## Actions & Optimistic UI

`action` wraps generator functions (`function*`) so writes stay transition-coordinated across `yield` points and are attributed to the originating interaction.

```ts
const [todos, setOptimisticTodos] = createOptimisticStore((_draft) => api.list(), [])

const addTodo = action(function* (todo: Todo) {
  // Optimistic write: shows expected value immediately; never reads as pending itself
  setOptimisticTodos((s) => {
    s.push(todo)
  })
  yield api.add(todo)
  refresh(todos) // quiet reconciliation with source of truth
})

const renameTodo = action(function* (todo: Todo, text: string) {
  setOptimisticTodos(() => {
    todo.text = text
  })
  affects(todo, 'updatedAt') // server updates this slot; mark it pending
  yield api.rename(todo.id, text)
  refresh(todos)
})

// Optimistic signal and waiting helper
const [name, setName] = createOptimistic('Alice')
const waitConfirm = action(function* () {
  yield until(() => confirmed(), { timeout: 5000 })
})
```

Division of labor in actions:
1. **Expected values**: write via `createOptimistic` / `createOptimisticStore` (automatically reverts or reconciles when the transition settles).
2. **Server-computed fields you cannot guess yet**: mark with `affects(target, key)`.
3. **Process affordances ("Saving…")**: write a separate `const [saving, setSaving] = createOptimistic(false)` inside the action (`setSaving(true)` before `yield`) — do not overload `isPending` for action status.

Optimistic guardrails:
- Do not write to an async optimistic source before its first answer has landed (`OPTIMISTIC_WRITE_BEFORE_LOAD`) — disable the control until loaded or keep drafts in a separate outbox list.
- Avoid `flush()` inside an action body (`FLUSH_IN_ACTION` throws in dev).
