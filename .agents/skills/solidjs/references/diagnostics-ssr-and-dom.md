# Diagnostics: SSR, Hydration, Streaming, Head & DOM

## Table of Contents

- [Server Rendering Findings & Checks](#server-rendering-findings--checks) (`SSR_RENDER_ERROR_CONTAINED`, `SSR_SUBTREE_ABANDONED`, `SSR_STREAM_ABANDONED`, `LATE_HEADER_WRITE`, `DYNAMIC_ASYNC_COMPONENT`, `ASYNC_MEMO_ELEMENT`, `SERVER_ERROR_SANITIZED`, `FRAME_MARKER_CORRUPTED`, `SERVER_WRITE`, `REVEAL_IN_RENDER_TO_STRING`, `SSR_BOUNDARY_WATERFALL`, `SSR_CLIENT_CONTENT_MASKED`, `SSR_UNDECLARED_LIVE_SOURCE`, `SSR_LIVE_HOLE_LATCHED`, `LAZY_ASSET_UNMAPPED`, `PRELOAD_DESCRIPTOR_INVALID`, `HEAD_TAG_INVALID`)
- [DOM & Hydration Diagnostics](#dom--hydration-diagnostics) (`UNRECOGNIZED_INSERT_VALUE`, `UNSCOPED_HOLE_ALLOCATED_IDS`, `LOWERCASE_EVENT_ATTRIBUTE`, `UNCOMMITTED_INPUT_OVERWRITTEN`, `INVALID_HTML_NESTING`)

---

## Server Rendering Findings & Checks

Server diagnostics fall into two groups: **Findings** (`SSR_RENDER_ERROR_CONTAINED`, `SSR_SUBTREE_ABANDONED`, `SSR_STREAM_ABANDONED`, `LATE_HEADER_WRITE`, `DYNAMIC_ASYNC_COMPONENT`, `ASYNC_MEMO_ELEMENT`, `SERVER_ERROR_SANITIZED`, `FRAME_MARKER_CORRUPTED`) that exist in `observe` builds as well as dev, and dev-only **Checks** (`SERVER_WRITE`, `SSR_BOUNDARY_WATERFALL`, `SSR_CLIENT_CONTENT_MASKED`, etc.).

### SSR_RENDER_ERROR_CONTAINED

A component threw during SSR and a boundary routed the failure (`data.handling`):
- `fallback`: `<Errored>` rendered its fallback (200 response).
- `client`: enclosing `<Loading>` fragment rejected and the client re-rendered the subtree after hydration.
- `failed`: unhandled, request failed.

Fix the underlying error named in `data.error` under `ownerPath`, and consider placing `<Errored>` closer to the failing subtree.

### SSR_SUBTREE_ABANDONED

A streamed fragment failed while sibling/descendant async work was still pending, discarding their work and forcing a client rebuild. Fix `data.error` and wrap the failing read in its own `<Loading>` so siblings ship independently.

### SSR_STREAM_ABANDONED

The client disconnected (`consumer`), sink errored (`sink`), or `renderToStream`'s request `signal` aborted (`signal`) while `data.pendingFragments` were still rendering. Not an app correctness bug; at volume, optimize or defer slow data behind navigation.

### LATE_HEADER_WRITE

A response header or status (`data.method` / `data.name`) was written after the response head flushed (dropped in prod; throws in dev). Move header/cookie writes before the first flush (above any `<Loading>` fallback that ships with the shell) or before returning from the handler.

### DYNAMIC_ASYNC_COMPONENT

An async `dynamic()` source resolved to a client component function, which cannot serialize across hydration (so the memo rejects in every tier and hits `<Errored>`). Keep the component choice synchronous (read a `createMemo` over async data) or use `lazy()` for code splitting; only server components or tag names may resolve asynchronously from `dynamic()`.

### ASYNC_MEMO_ELEMENT

An async memo or async iterable resolved on the server to rendered output (JSX, component result, or `<Loading>`/`<Errored>`), which cannot serialize for client adoption and rejects in every tier. Return plain serializable data from the async memo and render JSX from it inside the component (content under `<NoHydration>` is unaffected).

### SERVER_ERROR_SANITIZED

Production replaced a server error with a generic `Error` on the wire (`data.source`: `"server-function"` or `"ssr"`). Fix the underlying server failure; if a specific error message is meant for the client, brand it with `markSafeError` or map it in `wrapInvocation` instead of disabling sanitization. To observe production server failures without `OBSERVE`, register `configureServerErrors({ onError })` from `@solidjs/web`.

### FRAME_MARKER_CORRUPTED

(Client) A server frame slot start comment marker lacked its sibling end marker because invalid HTML nesting split the DOM during parsing or a CDN/minifier stripped HTML comments. Fix the HTML nesting in server markup and serve frame documents with `Cache-Control: no-transform`.

### SERVER_WRITE

A signal, store, or optimistic setter ran during SSR. Server renders are pure (state enters via async sources, not setters). Derive state (`createStore(fn, seed)`, `createMemo`) or make a subscription the async source itself.

### REVEAL_IN_RENDER_TO_STRING

Nested `<Reveal>` with `collapsed` or `order="together"` requires streaming coordination; `renderToString` has no stream. Switch to `renderToStream` or remove the ordering constraint.

### SSR_BOUNDARY_WATERFALL

A `<Loading>` boundary took multiple sequential server passes (`data.passes - 1` waits, `data.sequentialMs`). Derive independent reads from the same inputs and read **all** async sources before using any, preload dependent data / join requests, or stamp pre-started cache promises with `OBSERVE.attribution.markFlight` (2 waits = `info`, 3+ = `warn`).

### SSR_CLIENT_CONTENT_MASKED

A `<Loading>` boundary turned out to contain a `ssrSource: "client"` read only after earlier server async passes ran and shipped the fallback, discarding the server work when handing off to the client. Give the client-only read its own `<Loading>` boundary, or read it before the server async data so handoff happens on the first pass.

### SSR_UNDECLARED_LIVE_SOURCE

A server component rendered into a document read an async iterable that kept producing after 5s (`data.afterMs`), holding the document open. Declare the server function `live(...)` (takes first value and closes, client resumes stream) or bound the stream.

### SSR_LIVE_HOLE_LATCHED

A live markup hole or attribute in a server component stopped updating because re-running it created a pending async scope (`data.cause: "owners"`) or placed a client slot in an attribute (`"records"`). Hoist async sources (`createMemo` over fetch/stream) to the component body and keep slot calls in element content, not tag attributes.

### LAZY_ASSET_UNMAPPED

A `lazy()` chunk lacked `$$moduleUrl` or its resolver threw, preventing preloading so it loads late during hydration. Verify the bundler plugin (`@solidjs/vite-plugin`) covers the module.

### PRELOAD_DESCRIPTOR_INVALID

A `registerAsset('preload')` descriptor had an invalid field (`data.field`: missing `as`, non-string `href`, malformed `imagesrcset`). Fix the descriptor source / bundler manifest configuration.

### HEAD_TAG_INVALID

A `useHead` call violated head rules (`data.reason`):
- `non-head-tag` / `invalid-attribute`: only valid head tags and attributes.
- `props-error` / `group-error`: fix the throwing props getter.
- `after-shell-flush`: register head tags above `<Loading>` boundaries before the shell flushes.
- `outside-render`: call `useHead` inside a component body.
- `duplicate-title`: only one `<title>` per group (last wins).

---

## DOM & Hydration Diagnostics

### UNRECOGNIZED_INSERT_VALUE

A value the renderer cannot render (plain object, symbol — `data.type`) was placed in a JSX insert and skipped. Often happens when inserting a component function instead of `<Comp />` or an object instead of `obj.label`.

### UNSCOPED_HOLE_ALLOCATED_IDS

A JSX expression hole received a **function** (`const renderHead = () => props.header; <div>{renderHead}</div>`) that built hydratable DOM unscoped, shifting hydration IDs on client vs server and detaching nodes/handlers. Call the function at the JSX hole (`{renderHead()}`) or build the value into a variable first (`JSX.Element` already forbids functions in TypeScript).

### LOWERCASE_EVENT_ATTRIBUTE

A function was passed to an `on...` attribute that does not start with `on` + uppercase letter (e.g., `onclick={save}` or spread `on:click`). Only camelCase `onClick` binds events in Solid 2.0; lowercase names stringify the function into an attribute. Change to camelCase `onClick` (unless an inline string handler attribute was truly intended).

### UNCOMMITTED_INPUT_OVERWRITTEN

A stateful DOM property (`value`, `checked`, `selected`, `muted`) re-wrote its last bound value over uncommitted user edits because another dynamic attribute in the same template re-ran the grouped template effect, a spread re-evaluated, or an `equals: false` source emitted. Store editable state in a draft signal updated via `onInput` (`setDraft(e.currentTarget.value)`), use `defaultValue`/`defaultChecked` for uncontrolled inputs, or reject invalid characters directly (`e.currentTarget.value = next`) instead of re-writing an unchanged signal.

### INVALID_HTML_NESTING

Browser HTML parsing restructured invalid markup across component boundaries (`<div>` inside `<p>`, `<a>` inside `<a>`, `<tr>` directly inside `<table>` without `<tbody>`, `<form>` inside `<form>`), moving nodes away from where hydration expects them. Fix the element tags or add explicit structure (`<table><tbody><For ...>...</For></tbody></table>`).
