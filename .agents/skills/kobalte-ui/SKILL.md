---
name: kobalte-ui
description: Guide to @kobalte/core (Kobalte 2.1+) with SolidJS 2.0 across all 60 accessible headless components, styling via data-* attributes and --kb-* CSS variables, polymorphism (as), animations, i18n, and Folio src/ui/ Panda CSS wrappers. Use whenever building, wrapping, styling, animating, or troubleshooting Kobalte components (Dialog, Drawer, Select, Combobox, Search, DatePicker, TimeField, ColorPicker, Toast, Tabs, Resizable, Steps, Form controls, I18nProvider, etc.) even if the prompt doesn't explicitly name Kobalte.
---

# Working With Kobalte 2.1 + SolidJS 2.0

`@kobalte/core` `2.1.x` is built exclusively for **SolidJS 2.0** (`solid-js@^2.0.0`, `@solidjs/web@^2.0.0`). Older Kobalte `0.13.x` / Solid `1.x` patterns cause subtle compile or runtime bugs — apply the rules below first, and read the domain file under `references/` when you need exact props, sub-parts, `data-*` states, or `--kb-*` CSS variables.

## 1. Setup & SolidJS 2.0 + Kobalte 2.1 Essentials

1. **Subpath-only imports (no root barrel)**: `@kobalte/core` `package.json` only exports `"./*"`. Import every component from its own entry point (`@kobalte/core/dialog`, `@kobalte/core/select`, `@kobalte/core/i18n`, `@kobalte/core/colors`). Never `import { Dialog } from '@kobalte/core'`.
2. **Compound vs Namespace import styles**:
   - **Compound (direct usage)**: `import { Dialog } from '@kobalte/core/dialog'` -> `<Dialog><Dialog.Trigger />...</Dialog>`. `Dialog` *is* the root component; `<Dialog.Root>` does **not** exist on the compound object (removed in Kobalte 2).
   - **Namespace (wrapper components)**: `import * as KobalteDialog from '@kobalte/core/dialog'` -> `<KobalteDialog.Root>...</KobalteDialog.Root>`. Use this when exporting a component with the same name (`export function Dialog(...)`) to avoid shadowing.
   - **Exact casing**: `OTPField` in `@kobalte/core/otp-field` (uppercase `OTP`).
   - **I18n subpath**: `I18nProvider` and `useLocale` live in `@kobalte/core/i18n` (not `i18n-provider`).
3. **SolidJS 2.0 JSX & reactivity rules**:
   - `tsconfig.json` requires `"jsx": "preserve"` and `"jsxImportSource": "@solidjs/web"`. Import `type { JSX, ValidComponent } from '@solidjs/web'` (not `'solid-js'`).
   - Use `omit(props, ...)` and `merge(...)` from `'solid-js'` (replacing `splitProps` / `mergeProps`).
   - **Explicit `undefined` overrides defaults** in Solid 2.0 prop merging: `id={undefined}` or `shouldFocusWrap={undefined}` suppresses Kobalte's default. Omit optional props instead of passing `undefined`.
   - Native DOM attributes use lowercase (`tabindex`, `inputmode`, `autocomplete`, `readonly`, `spellcheck`), while Kobalte component options keep camelCase (`readOnly`, `autoFocus`).
   - Context providers take `value` directly: `<MyContext value={...}>` (no `.Provider`).
   - `createEffect(compute, apply)` is two-argument in Solid 2.0.

## 2. Cross-Cutting Patterns

