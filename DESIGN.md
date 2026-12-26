# Folio Design System

Single source of truth for design tokens: [frontend/panda.config.ts](frontend/panda.config.ts) (`strictTokens: true`).

## 1. Visual Direction and Core Principles

1. Uncolored neutral darkroom canvas. Dark mode uses pure neutral graphite (`#111111`, `#151515`, `#181818`, `#1D1D1D`, `#222222`, `#2A2A2A`) and light mode uses silver gelatin paper neutral (`#EFEFEF`, `#F5F5F5`, `#FFFFFF`, `#EAEAEA`) with zero warm or cool color cast, so 16-bit PNG and RAW tonal judgments remain accurate.
2. Single accent focus. Darkroom vermilion (`#B92B27` light, `#E0524D` dark) is reserved for active commit actions (modal confirm CTA, selection ring, EXIF override markers); resting browse top-bar export controls stay quiet.
3. Sharp print crop and optical monospace metrics. Photo tiles use a minimal `2px` radius with `6px` photo grid gutters. Dimensions, frame counts, and EXIF camera settings use `fonts.mono` with `tabular-nums`, while tooltip copy stays in `fonts.sans`.
4. Instant keyboard culling, interruptible overlays. High-frequency culling shortcuts (`P`, `X`, `U`, `1`–`5`, arrow keys), badge visibility toggle (`J`), and the `⌘K` command palette run at `0ms`. Popovers and drawers use interruptible `cubic-bezier(0.23, 1, 0.32, 1)` CSS transitions.
5. Quiet surface stepping over form clutter. Sidebars, settings cards, and inspector groups rely on subtle tonal surface stepping (`bg.sidebar` outer shell, `bg.canvas` inset frame, `bg.card` grouped inset containers) and low-opacity `border.subtle` dividers with natural sentence-case headings. EXIF editing opens inline on the clicked row.

## 2. Design Tokens

Application code in `frontend/src/` references semantic tokens from `styled-system` only; raw color or pixel literals are prohibited. Both `data-theme="light"` and `data-theme="dark"` enforce WCAG text contrast of at least `4.5:1` for body copy and optical labels.

### 2.1 Surface

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg.canvas` | `#F5F5F5` | `#111111` | App backdrop, photo grid, and lightbox stage |
| `bg.sidebar` | `#EFEFEF` | `#151515` | Outer window shell, sidebar backdrop, and settings rail |
| `bg.surface` | `#FFFFFF` | `#181818` | Inspector, export pane, and standard panels |
| `bg.card` | `#FFFFFF` | `#1D1D1D` | Grouped inset settings cards, inspector sections, and quiet stage containers |
| `bg.chrome` | `rgba(245, 245, 245, 0.80)` | `rgba(17, 17, 17, 0.78)` | Translucent scroll-under top bar (`20px` blur, solid under reduced transparency) |
| `bg.raised` | `#EAEAEA` | `#2A2A2A` | Active nav rows, active ⌘K row, secondary buttons, segmented wells |
| `bg.float` | `#FFFFFF` | `#222222` | Popovers, ⌘K palette, auto-peek sidebar, batch bar, toasts, and modals |
| `bg.fill` | `rgba(20, 20, 20, 0.035)` | `rgba(255, 255, 255, 0.045)` | Row hover fill, keycap badges, quiet pill surface |
| `bg.scrim` | `rgba(20, 20, 20, 0.24)` | `rgba(10, 10, 10, 0.72)` | Modal and ⌘K command palette backdrop scrim |
| `bg.badge` | `rgba(17, 17, 17, 0.62)` | `rgba(17, 17, 17, 0.62)` | Frosted corner badge (`6px` blur) on photo tiles |

### 2.2 Text

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `fg.default` | `#141414` | `#ECECEC` | Headings, body copy, EXIF values, active nav text |
| `fg.secondary` | `#525252` | `#A3A3A3` | Secondary labels, inactive nav rows, helper copy |
| `fg.muted` | `#666666` | `#919191` | Field keys, counts, footers, cleared EXIF values |
| `fg.onAccent` | `#FFFFFF` | `#111111` | Text and icons on solid `accent.default` and `status.reject` buttons |
| `fg.badge` | `#ECECEC` | `#ECECEC` | High-contrast label text on `bg.badge` overlays |

