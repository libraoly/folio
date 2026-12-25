import { defineSlotRecipe } from '@pandacss/dev'

export const textField = defineSlotRecipe({
  className: 'folio-text-field',
  description: 'Labeled text input and auto-resizing textarea using Folio control height and hairline border',
  slots: ['root', 'label', 'input', 'textarea'],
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
    textarea: {
      minH: 'textareaMinH',
      py: '2',
      px: '2.5',
      bg: 'bg.surface',
      border: 'hairline',
      borderRadius: 'control',
      textStyle: 'body',
      color: 'fg.default',
      resize: 'none',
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
  variants: {
    size: {
      md: {},
      sm: {
        input: {
          h: 'controlSm',
          px: '2.5',
          textStyle: 'meta',
        },
        textarea: {
          textStyle: 'meta',
        },
      },
    },
  },
  defaultVariants: {
    size: 'md',
  },
})

export const switchControl = defineSlotRecipe({
  className: 'folio-switch',
  description: 'Compact switch toggle with composite-only thumb transform',
  slots: ['root', 'control', 'thumb', 'label'],
  base: {
    root: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '2',
      cursor: 'pointer',
      userSelect: 'none',
      _disabled: {
        opacity: 0.42,
        cursor: 'not-allowed',
      },
    },
    control: {
      w: 'switchW',
      h: 'switchH',
      p: '0.5',
      borderRadius: 'full',
      bg: 'bg.raised',
      border: 'hairline',
      display: 'inline-flex',
      alignItems: 'center',
      flexShrink: 0,
      transitionProperty: 'background-color, border-color',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
      '&[data-checked]': {
        bg: 'accent.default',
        borderColor: 'accent.default',
      },
      'input:focus-visible + &': {
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
        outlineOffset: '0.5',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    thumb: {
      w: 'switchThumb',
      h: 'switchThumb',
      borderRadius: 'full',
      bg: 'fg.onAccent',
      transform: 'translateX(0)',
      transitionProperty: 'transform',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
      '&[data-checked]': {
        transform: 'translateX(100%)',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    label: {
      textStyle: 'meta',
      color: 'fg.secondary',
      cursor: 'pointer',
    },
  },
})

export const radioGroup = defineSlotRecipe({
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

export const segmentedControl = defineSlotRecipe({
  className: 'folio-segmented',
  description: 'Single-select pill track with sliding GPU indicator and full-hit-area radio buttons',
  slots: ['root', 'track', 'indicator', 'item', 'itemLabel', 'itemDot'],
  base: {
    root: {
      border: 'hairline',
      borderRadius: 'control',
      bg: 'bg.canvas',
      p: '0.5',
      userSelect: 'none',
      _disabled: {
        opacity: 0.42,
        pointerEvents: 'none',
      },
    },
    track: {
      position: 'relative',
      display: 'grid',
      gridAutoFlow: 'column',
      gridAutoColumns: 'minmax(0, 1fr)',
      alignItems: 'center',
    },
    indicator: {
      position: 'absolute',
      top: '0',
      bottom: '0',
      left: '0',
      borderRadius: 'photo',
      bg: 'bg.surface',
      border: 'hairline',
      boxShadow: 'subtle',
      pointerEvents: 'none',
      transitionProperty: 'transform',
      transitionDuration: 'popover',
      transitionTimingFunction: 'out',
      _osDark: {
        bg: 'bg.raised',
        borderColor: 'border.floatTop',
      },
      _dark: {
        bg: 'bg.raised',
        borderColor: 'border.floatTop',
      },
      _light: {
        bg: 'bg.surface',
        borderColor: 'border.hairline',
      },
      _motionReduce: {
        transitionDuration: 'instant',
      },
    },
    item: {
      position: 'relative',
      zIndex: 'sticky',
      w: 'full',
      h: 'chip',
      px: '2.5',
      border: 'none',
      bg: 'transparent',
      borderRadius: 'photo',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      color: 'fg.secondary',
      transitionProperty: 'color',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
      _hover: {
        color: 'fg.default',
      },
      '&[data-checked]': {
        color: 'fg.default',
      },
      _disabled: {
        opacity: 0.42,
        cursor: 'not-allowed',
        pointerEvents: 'none',
      },
      _focusVisible: {
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
        outlineOffset: '-0.5',
      },
    },
    itemLabel: {
      textStyle: 'meta',
      fontWeight: 'medium',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      pointerEvents: 'none',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '1.5',
    },
    itemDot: {
      w: 'dot',
      h: 'dot',
      borderRadius: 'full',
      bg: 'accent.default',
      flexShrink: 0,
    },
  },
})

export const slider = defineSlotRecipe({
  className: 'folio-slider',
  description: 'Accessible range slider with accent fill and tactile thumb',
  slots: ['root', 'header', 'label', 'valueLabel', 'track', 'fill', 'thumb'],
  base: {
    root: {
      display: 'flex',
      flexDirection: 'column',
      gap: '2',
      userSelect: 'none',
      _disabled: {
        opacity: 0.42,
        pointerEvents: 'none',
      },
    },
    header: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '2',
    },
    label: {
      textStyle: 'meta',
      color: 'fg.secondary',
    },
    valueLabel: {
      textStyle: 'mono',
      color: 'fg.default',
    },
    track: {
      position: 'relative',
      w: 'full',
      h: 'progressH',
      borderRadius: 'full',
      bg: 'bg.raised',
      cursor: 'pointer',
      my: '1.5',
    },
    fill: {
      position: 'absolute',
      top: '0',
      bottom: '0',
      borderRadius: 'full',
      bg: 'accent.default',
    },
    thumb: {
      position: 'absolute',
      top: '0',
      bottom: '0',
      my: 'auto',
      w: 'sliderThumb',
      h: 'sliderThumb',
      borderRadius: 'full',
      bg: 'overlay.white',
      border: 'hairline',
      boxShadow: 'float',
      cursor: 'grab',
      transitionProperty: 'border-color, scale',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
      _hover: {
        borderColor: 'accent.default',
      },
      _active: {
        cursor: 'grabbing',
        scale: 0.95,
      },
      '&:has(input:focus-visible)': {
        outlineStyle: 'solid',
        outlineWidth: 'selection',
        outlineColor: 'accent.default',
        outlineOffset: '0.5',
      },
      _motionReduce: {
        transitionProperty: 'border-color',
        _active: {
          scale: 1,
        },
      },
    },
  },
})
