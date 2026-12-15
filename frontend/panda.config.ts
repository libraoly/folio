import { defineConfig, defineRecipe, defineSlotRecipe } from "@pandacss/dev";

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

const dialog = defineSlotRecipe({
  className: "folio-dialog",
  description: "Centered modal dialog with 220ms fade-scale entrance and 140ms exit",
  slots: ["backdrop", "positioner", "content", "header", "title", "description", "footer"],
  base: {
    backdrop: {
      position: "fixed",
      inset: "0",
      bg: "bg.scrim",
      zIndex: "modal",
      opacity: 1,
      transitionProperty: "opacity",
      transitionDuration: "panel",
      transitionTimingFunction: "out",
      _starting: {
        opacity: 0,
      },
      _closed: {
        opacity: 0,
        transitionDuration: "exit",
      },
    },
    positioner: {
      position: "fixed",
      inset: "0",
      zIndex: "modal",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      p: "4",
      pointerEvents: "none",
    },
    content: {
      w: "full",
      maxW: "modalSm",
      bg: "bg.float",
      border: "floatTop",
      borderRadius: "modal",
      boxShadow: "float",
      p: "6",
      display: "flex",
      flexDirection: "column",
      gap: "4",
      pointerEvents: "auto",
      transformOrigin: "center",
      opacity: 1,
      transform: "scale(1)",
      transitionProperty: "opacity, transform",
      transitionDuration: "panel",
      transitionTimingFunction: "out",
      _starting: {
        opacity: 0,
        transform: "scale(0.95)",
      },
      _closed: {
        opacity: 0,
        transform: "scale(0.97)",
        transitionDuration: "exit",
      },
      _motionReduce: {
        transitionProperty: "opacity",
        _starting: {
          opacity: 0,
          transform: "none",
        },
        _closed: {
          opacity: 0,
          transform: "none",
        },
      },
    },
    header: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "3",
    },
    title: {
      textStyle: "title",
      color: "fg.default",
    },
    description: {
      textStyle: "body",
      color: "fg.secondary",
    },
    footer: {
      display: "flex",
      justifyContent: "flex-end",
      gap: "2",
    },
  },
});

