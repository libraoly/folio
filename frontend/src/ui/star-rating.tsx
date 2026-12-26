import { Star } from '@lucide/solid'
import { createSignal, For } from 'solid-js'
import { cva, cx } from 'styled-system/css'
import { useUiMessages } from './use-ui-messages'

export type StarRatingSize = 'md' | 'sm'

export interface StarRatingProps {
  value: number
  mixed?: boolean
  size?: StarRatingSize
  onChange: (nextRating: number) => void
  disabled?: boolean
  label?: string
  class?: string
}

const STARS = [1, 2, 3, 4, 5] as const

const groupRecipe = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
  },
  variants: {
    size: {
      md: {
        gap: '0.5',
      },
      sm: {
        gap: '0',
      },
    },
  },
  defaultVariants: {
    size: 'md',
  },
})

const starBtnRecipe = cva({
  base: {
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
    "&[data-mixed='true']": {
      color: 'fg.secondary',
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
  },
  variants: {
    size: {
      md: {
        w: 'swatch',
        h: 'swatch',
      },
      sm: {
        w: 'tileCheck',
        h: 'tileCheck',
      },
    },
  },
  defaultVariants: {
    size: 'md',
  },
})

export function StarRating(props: StarRatingProps) {
  const m = useUiMessages()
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
      aria-label={props.label ?? m().common.rating}
      class={cx(groupRecipe({ size: props.size }), props.class)}
      onPointerLeave={() => setHoverStar(0)}
    >
      <For each={STARS}>
        {(star, index) => {
          const filled = () => !props.mixed && star <= props.value
          const isMixed = () => Boolean(props.mixed)
          const preview = () => hoverStar() > 0 && star <= hoverStar()
          return (
            <button
              ref={(el) => {
                itemRefs[index()] = el
              }}
              type="button"
              role="radio"
              aria-label={m().common.starCount(star)}
              aria-checked={props.mixed ? 'mixed' : props.value === star ? 'true' : 'false'}
              tabindex={props.disabled ? -1 : activeTarget() === star ? 0 : -1}
              disabled={props.disabled}
              data-filled={filled() ? 'true' : 'false'}
              data-mixed={isMixed() ? 'true' : 'false'}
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
                props.onChange(!props.mixed && props.value === star ? 0 : star)
              }}
              onKeyDown={(e) => handleKeyDown(star, e)}
              class={starBtnRecipe({ size: props.size })}
            >
              <Star
                size={props.size === 'sm' ? 13 : 14}
                fill={filled() || preview() ? 'currentColor' : 'none'}
                stroke-dasharray={isMixed() && !preview() ? '2 2' : undefined}
              />
            </button>
          )
        }}
      </For>
    </div>
  )
}
