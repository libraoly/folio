import { css, cva } from 'styled-system/css'

export const tileButtonClass = css({
  position: 'absolute',
  top: '0',
  left: '0',
  transformOrigin: 'top left',
  p: '0',
  bg: 'transparent',
  borderRadius: 'photo',
  border: 'none',
  overflow: 'hidden',
  contain: 'strict',
  cursor: 'pointer',
  userSelect: 'none',
  opacity: 1,
  "&[data-enter='true']": {
    transitionProperty: 'opacity',
    transitionDuration: 'popover',
    transitionTimingFunction: 'out',
    _starting: {
      opacity: 0,
    },
  },
  "&[data-rejected='true']": {
    opacity: 0.42,
  },
  "[data-grid-surface='true'][data-reordering='true'] &": {
    cursor: 'grab',
  },
  "[data-grid-surface='true'][data-dragging='true'] &": {
    cursor: 'grabbing',
  },
  "&[data-drag-source='true']": {
    opacity: 1,
    cursor: 'grabbing',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _motionReduce: {
    "&[data-enter='true']": {
      transitionProperty: 'opacity',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
    },
  },
})

export const tileFrameClass = css({
  position: 'relative',
  w: 'full',
  h: 'full',
  bg: 'bg.raised',
  borderRadius: 'photo',
  overflow: 'hidden',
  transitionProperty: 'transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  'button:active &': {
    transform: 'scale(0.985)',
  },
  "button[data-drag-source='true'] &": {
    bg: 'bg.fill',
    border: 'dashedHairline',
  },
  "button[data-drag-source='true']:active &": {
    transform: 'none',
  },
  _motionReduce: {
    transitionDuration: 'instant',
    'button:active &': {
      transform: 'none',
    },
  },
})

export const placeholderImgClass = css({
  position: 'absolute',
  inset: '0',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  pointerEvents: 'none',
})

export const thumbImgClass = css({
  position: 'relative',
  display: 'block',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  opacity: 0,
  transform: 'none',
  transitionProperty: 'opacity, transform',
  transitionDuration: 'instant',
  transitionTimingFunction: 'out',
  pointerEvents: 'none',
  "&[data-fade='true']": {
    transitionDuration: 'popover',
  },
  "&[data-fade='true'][data-loaded='false']": {
    transform: 'scale(1.015)',
  },
  "&[data-fade='true'][data-loaded='true']": {
    transform: 'scale(1)',
  },
  "&[data-loaded='true']": {
    opacity: 1,
  },
  "button[data-drag-source='true'] &": {
    opacity: 0.16,
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    "&[data-fade='true'][data-loaded='false']": {
      transform: 'none',
    },
    "&[data-fade='true'][data-loaded='true']": {
      transform: 'none',
    },
  },
})

export const selectionOverlayClass = css({
  position: 'absolute',
  inset: '0',
  borderRadius: 'photo',
  borderStyle: 'solid',
  borderWidth: 'selection',
  borderColor: 'accent.default',
  pointerEvents: 'none',
})

export const tileCheckClass = css({
  position: 'absolute',
  top: '1.5',
  right: '1.5',
  w: 'tileCheck',
  h: 'tileCheck',
  borderRadius: 'full',
  bg: 'bg.badge',
  borderStyle: 'solid',
  borderWidth: 'hairline',
  borderColor: 'fg.badge',
  boxShadow: 'subtle',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  opacity: 0,
  pointerEvents: 'none',
  transitionProperty: 'opacity, background-color, border-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _after: {
    content: '""',
    w: 'dot',
    h: 'progressH',
    borderLeftStyle: 'solid',
    borderLeftWidth: 'selection',
    borderLeftColor: 'transparent',
    borderBottomStyle: 'solid',
    borderBottomWidth: 'selection',
    borderBottomColor: 'transparent',
    transform: 'rotate(-45deg) translate(0.5px, -0.5px)',
    opacity: 0,
  },
  "button[data-multi-active='true'] &": {
    opacity: 1,
    pointerEvents: 'auto',
  },
  "button[data-multi-active='true'][data-selected='true'] &": {
    bg: 'accent.default',
    borderColor: 'accent.default',
    _after: {
      borderLeftColor: 'fg.onAccent',
      borderBottomColor: 'fg.onAccent',
      opacity: 1,
    },
  },
  _motionReduce: {
    transitionProperty: 'opacity, background-color, border-color',
  },
})

