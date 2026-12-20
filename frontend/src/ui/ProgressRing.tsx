import { css, cva, cx } from 'styled-system/css'

export type ProgressRingTone = 'neutral' | 'muted' | 'accent'

export interface ProgressRingProps {
  value?: number
  maxValue?: number
  indeterminate?: boolean
  tone?: ProgressRingTone
  size?: number
  class?: string
  'aria-hidden'?: 'true' | boolean
}

const RING_RADIUS = 6
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const INDETERMINATE_ARC = RING_CIRCUMFERENCE * 0.28

const ringRootRecipe = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  variants: {
    tone: {
      neutral: { color: 'fg.default' },
      muted: { color: 'fg.muted' },
      accent: { color: 'accent.default' },
    },
  },
  defaultVariants: {
    tone: 'neutral',
  },
})

const trackCircleClass = css({
  opacity: 0.2,
})

const determinateArcClass = css({
  transitionProperty: 'stroke-dashoffset',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const indeterminateSvgClass = css({
  animation: 'spin',
  _motionReduce: {
    animation: 'none',
  },
})

export function ProgressRing(props: ProgressRingProps) {
  const sizePx = () => `${props.size ?? 15}px`

  const ratio = () => {
    const max = props.maxValue ?? 100
    if (max <= 0) {
      return 0.06
    }
    const raw = (props.value ?? 0) / max
    if (raw <= 0) {
      return 0.06
    }
    return Math.min(1, Math.max(0.08, raw))
  }

  const dashOffset = () => RING_CIRCUMFERENCE * (1 - ratio())

  return (
    <span
      aria-hidden={props['aria-hidden'] === false ? undefined : 'true'}
      data-progress-ring="true"
      data-indeterminate={props.indeterminate ? 'true' : 'false'}
      data-tone={props.tone ?? 'neutral'}
      style={{ width: sizePx(), height: sizePx() }}
      class={cx(ringRootRecipe({ tone: props.tone }), props.class)}
    >
      <svg
        viewBox="0 0 16 16"
        width="100%"
        height="100%"
        fill="none"
        class={props.indeterminate ? indeterminateSvgClass : undefined}
      >
        <circle cx="8" cy="8" r={RING_RADIUS} stroke="currentColor" stroke-width="1.75" class={trackCircleClass} />
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          transform={props.indeterminate ? undefined : 'rotate(-90 8 8)'}
          stroke-dasharray={
            props.indeterminate
              ? `${INDETERMINATE_ARC} ${RING_CIRCUMFERENCE - INDETERMINATE_ARC}`
              : `${RING_CIRCUMFERENCE}`
          }
          stroke-dashoffset={props.indeterminate ? undefined : `${dashOffset()}`}
          class={props.indeterminate ? undefined : determinateArcClass}
        />
      </svg>
    </span>
  )
}
