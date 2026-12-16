# Selection and Search Reference

Table of Contents:
- [Choosing Between Select, Combobox, and Search](#choosing-between-select-combobox-and-search)
- [Shared Collection Pattern](#shared-collection-pattern)
- [Select (`@kobalte/core/select`)](#select-kobaltecoreselect)
- [Combobox (`@kobalte/core/combobox`)](#combobox-kobaltecorecombobox)
- [Search (`@kobalte/core/search`)](#search-kobaltecoresearch)

---

## Choosing Between Select, Combobox, and Search

| Component | When to use |
| --- | --- |
| `Select` (`@kobalte/core/select`) | Fixed list chosen from a button trigger with typeahead, no text input |
| `Combobox` (`@kobalte/core/combobox`) | Filterable dropdown with a text input (`defaultFilter` supports `"startsWith" \| "endsWith" \| "contains"` or custom predicate) |
| `Search` (`@kobalte/core/search`) | Async / debounced suggestion search (`debounceOptionsMillisecond`, `NoResult`, `Indicator`), without built-in client `defaultFilter` |

---

## Shared Collection Pattern

`Select`, `Combobox`, and `Search` are data-driven: pass `options` on `Root` and render rows via `itemComponent` (and `sectionComponent` for grouped options), **not** by statically mapping `<Item>` children inside `<Listbox>`.

- **Option mapping props**:
  - `options: Array<Option | OptGroup>`
  - `optionValue?: keyof Option | ((option: Option) => string | number)`
  - `optionTextValue?: keyof Option | ((option: Option) => string)`
  - `optionDisabled?: keyof Option | ((option: Option) => boolean)`
  - `optionGroupChildren?: keyof OptGroup`
  - `Combobox` & `Search` also accept `optionLabel?: keyof Option | ((option: Option) => string)` for the text shown in `<Input>`.
- **Item rendering**:
  - `itemComponent={(props) => <Comp.Item item={props.item}>...</Comp.Item>}`
  - Access raw option data via `props.item.rawValue`.
- **Single vs Multiple**:
  - Single (default): `value?: Option | null`, `defaultValue?: Option`, `onChange?: (value: Option | null) => void`, `multiple?: false`
  - Multiple (`multiple={true}`): `value?: Option[]`, `defaultValue?: Option[]`, `onChange?: (value: Option[]) => void`
- **Form submission**: Render `<Comp.HiddenSelect />` inside `<Comp>` when submitting inside an HTML `<form>` with `name`.

---

## Select (`@kobalte/core/select`)

- **Exports**: `Select` (compound: `Label`, `Trigger`, `Value`, `Icon`, `HiddenSelect`, `Portal`, `Content`, `Arrow`, `Listbox`, `Section`, `Item`, `ItemLabel`, `ItemDescription`, `ItemIndicator`, `Description`, `ErrorMessage`), `Root`, `useSelectContext`
- **Root options**: Collection props + FormControl props + Popper props + `open`, `defaultOpen`, `onOpenChange`, `placeholder?: JSX.Element`, `selectionBehavior`, `disallowEmptySelection`, `closeOnSelection`, `disallowTypeAhead`, `shouldFocusWrap`, `virtualized`, `modal`, `preventScroll`, `forceMount`.
- **Value render prop**: `<Select.Value<Option>>{(state) => state.selectedOption().label}</Select.Value>` (`state` provides `selectedOption()`, `selectedOptions()`, `remove(opt)`, `clear()`).
- **CSS vars**: `--kb-select-content-transform-origin`, `--kb-popper-content-transform-origin`
- **Data attributes**: `data-expanded`, `data-closed`, `data-placeholder-shown` (on `Value`), `data-highlighted`, `data-selected`, `data-disabled` (on `Item`)

```tsx
import { Select } from '@kobalte/core/select'

type Option = { value: string; label: string; disabled?: boolean }

<Select<Option>
  options={[
    { value: 'srgb', label: 'sRGB' },
    { value: 'p3', label: 'Display P3' },
  ]}
  optionValue="value"
  optionTextValue="label"
  optionDisabled="disabled"
  placeholder="Choose profile"
  itemComponent={(props) => (
    <Select.Item item={props.item}>
      <Select.ItemLabel>{props.item.rawValue.label}</Select.ItemLabel>
      <Select.ItemIndicator>✓</Select.ItemIndicator>
    </Select.Item>
  )}
>
  <Select.Label>Color Space</Select.Label>
  <Select.HiddenSelect />
  <Select.Trigger>
    <Select.Value<Option>>{(state) => state.selectedOption().label}</Select.Value>
    <Select.Icon>▾</Select.Icon>
  </Select.Trigger>
  <Select.Portal>
    <Select.Content>
      <Select.Listbox />
    </Select.Content>
  </Select.Portal>
</Select>
```

---

## Combobox (`@kobalte/core/combobox`)

- **Exports**: `Combobox` (compound: `Label`, `Control`, `Input`, `Trigger`, `Icon`, `HiddenSelect`, `Portal`, `Content`, `Arrow`, `Listbox`, `Section`, `Item`, `ItemLabel`, `ItemDescription`, `ItemIndicator`, `Description`, `ErrorMessage`), `Root`, `useComboboxContext`
- **Key Root options**: Same collection/FormControl/Popper options plus `onInputChange?: (value: string) => void`, `triggerMode?: "input" | "focus" | "manual"`, `defaultFilter?: "startsWith" | "endsWith" | "contains" | ((option, inputValue) => boolean)`, `noResetInputOnBlur?: boolean`, `removeOnBackspace?: boolean` (when `multiple`), `allowsEmptyCollection?: boolean`.
- **`Control` render prop**: `<Combobox.Control<Option>>{(state) => ...}</Combobox.Control>` exposes `selectedOptions()`, `remove(opt)`, `clear()` (ideal for multi-select tags).
- **Data attributes**: `data-expanded`, `data-closed`, `data-highlighted`, `data-selected`, `data-disabled`

---

## Search (`@kobalte/core/search`)

Async suggestion search built on Combobox primitives, omitting `defaultFilter` and adding debounce + empty/loading indicators.

- **Exports**: `Search` (compound: `Label`, `Control`, `Input`, `Icon`, `Indicator`, `HiddenSelect`, `Portal`, `Content`, `Arrow`, `Listbox`, `Section`, `Item`, `ItemLabel`, `ItemDescription`, `NoResult`, `Description`, `ErrorMessage`), `Root`
- **Key Root options**: Same as `Combobox` minus `defaultFilter`, plus `debounceOptionsMillisecond?: number`.
- **Distinct parts**:
  - `Search.Indicator`: loading/status slot inside `Control` (or render using context `isLoadingSuggestions()`).
  - `Search.NoResult`: renders when `options` is empty after input.
- **Usage pattern**: Update `options` from an async effect or `onInputChange` callback; use `Search.NoResult` inside `Search.Content` alongside `Search.Listbox`.
