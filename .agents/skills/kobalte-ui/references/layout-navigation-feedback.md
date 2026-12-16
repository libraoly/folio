# Layout, Navigation, Feedback, and I18n Reference

Table of Contents:
- [Accordion (`@kobalte/core/accordion`)](#accordion-kobaltecoreaccordion)
- [Alert (`@kobalte/core/alert`)](#alert-kobaltecorealert)
- [Badge (`@kobalte/core/badge`)](#badge-kobaltecorebadge)
- [Breadcrumbs (`@kobalte/core/breadcrumbs`)](#breadcrumbs-kobaltecorebreadcrumbs)
- [Card (`@kobalte/core/card`)](#card-kobaltecorecard)
- [Collapsible (`@kobalte/core/collapsible`)](#collapsible-kobaltecorecollapsible)
- [Divider (`@kobalte/core/divider`)](#divider-kobaltecoredivider)
- [Image (`@kobalte/core/image`)](#image-kobaltecoreimage)
- [Link (`@kobalte/core/link`)](#link-kobaltecorelink)
- [Meter (`@kobalte/core/meter`)](#meter-kobaltecoremeter)
- [Pagination (`@kobalte/core/pagination`)](#pagination-kobaltecorepagination)
- [Progress (`@kobalte/core/progress`)](#progress-kobaltecoreprogress)
- [Resizable (`@kobalte/core/resizable`)](#resizable-kobaltecoreresizable)
- [Separator (`@kobalte/core/separator`)](#separator-kobaltecoreseparator)
- [Skeleton (`@kobalte/core/skeleton`)](#skeleton-kobaltecoreskeleton)
- [Statistic (`@kobalte/core/statistic`)](#statistic-kobaltecorestatistic)
- [Steps (`@kobalte/core/steps`)](#steps-kobaltecoresteps)
- [Tabs (`@kobalte/core/tabs`)](#tabs-kobaltecoretabs)
- [I18nProvider & Locale Utilities (`@kobalte/core/i18n`)](#i18nprovider--locale-utilities-kobaltecorei18n)

---

## Accordion (`@kobalte/core/accordion`)

- **Exports**: `Accordion` (compound: `Item`, `Header`, `Trigger`, `Content`), `Root`, `useAccordionContext`
- **Root options**: `value?: string[]`, `defaultValue?: string[]`, `onChange?: (value: string[]) => void`, `multiple?: boolean`, `collapsible?: boolean`, `shouldFocusWrap?: boolean`
- **Item options**: `value: string` (required), `disabled?: boolean`, `forceMount?: boolean`
- **CSS vars**: `--kb-accordion-content-height`, `--kb-accordion-content-width` (plus collapsible vars)
- **Data attributes**: `data-expanded`, `data-closed`, `data-disabled`, `data-key`

---

## Alert (`@kobalte/core/alert`)

- **Exports**: `Alert`, `Root`
- **Usage**: `<Alert class="alert">...</Alert>` renders `role="alert"` for non-blocking status messages.

---

## Badge (`@kobalte/core/badge`)

- **Exports**: `Badge`, `Root`
- **Options**: `textValue?: string` (accessible label when visual content is symbolic or numeric).

---

## Breadcrumbs (`@kobalte/core/breadcrumbs`)

- **Exports**: `Breadcrumbs` (compound: `Link`, `Separator`), `Root`, `useBreadcrumbsContext`
- **Root options**: `separator?: string | JSX.Element`, `translations`
- **Link options**: `current?: boolean` (sets `aria-current="page"` and `data-current`)
- **Data attributes**: `data-current`

---

## Card (`@kobalte/core/card`)

- **Exports**: `Card` (compound: `Header`, `Title`, `Description`, `HeaderAction`, `Content`, `Footer`), `Root`, `useCardContext`
- **Root options**: `id?: string`. Automatically links `Title` and `Description` via `aria-labelledby` / `aria-describedby`.

---

## Collapsible (`@kobalte/core/collapsible`)

- **Exports**: `Collapsible` (compound: `Trigger`, `Content`), `Root`, `useCollapsibleContext`
- **Root options**: `open?: boolean`, `defaultOpen?: boolean`, `onOpenChange?: (isOpen: boolean) => void`, `disabled?: boolean`, `forceMount?: boolean`
- **CSS vars**: `--kb-collapsible-content-height`, `--kb-collapsible-content-width`
- **Data attributes**: `data-expanded`, `data-closed`, `data-disabled`

---

## Divider (`@kobalte/core/divider`)

Content-aware structural divider (use `Separator` for simple menu/toolbar hairlines; use `Divider` when you need `inset` alignment).

- **Exports**: `Divider`, `Root`
- **Options**: `orientation?: "horizontal" | "vertical"`, `inset?: "none" | "context" | (string & {})`
- **Data attributes**: `data-orientation`, `data-inset`

---

## Image (`@kobalte/core/image`)

- **Exports**: `Image` (compound: `Img`, `Fallback`), `Root`, `useImageContext`
- **Root options**: `fallbackDelay?: number`, `onLoadingStatusChange?: (status: "idle" | "loading" | "loaded" | "error") => void`

---

## Link (`@kobalte/core/link`)

- **Exports**: `Link`, `Root`
- **Options**: `disabled?: boolean` (removes `href` / prevents navigation while setting `aria-disabled` and `data-disabled`).

---

## Meter (`@kobalte/core/meter`)

Static scalar measurement within a known range (e.g., storage usage, battery level); for task completion/loading use `Progress`.

- **Exports**: `Meter` (compound: `Label`, `ValueLabel`, `Track`, `Fill`), `Root`, `useMeterContext`
- **Root options**: `value?: number`, `minValue?: number`, `maxValue?: number`, `getValueLabel?: (params: { value: number; min: number; max: number }) => string`
- **CSS vars**: `--kb-meter-fill-width`

---

## Pagination (`@kobalte/core/pagination`)

1-indexed page navigation with `Items` slot and `itemComponent` render prop.

- **Exports**: `Pagination` (compound: `Items`, `Item`, `Ellipsis`, `Previous`, `Next`), `Root`, `usePaginationContext`
- **Root options**: `count: number` (required), `page?: number`, `defaultPage?: number`, `onPageChange?: (page: number) => void`, `siblingCount?: number`, `showFirst?: boolean`, `showLast?: boolean`, `fixedItems?: boolean | "no-ellipsis"`, `itemComponent: Component<{ page: number }>`, `ellipsisComponent: Component`
- **Data attributes**: `data-current`, `data-disabled`

```tsx
import { Pagination } from '@kobalte/core/pagination'

<Pagination
  count={10}
  itemComponent={(props) => (
    <Pagination.Item page={props.page}>{props.page}</Pagination.Item>
  )}
  ellipsisComponent={() => <Pagination.Ellipsis>…</Pagination.Ellipsis>}
>
  <Pagination.Previous>Prev</Pagination.Previous>
  <Pagination.Items />
  <Pagination.Next>Next</Pagination.Next>
</Pagination>
```

---

## Progress (`@kobalte/core/progress`)

Determinate or indeterminate task completion bar (`role="progressbar"`).

- **Exports**: `Progress` (compound: `Label`, `ValueLabel`, `Track`, `Fill`), `Root`, `useProgressContext`
- **Root options**: `value?: number`, `minValue?: number`, `maxValue?: number`, `indeterminate?: boolean`, `getValueLabel?: (params: { value: number; min: number; max: number }) => string`
- **CSS vars**: `--kb-progress-fill-width`
- **Data attributes**: `data-progress` (`"loading" | "complete"`), `data-indeterminate`

---

## Resizable (`@kobalte/core/resizable`)

Split-pane layout with drag and keyboard-accessible resize handles and collapsible panels.

- **Exports**: `Resizable` (compound: `Panel`, `Handle`), `Root`, `useContext`, `usePanelContext`
- **Root options**: `orientation?: "horizontal" | "vertical"`, `sizes?: number[]`, `onSizesChange?: (sizes: number[]) => void`, `initialSizes?: ResizableSize[]` (fraction `0`–`1` or `"Npx"`), `keyboardDelta?: ResizableSize`, `handleCursorStyle?: boolean`
- **Panel options**: `initialSize?: ResizableSize`, `minSize?: ResizableSize`, `maxSize?: ResizableSize`, `collapsible?: boolean`, `collapsedSize?: ResizableSize`, `collapseThreshold?: ResizableSize`, `onResize?: (size: number) => void`, `onCollapse?: (size: number) => void`, `onExpand?: (size: number) => void`, `panelId?: string`. `children` can be JSX or `(props: ResizablePanelChildrenProps) => JSX.Element`.
- **Handle options**: `startIntersection?: boolean`, `endIntersection?: boolean`, `altKey?: boolean | "only"`, `onHandleDragStart`, `onHandleDrag`, `onHandleDragEnd`
- **Data attributes**: `data-orientation`, `data-active`, `data-dragging`, `data-collapsed`, `data-expanded`, `data-kb-resizable-root`, `data-kb-resizable-panel`, `data-kb-resizable-handle`

---

## Separator (`@kobalte/core/separator`)

- **Exports**: `Separator`, `Root`
- **Options**: `orientation?: "horizontal" | "vertical"`
- **Data attributes**: `data-orientation`

---

## Skeleton (`@kobalte/core/skeleton`)

- **Exports**: `Skeleton`, `Root`
- **Options**: `visible?: boolean`, `width?: number`, `height?: number`, `circle?: boolean`, `radius?: number`, `animate?: boolean`
- **Data attributes**: `data-visible`, `data-animate`

---

## Statistic (`@kobalte/core/statistic`)

Locale-aware KPI value and directional trend indicator.

- **Exports**: `Statistic` (compound: `Label`, `Value`, `Trend`, `Description`), `Root`, `STATISTIC_INTL_TRANSLATIONS`, `useStatisticContext`
- **Value options**: `value?: number`, `formatOptions?: Intl.NumberFormatOptions`
- **Trend options**: `value: number` (signed, e.g. `0.025` or `-0.025`), `formatOptions?: Intl.NumberFormatOptions` (defaults to `{ style: "percent" }`)
- **Data attributes**: `data-direction` (`"up" | "down" | "flat"` on `Trend`)

---

## Steps (`@kobalte/core/steps`)

0-indexed multi-step wizard with linear gating and completion content.

- **Exports**: `Steps` (compound: `List`, `Item`, `Trigger`, `Indicator`, `Separator`, `Progress`, `Content`, `CompletedContent`, `PrevTrigger`, `NextTrigger`), `Root`, `useStepsContext`, `useStepsItemContext`
- **Root options**: `count: number` (required), `value?: number`, `defaultValue?: number`, `onChange?: (value: number) => void`, `orientation?: Orientation`, `linear?: boolean`, `isStepValid?: (index: number) => boolean`, `isStepSkippable?: (index: number) => boolean`, `onStepComplete?: () => void`, `onStepInvalid?: (details: { step: number }) => void`
- **Item / Content options**: `index: number` (0-based!). `Content` and `CompletedContent` accept `forceMount?: boolean`.
- **Data attributes**: `data-complete`, `data-current`, `data-incomplete`, `data-state` (`"complete" | "current" | "incomplete"`), `data-orientation`

---

## Tabs (`@kobalte/core/tabs`)

- **Exports**: `Tabs` (compound: `List`, `Trigger`, `Indicator`, `Content`), `Root`, `useTabsContext`
- **Root options**: `value?: string`, `defaultValue?: string`, `onChange?: (value: string) => void`, `orientation?: "horizontal" | "vertical"`, `activationMode?: "automatic" | "manual"`, `disabled?: boolean`
- **Trigger / Content options**: `value: string` (required); `Trigger` accepts `disabled?: boolean`; `Content` accepts `forceMount?: boolean`.
- **Data attributes**: `data-selected`, `data-highlighted`, `data-disabled`, `data-orientation`, `data-resizing`, `data-key`

---

## I18nProvider & Locale Utilities (`@kobalte/core/i18n`)

Import from `@kobalte/core/i18n` (not `@kobalte/core/i18n-provider`).

- **Exports**: `I18nProvider`, `useLocale`, `createDateFormatter`, `createNumberFormatter`, `createFilter`, `createCollator`, `createDefaultLocale`, `getDefaultLocale`, `getReadingDirection`, `isRTL`, `RTL_LANGS`, `Direction`, `Filter`, `translator`, `scopedTranslator`, `chainedTranslator`, `proxyTranslator`, `template`, `resolveTemplate`, `flatten`, `prefix`
- **Usage**:
  ```tsx
  import { I18nProvider, useLocale } from '@kobalte/core/i18n'

  <I18nProvider locale="zh-CN">
    <App />
  </I18nProvider>

  // Inside child component:
  const { locale, direction } = useLocale()
  // <div lang={locale()} dir={direction()}>...</div>
  ```
