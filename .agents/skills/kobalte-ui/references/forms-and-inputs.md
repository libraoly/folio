# Forms and Inputs Reference

Table of Contents:
- [Shared FormControl Contract](#shared-formcontrol-contract)
- [Button (`@kobalte/core/button`)](#button-kobaltecorebutton)
- [Checkbox (`@kobalte/core/checkbox`)](#checkbox-kobaltecorecheckbox)
- [CheckboxGroup (`@kobalte/core/checkbox-group`)](#checkboxgroup-kobaltecorecheckbox-group)
- [FileField (`@kobalte/core/file-field`)](#filefield-kobaltecorefile-field)
- [NumberField (`@kobalte/core/number-field`)](#numberfield-kobaltecorenumber-field)
- [OTPField (`@kobalte/core/otp-field`)](#otpfield-kobaltecoreotp-field)
- [PasswordInput (`@kobalte/core/password-input`)](#passwordinput-kobaltecorepassword-input)
- [RadioGroup (`@kobalte/core/radio-group`)](#radiogroup-kobaltecoreradio-group)
- [Rating (`@kobalte/core/rating`)](#rating-kobaltecorerating)
- [SegmentedControl (`@kobalte/core/segmented-control`)](#segmentedcontrol-kobaltecoresegmented-control)
- [Slider (`@kobalte/core/slider`)](#slider-kobaltecoreslider)
- [Switch (`@kobalte/core/switch`)](#switch-kobaltecoreswitch)
- [TextField (`@kobalte/core/text-field`)](#textfield-kobaltecoretext-field)
- [ToggleButton (`@kobalte/core/toggle-button`)](#togglebutton-kobaltecoretoggle-button)
- [ToggleGroup (`@kobalte/core/toggle-group`)](#togglegroup-kobaltecoretoggle-group)

---

## Shared FormControl Contract

All form controls (`TextField`, `NumberField`, `PasswordInput`, `OTPField`, `FileField`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Rating`, `SegmentedControl`, `Slider`, `Switch`, `Select`, `Combobox`, `Search`, `DateField`, `DatePicker`, `TimeField`, `ColorPicker`, `ColorField`, `ColorChannelField`, `ColorArea`, `ColorSlider`, `ColorWheel`) share:

- **Root props**: `id?: string`, `name?: string`, `validationState?: "valid" | "invalid"`, `required?: boolean`, `disabled?: boolean`, `readOnly?: boolean`
- **Sub-parts**: `Label`, `Description`, `ErrorMessage` (`ErrorMessage` takes `forceMount?: boolean` and only renders when `validationState === "invalid"` unless forced).
- **Data attributes exposed on parts**: `data-valid`, `data-invalid`, `data-required`, `data-disabled`, `data-readonly`

---

## Button (`@kobalte/core/button`)

- **Exports**: `Button`, `Root`
- **Behavior**: Handles non-native `<button>` triggers (e.g., `as="a"` or `as="div"`) by managing `role="button"`, `tabindex`, `disabled` (`data-disabled`, `aria-disabled`), and keyboard `Enter`/`Space` activation.

---

## Checkbox (`@kobalte/core/checkbox`)

- **Exports**: `Checkbox` (compound: `Input`, `Control`, `Indicator`, `Label`, `Description`, `ErrorMessage`), `Root`, `useCheckboxContext`
- **Root options**: `checked?: boolean`, `defaultChecked?: boolean`, `onChange?: (checked: boolean) => void`, `indeterminate?: boolean`, `value?: string`, `parent?: boolean` (for parent/select-all checkboxes inside `CheckboxGroup`), `children?: JSX.Element | ((state: CheckboxRootState) => JSX.Element)`
- **Data attributes**: `data-checked`, `data-indeterminate`, plus FormControl `data-*`
- **Rule**: Always render `<Checkbox.Input />` inside `<Checkbox>` for keyboard focus, screen readers, and native form submission.

```tsx
import { Checkbox } from '@kobalte/core/checkbox'

<Checkbox checked={agree()} onChange={setAgree}>
  <Checkbox.Input />
  <Checkbox.Control>
    <Checkbox.Indicator>✓</Checkbox.Indicator>
  </Checkbox.Control>
  <Checkbox.Label>Accept terms</Checkbox.Label>
</Checkbox>
```

---

## CheckboxGroup (`@kobalte/core/checkbox-group`)

- **Exports**: `CheckboxGroup` (compound: `Label`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `value?: string[]`, `defaultValue?: string[]`, `onChange?: (value: string[]) => void`, `allValues?: string[]` (enables a child `<Checkbox parent />` select-all checkbox), plus FormControl props.
- **Usage**: Render standard `<Checkbox value="a">` items inside `<CheckboxGroup>`.

---

## FileField (`@kobalte/core/file-field`)

- **Exports**: `FileField` (compound: `Label`, `Dropzone`, `Trigger`, `HiddenInput`, `ItemList`, `Item`, `ItemPreview`, `ItemPreviewImage`, `ItemName`, `ItemSize`, `ItemDeleteTrigger`, `Description`, `ErrorMessage`, `Context`), `Root`
- **Root options**: `multiple?: boolean`, `accept?: string | string[]`, `maxFiles?: number`, `allowDragAndDrop?: boolean`, `maxFileSize?: number`, `minFileSize?: number`, `onFileAccept?: (files: File[]) => void`, `onFileReject?: (files: FileRejection[]) => void`, `onFileChange?: (details: { acceptedFiles: File[]; rejectedFiles: FileRejection[] }) => void`, `validate?: (file: File) => FileError[] | null`, `translations`, plus FormControl props.
- **Key parts**:
  - `<FileField.HiddenInput />` is required for file picker dialog and form submission.
  - `<FileField.ItemList>{(file) => <FileField.Item>...</FileField.Item>}</FileField.ItemList>` renders accepted files (`ItemPreview` accepts `type: string`, e.g. `"image/*"`).
- **Data attributes**: `data-dragging` (on `Dropzone` during drag-over)

---

## NumberField (`@kobalte/core/number-field`)

- **Exports**: `NumberField` (compound: `Label`, `Input`, `IncrementTrigger`, `DecrementTrigger`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`, `useNumberFieldContext`
- **Root options**: `value?: string | number`, `defaultValue?: string | number`, `onChange?: (value: string) => void`, `rawValue?: number`, `onRawValueChange?: (value: number) => void`, `format?: boolean`, `formatOptions?: Intl.NumberFormatOptions`, `allowedInput?: RegExp`, `minValue?: number`, `maxValue?: number`, `step?: number`, `largeStep?: number`, `changeOnWheel?: boolean`, `translations`, plus FormControl props.
- **Gotcha**: `onChange` emits the formatted string when `format` is `true` (default). Use `rawValue` + `onRawValueChange` when binding numeric state directly.

---

## OTPField (`@kobalte/core/otp-field`)

Note the uppercase export name `OTPField` (not `OtpField`).

- **Exports**: `OTPField` (compound: `Label`, `Input`, `Description`, `ErrorMessage`), `Root`, `useOTPFieldContext`
- **Root options**: `maxLength: number` (required), `value?: string`, `defaultValue?: string`, `onChange?: (value: string) => void`, `onComplete?: (value: string) => void`, `shiftPWManagers?: boolean`, plus FormControl props.
- **Input options**: `pattern?: string | null` (default `'^\\d*$'` — pass `null` to allow any characters), `noScriptCSSFallback?: string | null`.
- **Rendering visual slots**: Use `useOTPFieldContext()` inside a child component to read `value()`, `activeSlots()`, `isFocused()`, and `maxLength()`, while `<OTPField.Input />` handles a single hidden/overlaid input for paste, autofill, and IME.
- **Data attributes**: `data-kb-otp-field-root`, `data-kb-otp-field-input`

---

## PasswordInput (`@kobalte/core/password-input`)

- **Exports**: `PasswordInput` (compound: `Label`, `Input`, `VisibilityTrigger`, `Indicator`, `Description`, `ErrorMessage`), `Root`
- **Root options**: Inherits `TextFieldRootOptions` (`value`, `defaultValue`, `onChange`, FormControl props) plus `visible?: boolean`, `defaultVisible?: boolean`, `onVisibleChange?: (visible: boolean) => void`, `translations`.
- **Indicator**: `<PasswordInput.Indicator fallback={<EyeOffIcon />}><EyeIcon /></PasswordInput.Indicator>` inside `<PasswordInput.VisibilityTrigger>`.
- **Data attributes**: `data-visible` (when password is shown)

---

## RadioGroup (`@kobalte/core/radio-group`)

- **Exports**: `RadioGroup` (compound: `Label`, `Item`, `ItemInput`, `ItemControl`, `ItemIndicator`, `ItemLabel`, `ItemDescription`, `Description`, `ErrorMessage`), `Root`, `useRadioGroupContext`
- **Root options**: `value?: string`, `defaultValue?: string`, `onChange?: (value: string) => void`, `orientation?: "horizontal" | "vertical"`, plus FormControl props.
- **Item options**: `value: string` (required), `disabled?: boolean`
- **Rule**: Render `<RadioGroup.ItemInput />` inside each `<RadioGroup.Item>` for native keyboard arrow navigation and accessible radio semantics.
- **Data attributes**: `data-checked`, `data-disabled`, FormControl `data-*`

---

## Rating (`@kobalte/core/rating`)

- **Exports**: `Rating` (compound: `Label`, `Control`, `Item`, `ItemControl`, `ItemLabel`, `ItemDescription`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `value?: number`, `defaultValue?: number`, `onChange?: (value: number) => void`, `allowHalf?: boolean`, `orientation?: Orientation`, plus FormControl props.
- **ItemControl**: Supports render-prop children `(state: { half: Accessor<boolean>; highlighted: Accessor<boolean> }) => JSX.Element`.
- **Data attributes**: `data-checked`, `data-half`, `data-highlighted`

---

## SegmentedControl (`@kobalte/core/segmented-control`)

Single-selection pill/tab control with an animated sliding `Indicator`.

- **Exports**: `SegmentedControl` (compound: `Label`, `Indicator`, `Item`, `ItemInput`, `ItemControl`, `ItemIndicator`, `ItemLabel`, `ItemDescription`, `Description`, `ErrorMessage`), `Root`
- **Root / Item options**: Same selection and FormControl options as `RadioGroup` (`value`, `defaultValue`, `onChange`, `orientation`).
- **Rule**: Place `<SegmentedControl.Indicator />` inside `<SegmentedControl>` and `<SegmentedControl.ItemInput />` inside each `<SegmentedControl.Item>`.
- **Data attributes**: `data-orientation`, `data-resizing`, `data-checked`, `data-disabled`

---

## Slider (`@kobalte/core/slider`)

- **Exports**: `Slider` (compound: `Label`, `ValueLabel`, `Track`, `Fill`, `Thumb`, `Input`, `Description`, `ErrorMessage`), `Root`, `useSliderContext`
- **Root options**: `value?: number[]` (always an array, even for a single thumb!), `defaultValue?: number[]`, `onChange?: (value: number[]) => void`, `onChangeEnd?: (value: number[]) => void`, `minValue?: number`, `maxValue?: number`, `step?: number`, `minStepsBetweenThumbs?: number`, `inverted?: boolean`, `orientation?: "horizontal" | "vertical"`, `getValueLabel?: (params: { values: number[]; min: number; max: number }) => string`, plus FormControl props.
- **Rule**: Render `<Slider.Input />` inside `<Slider.Thumb>` for keyboard and form support.

```tsx
import { Slider } from '@kobalte/core/slider'

<Slider value={[50]} minValue={0} maxValue={100}>
  <Slider.Label>Exposure</Slider.Label>
  <Slider.ValueLabel />
  <Slider.Track>
    <Slider.Fill />
    <Slider.Thumb>
      <Slider.Input />
    </Slider.Thumb>
  </Slider.Track>
</Slider>
```

---

## Switch (`@kobalte/core/switch`)

- **Exports**: `Switch` (compound: `Input`, `Control`, `Thumb`, `Label`, `Description`, `ErrorMessage`), `Root`, `useSwitchContext`
- **Root options**: `checked?: boolean`, `defaultChecked?: boolean`, `onChange?: (isChecked: boolean) => void`, `value?: string`, `children?: JSX.Element | ((state: SwitchRootState) => JSX.Element)`, plus FormControl props.
- **Rule**: Include `<Switch.Input />` inside `<Switch>`.
- **Data attributes**: `data-checked`, FormControl `data-*`

---

## TextField (`@kobalte/core/text-field`)

- **Exports**: `TextField` (compound: `Label`, `Input`, `TextArea`, `Description`, `ErrorMessage`), `Root`, `useTextFieldContext`
- **Root options**: `value?: string`, `defaultValue?: string`, `onChange?: (value: string) => void`, plus FormControl props.
- **TextArea**: Accepts `autoResize?: boolean` and `submitOnEnter?: boolean` (`onKeyDown` still works).
- **Note**: `onChange` on `TextField` receives `value: string`, while native `onInput` on `TextField.Input` receives `InputEvent`.

---

## ToggleButton (`@kobalte/core/toggle-button`)

- **Exports**: `ToggleButton`, `Root`
- **Root options**: `pressed?: boolean`, `defaultPressed?: boolean`, `onChange?: (isPressed: boolean) => void`, `disabled?: boolean`, `children?: JSX.Element | ((state: { pressed: Accessor<boolean> }) => JSX.Element)`
- **Data attributes**: `data-pressed`, `data-disabled`

---

## ToggleGroup (`@kobalte/core/toggle-group`)

- **Exports**: `ToggleGroup` (compound: `Item`), `Root`, `useToggleGroupContext`
- **Root options**: `multiple?: boolean`, `value?: string | string[]` (depends on `multiple`), `defaultValue`, `onChange`, `orientation?: Orientation`, `disabled?: boolean`
- **Item options**: `value: string` (required), `disabled?: boolean`
- **Data attributes**: `data-orientation`, `data-pressed`, `data-disabled`
