import * as KobalteNumberField from '@kobalte/core/number-field'
import { createEffect, createMemo, createSignal, Show, untrack } from 'solid-js'
import { cx } from 'styled-system/css'
import { numberField } from 'styled-system/recipes'

export interface NumberFieldProps {
  value: number
  onChange: (value: number) => void
  minValue: number
  maxValue: number
  step?: number
  suffix?: string
  disabled?: boolean
  'aria-label'?: string
  class?: string
}

export function NumberField(props: NumberFieldProps) {
  const styles = numberField()
  const step = () => props.step ?? 1
  const formatOptions = createMemo<Intl.NumberFormatOptions>(() => ({
    maximumFractionDigits: step() < 1 ? 1 : 0,
    useGrouping: false,
  }))

  const [draft, setDraft] = createSignal(String(untrack(() => props.value)))

  createEffect(
    () => props.value,
    (val) => {
      const cur = untrack(draft).trim().replace(',', '.')
      if (cur === '' || Number(cur) !== val) {
        setDraft(String(val))
      }
    },
  )

  return (
    <KobalteNumberField.Root
      value={draft()}
      minValue={props.minValue}
      maxValue={props.maxValue}
      step={step()}
      disabled={props.disabled}
      formatOptions={formatOptions()}
      onChange={(nextVal) => {
        const str = String(nextVal)
        setDraft(str)
        const trimmed = str.trim().replace(',', '.')
        if (trimmed === '') {
          return
        }
        const next = Number(trimmed)
        const minVal = untrack(() => props.minValue)
        const maxVal = untrack(() => props.maxValue)
        const curVal = untrack(() => props.value)
        if (Number.isFinite(next) && next >= minVal && next <= maxVal && next !== curVal) {
          props.onChange(next)
        }
      }}
      class={cx(styles.root, props.class)}
    >
      <div class={styles.control}>
        <KobalteNumberField.Input
          class={styles.input}
          aria-label={props['aria-label']}
          onBlur={() => {
            const cur = untrack(draft).trim().replace(',', '.')
            const parsed = Number(cur)
            const minVal = untrack(() => props.minValue)
            const maxVal = untrack(() => props.maxValue)
            const curVal = untrack(() => props.value)
            if (cur === '' || !Number.isFinite(parsed)) {
              setDraft(String(curVal))
              return
            }
            const clamped = Math.min(maxVal, Math.max(minVal, parsed))
            setDraft(String(clamped))
            if (clamped !== curVal) {
              props.onChange(clamped)
            }
          }}
        />
        <Show when={props.suffix}>{(s) => <span class={styles.suffix}>{s()}</span>}</Show>
      </div>
    </KobalteNumberField.Root>
  )
}
