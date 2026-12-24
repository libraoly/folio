import { defineSlotRecipe } from '@pandacss/dev'

export const toast = defineSlotRecipe({
  className: 'folio-toast',
  description:
    'Top-right toast region below the top chrome; toasts use composite enter/exit transitions, tone icons, and horizontal swipe dismissal',
  slots: ['region', 'list', 'root', 'icon', 'body', 'title', 'description', 'actions'],
  base: {
    region: {
      position: 'fixed',
      top: '4',
      right: '4',
      w: 'full',
      maxW: 'toastMax',
      zIndex: 'toast',
      pointerEvents: 'none',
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
      pointerEvents: 'auto',
      bg: 'bg.float',
      border: 'hairline',
      borderTopColor: 'border.floatTop',
      borderRadius: 'panel',
      boxShadow: 'float',
      px: '3',
      py: '2.5',
      display: 'flex',
      alignItems: 'center',
      gap: '2.5',
      opacity: 1,
      transform: 'translate3d(0, 0, 0) scale(1)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'panel',
      transitionTimingFunction: 'out',
      "&[data-multiline='true']": {
        alignItems: 'flex-start',
      },
      _starting: {
        opacity: 0,
        transform: 'translate3d(0, -6px, 0) scale(0.98)',
      },
      _closed: {
        opacity: 0,
        transform: 'translate3d(12px, 0, 0) scale(0.98)',
        transitionDuration: 'exit',
      },
      '&[data-swipe=move]': {
        transform: 'translate3d(var(--kb-toast-swipe-move-x), 0, 0)',
        transitionProperty: 'none',
      },
      '&[data-swipe=cancel]': {
        transform: 'translate3d(0, 0, 0)',
        transitionDuration: 'popover',
      },
      '&[data-swipe=end]': {
        opacity: 0,
        transform: 'translate3d(var(--kb-toast-swipe-end-x), 0, 0)',
        transitionDuration: 'exit',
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
        _closed: {
          opacity: 0,
          transform: 'none',
          transitionDuration: 'exit',
        },
        '&[data-swipe=move], &[data-swipe=cancel], &[data-swipe=end]': {
          transform: 'none',
        },
      },
    },
    icon: {
      w: 'icon',
      h: 'icon',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      color: 'fg.secondary',
      "&[data-multiline='true']": {
        mt: '0.5',
      },
    },
    body: {
      flex: '1',
      minW: '0',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.5',
    },
    title: {
      textStyle: 'control',
      color: 'fg.default',
      overflowWrap: 'anywhere',
    },
    description: {
      textStyle: 'meta',
      color: 'fg.secondary',
      overflowWrap: 'anywhere',
    },
    actions: {
      display: 'flex',
      alignItems: 'center',
      gap: '1.5',
      flexShrink: 0,
    },
  },
  variants: {
    tone: {
      default: {},
      error: {
        root: {
          borderColor: 'status.rejectSoft',
        },
        icon: {
          color: 'status.reject',
        },
      },
      warn: {
        root: {
          borderColor: 'status.warnSoft',
        },
        icon: {
          color: 'status.warn',
        },
      },
      success: {
        root: {
          borderColor: 'status.pickSoft',
        },
        icon: {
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
