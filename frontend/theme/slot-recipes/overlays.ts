import { defineSlotRecipe } from '@pandacss/dev'

const overlayScaleEnterExit = {
  opacity: 1,
  transform: 'scale(1)',
  transitionProperty: 'opacity, transform',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
    transform: 'scale(0.95)',
  },
  _closed: {
    opacity: 0,
    transform: 'scale(0.97)',
    transitionDuration: 'exit',
    pointerEvents: 'none',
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
} as const

export const dialog = defineSlotRecipe({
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
        pointerEvents: 'none',
      },
      _motionReduce: {
        transitionDuration: 'instant',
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
      outline: 'none',
      transformOrigin: 'center',
      ...overlayScaleEnterExit,
      transitionDuration: 'panel',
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

export const menu = defineSlotRecipe({
  className: 'folio-menu',
  description: 'Origin-aware popover menu with 160ms entrance and instant item highlight',
  slots: ['content', 'groupLabel', 'item', 'shortcut', 'separator'],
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
      ...overlayScaleEnterExit,
      transitionDuration: 'popover',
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
    shortcut: {
      ml: 'auto',
      pl: '3',
      textStyle: 'mono',
      fontSize: 'badge',
      color: 'fg.muted',
      flexShrink: 0,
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

export const popover = defineSlotRecipe({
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
      ...overlayScaleEnterExit,
      transitionDuration: 'popover',
    },
  },
})

export const tooltip = defineSlotRecipe({
  className: 'folio-tooltip',
  description: 'Compact floating tooltip with sans action prose and monospace shortcut keycaps',
  slots: ['content'],
  base: {
    content: {
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'control',
      boxShadow: 'float',
      px: '2',
      py: '1',
      textStyle: 'meta',
      color: 'fg.default',
      zIndex: 'toast',
      pointerEvents: 'none',
      transformOrigin: 'var(--kb-tooltip-content-transform-origin, var(--kb-popper-content-transform-origin, center))',
      ...overlayScaleEnterExit,
      transitionDuration: 'popover',
    },
  },
})

export const commandDialog = defineSlotRecipe({
  className: 'folio-command-dialog',
  description: 'Instant 0ms centered Cmd+K command palette dialog',
  slots: ['backdrop', 'positioner', 'content'],
  base: {
    backdrop: {
      position: 'fixed',
      inset: '0',
      bg: 'bg.scrim',
      zIndex: 'command',
      transitionDuration: 'instant',
    },
    positioner: {
      position: 'fixed',
      inset: '0',
      zIndex: 'command',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'center',
      pt: '8',
      px: '4',
      pb: '4',
      pointerEvents: 'none',
    },
    content: {
      w: 'full',
      maxW: 'cmdk',
      mt: '8',
      bg: 'bg.float',
      border: 'floatTop',
      borderRadius: 'modal',
      boxShadow: 'float',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      pointerEvents: 'auto',
      outline: 'none',
      transitionDuration: 'instant',
    },
  },
})