export const cornerTickRecipe = cva({
  base: {
    position: 'absolute',
    w: 'cornerTick',
    h: 'cornerTick',
    borderColor: 'accent.default',
    opacity: 0.88,
  },
  variants: {
    corner: {
      topLeft: {
        top: '1.5',
        left: '1.5',
        borderTopWidth: 'hairline',
        borderTopStyle: 'solid',
        borderLeftWidth: 'hairline',
        borderLeftStyle: 'solid',
      },
      topRight: {
        top: '1.5',
        right: '1.5',
        borderTopWidth: 'hairline',
        borderTopStyle: 'solid',
        borderRightWidth: 'hairline',
        borderRightStyle: 'solid',
      },
      bottomLeft: {
        bottom: '1.5',
        left: '1.5',
        borderBottomWidth: 'hairline',
        borderBottomStyle: 'solid',
        borderLeftWidth: 'hairline',
        borderLeftStyle: 'solid',
      },
      bottomRight: {
        bottom: '1.5',
        right: '1.5',
        borderBottomWidth: 'hairline',
        borderBottomStyle: 'solid',
        borderRightWidth: 'hairline',
        borderRightStyle: 'solid',
      },
    },
  },
})

export const missingBorderClass = css({
  position: 'absolute',
  inset: '0',
  borderRadius: 'photo',
  border: 'warn',
  pointerEvents: 'none',
})

export const missingBadgeClass = css({
  position: 'absolute',
  top: '1.5',
  left: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'badge',
  bg: 'bg.badge',
  color: 'status.warnOnBadge',
  textStyle: 'badge',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  pointerEvents: 'none',
})

export const frostedBadgeRecipe = cva({
  base: {
    position: 'absolute',
    px: '1.5',
    py: '0.5',
    borderRadius: 'badge',
    bg: 'bg.badge',
    backdropFilter: 'auto',
    backdropBlur: 'badge',
    textStyle: 'badge',
    pointerEvents: 'none',
    "[data-grid-surface='true'][data-scrolling='true'] &, [data-grid-surface='true'][data-reflowing='true'] &": {
      backdropFilter: 'none',
    },
    _reducedTransparency: {
      bg: 'bg.float',
      backdropBlur: 'none',
    },
  },
  variants: {
    kind: {
      format: {
        bottom: '1.5',
        right: '1.5',
        color: 'fg.badge',
        letterSpacing: 'kicker',
        opacity: 1,
        transitionProperty: 'opacity',
        transitionDuration: 'press',
        transitionTimingFunction: 'out',
        "&[data-routine='true']": {
          opacity: 0.72,
          _canHover: {
            'button:hover &': {
              opacity: 1,
            },
          },
        },
      },
      triagePick: {
        top: '1.5',
        right: '1.5',
        transitionProperty: 'transform',
        transitionDuration: 'press',
        transitionTimingFunction: 'out',
        "button[data-multi-active='true'] &": {
          transform: 'translateX(-24px)',
        },
        _motionReduce: {
          transitionProperty: 'none',
        },
        "&[data-tone='pick']": {
          color: 'status.pickOnBadge',
        },
        "&[data-tone='reject']": {
          color: 'status.rejectOnBadge',
        },
      },
      rating: {
        bottom: '1.5',
        left: '1.5',
        color: 'status.warnOnBadge',
        letterSpacing: 'meta',
      },
    },
  },
})
