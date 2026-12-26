import { describe, expect, it } from 'vite-plus/test'
import { findJustifiedDropTarget, shouldSuppressDragSwap } from '@/features/grid/grid-drag-geometry'
import { computeJustifiedLayout } from '@/features/grid/justified-layout'

describe('gridDragGeometry', () => {
  const items = [
    { id: 1, width: 1200, height: 800 },
    { id: 2, width: 1200, height: 800 },
    { id: 3, width: 1200, height: 800 },
    { id: 4, width: 1200, height: 800 },
  ]
  const layout = computeJustifiedLayout(items, {
    containerWidth: 600,
    targetRowHeight: 160,
    gap: 6,
    padding: 12,
    paddingTop: 12,
  })

  it('ignores hovers inside dragged slot and resolves before/after midpoints across rows', () => {
    const firstTile = layout.rows[0].items[0]
    const secondTile = layout.rows[0].items[1]
    const orderedIds = items.map((i) => i.id)
    const dragged = new Set([firstTile.id])

    // Over dragged tile itself -> null
    expect(
      findJustifiedDropTarget(
        layout,
        orderedIds,
        dragged,
        firstTile.left + firstTile.width / 2,
        layout.rows[0].top + 20,
      ),
    ).toBeNull()

    // Left half of secondTile (which is remaining index 0) -> targetIndex 0
    const beforeSecond = findJustifiedDropTarget(
      layout,
      orderedIds,
      dragged,
      secondTile.left + secondTile.width * 0.25,
      layout.rows[0].top + 20,
    )
    expect(beforeSecond).toEqual({ targetIndex: 0, targetRowIndex: 0 })

    // Right half of secondTile -> targetIndex 1
    const afterSecond = findJustifiedDropTarget(
      layout,
      orderedIds,
      dragged,
      secondTile.left + secondTile.width * 0.75,
      layout.rows[0].top + 20,
    )
    expect(afterSecond).toEqual({ targetIndex: 1, targetRowIndex: 0 })

    // Clamping below bottom row targets last tile
    const lastRow = layout.rows[layout.rows.length - 1]
    const lastTile = lastRow.items[lastRow.items.length - 1]
    const belowBottom = findJustifiedDropTarget(
      layout,
      orderedIds,
      dragged,
      lastTile.left + lastTile.width - 2,
      layout.totalHeight + 200,
    )
    expect(belowBottom?.targetIndex).toBe(3)
    expect(belowBottom?.targetRowIndex).toBe(lastRow.index)
  })

  it('suppresses ping-pong reversals and rapid micro cross-row jitter', () => {
    const state = {
      prevOrder: [1, 2, 3],
      lastSwapAt: 1000,
      lastSwapX: 200,
      lastSwapY: 200,
    }
    expect(shouldSuppressDragSwap(state, [1, 2, 3], false, 1100, 205, 202)).toBe(true)
    expect(shouldSuppressDragSwap(state, [1, 2, 3], false, 1300, 230, 200)).toBe(false)
    expect(shouldSuppressDragSwap(state, [2, 3, 1], true, 1050, 205, 202)).toBe(true)
    expect(shouldSuppressDragSwap(state, [2, 3, 1], true, 1150, 220, 202)).toBe(false)
  })
})
