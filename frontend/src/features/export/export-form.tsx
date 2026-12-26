import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import { useMessages } from '@/stores'
import { NumberField, Slider } from '@/ui'

const fieldRowClass = css({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  alignItems: 'center',
  gap: '3',
  minH: 'controlSm',
  "&[data-align='start']": {
    alignItems: 'start',
  },
})

const fieldLabelClass = css({
  w: 'exportFieldLabelW',
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.secondary',
  minW: '0',
  "&[data-align='start']": {
    pt: '1',
  },
})

const fieldControlClass = css({
  minW: '0',
})

const sliderRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
  minW: '0',
})

export interface ExportFieldRowProps {
  label: string
  align?: 'center' | 'start'
  children: JSX.Element
}

export function ExportFieldRow(props: ExportFieldRowProps) {
  const align = () => props.align ?? 'center'
  return (
    <div class={fieldRowClass} data-align={align()}>
      <span class={fieldLabelClass} data-align={align()}>
        {props.label}
      </span>
      <div class={fieldControlClass}>{props.children}</div>
    </div>
  )
}

export interface ExportSliderRowProps {
  label: string
  value: number
  minValue: number
  maxValue: number
  step?: number
  suffix?: string
  disabled?: boolean
  'aria-label'?: string
  onChange: (value: number) => void
}

export function ExportSliderRow(props: ExportSliderRowProps) {
  const m = useMessages()
  const baseLabel = () => props['aria-label'] ?? props.label
  return (
    <ExportFieldRow label={props.label}>
      <div class={sliderRowClass}>
        <Slider
          value={props.value}
          minValue={props.minValue}
          maxValue={props.maxValue}
          step={props.step}
          disabled={props.disabled}
          aria-label={baseLabel()}
          class={css({ flex: '1', minW: '0' })}
          onChange={props.onChange}
        />
        <NumberField
          value={props.value}
          minValue={props.minValue}
          maxValue={props.maxValue}
          step={props.step}
          suffix={props.suffix}
          disabled={props.disabled}
          aria-label={m().export.sliderValueAria(baseLabel())}
          onChange={props.onChange}
        />
      </div>
    </ExportFieldRow>
  )
}