- **Polymorphism (`as`)**: Components rendering DOM elements accept `as="a"` or `as={CustomButton}`. When passing a callback `as={(p) => <MyButton extra="x" {...p} />}`, spread `p` onto the element and keep event handlers on the Kobalte part or compose them. Always export/forward props cleanly when wrapping custom triggers.
- **Styling (`data-*` & `--kb-*`)**: Kobalte ships zero CSS. Style states via exposed attributes (`[data-expanded]`, `[data-closed]`, `[data-checked]`, `[data-indeterminate]`, `[data-selected]`, `[data-highlighted]`, `[data-disabled]`, `[data-invalid]`, `[data-placeholder-shown]`) and dynamic CSS variables (`--kb-popper-content-transform-origin`, `--kb-accordion-content-height`, `--kb-progress-fill-width`, `--kb-toast-swipe-move-x`, `--kb-color-current`).
- **Exit animations & `@starting-style`**: Kobalte suspends unmounting on `[data-closed]` until CSS transitions/animations finish. Pair `@starting-style` (enter) with `[data-closed]` (exit) in CSS, or pass `forceMount` when delegating mount lifecycle to JS animation libraries.
- **Portals & Popper**: Wrap floating `Content` (`Dialog`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Select`, `Combobox`, `Search`, `DatePicker`, `ColorPicker`) inside `*.Portal` so ancestor `overflow: hidden` or stacking contexts never clip overlays.
- **Collection-driven selection (`Select`, `Combobox`, `Search`)**: Pass `options`, `optionValue`, `optionTextValue`, `optionDisabled`, and `itemComponent` on `Root` instead of manually mapping static `<Item>` children inside `<Listbox>`.
- **Form inputs & hidden inputs**: Controls like `Checkbox`, `Switch`, `RadioGroup`, `SegmentedControl`, `Slider`, `Rating`, `FileField`, `DateField`, and `TimeField` require rendering their inner `Input` / `ItemInput` / `HiddenInput` sub-part for keyboard navigation, accessibility, and `<form>` submission.
- **Localization**: Wrap the root in `<I18nProvider locale="zh-CN">` from `@kobalte/core/i18n` so `Calendar`, `DatePicker`, `DateField`, `TimeField`, and `Statistic` format dates/numbers/RTL automatically.

## 3. Component Index & Selection Guide (All 60 Components)

Load the matching `references/*.md` file before writing non-trivial components or wrappers.

### Overlays & Menus -> [references/overlays-and-menus.md](references/overlays-and-menus.md)

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `AlertDialog` | `@kobalte/core/alert-dialog` | Destructive/confirm modal requiring explicit action (`role="alertdialog"`) |
| `Dialog` | `@kobalte/core/dialog` | General modal dialog; use `AlertDialog` for blocking confirmations |
| `Drawer` | `@kobalte/core/drawer` | Edge-anchored slide sheet with drag-to-dismiss and `snapPoints` (uses `Overlay`, no `Backdrop`) |
| `Popover` | `@kobalte/core/popover` | Interactive floating panel anchored to a trigger or `Anchor` |
| `Tooltip` | `@kobalte/core/tooltip` | Non-interactive hover/focus hint; use `Popover` or `HoverCard` for rich content |
| `HoverCard` | `@kobalte/core/hover-card` | Rich preview card opened on hover (links/cards) |
| `DropdownMenu` | `@kobalte/core/dropdown-menu` | Action menu opened from a button trigger |
| `ContextMenu` | `@kobalte/core/context-menu` | Action menu opened at pointer coordinates on right-click |
| `Menubar` | `@kobalte/core/menubar` | Desktop-style coordinated top menu bar (`Menubar.Menu`) |
| `NavigationMenu` | `@kobalte/core/navigation-menu` | Site nav links + hover panels sharing an animated `Viewport` |
| `Toast` | `@kobalte/core/toast` | Imperative `toaster.show`/`promise` queue into `<Toast.Region><Toast.List /></Toast.Region>` |

### Forms & Inputs -> [references/forms-and-inputs.md](references/forms-and-inputs.md)

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `Button` | `@kobalte/core/button` | Polymorphic accessible button (`as="a"`, `data-disabled`) |
| `Checkbox` | `@kobalte/core/checkbox` | Boolean or `indeterminate` toggle; always include `Checkbox.Input` |
| `CheckboxGroup` | `@kobalte/core/checkbox-group` | Multi-value string array group; supports `allValues` + `<Checkbox parent />` |
| `FileField` | `@kobalte/core/file-field` | Drag-and-drop / file picker (`Dropzone`, `HiddenInput`, `ItemList`, `ItemPreviewImage`) |
| `NumberField` | `@kobalte/core/number-field` | Formatted spinbutton number input (`rawValue`/`onRawValueChange` for numbers) |
| `OTPField` | `@kobalte/core/otp-field` | One-time code input (export is `OTPField`; `maxLength` required; `useOTPFieldContext`) |
| `PasswordInput` | `@kobalte/core/password-input` | Password field with `VisibilityTrigger` and `Indicator` (`data-visible`) |
| `RadioGroup` | `@kobalte/core/radio-group` | Classic radio list; render `ItemInput` per `Item` |
| `Rating` | `@kobalte/core/rating` | Star rating with optional `allowHalf` (`data-half`, `data-highlighted`) |
| `SegmentedControl` | `@kobalte/core/segmented-control` | Single-select pill bar with sliding `Indicator` and `ItemInput` |
| `Slider` | `@kobalte/core/slider` | Single or multi-thumb range (`value: number[]`, `Thumb` wraps `Input`) |
| `Switch` | `@kobalte/core/switch` | Immediate on/off toggle (`Switch.Input` required) |
| `TextField` | `@kobalte/core/text-field` | Single-line `Input` or auto-resizing `TextArea` with `FormControl` label/error |
| `ToggleButton` | `@kobalte/core/toggle-button` | Standalone pressable state button (`pressed`, `data-pressed`) |
| `ToggleGroup` | `@kobalte/core/toggle-group` | Single or `multiple` toolbar toggles (`ToggleGroup.Item`) |

### Selection & Search -> [references/selection-and-search.md](references/selection-and-search.md)

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `Select` | `@kobalte/core/select` | Button-triggered dropdown list (`options`, `itemComponent`, `Value` render prop) |
| `Combobox` | `@kobalte/core/combobox` | Input-filtered dropdown with client `defaultFilter` |
| `Search` | `@kobalte/core/search` | Async/debounced suggestions (`debounceOptionsMillisecond`, `NoResult`, `Indicator`) |

### Date & Time -> [references/date-and-time.md](references/date-and-time.md)

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `Calendar` | `@kobalte/core/calendar` | Inline grid (`selectionMode`: `"single" \| "multiple" \| "range"`) using native `Date` |
| `DateField` | `@kobalte/core/date-field` | Segmented date input using native `Date` (`minValue`/`maxValue`, `shouldForceLeadingZeros`) |
| `DatePicker` | `@kobalte/core/date-picker` | Popover trigger + `Value` + `Calendar` using native `Date` |
| `TimeField` | `@kobalte/core/time-field` | Segmented time input using `{ hour?, minute?, second? }` (`min`/`max`, `forceLeadingZeros`) |

### Color -> [references/color.md](references/color.md)

Includes `@kobalte/core/colors` (`parseColor`, `tryParseColor`, `Color`, `ColorFormat`, `ColorChannel`, `ColorSpace`).

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `ColorPicker` | `@kobalte/core/color-picker` | Popover coordinator; child color controls without `value` bind to it automatically |
| `ColorArea` | `@kobalte/core/color-area` | 2D gradient pad (`Background`, `Thumb`, `HiddenInputX`, `HiddenInputY`) |
| `ColorSlider` | `@kobalte/core/color-slider` | 1D channel slider (`channel` required, `Thumb` wraps `Input`) |
| `ColorWheel` | `@kobalte/core/color-wheel` | Circular hue ring (`Track`, `Thumb` wraps `Input`) |
| `ColorField` | `@kobalte/core/color-field` | Hex/CSS string text input |
| `ColorChannelField` | `@kobalte/core/color-channel-field` | Numeric spinbutton for a single `channel` |
| `ColorSwatch` | `@kobalte/core/color-swatch` | Accessible color preview tile (inherits item color inside `ColorSwatchPicker.Item`) |
| `ColorSwatchPicker` | `@kobalte/core/color-swatch-picker` | Preset swatch `grid` or `stack` (`--kb-color-swatch-picker-item-color`) |

### Layout, Navigation, Feedback & I18n -> [references/layout-navigation-feedback.md](references/layout-navigation-feedback.md)

| Component | Subpath | Use when / key distinction |
| --- | --- | --- |
| `Accordion` | `@kobalte/core/accordion` | Multi-item collapsible sections (`--kb-accordion-content-height`) |
| `Alert` | `@kobalte/core/alert` | Inline `role="alert"` status banner |
| `Badge` | `@kobalte/core/badge` | Accessible status badge (`textValue`) |
| `Breadcrumbs` | `@kobalte/core/breadcrumbs` | Hierarchy trail (`current` sets `aria-current="page"` and `data-current`) |
| `Card` | `@kobalte/core/card` | Structured container linking `Title` and `Description` ARIA IDs |
| `Collapsible` | `@kobalte/core/collapsible` | Single toggleable section (`--kb-collapsible-content-height`) |
| `Divider` | `@kobalte/core/divider` | Structural line supporting `inset` (`data-inset`); use `Separator` for simple hairlines |
| `Image` | `@kobalte/core/image` | Image with `Fallback` delay and loading status callback |
| `Link` | `@kobalte/core/link` | Accessible anchor supporting `disabled` (`data-disabled`) |
| `Meter` | `@kobalte/core/meter` | Static range measurement (`--kb-meter-fill-width`); use `Progress` for tasks |
| `Pagination` | `@kobalte/core/pagination` | 1-indexed page bar (`count`, `Items`, `itemComponent`, `ellipsisComponent`) |
| `Progress` | `@kobalte/core/progress` | Determinate/indeterminate task bar (`--kb-progress-fill-width`, `data-indeterminate`) |
| `Resizable` | `@kobalte/core/resizable` | Split panes (`Panel`, `Handle`, `initialSize`, `collapsible`, `useContext`) |
| `Separator` | `@kobalte/core/separator` | Semantic horizontal/vertical rule (`data-orientation`) |
| `Skeleton` | `@kobalte/core/skeleton` | Loading placeholder (`visible`, `animate`, `circle`) |
| `Statistic` | `@kobalte/core/statistic` | Locale-formatted KPI `Value` and `Trend` (`data-direction`) |
| `Steps` | `@kobalte/core/steps` | 0-indexed wizard (`count`, `linear`, `CompletedContent`, `data-complete`/`data-current`) |
| `Tabs` | `@kobalte/core/tabs` | Tabbed views with `Indicator` and `activationMode` (`automatic \| manual`) |
| `I18nProvider` | `@kobalte/core/i18n` | Locale & RTL `direction()` context + date/number/filter helpers |

## 4. Troubleshooting & Common Pitfalls

- **`<Dialog.Root>` is not a valid JSX element**: With `import { Dialog } from '@kobalte/core/dialog'`, render `<Dialog>` directly. Use `<KobalteDialog.Root>` only with `import * as KobalteDialog`.
- **Trying to import `@internationalized/date` for `Calendar` / `DateField` / `DatePicker`**: Kobalte 2.1 uses native JS `Date` (`type DateValue = Date`) and plain `{ hour, minute, second }` objects for `TimeField`.
- **Render-prop errors in `Calendar` / `DateField` / `TimeField` / `Select`**: Child functions receive Solid **accessors** (`weekIndex()`, `date()`, `segment()`, `state.selectedOption()`), not raw values. Call them inside JSX.
- **`TimeField` vs `DateField` prop mismatch**: `TimeField` uses `min`, `max`, `placeholder`, `forceLeadingZeros`; `DateField` uses `minValue`, `maxValue`, `placeholderValue`, `shouldForceLeadingZeros`.
- **Overlay clipped or behind sibling panels**: Always wrap `Content` in `*.Portal`.
- **Keyboard/form broken on `Checkbox`, `Switch`, `RadioGroup`, `SegmentedControl`, `Slider`**: Ensure the hidden `Input` / `ItemInput` part is rendered inside the control or thumb.
- **Toasts never appear**: Ensure a single `<Toast.Region><Toast.List /></Toast.Region>` is mounted in the app tree before calling `toaster.show(...)`, and pass `toastId={props.toastId}` to `<Toast.Root>`.
- **`Drawer` missing `Backdrop` / `Handle`**: Kobalte 2.1 `Drawer` uses `Drawer.Overlay`; mark non-draggable controls inside `Drawer.Content` with `data-no-drag` if needed.

## 5. Folio Project Conventions (When Working in `folio/frontend`)

When implementing UI primitives in Folio (`frontend/src/ui/` and `frontend/theme/`):

1. **Generic wrappers in `frontend/src/ui/`**:
   - Use namespace imports (`import * as KobalteSelect from '@kobalte/core/select'`) so exported wrapper names (`Select`, `Dialog`, etc.) don't collide.
   - Keep `src/ui/` generic: expose props like `tone`, `size`, `variant`, `class`, `children` — keep business logic, domain copy, and store imports in `frontend/src/features/`.
   - Use `omit(props, ...)` from `'solid-js'`, `type { JSX } from '@solidjs/web'`, and `cx(...)` from `'styled-system/css'`.
2. **Panda CSS recipes with `strictTokens: true`**:
   - Define recipes in `frontend/theme/recipes.ts` (`defineRecipe`) or `frontend/theme/slotRecipes.ts` (`defineSlotRecipe`).
   - **Zero raw `#hex`, `rgb()`, `rgba()`, or unregistered `px` literals** — reference tokens only (`bg.float`, `border.hairline`, `accent.default`, `spacing.2`, `radii.panel`, `durations.popover`, `easings.out`, `zIndex.popover`).
   - Use Folio's built-in Panda conditions (`_starting`, `_closed`, `_highlighted`, `_disabled`, `_focusVisible`, `_hover`, `_motionReduce`) alongside Kobalte attributes (`&[data-checked]`, `&[data-expanded]`, `&[data-placeholder-shown]`) and CSS variables (`transformOrigin: 'var(--kb-select-content-transform-origin, var(--kb-popper-content-transform-origin, center))'`).
   - Respect Folio motion rules: animate only composite properties (`opacity`, `transform`, `background-color`, `border-color`) and flatten transform motion inside `_motionReduce`.
3. **Verify edge-case types directly**: Check `frontend/node_modules/@kobalte/core/dist/<slug>/index.d.ts` before guessing obscure props or render-prop signatures.
