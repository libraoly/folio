import { defineSlotRecipe } from '@pandacss/dev'

const dialog = defineSlotRecipe({
  className: 'folio-dialog',
  description: 'Centered modal dialog with 220ms fade-scale entrance and 140ms exit',
  slots: ['backdrop', 'positioner', 'content', 'header', 'title', 'description', 'footer'],
  base: {
    backdrop: {
      position: 'fixed',
      inset: '0',
      bg: 'bg.scrim',
      zIndex: 'modal',
      opacity: 1,
      transitionProperty: 'opacity',
      transitionDuration: 'panel',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
      },
      _closed: {
        opacity: 0,
        transitionDuration: 'exit',
      },
    },
    positioner: {
      position: 'fixed',
      inset: '0',
      zIndex: 'modal',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      p: '4',
      pointerEvents: 'none',
    },
    content: {
      w: 'full',
      maxW: 'modalSm',
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'modal',
      boxShadow: 'float',
      p: '6',
      display: 'flex',
      flexDirection: 'column',
      gap: '4',
      pointerEvents: 'auto',
      transformOrigin: 'center',
      opacity: 1,
      transform: 'scale(1)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'panel',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
        transform: 'scale(0.95)',
      },
      _closed: {
        opacity: 0,
        transform: 'scale(0.97)',
        transitionDuration: 'exit',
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
        },
      },
    },
    header: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '3',
    },
    title: {
      textStyle: 'title',
      color: 'fg.default',
    },
    description: {
      textStyle: 'body',
      color: 'fg.secondary',
    },
    footer: {
      display: 'flex',
      justifyContent: 'flex-end',
      gap: '2',
    },
  },
})

