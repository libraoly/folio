import * as KobalteSlider from '@kobalte/core/slider'
import { omit, Show, untrack } from 'solid-js'
import { cx } from 'styled-system/css'
import { slider } from 'styled-system/recipes'

export interface SliderProps {
  value: number
  minValue?: number
  maxValue?: number
  step?: number
  disabled?: boolean
  label?: string
  valueText?: string
  'aria-label'?: string
  onChange?: (value: number) => void
  onChangeEnd?: (value: number) => void
  class?: string
}

export function Slider(props: SliderProps) {
  const rest = omit(props, 'value', 'label', 'valueText', 'onChange', 'onChangeEnd', 'class', 'aria-label')
  const styles = slider()

  return (
    <KobalteSlider.Root
      value={[props.value]}
      onChange={(vals) => {
        if (vals.length > 0 && vals[0] !== untrack(() => props.value)) {
          props.onChange?.(vals[0])
        }
      }}
      onChangeEnd={(vals) => {
        if (vals.length > 0) {
          props.onChangeEnd?.(vals[0])
        }
      }}
      class={cx(styles.root, props.class)}
      {...rest}
    >
      <Show when={props.label || props.valueText}>
        <div class={styles.header}>
          <Show when={props.label} fallback={<span />}>
            {(label) => <KobalteSlider.Label class={styles.label}>{label()}</KobalteSlider.Label>}
          </Show>
          <Show when={props.valueText}>{(text) => <span class={styles.valueLabel}>{text()}</span>}</Show>
        </div>
      </Show>

      <KobalteSlider.Track class={styles.track}>
        <KobalteSlider.Fill class={styles.fill} />
        <KobalteSlider.Thumb class={styles.thumb}>
          <KobalteSlider.Input aria-label={props['aria-label'] ?? props.label} />
        </KobalteSlider.Thumb>
      </KobalteSlider.Track>
    </KobalteSlider.Root>
  )
}
