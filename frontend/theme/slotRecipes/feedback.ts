import { defineSlotRecipe } from '@pandacss/dev'

export const toast = defineSlotRecipe({
  className: 'folio-toast',
  description:
    'Top-right toast region below the top chrome; toasts slide-fade in over 220ms and follow horizontal swipes',
  slots: ['region', 'list', 'root', 'message'],
  base: {
    region: {
      position: 'fixed',
      top: '4',
      right: '4',
      maxW: 'toastMax',
      zIndex: 'toast',
    },
    list: {
      display: 'flex',
      flexDirection: 'column',
      gap: '2',
      listStyle: 'none',
      m: '0',
      p: '0',
      outline: 'none',
    },
    root: {
      bg: 'bg.float',
      border: 'hairline',
      borderRadius: 'panel',
      boxShadow: 'float',
      px: '3',
      py: '2.5',
      display: 'flex',
      alignItems: 'center',
      gap: '2',
      opacity: 1,
      transform: 'translateY(0)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'panel',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
        transform: 'translateY(-8px)',
      },
      '&[data-swipe=move]': {
        transform: 'translateX(var(--kb-toast-swipe-move-x))',
        transitionProperty: 'none',
      },
      _focusVisible: {
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
        outlineOffset: '0.5',
      },
      _motionReduce: {
        transitionProperty: 'opacity',
        _starting: {
          opacity: 0,
          transform: 'none',
        },
      },
    },
    message: {
      textStyle: 'meta',
      color: 'fg.default',
      flex: '1',
    },
  },
  variants: {
    tone: {
      default: {},
      error: {
        message: {
          color: 'status.reject',
        },
      },
      warn: {
        message: {
          color: 'status.warn',
        },
      },
      success: {
        message: {
          color: 'status.pick',
        },
      },
    },
  },
  defaultVariants: {
    tone: 'default',
  },
})

export const progressBar = defineSlotRecipe({
  className: 'folio-progress-bar',
  description: 'Composite-only horizontal progress bar scaled along X from left origin with indeterminate sweep',
  slots: ['root', 'track', 'fill'],
  base: {
    root: {
      w: 'full',
    },
    track: {
      w: 'full',
      h: 'progressH',
      borderRadius: 'full',
      bg: 'bg.fill',
      overflow: 'hidden',
      position: 'relative',
    },
    fill: {
      w: 'full',
      h: 'full',
      borderRadius: 'full',
      bg: 'fg.default',
      transformOrigin: 'left',
      transitionProperty: 'transform',
      transitionDuration: 'popover',
      transitionTimingFunction: 'out',
      '&[data-indeterminate]': {
        w: 'scanSweepW',
        animation: 'scanSweep',
        transitionProperty: 'none',
        _motionReduce: {
          animation: 'none',
          w: 'full',
          opacity: 0.45,
        },
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
  },
  variants: {
    tone: {
      neutral: {
        fill: {
          bg: 'fg.default',
        },
      },
      muted: {
        fill: {
          bg: 'fg.muted',
        },
      },
      accent: {
        fill: {
          bg: 'accent.default',
        },
      },
    },
    size: {
      md: {
        track: {
          h: 'progressH',
        },
      },
      sm: {
        track: {
          h: 'progressSmH',
        },
      },
    },
  },
  defaultVariants: {
    tone: 'neutral',
    size: 'md',
  },
})
