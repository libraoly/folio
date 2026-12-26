import { areOrdersEqual } from '@/lib/collection-order'
import type { JustifiedLayoutResult, LayoutRow, LayoutTile } from './justified-layout'

export interface DragDropTarget {
  targetIndex: number
  targetRowIndex: number
}

export interface DragSwapHysteresisState {
  prevOrder: readonly number[] | null
  lastSwapAt: number
  lastSwapX: number
  lastSwapY: number
}

const REVERSAL_COOLDOWN_MS = 220
const REVERSAL_TRAVEL_PX = 18
const CROSS_ROW_COOLDOWN_MS = 100
const CROSS_ROW_TRAVEL_PX = 14

function resolveRowAtY(rows: readonly LayoutRow[], pointerY: number): LayoutRow | null {
  if (rows.length === 0) {
    return null
  }
  if (pointerY <= rows[0].top + rows[0].height) {
    return rows[0]
  }
  const last = rows[rows.length - 1]
  if (pointerY >= last.top) {
    return last
  }

  let lo = 0
  let hi = rows.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const row = rows[mid]
    if (pointerY < row.top) {
      hi = mid - 1
    } else if (pointerY > row.top + row.height) {
      lo = mid + 1
    } else {
      return row
    }
  }

  // Pointer is in a vertical gutter between rows[hi] and rows[lo].
  const upper = hi >= 0 ? rows[hi] : null
  const lower = lo < rows.length ? rows[lo] : null
  if (!upper) {
    return lower
  }
  if (!lower) {
    return upper
  }
  const distUpper = Math.abs(pointerY - (upper.top + upper.height))
  const distLower = Math.abs(lower.top - pointerY)
  return distUpper <= distLower ? upper : lower
}

export function findJustifiedDropTarget(
  layout: JustifiedLayoutResult,
  orderedIds: readonly number[],
  draggedIds: ReadonlySet<number>,
  pointerX: number,
  pointerY: number,
): DragDropTarget | null {
  const row = resolveRowAtY(layout.rows, pointerY)
  if (!row || row.items.length === 0) {
    return null
  }

  for (const tile of row.items) {
    if (draggedIds.has(tile.id) && pointerX >= tile.left && pointerX <= tile.left + tile.width) {
      return null
    }
  }

  const nonDragged: LayoutTile[] = []
  for (const tile of row.items) {
    if (!draggedIds.has(tile.id)) {
      nonDragged.push(tile)
    }
  }
  if (nonDragged.length === 0) {
    return null
  }

  let hoveredTile: LayoutTile | null = null
  for (const tile of nonDragged) {
    if (pointerX >= tile.left && pointerX <= tile.left + tile.width) {
      hoveredTile = tile
      break
    }
  }
  if (!hoveredTile) {
    let bestDist = Infinity
    for (const tile of nonDragged) {
      const center = tile.left + tile.width / 2
      const dist = Math.abs(pointerX - center)
      if (dist < bestDist) {
        bestDist = dist
        hoveredTile = tile
      }
    }
  }
  if (!hoveredTile) {
    return null
  }

  let remainingIndex = 0
  for (let i = 0; i < hoveredTile.itemIndex && i < orderedIds.length; i += 1) {
    if (!draggedIds.has(orderedIds[i])) {
      remainingIndex += 1
    }
  }

  const insertAfter = pointerX >= hoveredTile.left + hoveredTile.width / 2
  return {
    targetIndex: insertAfter ? remainingIndex + 1 : remainingIndex,
    targetRowIndex: row.index,
  }
}

export function shouldSuppressDragSwap(
  state: DragSwapHysteresisState,
  nextOrder: readonly number[],
  isCrossRow: boolean,
  now: number,
  clientX: number,
  clientY: number,
): boolean {
  const travel = Math.hypot(clientX - state.lastSwapX, clientY - state.lastSwapY)
  if (state.prevOrder !== null && areOrdersEqual(nextOrder, state.prevOrder)) {
    if (now - state.lastSwapAt < REVERSAL_COOLDOWN_MS || travel < REVERSAL_TRAVEL_PX) {
      return true
    }
  }
  if (isCrossRow && state.lastSwapAt > 0) {
    if (now - state.lastSwapAt < CROSS_ROW_COOLDOWN_MS && travel < CROSS_ROW_TRAVEL_PX) {
      return true
    }
  }
  return false
}