### 2.3 Border

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `border.hairline` | `rgba(20, 20, 20, 0.10)` | `rgba(255, 255, 255, 0.10)` | Control borders, focus boundaries, and high-contrast dividers |
| `border.subtle` | `rgba(20, 20, 20, 0.065)` | `rgba(255, 255, 255, 0.07)` | Inset card outlines, grouped list dividers, and quiet canvas edges |
| `border.floatTop` | `rgba(20, 20, 20, 0.12)` | `rgba(255, 255, 255, 0.12)` | Floating panel top highlight and popover outer border |

### 2.4 Accent and Semantic Status

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `accent.default` | `#B92B27` | `#E0524D` | Active dialog commit CTA, selection ring, EXIF override marker |
| `accent.soft` | `rgba(185, 43, 39, 0.12)` | `rgba(224, 82, 77, 0.16)` | Quick-add target toggle and EXIF override badge bg |
| `status.pick` | `#1B7348` | `#4CC38A` | Pick flag, success toast icon, completion indicator |
| `status.pickSoft` | `rgba(27, 115, 72, 0.14)` | `rgba(76, 195, 138, 0.16)` | Pick badge background |
| `status.reject` | `#B92B27` | `#E55A55` | Reject flag, destructive actions, error toast icon |
| `status.rejectSoft` | `rgba(185, 43, 39, 0.12)` | `rgba(229, 90, 85, 0.16)` | Error indicator and destructive badge background |
| `status.warn` | `#945400` | `#E5A93C` | Star ratings, missing roots/assets, iCloud WAL notice, cleared field marker |
| `status.warnSoft` | `rgba(148, 84, 0, 0.12)` | `rgba(229, 169, 60, 0.16)` | Warning banners and cleared EXIF field badge background |
| `status.pickOnBadge` / `status.rejectOnBadge` / `status.warnOnBadge` | `#4CC38A` / `#E55A55` / `#E5A93C` | `#4CC38A` / `#E55A55` / `#E5A93C` | High-contrast triage/warning glyphs over fixed-dark `bg.badge` pills in both themes |

### 2.5 Typography

Font families: `fonts.sans` (`-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif`), `fonts.display`, and `fonts.mono` (`ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace`).

| `textStyle` | Spec | Use |
| --- | --- | --- |
| `title` | `600 20px / 26px` (`-0.015em`) | Workspace view headings and empty-state title |
| `lightboxTitle` | `600 24px / 30px` (`-0.018em`) | Lightbox and collection cover title |
| `body` | `400 14px / 20px` | Inspector text inputs, modal body copy, descriptions |
| `control` | `500 13px / 18px` | Buttons, sidebar nav rows, filter chips, menu items |
| `mono` | `400 12px / 16px`, `tabular-nums` | EXIF values, filenames, pixel dimensions, shortcuts |
| `meta` | `400 12px / 16px` | Property labels, secondary hints, section captions |
| `badge` | `500 11px / 14px` | Tile corner format tags, sidebar status pills, keycaps |

### 2.6 Spacing, Sizes, and Radii

- Spacing: `spacing.1` (`4px`), `spacing.1.5` (`6px` grid gutter), `spacing.2` (`8px`), `spacing.3` (`12px` canvas and panel padding), `spacing.4` (`16px`), `spacing.6` (`24px`).
- Control and row sizes: `sizes.control` (`32px`), `sizes.controlSm` (`28px`), `sizes.chip` (`26px`), `sizes.row` (`30px`), `sizes.icon` (`15px`), `sizes.zoomReadout` (`46px`), `sizes.progressH` (`4px`), `sizes.progressSmH` (`2px`).
- Shell dimensions: `sizes.topbar` (`44px`), `sizes.topbarLightbox` (`44px`), `sizes.filterbar` (`40px`), `sizes.batchbar` (`44px`), `sizes.filmstrip` (`68px`), `sizes.sidebar` (`220px`), `sizes.inspector` (`280px`), `sizes.inspectorLightbox` (`300px`), `sizes.gridMin` (`560px`).
- Dialog and overlay dimensions: `sizes.popoverW` (`280px`), `sizes.cmdk` (`560px`), `sizes.modalSm` (`440px`), `sizes.settingsModalW` (`760px`), `sizes.settingsModalH` (`540px`), `sizes.settingsNavW` (`184px`), `sizes.settingsControlW` (`220px`), `sizes.exportModalW` (`960px`), `sizes.exportModalH` (`640px`), `sizes.exportFooter` (`56px`).
- Radii: `radii.none` (`0px`), `radii.photo` (`2px`), `radii.badge` (`3px`), `radii.control` (`6px`), `radii.canvas` (`8px`), `radii.panel` (`10px`), `radii.modal` (`12px`), `radii.full` (`9999px`).

