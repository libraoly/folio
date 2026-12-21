import { Star } from '@lucide/solid'
import { createSignal, For } from 'solid-js'
import { css, cx } from 'styled-system/css'

export interface StarRatingProps {
  value: number
  onChange: (nextRating: number) => void
  disabled?: boolean
  label?: string
  class?: string
}

const STARS = [1, 2, 3, 4, 5] as const

const groupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5',
})

const starBtnClass = css({
  w: 'swatch',
  h: 'swatch',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.muted',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  userSelect: 'none',
  p: '0',
  transitionProperty: 'color, background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
    color: 'status.warn',
  },
  _active: {
    transform: 'scale(0.95)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  "&[data-filled='true']": {
    color: 'status.warn',
  },
  "&[data-preview='true']": {
    color: 'status.warn',
  },
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
    pointerEvents: 'none',
  },
  _motionReduce: {
    transitionProperty: 'color, background-color',
    _active: {
      transform: 'none',
    },
  },
})

export function StarRating(props: StarRatingProps) {
  const [hoverStar, setHoverStar] = createSignal(0)
  const itemRefs: Array<HTMLButtonElement | undefined> = []

  const activeTarget = () => {
    if (props.value >= 1 && props.value <= 5) {
      return props.value
    }
    return 1
  }

  const focusStar = (star: number) => {
    itemRefs[star - 1]?.focus()
  }

  const handleKeyDown = (star: number, e: KeyboardEvent) => {
    if (props.disabled) {
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.min(5, star + 1)
      props.onChange(next)
      focusStar(next)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      const next = Math.max(0, star - 1)
      props.onChange(next)
      focusStar(Math.max(1, next))
    } else if (e.key === '0' || e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      props.onChange(0)
      focusStar(1)
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={props.label ?? 'Rating'}
      class={cx(groupClass, props.class)}
      onPointerLeave={() => setHoverStar(0)}
    >
      <For each={STARS}>
        {(star, index) => {
          const filled = () => star <= props.value
          const preview = () => hoverStar() > 0 && star <= hoverStar()
          return (
            <button
              ref={(el) => {
                itemRefs[index()] = el
              }}
              type="button"
              role="radio"
              aria-label={`${star} ${star === 1 ? 'star' : 'stars'}`}
              aria-checked={props.value === star ? 'true' : 'false'}
              tabindex={props.disabled ? -1 : activeTarget() === star ? 0 : -1}
              disabled={props.disabled}
              data-filled={filled() ? 'true' : 'false'}
              data-preview={preview() ? 'true' : 'false'}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch' && !props.disabled) {
                  setHoverStar(star)
                }
              }}
              onClick={() => {
                if (props.disabled) {
                  return
                }
                props.onChange(props.value === star ? 0 : star)
              }}
              onKeyDown={(e) => handleKeyDown(star, e)}
              class={starBtnClass}
            >
              <Star size={14} fill={filled() || preview() ? 'currentColor' : 'none'} />
            </button>
          )
        }}
      </For>
    </div>
  )
}
