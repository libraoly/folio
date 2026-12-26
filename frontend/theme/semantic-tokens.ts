import { defineSemanticTokens } from '@pandacss/dev'

export const semanticTokens = defineSemanticTokens({
  colors: {
    bg: {
      canvas: {
        value: {
          base: '{colors.paper.canvas}',
          _osDark: '{colors.graphite.canvas}',
          _dark: '{colors.graphite.canvas}',
          _light: '{colors.paper.canvas}',
        },
      },
      sidebar: {
        value: {
          base: '{colors.paper.sidebar}',
          _osDark: '{colors.graphite.sidebar}',
          _dark: '{colors.graphite.sidebar}',
          _light: '{colors.paper.sidebar}',
        },
      },
      surface: {
        value: {
          base: '{colors.paper.surface}',
          _osDark: '{colors.graphite.surface}',
          _dark: '{colors.graphite.surface}',
          _light: '{colors.paper.surface}',
        },
      },
      card: {
        value: {
          base: '{colors.paper.card}',
          _osDark: '{colors.graphite.card}',
          _dark: '{colors.graphite.card}',
          _light: '{colors.paper.card}',
        },
      },
      chrome: {
        value: {
          base: '{colors.paper.chrome}',
          _osDark: '{colors.graphite.chrome}',
          _dark: '{colors.graphite.chrome}',
          _light: '{colors.paper.chrome}',
        },
      },
      raised: {
        value: {
          base: '{colors.paper.raised}',
          _osDark: '{colors.graphite.raised}',
          _dark: '{colors.graphite.raised}',
          _light: '{colors.paper.raised}',
        },
      },
      float: {
        value: {
          base: '{colors.paper.surface}',
          _osDark: '{colors.graphite.float}',
          _dark: '{colors.graphite.float}',
          _light: '{colors.paper.surface}',
        },
      },
      fill: {
        value: {
          base: '{colors.paper.fill}',
          _osDark: '{colors.graphite.fill}',
          _dark: '{colors.graphite.fill}',
          _light: '{colors.paper.fill}',
        },
      },
      scrim: {
        value: {
          base: '{colors.paper.scrim}',
          _osDark: '{colors.graphite.scrim}',
          _dark: '{colors.graphite.scrim}',
          _light: '{colors.paper.scrim}',
        },
      },
      badge: { value: '{colors.overlay.badgeBg}' },
    },
    border: {
      hairline: {
        value: {
          base: '{colors.paper.hairline}',
          _osDark: '{colors.graphite.hairline}',
          _dark: '{colors.graphite.hairline}',
          _light: '{colors.paper.hairline}',
        },
      },
      subtle: {
        value: {
          base: '{colors.paper.hairlineSubtle}',
          _osDark: '{colors.graphite.hairlineSubtle}',
          _dark: '{colors.graphite.hairlineSubtle}',
          _light: '{colors.paper.hairlineSubtle}',
        },
      },
      floatTop: {
        value: {
          base: '{colors.paper.floatTop}',
          _osDark: '{colors.graphite.floatTop}',
          _dark: '{colors.graphite.floatTop}',
          _light: '{colors.paper.floatTop}',
        },
      },
    },
    fg: {
      default: {
        value: {
          base: '{colors.paper.ink}',
          _osDark: '{colors.graphite.ink}',
          _dark: '{colors.graphite.ink}',
          _light: '{colors.paper.ink}',
        },
      },
      secondary: {
        value: {
          base: '{colors.paper.secondary}',
          _osDark: '{colors.graphite.secondary}',
          _dark: '{colors.graphite.secondary}',
          _light: '{colors.paper.secondary}',
        },
      },
      muted: {
        value: {
          base: '{colors.paper.muted}',
          _osDark: '{colors.graphite.muted}',
          _dark: '{colors.graphite.muted}',
          _light: '{colors.paper.muted}',
        },
      },
      onAccent: {
        value: {
          base: '{colors.overlay.white}',
          _osDark: '{colors.overlay.ink}',
          _dark: '{colors.overlay.ink}',
          _light: '{colors.overlay.white}',
        },
      },
      badge: { value: '{colors.overlay.badgeText}' },
    },
    accent: {
      default: {
        value: {
          base: '{colors.vermilion.light}',
          _osDark: '{colors.vermilion.dark}',
          _dark: '{colors.vermilion.dark}',
          _light: '{colors.vermilion.light}',
        },
      },
      soft: {
        value: {
          base: '{colors.vermilion.lightSoft}',
          _osDark: '{colors.vermilion.darkSoft}',
          _dark: '{colors.vermilion.darkSoft}',
          _light: '{colors.vermilion.lightSoft}',
        },
      },
    },
    status: {
      pick: {
        value: {
          base: '{colors.signal.pickLight}',
          _osDark: '{colors.signal.pickDark}',
          _dark: '{colors.signal.pickDark}',
          _light: '{colors.signal.pickLight}',
        },
      },
      pickSoft: {
        value: {
          base: '{colors.signal.pickLightSoft}',
          _osDark: '{colors.signal.pickDarkSoft}',
          _dark: '{colors.signal.pickDarkSoft}',
          _light: '{colors.signal.pickLightSoft}',
        },
      },
      reject: {
        value: {
          base: '{colors.signal.rejectLight}',
          _osDark: '{colors.signal.rejectDark}',
          _dark: '{colors.signal.rejectDark}',
          _light: '{colors.signal.rejectLight}',
        },
      },
      rejectSoft: {
        value: {
          base: '{colors.signal.rejectLightSoft}',
          _osDark: '{colors.signal.rejectDarkSoft}',
          _dark: '{colors.signal.rejectDarkSoft}',
          _light: '{colors.signal.rejectLightSoft}',
        },
      },
      warn: {
        value: {
          base: '{colors.signal.warnLight}',
          _osDark: '{colors.signal.warnDark}',
          _dark: '{colors.signal.warnDark}',
          _light: '{colors.signal.warnLight}',
        },
      },
      warnSoft: {
        value: {
          base: '{colors.signal.warnLightSoft}',
          _osDark: '{colors.signal.warnDarkSoft}',
          _dark: '{colors.signal.warnDarkSoft}',
          _light: '{colors.signal.warnLightSoft}',
        },
      },
      pickOnBadge: { value: '{colors.signal.pickDark}' },
      rejectOnBadge: { value: '{colors.signal.rejectDark}' },
      warnOnBadge: { value: '{colors.signal.warnDark}' },
    },
  },
  shadows: {
    subtle: {
      value: {
        base: '{shadows.lightSubtle}',
        _osDark: '{shadows.darkSubtle}',
        _dark: '{shadows.darkSubtle}',
        _light: '{shadows.lightSubtle}',
      },
    },
    float: {
      value: {
        base: '{shadows.lightFloat}',
        _osDark: '{shadows.darkFloat}',
        _dark: '{shadows.darkFloat}',
        _light: '{shadows.lightFloat}',
      },
    },
  },
  borders: {
    hairline: { value: '1px solid {colors.border.hairline}' },
    subtle: { value: '1px solid {colors.border.subtle}' },
    floatTop: { value: '1px solid {colors.border.floatTop}' },
    accent: { value: '1px solid {colors.accent.default}' },
    warn: { value: '1px solid {colors.status.warn}' },
    dashedHairline: { value: '1px dashed {colors.border.hairline}' },
  },
})