const menu = defineSlotRecipe({
  className: "folio-menu",
  description: "Origin-aware popover menu with 160ms entrance and instant item highlight",
  slots: ["content", "groupLabel", "item", "separator"],
  base: {
    content: {
      minW: "menuMin",
      maxH: "menuMaxH",
      overflowY: "auto",
      bg: "bg.float",
      border: "floatTop",
      borderRadius: "panel",
      boxShadow: "float",
      p: "1",
      zIndex: "popover",
      display: "flex",
      flexDirection: "column",
      gap: "0.5",
      outline: "none",
      transformOrigin:
        "var(--kb-menu-content-transform-origin, var(--kb-popper-content-transform-origin, center))",
      opacity: 1,
      transform: "scale(1)",
      transitionProperty: "opacity, transform",
      transitionDuration: "popover",
      transitionTimingFunction: "out",
      _starting: {
        opacity: 0,
        transform: "scale(0.95)",
      },
      _closed: {
        opacity: 0,
        transform: "scale(0.97)",
        transitionDuration: "exit",
      },
      _motionReduce: {
        transitionProperty: "opacity",
        _starting: {
          opacity: 0,
          transform: "none",
        },
        _closed: {
          opacity: 0,
          transform: "none",
        },
      },
    },
    groupLabel: {
      px: "2",
      py: "1",
      textStyle: "badge",
      color: "fg.muted",
    },
    item: {
      h: "row",
      px: "2",
      borderRadius: "control",
      display: "flex",
      alignItems: "center",
      gap: "2",
      textStyle: "control",
      color: "fg.default",
      cursor: "pointer",
      userSelect: "none",
      outline: "none",
      transitionProperty: "background-color, color",
      transitionDuration: "instant",
      _highlighted: {
        bg: "bg.fill",
      },
      _disabled: {
        opacity: 0.42,
        cursor: "not-allowed",
        pointerEvents: "none",
      },
    },
    separator: {
      h: "0",
      my: "1",
      borderTop: "hairline",
    },
  },
  variants: {
    tone: {
      default: {},
      danger: {
        item: {
          color: "status.reject",
          _highlighted: {
            bg: "status.rejectSoft",
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

const drawer = defineSlotRecipe({
  className: "folio-drawer",
  description: "Interruptible sidebar shell and compact overlay drawer using 220ms drawer easing",
  slots: ["shell", "backdrop", "panel"],
  base: {
    shell: {
      w: "sidebar",
      h: "full",
      flexShrink: 0,
      overflow: "hidden",
      transitionProperty: "width",
      transitionDuration: "panel",
      transitionTimingFunction: "drawer",
      "&[data-open='false']": {
        w: "0",
        pointerEvents: "none",
      },
      "&[data-compact='true']": {
        w: "0",
        overflow: "visible",
        transitionDuration: "instant",
      },
      _motionReduce: {
        transitionDuration: "instant",
      },
    },
    backdrop: {
      position: "fixed",
      inset: "0",
      bg: "bg.scrim",
      zIndex: "drawer",
      opacity: 1,
      pointerEvents: "auto",
      transitionProperty: "opacity",
      transitionDuration: "panel",
      transitionTimingFunction: "out",
      _starting: {
        opacity: 0,
      },
      "&[data-open='false']": {
        opacity: 0,
        pointerEvents: "none",
        transitionDuration: "exit",
      },
    },
    panel: {
      w: "sidebar",
      h: "full",
      flexShrink: 0,
      bg: "bg.surface",
      borderRight: "hairline",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
      userSelect: "none",
      transform: "translateX(0)",
      opacity: 1,
      transitionProperty: "transform, opacity",
      transitionDuration: "panel",
      transitionTimingFunction: "drawer",
      "& [data-sidebar-header='true'] > *": {
        transitionProperty: "opacity",
        transitionDuration: "press",
        transitionTimingFunction: "out",
      },
      "&[data-window-focused='false'] [data-sidebar-header='true'] > *": {
        opacity: 0.6,
      },
      "&[data-compact='true']": {
        position: "fixed",
        top: "0",
        bottom: "0",
        left: "0",
        zIndex: "drawer",
        boxShadow: "float",
      },
      "&[data-open='false']": {
        transform: "translateX(-100%)",
        opacity: 0,
        pointerEvents: "none",
      },
      _motionReduce: {
        transitionProperty: "opacity",
        transitionDuration: "press",
        "&[data-open='false']": {
          transform: "none",
        },
      },
    },
  },
});

const toast = defineSlotRecipe({
  className: "folio-toast",
  description: "Bottom-right floating toast surface with 220ms slide-fade entry",
  slots: ["root", "message"],
  base: {
    root: {
      position: "fixed",
      bottom: "4",
      right: "4",
      maxW: "toastMax",
      zIndex: "toast",
      bg: "bg.float",
      border: "hairline",
      borderRadius: "panel",
      boxShadow: "float",
      px: "3",
      py: "2.5",
      display: "flex",
      alignItems: "center",
      gap: "2",
      opacity: 1,
      transform: "translateY(0)",
      transitionProperty: "opacity, transform, bottom",
      transitionDuration: "panel",
      transitionTimingFunction: "out",
      _starting: {
        opacity: 0,
        transform: "translateY(8px)",
      },
      _motionReduce: {
        transitionProperty: "opacity",
        _starting: {
          opacity: 0,
          transform: "none",
        },
      },
    },
    message: {
      textStyle: "meta",
      color: "fg.default",
      flex: "1",
    },
  },
  variants: {
    tone: {
      default: {},
      error: {
        message: {
          color: "status.reject",
        },
      },
      warn: {
        message: {
          color: "status.warn",
        },
      },
      success: {
        message: {
          color: "status.pick",
        },
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export default defineConfig({
  presets: ["@pandacss/preset-base"],
  strictTokens: true,
  preflight: true,
  outdir: "styled-system",
  include: ["./src/**/*.{ts,tsx}"],
  conditions: {
    extend: {
      hover: {
        "@media (hover: hover) and (pointer: fine)": {
          "&:is(:hover, [data-hover])": "@slot",
        },
      },
      canHover: "@media (hover: hover) and (pointer: fine)",
      compactSidebar: "@media (max-width: 860px)",
      reducedTransparency: "@media (prefers-reduced-transparency: reduce)",
      moreContrast: "@media (prefers-contrast: more)",
      dark: '[data-theme="dark"] &, .dark &',
      light: '[data-theme="light"] &, .light &',
    },
  },
  globalCss: {
    "html, body": {
      margin: "0",
      padding: "0",
      bg: "bg.canvas",
      color: "fg.default",
      accentColor: "accent.default",
      fontFamily: "sans",
      fontOpticalSizing: "auto",
      WebkitFontSmoothing: "antialiased",
      overscrollBehavior: "none",
    },
    "button, [role='button']": {
      userSelect: "none",
      WebkitTapHighlightColor: "transparent",
    },
    "html[data-theme-transitioning='true'], html[data-theme-transitioning='true'] body, html[data-theme-transitioning='true'] aside, html[data-theme-transitioning='true'] header, html[data-theme-transitioning='true'] main, html[data-theme-transitioning='true'] [data-theme-surface='true']":
      {
        transitionProperty: "background-color, color, border-color",
        transitionDuration: "popover",
        transitionTimingFunction: "out",
      },
    "@media (prefers-reduced-motion: reduce)": {
      "*, *::before, *::after": {
        scrollBehavior: "auto",
      },
      "html[data-theme-transitioning='true'], html[data-theme-transitioning='true'] body, html[data-theme-transitioning='true'] aside, html[data-theme-transitioning='true'] header, html[data-theme-transitioning='true'] main, html[data-theme-transitioning='true'] [data-theme-surface='true']":
        {
          transitionDuration: "instant",
        },
    },
  },
  theme: {
    tokens: {
      colors: {
        paper: {
          canvas: { value: "#F5F5F5" },
          surface: { value: "#FFFFFF" },
          chrome: { value: "rgba(245, 245, 245, 0.80)" },
          raised: { value: "#EAEAEA" },
          ink: { value: "#141414" },
          secondary: { value: "#525252" },
          muted: { value: "#666666" },
          hairline: { value: "rgba(20, 20, 20, 0.10)" },
          floatTop: { value: "rgba(20, 20, 20, 0.12)" },
          fill: { value: "rgba(20, 20, 20, 0.035)" },
          scrim: { value: "rgba(20, 20, 20, 0.24)" },
        },
        graphite: {
          canvas: { value: "#111111" },
          surface: { value: "#181818" },
          chrome: { value: "rgba(17, 17, 17, 0.78)" },
          float: { value: "#222222" },
          raised: { value: "#2A2A2A" },
          ink: { value: "#ECECEC" },
          secondary: { value: "#A3A3A3" },
          muted: { value: "#919191" },
          hairline: { value: "rgba(255, 255, 255, 0.10)" },
          floatTop: { value: "rgba(255, 255, 255, 0.12)" },
          fill: { value: "rgba(255, 255, 255, 0.045)" },
          scrim: { value: "rgba(10, 10, 10, 0.72)" },
        },
        vermilion: {
          light: { value: "#B92B27" },
          lightSoft: { value: "rgba(185, 43, 39, 0.12)" },
          dark: { value: "#E0524D" },
          darkSoft: { value: "rgba(224, 82, 77, 0.16)" },
        },
        signal: {
          pickLight: { value: "#1B7348" },
          pickLightSoft: { value: "rgba(27, 115, 72, 0.14)" },
          pickDark: { value: "#4CC38A" },
          pickDarkSoft: { value: "rgba(76, 195, 138, 0.16)" },
          rejectLight: { value: "#B92B27" },
          rejectLightSoft: { value: "rgba(185, 43, 39, 0.12)" },
          rejectDark: { value: "#E55A55" },
          rejectDarkSoft: { value: "rgba(229, 90, 85, 0.16)" },
          warnLight: { value: "#945400" },
          warnLightSoft: { value: "rgba(148, 84, 0, 0.12)" },
          warnDark: { value: "#E5A93C" },
          warnDarkSoft: { value: "rgba(229, 169, 60, 0.16)" },
        },
        overlay: {
          badgeBg: { value: "rgba(17, 17, 17, 0.62)" },
          badgeText: { value: "#ECECEC" },
          white: { value: "#FFFFFF" },
          ink: { value: "#111111" },
        },
        transparent: { value: "transparent" },
      },
      blurs: {
        none: { value: "0px" },
        icon: { value: "2px" },
        badge: { value: "6px" },
        chrome: { value: "20px" },
      },
      fonts: {
        sans: {
          value: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif',
        },
        display: {
          value: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif',
        },
        mono: { value: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace' },
      },
      fontSizes: {
        badge: { value: "11px" },
        meta: { value: "12px" },
        mono: { value: "12px" },
        control: { value: "13px" },
        body: { value: "14px" },
        title: { value: "20px" },
        lightboxTitle: { value: "24px" },
      },
      lineHeights: {
        badge: { value: "14px" },
        meta: { value: "16px" },
        mono: { value: "16px" },
        control: { value: "18px" },
        body: { value: "20px" },
        title: { value: "26px" },
        lightboxTitle: { value: "30px" },
      },
      fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        semibold: { value: "600" },
      },
      letterSpacings: {
        normal: { value: "0" },
        meta: { value: "0.01em" },
        title: { value: "-0.015em" },
        lightboxTitle: { value: "-0.018em" },
        kicker: { value: "0.04em" },
      },
      spacing: {
        0: { value: "0px" },
        0.5: { value: "2px" },
        1: { value: "4px" },
        1.5: { value: "6px" },
        2: { value: "8px" },
        2.5: { value: "10px" },
        3: { value: "12px" },
        4: { value: "16px" },
        6: { value: "24px" },
        8: { value: "32px" },
        topbar: { value: "44px" },
      },
      sizes: {
        0: { value: "0px" },
        full: { value: "100%" },
        screen: { value: "100vh" },
        control: { value: "32px" },
        controlSm: { value: "28px" },
        libTrigger: { value: "36px" },
        chip: { value: "26px" },
        row: { value: "30px" },
        icon: { value: "15px" },
        iconSm: { value: "13px" },
        radioDot: { value: "7px" },
        swatch: { value: "24px" },
        tileCheck: { value: "20px" },
        accentBarW: { value: "2px" },
        accentBarH: { value: "14px" },
        scanBarH: { value: "2px" },
        scanSweepW: { value: "36%" },
        dotSm: { value: "6px" },
        cornerTick: { value: "8px" },
        emptyStageW: { value: "220px" },
        emptyStageH: { value: "140px" },
        trafficLights: { value: "76px" },
        menuMin: { value: "220px" },
        menuMaxH: { value: "320px" },
        toastMax: { value: "360px" },
        topbar: { value: "44px" },
        topbarLightbox: { value: "44px" },
        filterbar: { value: "40px" },
        batchbar: { value: "44px" },
        filmstrip: { value: "68px" },
        sidebar: { value: "220px" },
        inspector: { value: "280px" },
        inspectorLightbox: { value: "300px" },
        gridMin: { value: "560px" },
        cmdk: { value: "560px" },
        modalSm: { value: "440px" },
        exportModalW: { value: "960px" },
        exportModalH: { value: "640px" },
        exportFooter: { value: "56px" },
        contentMax: { value: "1120px" },
      },
      radii: {
        none: { value: "0px" },
        photo: { value: "2px" },
        badge: { value: "3px" },
        control: { value: "6px" },
        panel: { value: "10px" },
        modal: { value: "12px" },
        full: { value: "9999px" },
      },
      borderWidths: {
        hairline: { value: "1px" },
        selection: { value: "2px" },
      },
      borders: {
        none: { value: "none" },
      },
      durations: {
        instant: { value: "0ms" },
        press: { value: "120ms" },
        exit: { value: "140ms" },
        popover: { value: "160ms" },
        panel: { value: "220ms" },
        spin: { value: "800ms" },
      },
      easings: {
        out: { value: "cubic-bezier(0.23, 1, 0.32, 1)" },
        inOut: { value: "cubic-bezier(0.77, 0, 0.175, 1)" },
        drawer: { value: "cubic-bezier(0.32, 0.72, 0, 1)" },
        linear: { value: "linear" },
      },
      animations: {
        none: { value: "none" },
        spin: { value: "spin 800ms linear infinite" },
        scanSweep: { value: "scanSweep 1400ms cubic-bezier(0.77, 0, 0.175, 1) infinite" },
        pulseQuiet: { value: "pulseQuiet 1400ms ease-in-out infinite" },
        stageLead: { value: "stageRise 360ms cubic-bezier(0.23, 1, 0.32, 1) both" },
        stageSupport: { value: "stageRise 300ms cubic-bezier(0.23, 1, 0.32, 1) 60ms both" },
        stageAction: { value: "stageRise 260ms cubic-bezier(0.23, 1, 0.32, 1) 110ms both" },
        stageDecor: { value: "stageFade 240ms cubic-bezier(0.23, 1, 0.32, 1) 140ms both" },
        stageFadeReduced: { value: "stageFade 180ms cubic-bezier(0.23, 1, 0.32, 1) both" },
      },
      zIndex: {
        base: { value: 0 },
        sticky: { value: 10 },
        batch: { value: 20 },
        drawer: { value: 30 },
        popover: { value: 40 },
        modal: { value: 50 },
        command: { value: 60 },
        toast: { value: 70 },
      },
      shadows: {
        lightSubtle: { value: "0 1px 2px rgba(0, 0, 0, 0.05)" },
        lightFloat: { value: "0 8px 24px rgba(0, 0, 0, 0.08)" },
        darkSubtle: { value: "0 0 0 0 transparent" },
        darkFloat: { value: "0 12px 32px rgba(0, 0, 0, 0.45)" },
      },
    },
    keyframes: {
      spin: {
        from: { transform: "rotate(0deg)" },
        to: { transform: "rotate(360deg)" },
      },
      scanSweep: {
        from: { transform: "translateX(-100%)" },
        to: { transform: "translateX(350%)" },
      },
      pulseQuiet: {
        "0%, 100%": { opacity: 0.4 },
        "50%": { opacity: 1 },
      },
      stageRise: {
        from: { opacity: 0, transform: "translateY(8px) scale(0.985)" },
        to: { opacity: 1, transform: "translateY(0) scale(1)" },
      },
      stageFade: {
        from: { opacity: 0 },
        to: { opacity: 1 },
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          canvas: {
            value: {
              base: "{colors.paper.canvas}",
              _osDark: "{colors.graphite.canvas}",
              _dark: "{colors.graphite.canvas}",
              _light: "{colors.paper.canvas}",
            },
          },
          surface: {
            value: {
              base: "{colors.paper.surface}",
              _osDark: "{colors.graphite.surface}",
              _dark: "{colors.graphite.surface}",
              _light: "{colors.paper.surface}",
            },
          },
          chrome: {
            value: {
              base: "{colors.paper.chrome}",
              _osDark: "{colors.graphite.chrome}",
              _dark: "{colors.graphite.chrome}",
              _light: "{colors.paper.chrome}",
            },
          },
          raised: {
            value: {
              base: "{colors.paper.raised}",
              _osDark: "{colors.graphite.raised}",
              _dark: "{colors.graphite.raised}",
              _light: "{colors.paper.raised}",
            },
          },
          float: {
            value: {
              base: "{colors.paper.surface}",
              _osDark: "{colors.graphite.float}",
              _dark: "{colors.graphite.float}",
              _light: "{colors.paper.surface}",
            },
          },
          fill: {
            value: {
              base: "{colors.paper.fill}",
              _osDark: "{colors.graphite.fill}",
              _dark: "{colors.graphite.fill}",
              _light: "{colors.paper.fill}",
            },
          },
          scrim: {
            value: {
              base: "{colors.paper.scrim}",
              _osDark: "{colors.graphite.scrim}",
              _dark: "{colors.graphite.scrim}",
              _light: "{colors.paper.scrim}",
            },
          },
          badge: { value: "{colors.overlay.badgeBg}" },
        },
        border: {
          hairline: {
            value: {
              base: "{colors.paper.hairline}",
              _osDark: "{colors.graphite.hairline}",
              _dark: "{colors.graphite.hairline}",
              _light: "{colors.paper.hairline}",
            },
          },
          floatTop: {
            value: {
              base: "{colors.paper.floatTop}",
              _osDark: "{colors.graphite.floatTop}",
              _dark: "{colors.graphite.floatTop}",
              _light: "{colors.paper.floatTop}",
            },
          },
        },
        fg: {
          default: {
            value: {
              base: "{colors.paper.ink}",
              _osDark: "{colors.graphite.ink}",
              _dark: "{colors.graphite.ink}",
              _light: "{colors.paper.ink}",
            },
          },
          secondary: {
            value: {
              base: "{colors.paper.secondary}",
              _osDark: "{colors.graphite.secondary}",
              _dark: "{colors.graphite.secondary}",
              _light: "{colors.paper.secondary}",
            },
          },
          muted: {
            value: {
              base: "{colors.paper.muted}",
              _osDark: "{colors.graphite.muted}",
              _dark: "{colors.graphite.muted}",
              _light: "{colors.paper.muted}",
            },
          },
          onAccent: {
            value: {
              base: "{colors.overlay.white}",
              _osDark: "{colors.overlay.ink}",
              _dark: "{colors.overlay.ink}",
              _light: "{colors.overlay.white}",
            },
          },
          badge: { value: "{colors.overlay.badgeText}" },
        },
        accent: {
          default: {
            value: {
              base: "{colors.vermilion.light}",
              _osDark: "{colors.vermilion.dark}",
              _dark: "{colors.vermilion.dark}",
              _light: "{colors.vermilion.light}",
            },
          },
          soft: {
            value: {
              base: "{colors.vermilion.lightSoft}",
              _osDark: "{colors.vermilion.darkSoft}",
              _dark: "{colors.vermilion.darkSoft}",
              _light: "{colors.vermilion.lightSoft}",
            },
          },
        },
        status: {
          pick: {
            value: {
              base: "{colors.signal.pickLight}",
              _osDark: "{colors.signal.pickDark}",
              _dark: "{colors.signal.pickDark}",
              _light: "{colors.signal.pickLight}",
            },
          },
          pickSoft: {
            value: {
              base: "{colors.signal.pickLightSoft}",
              _osDark: "{colors.signal.pickDarkSoft}",
              _dark: "{colors.signal.pickDarkSoft}",
              _light: "{colors.signal.pickLightSoft}",
            },
          },
          reject: {
            value: {
              base: "{colors.signal.rejectLight}",
              _osDark: "{colors.signal.rejectDark}",
              _dark: "{colors.signal.rejectDark}",
              _light: "{colors.signal.rejectLight}",
            },
          },
          rejectSoft: {
            value: {
              base: "{colors.signal.rejectLightSoft}",
              _osDark: "{colors.signal.rejectDarkSoft}",
              _dark: "{colors.signal.rejectDarkSoft}",
              _light: "{colors.signal.rejectLightSoft}",
            },
          },
          warn: {
            value: {
              base: "{colors.signal.warnLight}",
              _osDark: "{colors.signal.warnDark}",
              _dark: "{colors.signal.warnDark}",
              _light: "{colors.signal.warnLight}",
            },
          },
          warnSoft: {
            value: {
              base: "{colors.signal.warnLightSoft}",
              _osDark: "{colors.signal.warnDarkSoft}",
              _dark: "{colors.signal.warnDarkSoft}",
              _light: "{colors.signal.warnLightSoft}",
            },
          },
        },
      },
      shadows: {
        subtle: {
          value: {
            base: "{shadows.lightSubtle}",
            _osDark: "{shadows.darkSubtle}",
            _dark: "{shadows.darkSubtle}",
            _light: "{shadows.lightSubtle}",
          },
        },
        float: {
          value: {
            base: "{shadows.lightFloat}",
            _osDark: "{shadows.darkFloat}",
            _dark: "{shadows.darkFloat}",
            _light: "{shadows.lightFloat}",
          },
        },
      },
      borders: {
        hairline: { value: "1px solid {colors.border.hairline}" },
        floatTop: { value: "1px solid {colors.border.floatTop}" },
        accent: { value: "1px solid {colors.accent.default}" },
        warn: { value: "1px solid {colors.status.warn}" },
        dashedHairline: { value: "1px dashed {colors.border.hairline}" },
      },
    },
    textStyles: {
      title: {
        value: {
          fontFamily: "display",
          fontSize: "title",
          lineHeight: "title",
          fontWeight: "semibold",
          letterSpacing: "title",
        },
      },
      lightboxTitle: {
        value: {
          fontFamily: "display",
          fontSize: "lightboxTitle",
          lineHeight: "lightboxTitle",
          fontWeight: "semibold",
          letterSpacing: "lightboxTitle",
        },
      },
      body: {
        value: {
          fontFamily: "sans",
          fontSize: "body",
          lineHeight: "body",
          fontWeight: "normal",
        },
      },
      control: {
        value: {
          fontFamily: "sans",
          fontSize: "control",
          lineHeight: "control",
          fontWeight: "medium",
        },
      },
      mono: {
        value: {
          fontFamily: "mono",
          fontSize: "mono",
          lineHeight: "mono",
          fontWeight: "normal",
          fontVariantNumeric: "tabular-nums",
        },
      },
      meta: {
        value: {
          fontFamily: "sans",
          fontSize: "meta",
          lineHeight: "meta",
          fontWeight: "normal",
          letterSpacing: "meta",
        },
      },
      badge: {
        value: {
          fontFamily: "sans",
          fontSize: "badge",
          lineHeight: "badge",
          fontWeight: "medium",
          letterSpacing: "meta",
        },
      },
    },
    recipes: {
      button,
      navRow,
      filterChip,
    },
    slotRecipes: {
      dialog,
      menu,
      drawer,
      toast,
    },
  },
});
