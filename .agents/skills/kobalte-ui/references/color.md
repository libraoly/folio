# Color Reference

Table of Contents:
- [Color Utilities (`@kobalte/core/colors`)](#color-utilities-kobaltecorecolors)
- [Coordinator Pattern: `ColorPicker` Binding](#coordinator-pattern-colorpicker-binding)
- [ColorPicker (`@kobalte/core/color-picker`)](#colorpicker-kobaltecorecolor-picker)
- [ColorArea (`@kobalte/core/color-area`)](#colorarea-kobaltecorecolor-area)
- [ColorSlider (`@kobalte/core/color-slider`)](#colorslider-kobaltecorecolor-slider)
- [ColorWheel (`@kobalte/core/color-wheel`)](#colorwheel-kobaltecorecolor-wheel)
- [ColorField (`@kobalte/core/color-field`)](#colorfield-kobaltecorecolor-field)
- [ColorChannelField (`@kobalte/core/color-channel-field`)](#colorchannelfield-kobaltecorecolor-channel-field)
- [ColorSwatch (`@kobalte/core/color-swatch`)](#colorswatch-kobaltecorecolor-swatch)
- [ColorSwatchPicker (`@kobalte/core/color-swatch-picker`)](#colorswatchpicker-kobaltecorecolor-swatch-picker)

---

## Color Utilities (`@kobalte/core/colors`)

Always construct and manipulate `Color` values with `@kobalte/core/colors` (re-exported from `@solid-primitives/utils/colors`):
- `parseColor(value: string): Color` / `tryParseColor(value: string): Color | undefined`
- Types: `Color`, `ColorFormat`, `ColorChannel`, `ColorSpace`, `ColorAxes`, `ColorChannelRange`
- Helpers: `getColorChannels`, `detectColorFormat`, `normalizeColor`, `normalizeHue`, `colorToOKLCH`, `contrastRatio`, `isReadable`, `colorScale`, `perceptualColorScale`, `lighten`, `darken`, `saturate`, `desaturate`, `mix`, `complement`, `isValidColor`

---

## Coordinator Pattern: `ColorPicker` Binding

`ColorArea`, `ColorSlider`, `ColorWheel`, `ColorField`, `ColorChannelField`, and `ColorSwatchPicker` automatically bind to an enclosing `<ColorPicker>` context whenever they omit their own `value` prop.
- **Do not** set `defaultValue` on a child color primitive inside `<ColorPicker>`; set `value`/`defaultValue` on `<ColorPicker>` itself.
- Pass an explicit `value` prop on a child only if you want it to opt out of `ColorPicker` synchronization.

---

## ColorPicker (`@kobalte/core/color-picker`)

Popover-based color picker shell coordinating child color controls.

- **Exports**: `ColorPicker` (compound: `Label`, `Trigger`, `ValueSwatch`, `ValueText`, `Portal`, `Content`, `Arrow`, `CloseButton`, `FormatSelect`, `FormatTrigger`, `EyeDropperTrigger`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`, `COLOR_PICKER_INTL_TRANSLATIONS`
- **Root options**: `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, `onChangeEnd?: (value: Color) => void`, `format?: ColorPickerFormat`, `defaultFormat?: ColorPickerFormat`, `onFormatChange?: (format: ColorPickerFormat) => void`, `closeOnSelect?: boolean`, `open`, `defaultOpen`, `onOpenChange`, `modal`, Popper options, FormControl props, `translations`.
- **Distinct parts**:
  - `ValueSwatch`: renders a `ColorSwatch` synced to picker color (`respectAlpha?: boolean`)
  - `ValueText`: displays formatted color string (`format?: ColorFormat | "css"`)
  - `FormatSelect` / `FormatTrigger`: `formats?: ColorPickerFormat[]`
  - `EyeDropperTrigger`: triggers browser EyeDropper API (`forceMount?: boolean`, exposes `data-unsupported` when unavailable)
  - `HiddenInput`: serializes color for forms (`format?: ColorFormat`)
- **CSS vars**: `--kb-color-picker-value`
- **Data attributes**: `data-format`, `data-unsupported`, `data-expanded`, `data-closed`

---

## ColorArea (`@kobalte/core/color-area`)

2D color gradient pad (e.g., Saturation × Brightness or Hue × Saturation).

- **Exports**: `ColorArea` (compound: `Label`, `Background`, `Thumb`, `HiddenInputX`, `HiddenInputY`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, `onChangeEnd?: (value: Color) => void`, `xChannel?: ColorChannel`, `yChannel?: ColorChannel`, `colorSpace?: ColorSpace`, `xName?: string`, `yName?: string`, FormControl props, `translations`.
- **Rule**: Render `<ColorArea.Background />`, `<ColorArea.Thumb />`, `<ColorArea.HiddenInputX />`, and `<ColorArea.HiddenInputY />` inside `<ColorArea>`. `Background` sets gradient inline styles automatically.
- **CSS vars**: `--kb-color-current`
- **Data attributes**: `data-orientation`

---

## ColorSlider (`@kobalte/core/color-slider`)

1D channel slider (`hue`, `saturation`, `brightness`, `lightness`, `alpha`, `red`, `green`, `blue`, etc.).

- **Exports**: `ColorSlider` (compound: `Label`, `ValueLabel`, `Track`, `Thumb`, `Input`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `channel: ColorChannel` (required), `colorSpace?: ColorSpace`, `orientation?: "horizontal" | "vertical"`, `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, `onChangeEnd?: (value: Color) => void`, `getValueLabel?: (value: Color) => string`, FormControl props, `translations`.
- **Rule**: Render `<ColorSlider.Input />` inside `<ColorSlider.Thumb>`. `Track` applies the channel gradient inline.
- **CSS vars**: `--kb-color-current`

---

## ColorWheel (`@kobalte/core/color-wheel`)

Circular 360° hue ring.

- **Exports**: `ColorWheel` (compound: `Label`, `ValueLabel`, `Track`, `Thumb`, `Input`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `thickness?: number`, `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, `onChangeEnd?: (value: Color) => void`, `getValueLabel?: (color: Color) => string`, FormControl props, `translations`.
- **Rule**: Render `<ColorWheel.Track>`, `<ColorWheel.Thumb><ColorWheel.Input /></ColorWheel.Thumb>`. Give `Track` explicit equal width/height in CSS.
- **CSS vars**: `--kb-color-current`

---

## ColorField (`@kobalte/core/color-field`)

Text input for hex/CSS color strings.

- **Exports**: `ColorField` (compound: `Label`, `Input`, `Description`, `ErrorMessage`), `Root`
- **Root options**: Extends `TextFieldRootOptions` (`value?: string`, `defaultValue?: string`, `onChange?: (value: string) => void`, FormControl props). When nested inside `ColorPicker` without its own `value`, it stays synced with the picker's color automatically.

---

## ColorChannelField (`@kobalte/core/color-channel-field`)

Numeric spinbutton input for a single color channel (`hue`, `alpha`, `red`, etc.).

- **Exports**: `ColorChannelField` (compound: `Label`, `Input`, `IncrementTrigger`, `DecrementTrigger`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `channel: ColorChannel` (required), `colorSpace?: ColorSpace`, `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, plus `NumberFieldRootOptions` (`minValue`, `maxValue`, `step`, `largeStep`, `changeOnWheel`, FormControl props).

---

## ColorSwatch (`@kobalte/core/color-swatch`)

Accessible read-only color preview tile with checkerboard alpha support.

- **Exports**: `ColorSwatch`, `Root`
- **Root options**: `value?: Color`, `colorName?: string`, `translations`
- **Note**: Inside `ColorSwatchPicker.Item`, `<ColorSwatch />` inherits the item's color automatically.

---

## ColorSwatchPicker (`@kobalte/core/color-swatch-picker`)

Keyboard-navigable grid or list of preset color swatches.

- **Exports**: `ColorSwatchPicker` (compound: `Item`, `ItemIndicator`), `Root`
- **Root options**: `value?: Color`, `defaultValue?: Color`, `onChange?: (value: Color) => void`, `layout?: "grid" | "stack"` (default `"grid"`), `id?: string`, `validationState`, `disabled?: boolean`, `readOnly?: boolean`
- **Item options**: `value: Color | string` (required; strings parsed via `parseColor`), `colorName?: string`, `disabled?: boolean`
- **CSS vars**: `--kb-color-swatch-picker-item-color`
- **Data attributes**: `data-layout` (`grid|stack`), `data-selected`, `data-highlighted`, `data-disabled`, `data-key`

```tsx
import { ColorSwatchPicker } from '@kobalte/core/color-swatch-picker'
import { ColorSwatch } from '@kobalte/core/color-swatch'

<ColorSwatchPicker layout="grid">
  <ColorSwatchPicker.Item value="#B92B27">
    <ColorSwatch />
    <ColorSwatchPicker.ItemIndicator>✓</ColorSwatchPicker.ItemIndicator>
  </ColorSwatchPicker.Item>
</ColorSwatchPicker>
```