### 2.7 Depth, Motion, and Z-Index

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `shadows.subtle` | `0 1px 2px rgba(0, 0, 0, 0.05)` | `none` | Light mode raised control shadow |
| `shadows.float` | `0 8px 24px rgba(0, 0, 0, 0.08)` | `0 12px 32px rgba(0, 0, 0, 0.45)` | Popovers, modals, ⌘K palette, batch bar, toasts |
| `durations.instant` | `0ms` | `0ms` | Culling keys (`P/X/U/1–5`), badge toggle (`J`), `⌘K`, selection |
| `durations.press` | `120ms` | `120ms` | Button active press (`scale(0.97)`), window focus fade |
| `durations.exit` | `140ms` | `140ms` | Overlay and popover exit transition |
| `durations.popover` | `160ms` | `160ms` | Origin-aware popover transition (`scale(0.95)` to `1`) and thumbnail fade-in |
| `durations.panel` | `220ms` | `220ms` | Drawer slide, modal fade-scale, toast entrance |
| `durations.spin` | `800ms` | `800ms` | Background scan indicator rotation cycle |
| `easings.out` | `cubic-bezier(0.23, 1, 0.32, 1)` | `cubic-bezier(0.23, 1, 0.32, 1)` | Standard UI enter, exit, and tactile press curve |
| `easings.inOut` | `cubic-bezier(0.77, 0, 0.175, 1)` | `cubic-bezier(0.77, 0, 0.175, 1)` | On-screen movement and layout transitions |
| `easings.drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | `cubic-bezier(0.32, 0.72, 0, 1)` | Compact sidebar drawer slide curve |
| `easings.linear` | `linear` | `linear` | Continuous progress and spinner rotation |
| `animations.spin` | `spin 800ms linear infinite` | `spin 800ms linear infinite` | Continuous scan indicator rotation |
| `animations.scanSweep` | `scanSweep 1400ms easings.inOut infinite` | Same | Indeterminate `ProgressBar` sweep |
| `zIndex` | `base: 0`, `sticky: 10`, `batch: 20`, `drawer: 30`, `lightbox: 40`, `modal: 50`, `popover: 60`, `command: 70`, `toast: 80` | Same | Overlay stacking order |

## 3. Layout Rules

All views maintain zero horizontal overflow at or below `1024px` and `860px` breakpoints.

| View | Header and Navigation | Content Width and Density | Responsive Behavior |
| --- | --- | --- | --- |
| Browse and Collection | Full-height `220px` `bg.sidebar` rail (`44px` top window strip, bottom library switcher & utility icons), desktop inset `8px`-radius `bg.canvas` frame (`0px` in fullscreen/compact), translucent scroll-under `44px` top bar (`⌘K` search, filter, inspector, quiet Export), collapsible `40px` filter bar | Fluid justified photo grid `>=560px` (`6px` gap, `12px` padding plus top chrome clearance) or Collection Gallery Wall, `280px` docked right inspector | `<1024px`: inspector collapses into `280px` overlay drawer; `<=860px`: sidebar collapses (`⌘\`) with left-edge auto-peek below traffic lights; top bar reveals `border.subtle` divider after scrolling past `2px`; multi-select mounts `44px` floating bottom batch bar |
| Lightbox | `44px` borderless top bar (middle-truncated filename, count, dimensions, zoom readout, `Tab` chrome toggle, secondary Export) | Centered `2560px sRGB` preview canvas, centered floating `68px` bottom filmstrip (dims when idle), `300px` right inspector | `Space` toggles Lightbox open/close (holding `Space` past `240ms` dismisses on release); `Esc` exits in layers (overlay, compact inspector, Fit zoom reset, close Lightbox); `Tab` toggles all chrome and filmstrip visibility in `0ms` |
| Export Modal | `960x640` split modal with pinned `56px` destination and action footer | `56%` live watermark and EXIF frame preview pane, `44%` three-tab control form | Tab switches and EXIF field toggles never resize the modal container |
| Empty Library and Relocate | Shared full-height `220px` sidebar and split `44px` top bar, non-blocking top iCloud WAL warning banner | Open darkroom light-table stage (`Add Photo Folder...`); `440px` relocate confirmation dialog | Relocate updates `roots.path` only, preserving ratings, tags, collections, and EXIF overrides |

## 4. Component Rules

### 4.1 Button and Segmented Control
- Variants: `primary` (at most one per screen/dialog, `accent.default` + `fg.onAccent`), `secondary` (`bg.raised` + `hairline`), `ghost` (top bar controls; transparent at rest, subtle `bg.fill` rounded pill on hover, borderless `bg.raised` when active/expanded), `danger` (destructive confirmation), `segmented` (export tabs and mutually exclusive mode switches).
- Interaction: hover states are gated by `canHover`; active press scales to `0.97` (`120ms`); disabled opacity is `0.42`. Never use gradients, outer glows, or bold weight shifts on hover.

### 4.2 Photo Tile
- Nine supported states: default, hover (pointer-only top-right check circle), single-selected and multi-selected (single crisp `2px` inner `accent.default` outline without corner ticks), Pick (`Pick` badge), Reject (image dimmed to `42%` opacity), ThumbHash placeholder, missing file (warm border + `folder-x` cue), offline volume cached preview.
- Resting badge toggle: lightweight frosted corner badges (`RAW`/`PNG`/`JPG`, star rating, `Pick`/`Reject`) render by default so paired RAW and processed exports are distinct (`JPG` sits at `72%` opacity at rest and `100%` on pointer hover); pressing `J` hides or restores all badges in `0ms` without cluttering the top bar.

### 4.3 Sidebar Nav Row and Filter Chips
- Single-column `30px` rows: Library views (`All Photos`, `Picks`, `Missing`), Collections (with optional `16px` rounded cover thumbnail), Folders, and flat Tags share `30px` height, `15px` icon column, sentence-case section headers (`Catalog`, `Collections`, `Folders`, `Tags`) without uppercase tracking, and right-aligned `fonts.mono` (`tabular-nums`) counts (`30+` tags collapse after the top 6 with an expand control). Rows stay transparent at rest, show a subtle `bg.fill` rounded pill on hover, and show a borderless `bg.raised` rounded rectangle when selected (without a side accent bar). Folder, collection, and tag rows reveal `...` over the right-aligned count slot on hover/focus and support right-click context menus.
- Status pills: offline roots show muted `Offline` pill, and missing items show `status.warnSoft` count pill. Long paths truncate in the middle so right-side pills are never clipped.
- Filter chips: `40px` filter bar chips mark active state with `1px accent.default` border and `fg.default` text without solid background fills.

### 4.4 Inspector Metadata and EXIF Override
- Read-only by default, inline row edit: Title, Caption, and Alt render as borderless reading text at rest and reveal an outline on hover/focus. Below a single-line shooting summary, the 9 editable shooting parameters (`make`, `model`, `lens_model`, `focal_length_mm`, `focal_length_35mm`, `aperture`, `shutter_speed`, `iso`, `exposure_bias`) plus `captured_at` render inside a `bg.card` grouped list with `border.subtle` dividers. Clicking a row opens an inline editor with a Hide-in-Frame toggle, Restore, and Save. Low-frequency file/device details collapse by default.
- Resolution precedence and multi-select: evaluate `cleared_fields` (strikethrough + `Hidden`), then non-NULL override (`accent.default` + `Override`), then `asset_exif`, then `—`. Multi-selection shows dashed mixed placeholders and never overwrites unedited fields.

### 4.5 Popovers, Tooltips, Kbd, Shortcut Help, Progress Bars, Modals, ⌘K, and Toast
- Motion separation: `⌘K` palette opens at `0ms` with first row focused and neutral `bg.raised` active highlight; Popovers (`bg.float`, `border.floatTop`, `shadows.float`, `zIndex.popover`) scale from `0.95` to `1` at `160ms` from trigger origin and exit at `140ms`; Tooltips (`bg.float`, `border.floatTop`, `shadows.float`, `textStyle.meta` in `fonts.sans`, `radii.control`, `zIndex.toast`) follow the same `160ms`/`140ms` enter/exit curve and display action labels alongside `<Kbd>` keycaps (`bg.fill`, `border.hairline`, `radii.badge`, `sizes.kbdMin`, `fonts.mono`) after a `400ms` initial hover delay (`300ms` skip-delay across adjacent triggers); Closing overlays set `pointer-events: none` immediately; Modals appear at `220ms` (`0ms` under `_motionReduce`) with focus lock and top-layer-first `Esc` dismissal. Settings and grouped forms use `bg.card` Grouped Inset Cards with sentence-case titles.
- Keyboard discovery (`?` Shortcuts modal): Pressing `?` (or `Mod+/`) opens a `680px` (`sizes.shortcutsModalW`) searchable two-column modal grouping all application shortcuts (`<Kbd>` chords, collapsing `0–5` ratings and arrow navigation) with initial focus on the search input, empty-input `?`/`Mod+/` dismissal, layered `Esc` clear-then-close, and `Mod+K` handoff to the command palette.
- Progress bars (`ProgressBar`) and rings (`ProgressRing`): `ProgressBar` renders a `4px` (`sizes.progressH`) or `2px` (`sizes.progressSmH`) rounded `bg.fill` track with a composite-only fill (`tone`: `neutral` `fg.default`, `muted` `fg.muted`, `accent` `accent.default`) driven by `transform: scaleX(...)` from `transformOrigin: left` (`durations.popover`, `easings.out`) or `animations.scanSweep` when indeterminate. `ProgressRing` renders a `15px` SVG circular track and determinate/spinning arc using the same `neutral`, `muted`, and `accent` tones.
- Top-bar Activity control: placed immediately left of the Inspector toggle in the right top-bar chrome group (Rescan, Theme, and Settings actions live in the sidebar bottom utility strip and `⌘K`). Ambient background maintenance (auto thumbnail prewarming and ThumbHash backfill) renders as a quiet `iconSm` ghost `ProgressRing` button (`muted`); user-initiated foreground tasks (Exports with `accent`, Catalog Scans, and manual folder thumbnail prewarming, delayed `180ms` while indeterminate) expand on `> 860px` into a `sizes.chip` (`26px`) `bg.fill` pill showing `ProgressRing`, short label, `fonts.mono` counter, and `+N` extra foreground count, folding back to `ProgressRing` at `<= 860px`. Clicking toggles the `sizes.popoverW` (`280px`) Activity popover (dismissed by clicking again, clicking outside, or pressing `Esc`), which displays inline `fonts.mono` counters and inline row cancel buttons without nested tooltips. Clean foreground completion with no remaining tasks shows a `1200ms` `status.pick` `Done` confirmation before fading out. All scan, prewarm, ThumbHash backfill, and export progress renders exclusively through this Activity control—the sidebar Rescan button and folder rows stay static while tasks run, and the empty-library folder-picker wait state renders only on the primary stage CTA button.
- Single-instance Toast host: culling shortcuts (`P`, `X`, `U`, `1`–`5`) never emit toasts. Toasts fire only for batch mutations (with Undo), incremental scan summaries, determinate export progress (with Cancel), and storage/permission errors (persistent until dismissed). Anchored top-right, `16px` below the top chrome, inside a Kobalte toast region (`Alt+T` moves focus to it); toasts close from their close button, `Esc`, or a rightward swipe.

## 5. Craft and Engineering Guardrails

1. Composite-only transitions: animate only `transform`, `opacity`, `background-color`, `border-color`, and `bottom`. Never transition `width`, `height`, `top`, `left`, or `font-weight` (`CLS = 0`), except the docked sidebar outer shell `width` (`220px` ↔ `0px`) paired with the fixed-width inner `transform` slide. Virtualized photo tiles use compositor-only WAAPI FLIP (`transform` over `durations.panel` `220ms`, `easings.drawer`, with `durations.popover` `160ms` `easings.out` `opacity` fade-in for newly revealed tiles) during density zoom (`[` / `]`), desktop sidebar collapse/expand, and folder switches, while disabling tile corner badge `backdrop-filter` during reflow and suppressing transform motion under `prefers-reduced-motion: reduce`.
2. Broken-data resilience: middle-truncate filenames (`L1040892…Final.PNG`), single-line end-truncate long lens names (`min-width: 0`) with full-value tooltips, and never fall back to `mtime_ns` or output `undefined`/`NaN` when EXIF timestamps or fields are missing or cleared.
3. macOS WKWebView alignment: set `overscroll-behavior: none` on `html, body`, `user-select: none` on interactive chrome, pointer-gated hover rules via Panda's `hover` condition (`@media (hover: hover) and (pointer: fine)` combined with `:hover`), `@media (prefers-reduced-transparency: reduce)` falling back translucent surfaces (`bg.chrome`, `bg.badge`) to solid surfaces without blur, and `@media (prefers-reduced-motion: reduce)` suppressing transform/position movement, backdrop transitions, and continuous spin while retaining subtle opacity transitions and softening dark↔light theme transitions only on explicit manual toggle.

## 6. Prohibitions

- Never write raw `#hex`, `rgb()`, `rgba()`, or unregistered spacing/size literals inside `frontend/src/`.
- Never add open delays or toast popups to `P`/`X`/`U`/`1`–`5` culling, selection changes, `J` badge toggles, or `⌘K`.
- Never open popovers from `scale(0)` or center them detached from their trigger.
- Never render all 9 EXIF fields as heavy open text inputs by default in the `280px` inspector.
- Never emit filesystem `mtime_ns` in an EXIF frame or ignore `cleared_fields`.
