# Diagnostics: Performance Pathologies & Responsiveness (Attribution Engine)

## Table of Contents

- [Evidence Loops & `feedback()` / `costs()`](#evidence-loops--feedback--costs)
- [Performance Pathologies](#performance-pathologies) (`HUGE_FAN_OUT`, `HUGE_FAN_IN`, `WIDE_SCOPE_DEPS`, `GRAPH_GROWTH`, `HOT_SCOPE_RERUNS`, `HOT_SCOPE_FANOUT`, `HOT_SCOPE_TIME`, `UNSTABLE_MEMO_OUTPUT`, `WASTED_RECOMPUTE`, `ASYNC_WATERFALL`, `EFFECT_WRITES_OWN_SOURCE`, `EFFECT_RELAY_TEAR`, `IMMUTABLE_UPDATE_IN_STORE`, `UNSTABLE_LIST_IDENTITY`)
- [Responsiveness & Holds](#responsiveness--holds) (`SILENT_HOLD`, `LONG_HOLD`, `UNTRACKED_ASYNC_HANDLER`, `ABANDONED_FLIGHTS`, `FALLBACK_FLASH`, `STACKED_HOLDS`, `OPTIMISTIC_REVERTED`)

---

## Evidence Loops & `feedback()` / `costs()`

Except for `HUGE_FAN_OUT` (≥ 2000) and `HUGE_FAN_IN` (≥ 2000), these codes fire when attribution is enabled (`solid-js/attribution`, `@solidjs/diagnostics`, or `@solidjs/vite-plugin` `diagnostics` option exposing `POST /__solid/diagnostics` with `begin`, `active`, `whyDidRun`, `costs`, `end`).

### Reading `feedback()` Tables

Import `feedback` and `costs` from `solid-js/attribution` (or inspect `artifact.attribution.feedback` / `.costs`):

- `sources`: grouped by async blocker set, ranked by silent hold time (`holds`, `heldMs`, `worstMs`, `silent`, `silentMs`, `acknowledgedBy`, `latestOnly`, `interactions`, `writes`, `actions`).
- `interactions`: grouped by user event + target (`runs`/`selfMs`/`worstDispatchMs` for synchronous flush cost; `holds`/`heldMs`/`silentMs`/`worstHoldMs` for async hold UX).
- `navigations`: per route pattern (`navigations`, `settledMs`, `worstMs`, `held`, `silent`, `superseded`, `redirected`).
- `flights`: per async source (`flights`, `landed`, `abandoned`, `landedMs`, `worstMs`).
- `fallbacks`: per `<Loading>` boundary (`shows`, `shownMs`, `worstMs`, `flashes` under 150ms).

### Verifying Fixes with `@solidjs/diagnostics`

Re-run `captureArtifact` after fixing: the code disappears from `artifact.diagnostics`, `expectRerunBudget` / `expectNoWaste` pass for compute cost codes, and `expectNoSilentHolds` (`maxSilentHoldMs: 0`) passes for every hold. See `frontend/node_modules/@solidjs/diagnostics/skills/agent-loops/SKILL.md` (if `@solidjs/diagnostics` is installed) for the full capture loop.

---

## Performance Pathologies

### HUGE_FAN_OUT

One value has too many subscribers (always on ≥ 2000; attribution ≥ 250), so one write re-runs all of them (`data.write` is `write`, `refresh`, or `async`). Classic cause: every row checking `row.id === selectedId()`. Invert into a store keyed by id (`selected[row.id]`, or `createProjection`) so only flipped keys update.

### HUGE_FAN_IN

Always-on backstop: one computation tracked 2000+ sources in a single pass. Narrow the reads or split the derivation into smaller memos that each read only what they need. Enable attribution (`WIDE_SCOPE_DEPS`) to print the source names.

### WIDE_SCOPE_DEPS

Attribution check: a scope subscribed to 200+ sources (lists up to 12 in the message). Narrow reads or split into smaller memos.

### GRAPH_GROWTH

The live reactive graph and long-lived nodes (`data.survived`) grew across consecutive visits to `data.route`. `data.grew` pinpoints the leak:
- `owners`: undisposed `createRoot()` or a `Portal` mounted per visit.
- `computations` (with `owners` flat): unowned effect/memo kept alive by long-lived sources.
- `edges` alone: subscription per visit to a long-lived store/signal.

Check `data.routes` for:
1. `createRoot()` whose disposer was dropped — return it from `onSettled` or call in `onCleanup`.
2. Listeners/observers registered outside an owner — move under the component owner with `onCleanup`.
3. `Portal`, panel, or modal mounted into a long-lived root on every route visit without unmounting.
4. Unbounded entity caches creating a root per key — bound or evict unread entries.

Inspect counts on demand with `graphSize()` or `OBSERVE.records.subscribe('graph', ...)` from `solid-js/attribution`. Do not mask leaks with periodic global sweeps; fix ownership lifetime.

### HOT_SCOPE_RERUNS

A scope re-ran too often (for example driven by a per-frame or per-pointermove signal). Move the hot read out of the scope or gate it behind a slower memo with `equals`.

### HOT_SCOPE_FANOUT

Many scopes went hot from one root cause named in the message. Fix the single root cause (invert keyed lookups into a store/projection, or gate a hot signal behind a slower memo).

### HOT_SCOPE_TIME

A scope's summed compute time exceeded its per-window budget. Profile the compute, memoize sub-derivations, or move heavy work off the reactive path.

### UNSTABLE_MEMO_OUTPUT

A memo returns referentially-new but shallowly-equal objects/arrays on every run so downstream subscribers always re-run. Return stable references or supply a structural `equals` option.

### WASTED_RECOMPUTE

Mirror of `UNSTABLE_MEMO_OUTPUT`: a memo's `equals` gate closed almost every time (`data.wasted` of `data.runs`), wasting `data.wastedMs` on work nobody used. Fix upstream where `data.causes` originates:
- Read a narrower slice (`user.name` on a store, or `const name = createMemo(() => user().name)` on an object signal).
- Add `equals` on the upstream source.
- Split a cheap field-extracting memo in front of an expensive derivation.

Do **not** add `equals` to the already-closing scope; stop the upstream notification that starts it.

### ASYNC_WATERFALL

Async flights ran sequentially instead of in parallel (`attribution.history('waterfall')` shows the chain). Repairs in preference order:
1. Derive independent requests from the same inputs and **read all async sources before using any** in one scope (a `NotReadyError` throw on the first read prevents later reads from even starting).
2. If data dependencies are intrinsic, preload on route/hover or join server-side.
3. If an external cache/preloader already started the work earlier, stamp the returned promise with `attribution.markFlight(promise, startedAt)` from `solid-js/attribution`.

### EFFECT_WRITES_OWN_SOURCE

An effect callback wrote a value its own inputs depend on (directly or via memos, or across a multi-effect relay cycle), forcing a two-pass flush with an inconsistent intermediate frame (clamping, resetting, defaulting). Replace with a derived `createMemo` (`const page = createMemo(() => Math.min(rawPage(), max()))`) or normalize inside the setter/event handler before writing.

### EFFECT_RELAY_TEAR

Derived state mirrored by `createEffect(() => f(a()), (v) => setS(v))` caused readers to run twice for one upstream write (inconsistent frame before the effect's write lands).
- If `S` is derived from `a`, delete the signal and effect and replace with `const s = createMemo(() => f(a()))` (or read `a` directly for a passthrough).
- If the effect legitimately measures DOM/time/refs outside the reactive graph (`createEffect(open, () => setFlipped(measure()))`), omit the unused parameter on the `apply` callback (`() => ...` rather than `(v) => ...`) so it is not classified as a copy.
- Never defer the write into `queueMicrotask` to silence the warning.

### IMMUTABLE_UPDATE_IN_STORE

A store setter replaced an object or array container with a spread/filter copy (`draft.user = { ...draft.user, name }`, `draft.items = [...draft.items, x]`), forcing every reader of the container path to re-run for one changed leaf. Mutate the draft in place (`draft.user.name = name`, `draft.items.push(x)`, `draft.items.splice(i, 1)`), or merge incoming server arrays via `reconcile(data, 'id')(draft.items)`.

### UNSTABLE_LIST_IDENTITY

A `mapArray` / `<For>` update destroyed and recreated most rows even though incoming items were field-equivalent (e.g., fresh objects from a refetch). Key `<For>` by a stable id (`<For each={rows()} keyed={(r) => r.id}>`) or merge into a store with `reconcile(data, 'id')`. If a `keyed` function is already set (`data.keyed: true`), ensure it returns a stable field rather than a fresh object/timestamp.

---

## Responsiveness & Holds

### SILENT_HOLD

A write landed on async work and was held (preventing a torn screen), but nothing on screen acknowledged the wait during the hold (`holds.infoMs` 100ms, `holds.warnMs` 200ms). **Always add feedback; never remove the hold or wrap in `untrack`**:
- Show the wait via `isPending(() => blocker())` or `isPending(() => derived())`.
- Reflect the user's input immediately with `latest(() => source())`.
- Show optimistic results in actions with `createOptimistic` / `createOptimisticStore`.

### LONG_HOLD

An acknowledged hold ran past `longHolds.infoMs` (500ms) / `longHolds.warnMs` (1000ms), leaving stale UI on screen too long. Wrap the data reader in `<Loading on={changedInput()} fallback={<Skeleton />}>` so the write commits at once and displays a skeleton where data lands, or preload/cache the source (stamping with `markFlight`). Do not remove the acknowledgement or move the write off the async path.

### UNTRACKED_ASYNC_HANDLER

An `async` event handler awaited work before making any reactive write (`onClick={async () => setResult(await save())}`), leaving the click silent with no hold tracked. Convert to `action(function* () { ... })` (and add `isPending` / optimistic UI), or write a `createOptimistic(false)` saving flag synchronously before the first `await`. Adding `try/finally` around a plain `await` does not fix this.

### ABANDONED_FLIGHTS

One async source launched repeated flights and discarded previous answers before settlement (search-as-you-type on every keystroke). Insert a debounced or equality-gated `createMemo` between the raw input and the fetch, key fetches on parsed queries rather than raw text, or stamp shared preloads with `markFlight`. Do not cache promises in an external signal outside the reactive graph.

### FALLBACK_FLASH

A `<Loading>` fallback appeared and disappeared within 150ms (`info` severity). Preload/cache data (`markFlight`), lift the read above the child boundary if a parent already waits, or avoid keying `on` to something that changes more often than the data. Never add an artificial minimum-display timer.

### STACKED_HOLDS

Multiple user interactions piled into one open hold because nothing disabled or acknowledged the repeat click/input. Read `isPending(() => blocker())` to disable or dim the control while in flight, debounce typed inputs, and show `latest()` / optimistic feedback.

### OPTIMISTIC_REVERTED

`info` metric tracking how often an optimistic guess snapped back (`reverted`) or differed from the server's answer (`superseded`).
- Many `reverted`: surface action errors in the UI (`<Errored>` or an error signal written in the action) instead of snapping back silently.
- Many `superseded`: guess only fields the client can compute reliably and use `isPending` for server-derived fields.
- Never write an unconfirmed guess to the authoritative signal just to prevent revert.
