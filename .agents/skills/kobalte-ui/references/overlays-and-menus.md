# Overlays and Menus Reference

Table of Contents:
- [Shared Popper and Dismissable Options](#shared-popper-and-dismissable-options)
- [Dialog (`@kobalte/core/dialog`)](#dialog-kobaltecoredialog)
- [AlertDialog (`@kobalte/core/alert-dialog`)](#alertdialog-kobaltecorealert-dialog)
- [Drawer (`@kobalte/core/drawer`)](#drawer-kobaltecoredrawer)
- [Popover (`@kobalte/core/popover`)](#popover-kobaltecorepopover)
- [Tooltip (`@kobalte/core/tooltip`)](#tooltip-kobaltecoretooltip)
- [HoverCard (`@kobalte/core/hover-card`)](#hovercard-kobaltecorehover-card)
- [DropdownMenu (`@kobalte/core/dropdown-menu`)](#dropdownmenu-kobaltecoredropdown-menu)
- [ContextMenu (`@kobalte/core/context-menu`)](#contextmenu-kobaltecorecontext-menu)
- [Menubar (`@kobalte/core/menubar`)](#menubar-kobaltecoremenubar)
- [NavigationMenu (`@kobalte/core/navigation-menu`)](#navigationmenu-kobaltecorenavigation-menu)
- [Toast (`@kobalte/core/toast`)](#toast-kobaltecoretoast)

---

## Shared Popper and Dismissable Options

Floating components (`Popover`, `Tooltip`, `HoverCard`, `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Select`, `Combobox`, `Search`, `DatePicker`, `ColorPicker`) share Popper positioning options on `Root`:

- `placement?: "top" | "bottom" | "left" | "right" | `${Base}-${"start" | "end"}``
- `gutter?: number`, `shift?: number`, `flip?: boolean | string`, `slide?: boolean`, `overlap?: boolean`, `sameWidth?: boolean`, `fitViewport?: boolean`, `hideWhenDetached?: boolean`, `detachedPadding?: number`, `arrowPadding?: number`, `overflowPadding?: number`
- `getAnchorRect?: (anchor?: HTMLElement) => { x?: number; y?: number; width?: number; height?: number } | undefined`
- `Arrow` sub-part accepts `size?: number` and must render inside `Content`.

`Content` / `SubContent` dismissable handlers accept `event.preventDefault()` to cancel default close behavior:
- `onOpenAutoFocus?: (event: Event) => void`
- `onCloseAutoFocus?: (event: Event) => void`
- `onEscapeKeyDown?: (event: KeyboardEvent) => void`
- `onPointerDownOutside?: (event: PointerDownOutsideEvent) => void`
- `onFocusOutside?: (event: FocusOutsideEvent) => void`
- `onInteractOutside?: (event: InteractOutsideEvent) => void`

Always render floating `Content` inside `Portal` so parent `overflow: hidden` or stacking contexts do not clip it.

---

## Dialog (`@kobalte/core/dialog`)

- **Exports**: `Dialog` (compound: `Trigger`, `Portal`, `Overlay`, `Content`, `Title`, `Description`, `CloseButton`), `Root`, `useDialogContext`
- **Root options**: `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (isOpen: boolean) => void`, `modal?: boolean`, `preventScroll?: boolean`, `forceMount?: boolean`, `id?: string`, `translations?: DialogIntlTranslations`
- **Data attributes**: `data-expanded`, `data-closed` (on `Trigger`, `Overlay`, `Content`)

```tsx
import { Dialog } from '@kobalte/core/dialog'

<Dialog open={open()} onOpenChange={setOpen}>
  <Dialog.Trigger>Edit</Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Overlay class="dialog-overlay" />
    <div class="dialog-positioner">
      <Dialog.Content class="dialog-content">
        <Dialog.Title>Settings</Dialog.Title>
        <Dialog.Description>Update workspace preferences.</Dialog.Description>
        <Dialog.CloseButton>Close</Dialog.CloseButton>
      </Dialog.Content>
    </div>
  </Dialog.Portal>
</Dialog>
```

---

## AlertDialog (`@kobalte/core/alert-dialog`)

Modal confirmation dialog that requires explicit acknowledgement (`role="alertdialog"`).

- **Exports**: `AlertDialog` (compound: `Trigger`, `Portal`, `Overlay`, `Content`, `Title`, `Description`, `CloseButton`), `Root`
- **Root options**: same as `Dialog` (`open`, `defaultOpen`, `onOpenChange`, `modal`, `preventScroll`, `forceMount`, `translations`).
- **Data attributes**: `data-expanded`, `data-closed`
- **Note**: Put destructive action button manually alongside `AlertDialog.CloseButton`; `CloseButton` automatically calls `close()` when clicked.

---

## Drawer (`@kobalte/core/drawer`)

Edge-anchored slide drawer with gesture drag-to-snap, drag-to-dismiss, and snap points.

- **Exports**: `Drawer` (compound: `Trigger`, `Portal`, `Overlay`, `Content`, `Title`, `Description`, `CloseButton`), `Root`, `useContext` (note: hook is `useContext`, not `useDrawerContext`)
- **Note**: There is no `Backdrop` or `Handle` part in Kobalte 2.1's `Drawer`; use `Drawer.Overlay` for the backdrop and mark non-draggable interactive regions or drag handles inside `Drawer.Content` (interactive elements or `[data-no-drag]` opt out of drag hijacking).
- **Root options**:
  - Inherits `DialogRootOptions` except `forceMount`
  - `side?: "left" | "right" | "top" | "bottom"`
  - `snapPoints?: (number | `${number}px`)[]` (fractions `0`–`1` or pixel strings like `"320px"`)
  - `breakPoints?: (DrawerSize | null)[]`
  - `defaultSnapPoint?: DrawerSize`, `activeSnapPoint?: DrawerSize`, `onActiveSnapPointChange?: (snapPoint: DrawerSize) => void`
  - `allowSkippingSnapPoints?: boolean`, `handleScrollableElements?: boolean`
  - `dampFunction?: (distance: number) => number`, `velocityFunction?: (distance: number, time: number) => number`, `velocityCacheReset?: number`
- **Data attributes**: `data-side` (`left|right|top|bottom`), `data-expanded`, `data-closed`, `data-opening`, `data-closing`, `data-snapping`, `data-transitioning`, `data-no-drag`

```tsx
import { Drawer } from '@kobalte/core/drawer'

<Drawer side="right" open={open()} onOpenChange={setOpen}>
  <Drawer.Trigger as={MyButton}>Palette</Drawer.Trigger>
  <Drawer.Portal>
    <Drawer.Overlay class="drawer-overlay" />
    <Drawer.Content class="drawer-content">
      <Drawer.Title>Theme Color</Drawer.Title>
      <Drawer.Description>Adjust accent tokens.</Drawer.Description>
      <Drawer.CloseButton>Done</Drawer.CloseButton>
    </Drawer.Content>
  </Drawer.Portal>
</Drawer>
```

---

## Popover (`@kobalte/core/popover`)

- **Exports**: `Popover` (compound: `Anchor`, `Trigger`, `Portal`, `Content`, `Arrow`, `Title`, `Description`, `CloseButton`), `Root`, `usePopoverContext`
- **Root options**: `open`, `defaultOpen`, `onOpenChange`, `modal`, `preventScroll`, `forceMount`, `anchorRef?: Accessor<HTMLElement | undefined>`, `translations`, plus Popper options.
- **CSS vars**: `--kb-popover-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`
- **Anchor**: Wrap a custom positioning element with `Popover.Anchor` if the floating content should align to an element other than `Popover.Trigger`.

---

## Tooltip (`@kobalte/core/tooltip`)

- **Exports**: `Tooltip` (compound: `Trigger`, `Portal`, `Content`, `Arrow`), `Root`, `useTooltipContext`
- **Root options**: `open`, `defaultOpen`, `onOpenChange`, `disabled?: boolean`, `triggerOnFocusOnly?: boolean`, `openDelay?: number`, `closeDelay?: number`, `skipDelayDuration?: number`, `ignoreSafeArea?: boolean`, `forceMount?: boolean`, `id?: string`, plus Popper options.
- **CSS vars**: `--kb-tooltip-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`
- **Rule**: Keep `Tooltip.Content` non-interactive (use `HoverCard` or `Popover` if users need to click inside).

---

## HoverCard (`@kobalte/core/hover-card`)

- **Exports**: `HoverCard` (compound: `Trigger`, `Portal`, `Content`, `Arrow`), `Root`, `useHoverCardContext`
- **Root options**: `open`, `defaultOpen`, `onOpenChange`, `openDelay?: number`, `closeDelay?: number`, `ignoreSafeArea?: boolean`, `forceMount?: boolean`, `id?: string`, plus Popper options.
- **CSS vars**: `--kb-hovercard-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`

---

## DropdownMenu (`@kobalte/core/dropdown-menu`)

- **Exports**: `DropdownMenu` (compound: `Trigger`, `Portal`, `Content`, `Arrow`, `Item`, `ItemLabel`, `ItemDescription`, `ItemIndicator`, `Icon`, `CheckboxItem`, `RadioGroup`, `RadioItem`, `Group`, `GroupLabel`, `Separator`, `Sub`, `SubTrigger`, `SubContent`), `Root`
- **Root options**: `open`, `defaultOpen`, `onOpenChange`, `modal?: boolean`, `preventScroll?: boolean`, `forceMount?: boolean`, `orientation?: Orientation`, `id?: string`, plus Popper options.
- **Item options**: `textValue?: string` (for typeahead), `disabled?: boolean`, `closeOnSelect?: boolean`, `onSelect?: () => void`
- **CheckboxItem options**: `checked?: boolean`, `defaultChecked?: boolean`, `onChange?: (isChecked: boolean) => void`, `indeterminate?: boolean`, `closeOnSelect?: boolean`, `onSelect?: () => void`
- **RadioGroup / RadioItem**: `RadioGroup` takes `value?: T`, `defaultValue?: T`, `onChange?: (value: T) => void`; `RadioItem` takes `value: T`.
- **CSS vars**: `--kb-menu-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`, `data-highlighted`, `data-disabled`, `data-checked`, `data-indeterminate`

---

## ContextMenu (`@kobalte/core/context-menu`)

Opens at pointer coordinates on right-click (`contextmenu` event).

- **Exports**: `ContextMenu` (same sub-parts as `DropdownMenu` plus `useContextMenuContext`), `Root`
- **Root options**: `Omit<MenuRootOptions, "open" | "defaultOpen" | "getAnchorRect">` (`onOpenChange`, `modal`, `preventScroll`, `forceMount`, `orientation`, Popper options).
- **Trigger options**: `disabled?: boolean`
- **CSS vars / Data attrs**: Same as `DropdownMenu`.

---

## Menubar (`@kobalte/core/menubar`)

Horizontal bar of coordinated menus (`File`, `Edit`, `View`).

- **Exports**: `Menubar` (compound: `Menu`, `Trigger`, `Portal`, `Content`, `Arrow`, `Item`, `ItemLabel`, `ItemDescription`, `ItemIndicator`, `Icon`, `CheckboxItem`, `RadioGroup`, `RadioItem`, `Group`, `GroupLabel`, `Separator`, `Sub`, `SubTrigger`, `SubContent`), `Root`, `useMenubarContext`
- **Root options**: `value?: string`, `defaultValue?: string`, `onValueChange?: (value: string | undefined) => void`, `focusOnHover?: boolean`, `loop?: boolean`, `orientation?: Orientation`, `id?: string`.
- **Menu options**: `value?: string`, plus `MenuRootOptions` (`open`, `onOpenChange`, `modal`, Popper options). Wrap each top-level menu in `<Menubar.Menu value="file">`.

---

## NavigationMenu (`@kobalte/core/navigation-menu`)

Site navigation bar with hover-activated menus and an animated shared `Viewport` container.

- **Exports**: `NavigationMenu` (compound: `Menu`, `Trigger`, `Portal`, `Content`, `Viewport`, `Arrow`, `Item`, `ItemLabel`, `ItemDescription`, `ItemIndicator`, `Icon`, `CheckboxItem`, `RadioGroup`, `RadioItem`, `Group`, `GroupLabel`, `Separator`, `Sub`, `SubTrigger`, `SubContent`), `Root`
- **Root options**: Inherits `MenubarRootOptions` + Popper options + `delayDuration?: number` (default `200`), `skipDelayDuration?: number` (default `300`), `forceMount?: boolean`, `autoFocusMenu?: boolean`, `onAutoFocusMenuChange?: Setter<boolean>`.
- **Viewport**: Place `<NavigationMenu.Viewport />` inside `<NavigationMenu>`; `NavigationMenu.Portal` renders active `NavigationMenu.Content` into the viewport.
- **CSS vars**: `--kb-navigation-menu-viewport-width`, `--kb-navigation-menu-viewport-height`, `--kb-menu-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`, `data-orientation`, `data-motion` (`from-start | from-end | to-start | to-end`)

---

## Toast (`@kobalte/core/toast`)

Imperative toast queue backed by an accessible `Toast.Region` + `Toast.List` host.

- **Exports**: `Toast` (compound: `Region`, `List`, `Root`, `Title`, `Description`, `CloseButton`, `ProgressTrack`, `ProgressFill`), `Root`, `toaster`, `useToastContext`
- **Host setup**: Mount `<Toast.Region><Toast.List /></Toast.Region>` once near the app root. `Region` options: `limit?: number`, `duration?: number`, `swipeDirection?: "up" | "down" | "left" | "right"`, `pauseOnInteraction?: boolean`, `pauseOnPageIdle?: boolean`, `hotkey?: string[]`, `label?: string`, `translations`.
- **Imperative `toaster` API**:
  - `toaster.show((props: { toastId: number }) => <Toast.Root toastId={props.toastId}>...</Toast.Root>, options?: { region?: string }): number`
  - `toaster.update(id: number, component)`
  - `toaster.promise(promiseOrFn, (props: { toastId: number; state: "pending" | "fulfilled" | "rejected"; data?: T; error?: U }) => JSX.Element, options?)`
  - `toaster.dismiss(id: number)`
  - `toaster.clear()`
- **Root options**: `toastId: number` (required!), `priority?: "high" | "low"`, `duration?: number`, `persistent?: boolean`, `onPause`, `onResume`, `onSwipeStart`, `onSwipeMove`, `onSwipeCancel`, `onSwipeEnd`, `onEscapeKeyDown`.
- **CSS vars**: `--kb-toast-progress-fill-width`, `--kb-toast-swipe-move-x`, `--kb-toast-swipe-move-y`, `--kb-toast-swipe-end-x`, `--kb-toast-swipe-end-y`
- **Data attributes**: `data-opened`, `data-closed`, `data-swipe` (`start | move | cancel | end`), `data-swipe-direction`
