# Components, Control Flow, DOM, SSR, Migration & Testing (Solid 2.0)

## Table of Contents

- [Props & Helpers](#props--helpers)
- [Control-Flow Components](#control-flow-components)
- [Context, Children, Lazy & Component Types](#context-children-lazy--component-types)
- [DOM Rendering, Refs, Attributes, Inputs & Classes](#dom-rendering-refs-attributes-inputs--classes)
- [SSR & Hydration](#ssr--hydration)
- [Complete 1.x → 2.0 Migration Table](#complete-1x--20-migration-table)
- [Testing Patterns (Vitest + `@solidjs/testing-library`)](#testing-patterns-vitest--solidjstesting-library)

## Props & Helpers

Props are reactive values, not accessors:

```tsx
const [count, setCount] = createSignal(0)

// Call site: pass the value
<Counter value={count()} />

// Child: read via props.x (never destructure)
function Counter(props: { value: number }) {
  return <div>{props.value}</div>
}
```

If a component genuinely needs a lazy getter (render props, lazy slots), name it explicitly (`getValue={() => count()}`) and document it.

```ts
import { merge, omit } from 'solid-js'

const merged = merge(defaults, props, overrides) // replaces mergeProps
const rest = omit(props, 'class', 'style') // replaces splitProps
```

Explicit `undefined` overrides defaults in `merge` and setters — omit optional keys instead of passing `key: undefined`.

---

## Control-Flow Components

```tsx
// 1. Keyed by item identity (default): item is raw value, i is Accessor<number>
<For each={items()}>
  {(item, i) => <Row item={item} index={i()} />}
</For>

// 2. Non-keyed (replaces <Index>): item is Accessor<T>, i is plain number
<For each={items()} keyed={false}>
  {(item, i) => <Row item={item()} index={i} />}
</For>

// 3. Custom key: BOTH item and i are accessors
<For each={items()} keyed={(t) => t.id} fallback={<Empty />}>
  {(item, i) => <Row todo={item()} index={i()} />}
</For>

// 4. Range / count (no diffing): i is plain number
<Repeat count={store.items.length} from={0} fallback={<Empty />}>
  {(i) => <Row name={store.items[i].name} />}
</Repeat>

// 5. Conditional: non-keyed function child receives Accessor<NonNullable<T>>;
//    keyed={true} receives raw value and remounts on identity change
<Show when={user()} fallback={<Login />}>
  {(u) => <Profile user={u()} />}
</Show>

// 6. Branching (same keyed / non-keyed callback rule on <Match>)
<Switch fallback={<NotFound />}>
  <Match when={route() === 'home'}>
    <Home />
  </Match>
  <Match when={user()}>
    {(u) => <Profile user={u()} />}
  </Match>
</Switch>

// 7. Async and Error boundaries
<Errored fallback={(err, reset) => <button onClick={reset}>Retry {String(err())}</button>}>
  <Loading fallback={<Spinner />} on={id()}>
    <Page />
  </Loading>
</Errored>

// 8. Coordinate sibling <Loading> boundaries (replaces <SuspenseList>)
// order: "sequential" (default) | "together" | "natural"
// collapsed applies to "sequential" only and hides tail fallbacks past the frontier
<Reveal collapsed>
  <Loading fallback={<Skeleton />}><Header /></Loading>
  <Loading fallback={<Skeleton />}><Body /></Loading>
</Reveal>
```

**Critical callback rule:** `<For>`, `<Show>`, and `<Match>` callbacks are **owners, not tracking scopes**. Calling `const x = item().x` at the top of the callback reads once and freezes at the initial value (`STRICT_READ_UNTRACKED`). Read accessors inside JSX, a `createMemo`, or a `createEffect` compute.

### Dynamic Components

```tsx
import { dynamic, Dynamic } from '@solidjs/web'
import { dynamicComponent } from 'solid-js'

// Factory form (canonical): stable component identity; composes with lazy() and polymorphic patterns
const Active = dynamic(() => (isEditing() ? Editor : Viewer))
return <Active value={value()} />

// Component-only factory (avoids retaining intrinsic-element runtime when tag strings are unused)
const Page = dynamicComponent(() => (page().editable ? Editor : Viewer))

// JSX wrapper convenience form
<Dynamic component={isEditing() ? Editor : Viewer} value={value()} />
```

---

## Context, Children, Lazy & Component Types

Context owns state per subtree (and per request on the server). Reserve module scope for constants and `createContext` definitions.

```tsx
// Canonical default-less form: missing Provider throws ContextNotFoundError
type TodosCtx = readonly [Store<Todo[]>, TodoActions]
const TodosContext = createContext<TodosCtx>()

function App() {
  return (
    <TodosContext value={createTodos()}>
      <TodoList />
    </TodosContext>
  )
}

function TodoList() {
  const [todos, { addTodo }] = useContext(TodosContext) // typed directly as TodosCtx
  return null
}

// Default form: only for primitive static fallbacks (theme, locale)
const Theme = createContext<'light' | 'dark'>('light')
```

Context rules:
- `<Ctx value={v}>` is the provider directly (`Ctx.Provider` is removed).
- `undefined` means "not provided": `createContext<T | undefined>(undefined)` is still default-less, and `<Ctx value={undefined}>` counts as no Provider. For an optional context, use `createContext<T | null>(null)`.
- Avoid redundant React-style `useTodos` hooks that re-throw on missing Provider — default-less `createContext<T>()` already throws and types `useContext` as `T`.

```ts
import {
  children,
  lazy,
  lazyModule,
  createUniqueId,
  type Component,
  type VoidComponent,
  type ParentComponent,
  type FlowComponent,
  type Ref,
} from 'solid-js'
import type { JSX, ValidComponent, ComponentProps } from '@solidjs/web'

const list = children(() => props.children)
list.toArray()

const Heavy = lazy(() => import('./Heavy'))
const Named = lazy(() => import('./pages'), { export: 'About' })
Heavy.preload()

const adminRoutes = lazyModule(() => import('./admin/routes'))
const id = createUniqueId() // hydration-safe DOM id
```

---

## DOM Rendering, Refs, Attributes, Inputs & Classes

```tsx
import { render, hydrate, Portal } from '@solidjs/web'

const dispose = render(() => <App />, document.getElementById('root')!)
hydrate(() => <App />, document.getElementById('root')!)

<Portal mount={document.body}>
  <Modal />
</Portal>
```

### Refs & Directives

`use:` directives are removed and are a compile error on native elements. Use `ref` callbacks or directive factories:

```tsx
let myButton: HTMLButtonElement | undefined
<button ref={(el) => (myButton = el)} />
<input ref={autofocus} />
<button ref={[autofocus, tooltip({ content: 'Save' })]} />
```

- A `ref` callback runs before the element is connected (`el.isConnected` is `false`, `el.ownerDocument.defaultView` is `null` unless the template includes a custom element). Use global `window`/`document`, or defer layout reads to `onSettled`.
- Inside `ref={[a, b]}`, every entry must be a callback (`let el` shorthand rewrite only works for single-ref).
- **Two-phase directive pattern**:

```ts
function titleDirective(source: () => string) {
  let el: HTMLElement | undefined
  createEffect(source, (value) => {
    if (el) el.title = value
  })
  return (nextEl: HTMLElement) => {
    el = nextEl
    el.title = source()
  }
}
```

### Attributes & Native Event Options

- HTML attributes are lowercase (`tabindex`, `readonly`, `inputmode`); event handlers are camelCase (`onClick`, `onInput`).
- Boolean attributes control presence/absence (`<video muted={false} />` removes the attribute).
- `on:`, `oncapture:`, `attr:`, `bool:`, `use:`, and `classList` on native elements are compile errors. For native listener options (`capture`, `passive`), attach in a `ref` callback (and register any cleanup in the owned factory via `onSettled`, never inside the unowned ref callback):

```tsx
const on = (type: string, handler: EventListener, options?: AddEventListenerOptions) => {
  let el: Element | undefined
  onSettled(() => () => el?.removeEventListener(type, handler, options))
  return (nextEl: Element) => {
    el = nextEl
    el.addEventListener(type, handler, options)
  }
}

<button ref={on('click', handleClick, { capture: true })} />
```

- **Event handlers bind once**: `onClick={cond() ? a : b}` picks once at mount (`STRICT_READ_UNTRACKED` in dev). Put the condition inside a stable handler: `onClick={(e) => (cond() ? a : b)(e)}`. (Spreads re-evaluate handlers when spread keys change, which is forced, not a pattern.)

### Form Inputs

`value={x()}` and `checked={x()}` write the DOM property whenever their grouped template effect runs — not by diffing against the DOM. Binding `value={committed()}` without a draft signal loses typed text when any sibling dynamic attribute in the template updates (`UNCOMMITTED_INPUT_OVERWRITTEN`).

```tsx
// Editable field: draft signal on onInput, commit on onChange/submit
const [draft, setDraft] = createSignal(() => props.name)
<input
  value={draft()}
  onInput={(e) => setDraft(e.currentTarget.value)}
  onChange={() => props.onCommit(draft())}
/>

// Filtering/rejecting input: write accepted value back to DOM directly
const [digits, setDigits] = createSignal('')
<input
  value={digits()}
  onInput={(e) => {
    const next = e.currentTarget.value.replace(/\D/g, '')
    e.currentTarget.value = next // unchanged signal alone will not revert DOM text
    setDigits(next)
  }}
/>

// Uncontrolled input
<input name="title" defaultValue={initialTitle} />
```

### Conditional Classes

Use array and object `class` syntax instead of `classList` or string `.filter(Boolean).join(' ')`:

```tsx
<div class="card" />
<div class={{ active: isActive(), invalid: !valid() }} />
<div class={['card', props.class, { active: isActive() }]} />
```

---

## SSR & Hydration

```ts
import { renderToString, renderToStream, isServer, isDev } from '@solidjs/web'
import { isHydrating, isHydratable, onHydrationEnd, NoHydration, Hydration } from 'solid-js'
```

- Hydration adopts async values answered by the server without re-fetching; `<Errored>` keeps server fallbacks until an input changes or `reset()` runs.
- Adopted computes still run once during hydration to track reads, with `Promise` and `fetch` faked (never settle): never cache promises or `import()` calls created inside a compute.
- `Portal` throws on the server.
- `<Reveal order="together">` and `<Reveal collapsed>` require `renderToStream` (awaiting `renderToStream` yields settled HTML; `renderToString` triggers `REVEAL_IN_RENDER_TO_STRING`).
- Server writes to signals/stores are inert and flagged (`SERVER_WRITE`); derive state instead.

---

## Complete 1.x → 2.0 Migration Table

### Removed APIs & Replacements

| Removed (1.x) | Replacement (2.0) |
| --- | --- |
| `batch(fn)` | Automatic microtask batching; `flush()` to drain synchronously |
| `createComputed` | `createMemo`, split `createEffect`, or `createSignal(fn)` |
| `createResource` | Async computations (`createMemo` / `createStore(fn)`) + `<Loading>` |
| `startTransition`, `useTransition` | Built-in transitions (`action`, `isPending`, optimistic APIs) |
| `on(deps, fn)` helper | Split `createEffect(() => deps(), (v) => fn(v))` |
| `onError` / `catchError` | `<Errored>` or `createEffect(compute, { effect, error })` |
| `produce` | Default draft-first setters in `createStore` |
| `createMutable`, `modifyMutable` | `createStore` with draft setters |
| `observable` | `createEffect` to push out; `createMemo(() => from(src))` to subscribe |
| `Index` | `<For keyed={false}>` |
| `indexArray` | `mapArray` |
| `use:dir={x}` | `ref={dir(x)}` or `ref={[a, b(x)]}` |
| `attr:` / `bool:` / `on:` / `oncapture:` | Plain attributes / camelCase Solid events / `ref` listeners |
| `resetErrorBoundaries` | `<Errored>` heals automatically |

### Renames

`Suspense` → `Loading`, `SuspenseList` → `Reveal`, `ErrorBoundary` → `Errored`, `mergeProps` → `merge`, `splitProps` → `omit`, `unwrap` → `snapshot`, `onMount` → `onSettled`, `createSelector` → `createProjection` (or `createStore(fn)`), `equalFn` → `isEqual`, `getListener` → `getObserver`, `<Ctx.Provider>` → `<Ctx value={...}>`, `classList` → `class={{...}}`.

---

## Testing Patterns (Vitest + `@solidjs/testing-library`)

```tsx
import { cleanup, fireEvent, render, renderHook, renderRef, testEffect } from '@solidjs/testing-library'
import { createRoot, createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it } from 'vite-plus/test'

describe('store and component tests', () => {
  const disposers: Array<() => void> = []

  afterEach(() => {
    while (disposers.length > 0) disposers.pop()?.()
    cleanup()
  })

  it('flushes synchronous signal writes before asserting', () => {
    const { count, setCount, dispose } = createRoot((d) => {
      const [c, s] = createSignal(0)
      return { count: c, setCount: s, dispose: d }
    })
    disposers.push(dispose)

    setCount(2)
    expect(count()).toBe(0) // not yet flushed
    flush()
    expect(count()).toBe(2)
  })

  it('tests async effects with testEffect', () =>
    testEffect((done) => {
      const [v, setV] = createSignal(0)
      createEffect(
        () => v(),
        (val) => {
          if (val === 0) setV(1)
          else if (val === 1) done()
        },
      )
    }))
})
```

- Always wrap standalone reactive primitives in `createRoot` and dispose them so computations do not leak across tests.
- Always call `flush()` after state setters (or `fireEvent` when checking immediate reactive/DOM changes synchronously).
- Use `renderRef` (not deprecated `renderDirective`) for testing ref functions.