const menu = defineSlotRecipe({
  className: 'folio-menu',
  description: 'Origin-aware popover menu with 160ms entrance and instant item highlight',
  slots: ['content', 'groupLabel', 'item', 'separator'],
  base: {
    content: {
      minW: 'menuMin',
      maxH: 'menuMaxH',
      overflowY: 'auto',
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'panel',
      boxShadow: 'float',
      p: '1',
      zIndex: 'popover',
      display: 'flex',
      flexDirection: 'column',
      gap: '0.5',
      outline: 'none',
      transformOrigin: 'var(--kb-menu-content-transform-origin, var(--kb-popper-content-transform-origin, center))',
      opacity: 1,
      transform: 'scale(1)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'popover',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
        transform: 'scale(0.95)',
      },
      _closed: {
        opacity: 0,
        transform: 'scale(0.97)',
        transitionDuration: 'exit',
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
        },
      },
    },
    groupLabel: {
      px: '2',
      py: '1',
      textStyle: 'badge',
      color: 'fg.muted',
    },
    item: {
      h: 'row',
      px: '2',
      borderRadius: 'control',
      display: 'flex',
      alignItems: 'center',
      gap: '2',
      textStyle: 'control',
      color: 'fg.default',
      cursor: 'pointer',
      userSelect: 'none',
      outline: 'none',
      transitionProperty: 'background-color, color',
      transitionDuration: 'instant',
      _highlighted: {
        bg: 'bg.fill',
      },
      _disabled: {
        opacity: 0.42,
        cursor: 'not-allowed',
        pointerEvents: 'none',
      },
    },
    separator: {
      h: '0',
      my: '1',
      borderTop: 'hairline',
    },
  },
  variants: {
    tone: {
      default: {},
      danger: {
        item: {
          color: 'status.reject',
          _highlighted: {
            bg: 'status.rejectSoft',
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: 'default',
  },
})

const drawer = defineSlotRecipe({
  className: 'folio-drawer',
  description: 'Interruptible sidebar shell and compact overlay drawer using 220ms drawer easing',
  slots: ['shell', 'backdrop', 'panel'],
  base: {
    shell: {
      w: 'sidebar',
      h: 'full',
      flexShrink: 0,
      overflow: 'hidden',
      transitionProperty: 'width',
      transitionDuration: 'panel',
      transitionTimingFunction: 'drawer',
      "&[data-open='false']": {
        w: '0',
        pointerEvents: 'none',
      },
      "&[data-compact='true']": {
        w: '0',
        overflow: 'visible',
        transitionDuration: 'instant',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    backdrop: {
      position: 'fixed',
      inset: '0',
      bg: 'bg.scrim',
      zIndex: 'drawer',
      opacity: 1,
      pointerEvents: 'auto',
      transitionProperty: 'opacity',
      transitionDuration: 'panel',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
      },
      "&[data-open='false']": {
        opacity: 0,
        pointerEvents: 'none',
        transitionDuration: 'exit',
      },
    },
    panel: {
      w: 'sidebar',
      h: 'full',
      flexShrink: 0,
      bg: 'bg.surface',
      borderRight: 'hairline',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      userSelect: 'none',
      transform: 'translateX(0)',
      opacity: 1,
      transitionProperty: 'transform, opacity',
      transitionDuration: 'panel',
      transitionTimingFunction: 'drawer',
      "& [data-sidebar-header='true'] > *": {
        transitionProperty: 'opacity',
        transitionDuration: 'press',
        transitionTimingFunction: 'out',
      },
      "&[data-window-focused='false'] [data-sidebar-header='true'] > *": {
        opacity: 0.6,
      },
      "&[data-compact='true']": {
        position: 'fixed',
        top: '0',
        bottom: '0',
        left: '0',
        zIndex: 'drawer',
        boxShadow: 'float',
      },
      "&[data-open='false']": {
        transform: 'translateX(-100%)',
        opacity: 0,
        pointerEvents: 'none',
      },
      _motionReduce: {
        transitionProperty: 'opacity',
        transitionDuration: 'press',
        "&[data-open='false']": {
          transform: 'none',
        },
      },
    },
  },
})

const toast = defineSlotRecipe({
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

const textField = defineSlotRecipe({
  className: 'folio-text-field',
  description: 'Labeled text input using Folio control height and hairline border',
  slots: ['root', 'label', 'input'],
  base: {
    root: {
      display: 'flex',
      flexDirection: 'column',
      gap: '1.5',
    },
    label: {
      textStyle: 'meta',
      color: 'fg.secondary',
    },
    input: {
      h: 'control',
      px: '3',
      bg: 'bg.surface',
      border: 'hairline',
      borderRadius: 'control',
      textStyle: 'body',
      color: 'fg.default',
      _placeholder: {
        color: 'fg.muted',
      },
      _focus: {
        borderColor: 'accent.default',
        outline: 'none',
      },
      _focusVisible: {
        borderColor: 'accent.default',
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
      },
      _disabled: {
        opacity: 0.42,
        cursor: 'not-allowed',
      },
    },
  },
})

const radioGroup = defineSlotRecipe({
  className: 'folio-radio-group',
  description: 'Vertical radio group with Folio accent selection dot',
  slots: ['root', 'label', 'item', 'itemControl', 'itemIndicator', 'itemLabel'],
  base: {
    root: {
      display: 'flex',
      flexDirection: 'column',
      gap: '2',
    },
    label: {
      textStyle: 'meta',
      color: 'fg.secondary',
    },
    item: {
      display: 'flex',
      alignItems: 'center',
      gap: '2',
      cursor: 'pointer',
      userSelect: 'none',
      _disabled: {
        opacity: 0.42,
        cursor: 'not-allowed',
      },
    },
    itemControl: {
      w: 'icon',
      h: 'icon',
      borderRadius: 'full',
      border: 'hairline',
      bg: 'bg.surface',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      transitionProperty: 'border-color',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
      '&[data-checked]': {
        borderColor: 'accent.default',
      },
      'input:focus-visible + &': {
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
        outlineOffset: '0.5',
      },
    },
    itemIndicator: {
      w: 'radioDot',
      h: 'radioDot',
      borderRadius: 'full',
      bg: 'accent.default',
    },
    itemLabel: {
      textStyle: 'control',
      color: 'fg.default',
      cursor: 'pointer',
    },
  },
})

const popover = defineSlotRecipe({
  className: 'folio-popover',
  description: 'Origin-aware floating popover panel with 160ms entrance and 140ms exit',
  slots: ['content'],
  base: {
    content: {
      w: 'popoverW',
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'panel',
      boxShadow: 'float',
      p: '3',
      zIndex: 'popover',
      outline: 'none',
      transformOrigin: 'var(--kb-popover-content-transform-origin, var(--kb-popper-content-transform-origin, center))',
      opacity: 1,
      transform: 'scale(1)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'popover',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
        transform: 'scale(0.95)',
      },
      _closed: {
        opacity: 0,
        transform: 'scale(0.97)',
        transitionDuration: 'exit',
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
        },
      },
    },
  },
})

const tooltip = defineSlotRecipe({
  className: 'folio-tooltip',
  description: 'Compact floating tooltip with monospace value hint',
  slots: ['content'],
  base: {
    content: {
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'badge',
      boxShadow: 'float',
      px: '2',
      py: '1',
      textStyle: 'mono',
      color: 'fg.default',
      zIndex: 'toast',
      pointerEvents: 'none',
      transformOrigin: 'var(--kb-tooltip-content-transform-origin, var(--kb-popper-content-transform-origin, center))',
      opacity: 1,
      transform: 'scale(1)',
      transitionProperty: 'opacity, transform',
      transitionDuration: 'popover',
      transitionTimingFunction: 'out',
      _starting: {
        opacity: 0,
        transform: 'scale(0.95)',
      },
      _closed: {
        opacity: 0,
        transform: 'scale(0.97)',
        transitionDuration: 'exit',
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
        },
      },
    },
  },
})

const progressBar = defineSlotRecipe({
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

export const slotRecipes = {
  dialog,
  menu,
  drawer,
  toast,
  textField,
  radioGroup,
  popover,
  tooltip,
  progressBar,
}
