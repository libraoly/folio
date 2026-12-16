# Date and Time Reference

Table of Contents:
- [Critical Kobalte 2 Value Types](#critical-kobalte-2-value-types)
- [Calendar (`@kobalte/core/calendar`)](#calendar-kobaltecorecalendar)
- [DateField (`@kobalte/core/date-field`)](#datefield-kobaltecoredate-field)
- [DatePicker (`@kobalte/core/date-picker`)](#datepicker-kobaltecoredate-picker)
- [TimeField (`@kobalte/core/time-field`)](#timefield-kobaltecoretime-field)

---

## Critical Kobalte 2 Value Types

- **Native `Date`, NOT `@internationalized/date`**: In Kobalte 2.1, `type DateValue = Date` (Gregorian-only native JS `Date`). Do **not** install or wrap values in `CalendarDate` / `parseDate` from `@internationalized/date`.
- **`Time` is a plain object**: `interface Time { hour?: number; minute?: number; second?: number }`.
- **Render-prop `Accessor` children**: `Calendar.GridHeaderRow`, `Calendar.GridBody`, `Calendar.GridBodyRow`, `DateField.Input`, and `TimeField.Input` pass Solid **accessors** (`Accessor<T>`), so always call them (e.g., `weekIndex()`, `date()`, `segment()`).

---

## Calendar (`@kobalte/core/calendar`)

- **Exports**: `Calendar` (compound: `Header`, `PrevTrigger`, `Heading`, `NextTrigger`, `Body`, `Grid`, `GridHeader`, `GridHeaderRow`, `GridHeaderCell`, `GridBody`, `GridBodyRow`, `GridBodyCell`, `GridBodyCellTrigger`), `Root`
- **Root options**:
  - Discriminated union by `selectionMode`:
    - `selectionMode: "single"` → `value?: Date | null`, `defaultValue?: Date | null`, `onChange?: (value: Date) => void`
    - `selectionMode: "multiple"` → `value?: Date[] | null`, `defaultValue?: Date[] | null`, `onChange?: (value: Date[]) => void`
    - `selectionMode: "range"` → `value?: { start: Date; end: Date } | null`, `defaultValue?: { start: Date; end: Date } | null`, `onChange?: (value: { start: Date; end: Date }) => void`
  - `locale?: string`, `visibleDuration?: { months?: number; days?: number; ... }`, `selectionAlignment?: "start" | "center" | "end"`, `minValue?: Date`, `maxValue?: Date`, `isDateUnavailable?: (date: Date) => boolean`, `allowsNonContiguousRanges?: boolean`, `autoFocus?: boolean`, `focusedValue?: Date`, `defaultFocusedValue?: Date`, `onFocusChange?: (date: Date) => void`, `validationState`, `disabled?: boolean`, `readOnly?: boolean`, `translations`
- **Data attributes**: `data-selected`, `data-selection-start`, `data-selection-end`, `data-today`, `data-weekend`, `data-outside-month`, `data-outside-visible-range`, `data-highlighted`, `data-unavailable`, `data-disabled`, `data-readonly`, `data-invalid`, `data-type`, `data-value`

```tsx
import { Calendar } from '@kobalte/core/calendar'

<Calendar selectionMode="single" value={date()} onChange={setDate}>
  <Calendar.Header>
    <Calendar.PrevTrigger>‹</Calendar.PrevTrigger>
    <Calendar.Heading />
    <Calendar.NextTrigger>›</Calendar.NextTrigger>
  </Calendar.Header>
  <Calendar.Body>
    <Calendar.Grid>
      <Calendar.GridHeader>
        <Calendar.GridHeaderRow>
          {(weekDay) => <Calendar.GridHeaderCell>{weekDay()}</Calendar.GridHeaderCell>}
        </Calendar.GridHeaderRow>
      </Calendar.GridHeader>
      <Calendar.GridBody>
        {(weekIndex) => (
          <Calendar.GridBodyRow weekIndex={weekIndex()}>
            {(cellDate) => (
              <Calendar.GridBodyCell date={cellDate()!}>
                <Calendar.GridBodyCellTrigger />
              </Calendar.GridBodyCell>
            )}
          </Calendar.GridBodyRow>
        )}
      </Calendar.GridBodyRow>
    </Calendar.Grid>
  </Calendar.Body>
</Calendar>
```

---

## DateField (`@kobalte/core/date-field`)

Segmented keyboard-editable date input (`YYYY / MM / DD`) with spin-button segment navigation.

- **Exports**: `DateField` (compound: `Label`, `Input`, `Segment`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`
- **Root options**: `value?: Date`, `defaultValue?: Date`, `onChange?: (value: Date) => void`, `placeholderValue?: Date`, `minValue?: Date`, `maxValue?: Date`, `hourCycle?: 12 | 24`, `granularity?: "day" | "hour" | "minute" | "second"`, `maxGranularity?: "year" | "month" | "day"`, `shouldForceLeadingZeros?: boolean`, `translations`, plus FormControl props (`id`, `name`, `validationState`, `required`, `disabled`, `readOnly`).
- **Input & Segment**:
  ```tsx
  <DateField.Input>
    {(segment) => <DateField.Segment segment={segment()} />}
  </DateField.Input>
  ```
  Include `<DateField.HiddenInput />` when participating in native HTML `<form>` submission.
- **Data attributes**: `data-placeholder`, `data-separator` (on literal segments), `data-type` (`year|month|day|hour|minute|second|dayPeriod|literal`)

---

## DatePicker (`@kobalte/core/date-picker`)

Combines a `Popover` trigger (`DatePicker.Trigger` + `DatePicker.Value`) with `DatePicker.Calendar` inside `DatePicker.Content`.

- **Exports**: `DatePicker` (compound: `Label`, `Anchor`, `Trigger`, `Value`, `Portal`, `Content`, `Arrow`, `CloseButton`, `Calendar`, `CalendarHeader`, `CalendarPrevTrigger`, `CalendarHeading`, `CalendarNextTrigger`, `CalendarBody`, `CalendarGrid`, `CalendarGridHeader`, `CalendarGridHeaderRow`, `CalendarGridHeaderCell`, `CalendarGridBody`, `CalendarGridBodyRow`, `CalendarGridBodyCell`, `CalendarGridBodyCellTrigger`, `Description`, `ErrorMessage`), `Root`
- **Root options**: Combines `CalendarRootOptions` (`selectionMode`, `value`, `defaultValue`, `onChange`, `minValue`, `maxValue`, `isDateUnavailable`, `locale`, `visibleDuration`, `placeholderValue`) + `PopoverRootOptions` (`open`, `defaultOpen`, `onOpenChange`, `modal`, `placement`, `gutter`, `closeOnSelect`) + FormControl props (`id`, `name`, `validationState`, `required`, `disabled`, `readOnly`).
- **Hidden form input**: When `name` is passed on `DatePicker` (`Root`), Kobalte automatically renders an internal hidden `<input>` serializing ISO date(s).
- **`DatePicker.Value`**: Shows formatted selection or falls back to its `children` placeholder (`data-placeholder-shown` is set when empty).
- **Data attributes**: `data-expanded`, `data-closed`, `data-placeholder-shown`, plus `Calendar` cell `data-*` attributes.

```tsx
import { DatePicker } from '@kobalte/core/date-picker'

<DatePicker selectionMode="single" value={date()} onChange={setDate}>
  <DatePicker.Label>Event date</DatePicker.Label>
  <DatePicker.Trigger>
    <DatePicker.Value>Select date</DatePicker.Value>
  </DatePicker.Trigger>
  <DatePicker.Portal>
    <DatePicker.Content>
      <DatePicker.Calendar>
        <DatePicker.CalendarHeader>
          <DatePicker.CalendarPrevTrigger>‹</DatePicker.CalendarPrevTrigger>
          <DatePicker.CalendarHeading />
          <DatePicker.CalendarNextTrigger>›</DatePicker.CalendarNextTrigger>
        </DatePicker.CalendarHeader>
        <DatePicker.CalendarBody>
          <DatePicker.CalendarGrid>
            <DatePicker.CalendarGridHeader>
              <DatePicker.CalendarGridHeaderRow>
                {(day) => <DatePicker.CalendarGridHeaderCell>{day()}</DatePicker.CalendarGridHeaderCell>}
              </DatePicker.CalendarGridHeaderRow>
            </DatePicker.CalendarGridHeader>
            <DatePicker.CalendarGridBody>
              {(weekIndex) => (
                <DatePicker.CalendarGridBodyRow weekIndex={weekIndex()}>
                  {(d) => (
                    <DatePicker.CalendarGridBodyCell date={d()!}>
                      <DatePicker.CalendarGridBodyCellTrigger />
                    </DatePicker.CalendarGridBodyCell>
                  )}
                </DatePicker.CalendarGridBodyRow>
              )}
            </DatePicker.CalendarGridBody>
          </DatePicker.CalendarGrid>
        </DatePicker.CalendarBody>
      </DatePicker.Calendar>
    </DatePicker.Content>
  </DatePicker.Portal>
</DatePicker>
```

---

## TimeField (`@kobalte/core/time-field`)

Segmented keyboard-editable time input (`HH : MM`) operating on `Time` objects (`{ hour?, minute?, second? }`).

- **Exports**: `TimeField` (compound: `Label`, `Input`, `Segment`, `HiddenInput`, `Description`, `ErrorMessage`), `Root`
- **Root options** — note prop names differ from `DateField`:
  - `value?: Time`, `defaultValue?: Time`, `onChange?: (value: Time) => void`
  - `min?: Time`, `max?: Time`, `placeholder?: Time` (NOT `minValue`/`maxValue`/`placeholderValue`)
  - `forceLeadingZeros?: boolean` (NOT `shouldForceLeadingZeros`)
  - `hourCycle?: 12 | 24`, `granularity?: "hour" | "minute" | "second"`, `translations`, plus FormControl props.
- **Input & Segment**:
  ```tsx
  <TimeField.Input>
    {(segment) => <TimeField.Segment segment={segment()} />}
  </TimeField.Input>
  <TimeField.HiddenInput />
  ```
- **Data attributes**: `data-placeholder`, `data-type` (`hour | minute | second | dayPeriod`)
