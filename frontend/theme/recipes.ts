import { defineRecipe } from "@pandacss/dev";

const button = defineRecipe({
  className: "folio-btn",
  description: "Folio Design System action buttons with 120ms tactile press and zero layout shift",
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "2",
    borderRadius: "control",
    borderStyle: "solid",
    borderWidth: "hairline",
    borderColor: "transparent",
    fontFamily: "sans",
    fontSize: "control",
    lineHeight: "control",
    fontWeight: "medium",
    whiteSpace: "nowrap",
    flexShrink: 0,
    cursor: "pointer",
    userSelect: "none",
    transitionProperty: "background-color, border-color, color, transform, opacity",
    transitionDuration: "press",
    transitionTimingFunction: "out",
    _focusVisible: {
      outlineStyle: "solid",
      outlineWidth: "selection",
      outlineColor: "accent.default",
      outlineOffset: "0.5",
    },
    _active: {
      transform: "scale(0.97)",
    },
    _motionReduce: {
      transitionProperty: "background-color, border-color, color, opacity",
      _active: {
        transform: "none",
      },
    },
    _disabled: {
      opacity: 0.42,
      cursor: "not-allowed",
      pointerEvents: "none",
    },
  },
  variants: {
    variant: {
      primary: {
        bg: "accent.default",
        color: "fg.onAccent",
        _hover: {
          opacity: 0.92,
        },
      },
      secondary: {
        bg: "bg.raised",
        borderColor: "border.hairline",
        color: "fg.default",
        shadow: "subtle",
        _hover: {
          borderColor: "border.floatTop",
          opacity: 0.9,
        },
      },
      ghost: {
        bg: "transparent",
        color: "fg.secondary",
        _hover: {
          bg: "bg.fill",
          color: "fg.default",
        },
        "&[aria-pressed='true'], &[data-active='true'], &[data-expanded]": {
          bg: "bg.raised",
          color: "fg.default",
          _hover: {
            bg: "bg.raised",
            color: "fg.default",
          },
        },
      },
      danger: {
        bg: "status.reject",
        color: "fg.onAccent",
        _hover: {
          opacity: 0.92,
        },
      },
    },
    size: {
      md: {
        height: "control",
        px: "3",
      },
      sm: {
        height: "controlSm",
        px: "2.5",
        fontSize: "meta",
        lineHeight: "meta",
      },
      icon: {
        width: "control",
        height: "control",
        px: "0",
      },
      iconSm: {
        width: "controlSm",
        height: "controlSm",
        px: "0",
      },
      iconXs: {
        width: "swatch",
        height: "swatch",
        px: "0",
      },
    },
  },
  defaultVariants: {
    variant: "secondary",
    size: "md",
  },
});

const navRow = defineRecipe({
  className: "folio-nav-row",
  description: "Single-column 30px sidebar row with 15px icon box and tabular count",
  base: {
    position: "relative",
    height: "row",
    px: "2",
    borderRadius: "control",
    bg: "transparent",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "2",
    minWidth: "0",
    fontFamily: "sans",
    fontSize: "control",
    lineHeight: "control",
    fontWeight: "normal",
    color: "fg.secondary",
    cursor: "pointer",
    userSelect: "none",
    transitionProperty: "background-color, color",
    transitionDuration: "instant",
    _hover: {
      bg: "bg.fill",
      color: "fg.default",
    },
    _focusVisible: {
      outlineStyle: "solid",
      outlineWidth: "selection",
      outlineColor: "accent.default",
      outlineOffset: "0.5",
    },
    "&[data-active='true'], &[aria-current='page']": {
      bg: "bg.raised",
      color: "fg.default",
      fontWeight: "medium",
      _before: {
        content: '""',
        position: "absolute",
        left: "0.5",
        top: "50%",
        transform: "translateY(-50%)",
        w: "accentBarW",
        h: "accentBarH",
        borderRadius: "full",
        bg: "accent.default",
        pointerEvents: "none",
      },
      _hover: {
        bg: "bg.raised",
        color: "fg.default",
      },
    },
  },
  variants: {
    tone: {
      default: {},
      missing: {
        color: "status.warn",
      },
      offline: {
        color: "fg.muted",
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

const filterChip = defineRecipe({
  className: "folio-filter-chip",
  description: "26px filter chip using 1px accent outline when active without solid tint fills",
  base: {
    height: "chip",
    px: "2.5",
    borderRadius: "control",
    borderStyle: "solid",
    borderWidth: "hairline",
    borderColor: "border.hairline",
    bg: "bg.surface",
    color: "fg.secondary",
    fontFamily: "sans",
    fontSize: "meta",
    lineHeight: "meta",
    display: "inline-flex",
    alignItems: "center",
    gap: "1.5",
    whiteSpace: "nowrap",
    cursor: "pointer",
    userSelect: "none",
    transitionProperty: "border-color, color, background-color, transform",
    transitionDuration: "press",
    transitionTimingFunction: "out",
    _hover: {
      bg: "bg.fill",
      color: "fg.default",
    },
    _active: {
      transform: "scale(0.97)",
    },
    _focusVisible: {
      outlineStyle: "solid",
      outlineWidth: "selection",
      outlineColor: "accent.default",
      outlineOffset: "0.5",
    },
    _motionReduce: {
      transitionProperty: "border-color, color, background-color",
      _active: {
        transform: "none",
      },
    },
    "&[aria-pressed='true'], &[data-active='true']": {
      borderColor: "accent.default",
      color: "fg.default",
    },
  },
});

export const recipes = {
  button,
  navRow,
  filterChip,
};
