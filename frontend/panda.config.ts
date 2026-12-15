import { defineConfig } from "@pandacss/dev";
import { recipes } from "./theme/recipes";
import { semanticTokens } from "./theme/semanticTokens";
import { slotRecipes } from "./theme/slotRecipes";
import { keyframes, textStyles, tokens } from "./theme/tokens";

export default defineConfig({
  presets: ["@pandacss/preset-base"],
  strictTokens: true,
  preflight: true,
  outdir: "styled-system",
  include: ["./src/**/*.{ts,tsx}"],
  staticCss: { recipes: "*" },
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
    tokens,
    keyframes,
    semanticTokens,
    textStyles,
    recipes,
    slotRecipes,
  },
});
