import { defineConfig } from '@pandacss/dev'
import { recipes } from './theme/recipes'
import { semanticTokens } from './theme/semantic-tokens'
import { slotRecipes } from './theme/slot-recipes'
import { keyframes, textStyles, tokens } from './theme/tokens'

const isProduction = process.env.PRODUCTION === 'true' || process.env.NODE_ENV === 'production'

export default defineConfig({
  presets: ['@pandacss/preset-base'],
  strictTokens: true,
  preflight: true,
  outdir: 'styled-system',
  include: ['./src/**/*.{ts,tsx}'],
  ...(isProduction ? { exclude: ['./src/devtools/**/*'] } : {}),
  staticCss: {
    recipes: {
      button: ['*'],
      toast: ['*'],
      menu: ['*'],
      navRow: ['*'],
      filterChip: ['*'],
      segmentedControl: ['*'],
    },
  },
  conditions: {
    extend: {
      hover: {
        '@media (hover: hover) and (pointer: fine)': {
          '&:is(:hover, [data-hover])': '@slot',
        },
      },
      canHover: '@media (hover: hover) and (pointer: fine)',
      compactSidebar: '@media (max-width: 860px)',
      reducedTransparency: '@media (prefers-reduced-transparency: reduce)',
      moreContrast: '@media (prefers-contrast: more)',
      dark: '[data-theme="dark"] &, .dark &',
      light: '[data-theme="light"] &, .light &',
    },
  },
  globalCss: {
    "html[data-theme='dark']": {
      colorScheme: 'dark',
    },
    "html[data-theme='light']": {
      colorScheme: 'light',
    },
    'html, body': {
      margin: '0',
      padding: '0',
      bg: 'bg.canvas',
      color: 'fg.default',
      accentColor: 'accent.default',
      fontFamily: 'sans',
      fontOpticalSizing: 'auto',
      WebkitFontSmoothing: 'antialiased',
      overscrollBehavior: 'none',
    },
    "button, [role='button']": {
      userSelect: 'none',
      WebkitTapHighlightColor: 'transparent',
    },
    "html[data-theme-transitioning='true'], html[data-theme-transitioning='true'] body, html[data-theme-transitioning='true'] aside, html[data-theme-transitioning='true'] header, html[data-theme-transitioning='true'] main, html[data-theme-transitioning='true'] [data-theme-surface='true']":
      {
        transitionProperty: 'background-color, color, border-color',
        transitionDuration: 'popover',
        transitionTimingFunction: 'out',
      },
    '@media (prefers-reduced-motion: reduce)': {
      '*, *::before, *::after': {
        scrollBehavior: 'auto',
      },
      "html[data-theme-transitioning='true'], html[data-theme-transitioning='true'] body, html[data-theme-transitioning='true'] aside, html[data-theme-transitioning='true'] header, html[data-theme-transitioning='true'] main, html[data-theme-transitioning='true'] [data-theme-surface='true']":
        {
          transitionDuration: 'instant',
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
})
