import * as KobalteNumberField from '@kobalte/core/number-field'
import { createMemo, Show, untrack } from 'solid-js'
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

  let lastRaw: number | undefined

  return (
    <KobalteNumberField.Root
      rawValue={props.value}
      minValue={props.minValue}
      maxValue={props.maxValue}
      step={step()}
      disabled={props.disabled}
      formatOptions={formatOptions()}
      onRawValueChange={(next) => {
        lastRaw = next
        if (
          Number.isFinite(next) &&
          next >= props.minValue &&
          next <= props.maxValue &&
          next !== untrack(() => props.value)
        ) {
          props.onChange(next)
        }
      }}
      class={cx(styles.root, props.class)}
    >
      <div class={styles.control}>
        <KobalteNumberField.Input
          class={styles.input}
          aria-label={props['aria-label']}
          onBlur={(e) => {
            if ((lastRaw !== undefined && !Number.isFinite(lastRaw)) || e.currentTarget.value.trim() === '') {
              e.currentTarget.value = String(props.value)
              e.currentTarget.dispatchEvent(new Event('input', { bubbles: true }))
            }
          }}
        />
        <Show when={props.suffix}>{(s) => <span class={styles.suffix}>{s()}</span>}</Show>
      </div>
    </KobalteNumberField.Root>
  )
}
