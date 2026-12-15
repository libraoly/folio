import { describe, expect, it } from "vite-plus/test";
import {
  computeJustifiedLayout,
  getVisibleRowRange,
  middleTruncate,
  stringDisplayWidth,
  type LayoutInputItem,
} from "./justifiedLayout";

describe("computeJustifiedLayout", () => {
  it("handles empty item lists cleanly", () => {
    const res = computeJustifiedLayout([], {
      containerWidth: 960,
      targetRowHeight: 220,
    });
    expect(res.rows).toEqual([]);
    expect(res.totalHeight).toBe(24);
  });

  it("offsets top row and totalHeight when paddingTop differs from padding", () => {
    const empty = computeJustifiedLayout([], {
      containerWidth: 960,
      targetRowHeight: 220,
      padding: 12,
      paddingTop: 56,
    });
    expect(empty.totalHeight).toBe(68);

    const res = computeJustifiedLayout([{ id: 1, width: 4000, height: 3000 }], {
      containerWidth: 1000,
      targetRowHeight: 210,
      gap: 6,
      padding: 12,
      paddingTop: 56,
    });
    expect(res.rows[0].top).toBe(56);
    expect(res.totalHeight).toBe(56 + 210 + 12);
  });

  it("keeps a single photo left-aligned at target height without full-width stretching", () => {
    const res = computeJustifiedLayout([{ id: 1, width: 4000, height: 3000 }], {
      containerWidth: 1000,
      targetRowHeight: 210,
      gap: 6,
      padding: 12,
    });
    expect(res.rows).toHaveLength(1);
    const tile = res.rows[0].items[0];
    expect(tile.left).toBe(12);
    expect(tile.height).toBe(210);
    expect(tile.width).toBe(280);
  });

  it("falls back to 4:3 when metadata dimensions are zero and clamps extreme panoramas", () => {
    const res = computeJustifiedLayout(
      [
        { id: 1, width: 0, height: 0 },
        { id: 2, width: 10000, height: 500 },
      ],
      { containerWidth: 1200, targetRowHeight: 200 },
    );
    expect(res.rows[0].items[0].width).toBe(Math.round((4 / 3) * 200));
    expect(res.rows[0].items[1].width).toBe(Math.round(3.5 * 200));
  });

  it("aligns full justified rows flush to inner right edge while keeping last incomplete row unstretched", () => {
    const items: LayoutInputItem[] = Array.from({ length: 7 }, (_, i) => ({
      id: i + 1,
      width: i % 2 === 0 ? 3000 : 2000,
      height: i % 2 === 0 ? 2000 : 3000,
    }));

    const padding = 12;
    const containerWidth = 900;
    const res = computeJustifiedLayout(items, {
      containerWidth,
      targetRowHeight: 220,
      gap: 6,
      padding,
    });

    expect(res.rows.length).toBeGreaterThanOrEqual(2);
    for (let r = 0; r < res.rows.length - 1; r += 1) {
      const row = res.rows[r];
      const last = row.items[row.items.length - 1];
      expect(last.left + last.width).toBe(containerWidth - padding);
    }
    const lastRow = res.rows[res.rows.length - 1];
    const lastTile = lastRow.items[lastRow.items.length - 1];
    expect(lastTile.left + lastTile.width).toBeLessThanOrEqual(containerWidth - padding);

    const tailRes = computeJustifiedLayout(
      [
        { id: 1, width: 3000, height: 2000 },
        { id: 2, width: 3000, height: 2000 },
        { id: 3, width: 3000, height: 2000 },
        { id: 4, width: 3000, height: 2000 },
      ],
      { containerWidth: 900, targetRowHeight: 220, gap: 6, padding: 12 },
    );
    expect(tailRes.rows.length).toBe(2);
    expect(tailRes.rows[1].height).toBeLessThanOrEqual(tailRes.rows[0].height);
  });

  it("handles 5,000 photos and computes accurate binary-search virtual windows", () => {
    const items: LayoutInputItem[] = Array.from({ length: 5000 }, (_, i) => ({
      id: i + 1,
      width: 3000 + (i % 5) * 300,
      height: 2000 + (i % 3) * 500,
    }));

    const layout = computeJustifiedLayout(items, {
      containerWidth: 1120,
      targetRowHeight: 200,
    });
    expect(layout.rows.length).toBeGreaterThan(500);
    expect(layout.totalHeight).toBeGreaterThan(100_000);

    const range = getVisibleRowRange(layout.rows, 25_000, 800, 400);
    expect(range.start).toBeGreaterThan(0);
    expect(range.end).toBeGreaterThan(range.start);

    const firstVisible = layout.rows[range.start];
    const lastVisible = layout.rows[range.end - 1];
    expect(firstVisible.top + firstVisible.height).toBeGreaterThanOrEqual(25_000 - 400);
    expect(lastVisible.top).toBeLessThanOrEqual(25_000 + 800 + 400);
  });

  it("supports asymmetric overscanTopPx and overscanBottomPx", () => {
    const items: LayoutInputItem[] = Array.from({ length: 60 }, (_, i) => ({
      id: i + 1,
      width: 3000,
      height: 2000,
    }));
    const layout = computeJustifiedLayout(items, {
      containerWidth: 900,
      targetRowHeight: 200,
      gap: 10,
      padding: 0,
      paddingTop: 0,
    });

    const scrollTop = 2000;
    const viewportHeight = 400;
    const symmetric = getVisibleRowRange(layout.rows, scrollTop, viewportHeight, 100);
    const asymmetric = getVisibleRowRange(layout.rows, scrollTop, viewportHeight, 100, 900);

    expect(asymmetric.start).toBe(symmetric.start);
    expect(asymmetric.end).toBeGreaterThan(symmetric.end);
    const lastIncluded = layout.rows[asymmetric.end - 1];
    expect(lastIncluded.top).toBeLessThanOrEqual(scrollTop + viewportHeight + 900);
  });
});

describe("middleTruncate", () => {
  it("preserves filenames, extensions, and CJK strings cleanly", () => {
    expect(middleTruncate("short.png", 20)).toBe("short.png");
    const truncated = middleTruncate("L1040892_Darkroom_Print_Final.PNG", 18);
    expect(Array.from(truncated).length).toBe(18);
    expect(truncated).toContain("…");
    expect(truncated.endsWith(".PNG")).toBe(true);

    const cjk = middleTruncate("京都秋叶摄影归档原始素材文件夹", 10);
    expect(stringDisplayWidth(cjk)).toBeLessThanOrEqual(10);
    expect(cjk).toContain("…");
    expect(cjk.startsWith("京都")).toBe(true);
    expect(cjk.endsWith("文件夹") || cjk.endsWith("件夹")).toBe(true);
  });
});
