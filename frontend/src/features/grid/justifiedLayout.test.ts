import { describe, expect, it } from "vite-plus/test";
import {
  clampTargetRowHeight,
  computeJustifiedLayout,
  DEFAULT_TARGET_ROW_HEIGHT,
  getVisibleRowRange,
  MAX_TARGET_ROW_HEIGHT,
  MIN_TARGET_ROW_HEIGHT,
  resolveNextTargetRowHeight,
  stepTargetRowHeightFallback,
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

describe("resolveNextTargetRowHeight", () => {
  const makeAspectItems = (aspects: readonly number[]): LayoutInputItem[] =>
    aspects.map((aspect, i) => ({
      id: i + 1,
      width: Math.round(aspect * 1000),
      height: 1000,
    }));

  const rowSig = (items: readonly LayoutInputItem[], containerWidth: number, targetH: number) => {
    const res = computeJustifiedLayout(items, {
      containerWidth,
      targetRowHeight: targetH,
      gap: 6,
      padding: 12,
    });
    const slice =
      res.rows.length > 1 ? res.rows.slice(0, Math.min(6, res.rows.length - 1)) : res.rows;
    return slice.map((r) => `${r.items.length}:${r.height}`).join("|");
  };

  it("clamps target row height and falls back cleanly on empty lists", () => {
    expect(DEFAULT_TARGET_ROW_HEIGHT).toBe(220);
    expect(clampTargetRowHeight(10)).toBe(MIN_TARGET_ROW_HEIGHT);
    expect(clampTargetRowHeight(999)).toBe(MAX_TARGET_ROW_HEIGHT);
    expect(stepTargetRowHeightFallback(220, 1)).toBe(264);
    expect(stepTargetRowHeightFallback(220, -1)).toBe(183);

    expect(
      resolveNextTargetRowHeight([], {
        containerWidth: 1060,
        currentTargetRowHeight: 220,
        direction: 1,
      }),
    ).toBe(264);
    expect(
      resolveNextTargetRowHeight([], {
        containerWidth: 1060,
        currentTargetRowHeight: 220,
        direction: -1,
      }),
    ).toBe(183);
  });

  it("eliminates dead-zone no-op steps and hidden boundary debt on 3:2 landscape grids", () => {
    const items = makeAspectItems(Array(60).fill(1.5));

    for (const containerWidth of [1060, 1600]) {
      let current = DEFAULT_TARGET_ROW_HEIGHT;
      const upSteps: number[] = [current];
      for (let i = 0; i < 15; i += 1) {
        const next = resolveNextTargetRowHeight(items, {
          containerWidth,
          currentTargetRowHeight: current,
          direction: 1,
        });
        if (next === current) {
          break;
        }
        expect(next).toBeGreaterThan(current);
        expect(rowSig(items, containerWidth, next)).not.toBe(
          rowSig(items, containerWidth, current),
        );
        current = next;
        upSteps.push(current);
      }

      // Pressing +1 again at the visual ceiling must not accumulate hidden debt.
      expect(
        resolveNextTargetRowHeight(items, {
          containerWidth,
          currentTargetRowHeight: current,
          direction: 1,
        }),
      ).toBe(current);

      // Reversing direction responds on the very first step.
      const reversed = resolveNextTargetRowHeight(items, {
        containerWidth,
        currentTargetRowHeight: current,
        direction: -1,
      });
      expect(reversed).toBeLessThan(current);
      expect(rowSig(items, containerWidth, reversed)).not.toBe(
        rowSig(items, containerWidth, current),
      );

      let downCur = current;
      const downSteps: number[] = [downCur];
      for (let i = 0; i < 15; i += 1) {
        const next = resolveNextTargetRowHeight(items, {
          containerWidth,
          currentTargetRowHeight: downCur,
          direction: -1,
        });
        if (next === downCur) {
          break;
        }
        expect(next).toBeLessThan(downCur);
        expect(rowSig(items, containerWidth, next)).not.toBe(
          rowSig(items, containerWidth, downCur),
        );
        downCur = next;
        downSteps.push(downCur);
      }

      expect(upSteps.length).toBeGreaterThanOrEqual(2);
      expect(downSteps.length).toBeGreaterThanOrEqual(5);
    }
  });

  it("steps monotonically with visible layout changes for portrait and mixed aspect libraries", () => {
    const portrait = makeAspectItems(Array(60).fill(2 / 3));
    const mixed = makeAspectItems(
      Array.from({ length: 60 }, (_, i) => [1.5, 2 / 3, 4 / 3, 1, 1.5, 2 / 3][i % 6]),
    );

    for (const items of [portrait, mixed]) {
      let cur = DEFAULT_TARGET_ROW_HEIGHT;
      for (let i = 0; i < 10; i += 1) {
        const next = resolveNextTargetRowHeight(items, {
          containerWidth: 1060,
          currentTargetRowHeight: cur,
          direction: 1,
        });
        if (next === cur) {
          break;
        }
        expect(next).toBeGreaterThan(cur);
        expect(rowSig(items, 1060, next)).not.toBe(rowSig(items, 1060, cur));
        cur = next;
      }

      for (let i = 0; i < 12; i += 1) {
        const next = resolveNextTargetRowHeight(items, {
          containerWidth: 1060,
          currentTargetRowHeight: cur,
          direction: -1,
        });
        if (next === cur) {
          break;
        }
        expect(next).toBeLessThan(cur);
        expect(rowSig(items, 1060, next)).not.toBe(rowSig(items, 1060, cur));
        cur = next;
      }
    }
  });

  it("handles 1-photo and 2-photo narrow width-capped rows cleanly", () => {
    const onePhoto = makeAspectItems([1.5]);
    const twoPhotos = makeAspectItems([1.5, 1.5]);

    // At 400px width, a single 3:2 photo is width-capped at 251px tall.
    const upOne = resolveNextTargetRowHeight(onePhoto, {
      containerWidth: 400,
      currentTargetRowHeight: 220,
      direction: 1,
    });
    expect(upOne).toBe(251);
    expect(
      resolveNextTargetRowHeight(onePhoto, {
        containerWidth: 400,
        currentTargetRowHeight: upOne,
        direction: 1,
      }),
    ).toBe(upOne);

    const downTwo = resolveNextTargetRowHeight(twoPhotos, {
      containerWidth: 400,
      currentTargetRowHeight: 220,
      direction: -1,
    });
    expect(downTwo).toBeLessThan(220);
  });

  it("samples around sampleStartIndex when scrolled midway into a large list", () => {
    const items = makeAspectItems(Array.from({ length: 500 }, (_, i) => (i < 100 ? 1.5 : 2 / 3)));
    const nextMid = resolveNextTargetRowHeight(items, {
      containerWidth: 1060,
      currentTargetRowHeight: 220,
      direction: 1,
      sampleStartIndex: 250,
    });
    expect(nextMid).toBeGreaterThan(220);
    expect(nextMid).toBeLessThan(300);
  });
});
