import { rgbaToThumbHash, thumbHashToApproximateAspectRatio, thumbHashToRGBA } from "thumbhash";
import { describe, expect, it } from "vite-plus/test";
import { DESIGN_TOKENS, LAYOUT_SIZES, TEXT_STYLE_NAMES } from "./tokens";

describe("design tokens registry", () => {
  it("contains unique token keys and css variables", () => {
    const keys = new Set(DESIGN_TOKENS.map((t) => t.key));
    const vars = new Set(DESIGN_TOKENS.map((t) => t.cssVar));
    const layoutKeys = new Set(LAYOUT_SIZES.map((s) => s.key));

    expect(keys.size).toBe(DESIGN_TOKENS.length);
    expect(vars.size).toBe(DESIGN_TOKENS.length);
    expect(layoutKeys.size).toBe(LAYOUT_SIZES.length);
    expect(TEXT_STYLE_NAMES.length).toBeGreaterThan(0);
    expect(DESIGN_TOKENS.some((t) => t.group === "motion")).toBe(true);
    expect(DESIGN_TOKENS.some((t) => t.key === "animations.spin")).toBe(true);
  });
});

describe("thumbhash round-trip", () => {
  it("encodes and decodes placeholder dimensions", () => {
    const w = 60;
    const h = 40;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      rgba[i * 4] = 180;
      rgba[i * 4 + 1] = 120;
      rgba[i * 4 + 2] = 90;
      rgba[i * 4 + 3] = 255;
    }

    const hash = rgbaToThumbHash(w, h, rgba);
    const decoded = thumbHashToRGBA(hash);
    const ratio = thumbHashToApproximateAspectRatio(hash);

    expect(hash.length).toBeGreaterThan(0);
    expect(decoded.w).toBeGreaterThan(0);
    expect(decoded.h).toBeGreaterThan(0);
    expect(decoded.rgba.length).toBe(decoded.w * decoded.h * 4);
    expect(Math.abs(ratio - w / h)).toBeLessThan(0.15);
  });
});
