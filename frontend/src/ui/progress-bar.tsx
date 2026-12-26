import * as KobalteProgress from '@kobalte/core/progress'
import type { ComponentProps } from '@solidjs/web'
import { omit } from 'solid-js'
import { cx } from 'styled-system/css'
import { progressBar } from 'styled-system/recipes'

export type ProgressBarTone = 'neutral' | 'muted' | 'accent'
export type ProgressBarSize = 'md' | 'sm'

export interface ProgressBarProps extends Omit<ComponentProps<typeof KobalteProgress.Root>, 'class'> {
  value: number
  maxValue?: number
  valueLabel?: string
  tone?: ProgressBarTone
  size?: ProgressBarSize
  indeterminate?: boolean
  class?: string
}

export function ProgressBar(props: ProgressBarProps) {
  const rest = omit(props, 'value', 'maxValue', 'valueLabel', 'getValueLabel', 'tone', 'size', 'indeterminate', 'class')
  const styles = () => progressBar({ tone: props.tone, size: props.size })

  const safeMax = () => {
    const m = props.maxValue ?? 100
    return m > 0 ? m : 1
  }

  const clampedValue = () => {
    if ((props.maxValue ?? 100) <= 0) {
      return 0
    }
    return Math.min(safeMax(), Math.max(0, props.value))
  }

  const ratio = () => {
    const m = props.maxValue ?? 100
    if (m <= 0) {
      return 0
    }
    return Math.min(1, Math.max(0, props.value / m))
  }

  const resolvedValueLabel = () => {
    const label = props.valueLabel
    if (label !== undefined) {
      return () => label
    }
    return props.getValueLabel
  }

  return (
    <KobalteProgress.Root
      value={clampedValue()}
      minValue={0}
      maxValue={safeMax()}
      indeterminate={props.indeterminate}
      getValueLabel={resolvedValueLabel()}
      class={cx(styles().root, props.class)}
      {...rest}
    >
      <KobalteProgress.Track class={styles().track}>
        <KobalteProgress.Fill
          class={styles().fill}
          style={props.indeterminate ? undefined : { transform: `scaleX(${ratio()})` }}
        />
      </KobalteProgress.Track>
    </KobalteProgress.Root>
  )
}
