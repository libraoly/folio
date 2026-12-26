import { defineSlotRecipe } from '@pandacss/dev'

export const drawer = defineSlotRecipe({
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
      "&[data-instant='true']": {
        transitionDuration: 'instant',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    panel: {
      w: 'sidebar',
      h: 'full',
      flexShrink: 0,
      bg: 'bg.sidebar',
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
        borderRight: 'subtle',
        boxShadow: 'float',
      },
      "&[data-open='false']": {
        transform: 'translateX(-100%)',
        opacity: 0,
        pointerEvents: 'none',
      },
      "&[data-peek='true']": {
        position: 'fixed',
        top: 'topbar',
        bottom: '2',
        left: '2',
        h: 'auto',
        zIndex: 'drawer',
        bg: 'bg.float',
        border: 'floatTop',
        borderRadius: 'panel',
        boxShadow: 'float',
        transform: 'translateX(0)',
        opacity: 1,
        pointerEvents: 'auto',
      },
      _motionReduce: {
        transitionProperty: 'opacity',
        transitionDuration: 'press',
        "&[data-open='false']": {
          transform: 'none',
        },
        "&[data-peek='true']": {
          transform: 'translateX(0)',
        },
      },
    },
  },
})

export const inspectorDrawer = defineSlotRecipe({
  className: 'folio-inspector-drawer',
  description: 'Right-docked inspector panel and compact overlay drawer using 220ms drawer easing',
  slots: ['shell', 'backdrop', 'panel'],
  base: {
    shell: {
      w: '0',
      h: 'full',
      flexShrink: 0,
      overflow: 'hidden',
      transitionProperty: 'width',
      transitionDuration: 'panel',
      transitionTimingFunction: 'drawer',
      "&[data-open='false']": {
        pointerEvents: 'none',
      },
      "&[data-compact='true']": {
        overflow: 'visible',
        transitionDuration: 'instant',
      },
      "&[data-instant='true']": {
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
      "&[data-instant='true']": {
        transitionDuration: 'instant',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    panel: {
      w: 'inspector',
      h: 'full',
      flexShrink: 0,
      bg: 'bg.surface',
      borderLeft: 'subtle',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      transform: 'translateX(0)',
      opacity: 1,
      transitionProperty: 'transform, opacity',
      transitionDuration: 'panel',
      transitionTimingFunction: 'drawer',
      "&[data-compact='true']": {
        position: 'fixed',
        top: '0',
        bottom: '0',
        right: '0',
        zIndex: 'drawer',
        boxShadow: 'float',
      },
      "&[data-open='false']": {
        transform: 'translateX(100%)',
        opacity: 0,
        pointerEvents: 'none',
      },
      "&[data-instant='true']": {
        transitionDuration: 'instant',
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
  variants: {
    mode: {
      browse: {
        shell: {
          "&[data-open='true'][data-compact='false']": {
            w: 'inspector',
          },
        },
        panel: { w: 'inspector' },
      },
      lightbox: {
        shell: {
          "&[data-open='true'][data-compact='false']": {
            w: 'inspectorLightbox',
          },
        },
        panel: { w: 'inspectorLightbox' },
      },
    },
  },
  defaultVariants: {
    mode: 'browse',
  },
})
