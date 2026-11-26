import { defineConfig } from "@pandacss/dev";

export default defineConfig({
  presets: ["@pandacss/preset-base"],
  strictTokens: true,
  preflight: true,
  outdir: "styled-system",
  include: ["./src/**/*.{ts,tsx}"],
  theme: {
    tokens: {
      colors: {
        neutral: {
          0: { value: "#FFFFFF" },
          50: { value: "#FAFAFA" },
          200: { value: "#E5E5E5" },
          400: { value: "#A3A3A3" },
          500: { value: "#737373" },
          800: { value: "#262626" },
          900: { value: "#141414" },
          950: { value: "#0A0A0A" },
        },
      },
      spacing: {
        0: { value: "0" },
        1: { value: "4px" },
        2: { value: "8px" },
        3: { value: "12px" },
        4: { value: "16px" },
        6: { value: "24px" },
        8: { value: "32px" },
        12: { value: "48px" },
        16: { value: "64px" },
      },
      fontSizes: {
        xs: { value: "11px" },
        sm: { value: "12px" },
        md: { value: "13px" },
        lg: { value: "15px" },
        xl: { value: "20px" },
        "2xl": { value: "28px" },
      },
      fonts: {
        body: {
          value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        },
        mono: {
          value: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        },
      },
      radii: {
        none: { value: "0" },
        sm: { value: "4px" },
        md: { value: "6px" },
        full: { value: "9999px" },
      },
      borders: {
        hairline: { value: "1px solid {colors.border.subtle}" },
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          canvas: {
            value: { base: "{colors.neutral.50}", _osDark: "{colors.neutral.950}" },
          },
          surface: {
            value: { base: "{colors.neutral.0}", _osDark: "{colors.neutral.900}" },
          },
        },
        border: {
          subtle: {
            value: { base: "{colors.neutral.200}", _osDark: "{colors.neutral.800}" },
          },
        },
        fg: {
          default: {
            value: { base: "{colors.neutral.950}", _osDark: "{colors.neutral.50}" },
          },
          muted: {
            value: { base: "{colors.neutral.500}", _osDark: "{colors.neutral.400}" },
          },
        },
      },
    },
  },
});
