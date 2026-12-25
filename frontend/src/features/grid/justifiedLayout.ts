export interface LayoutInputItem {
  id: number
  width: number
  height: number
}

export interface LayoutTile {
  itemIndex: number
  id: number
  left: number
  width: number
  height: number
}

export interface LayoutRow {
  index: number
  top: number
  height: number
  items: LayoutTile[]
}

export interface JustifiedLayoutOptions {
  containerWidth: number
  targetRowHeight: number
  gap?: number
  padding?: number
  paddingTop?: number
}

export interface JustifiedLayoutResult {
  rows: LayoutRow[]
  rowIndexById: Map<number, number>
  totalHeight: number
}

import {
  clampTargetRowHeight,
  DEFAULT_TARGET_ROW_HEIGHT,
  DENSITY_STEP_RATIO,
  MAX_TARGET_ROW_HEIGHT,
  MIN_TARGET_ROW_HEIGHT,
  stepTargetRowHeightFallback,
} from '@/lib/density'

export {
  clampTargetRowHeight,
  DEFAULT_TARGET_ROW_HEIGHT,
  DENSITY_STEP_RATIO,
  MAX_TARGET_ROW_HEIGHT,
  MIN_TARGET_ROW_HEIGHT,
  stepTargetRowHeightFallback,
}

const DEFAULT_ASPECT = 4 / 3
const MIN_ASPECT = 0.35
const MAX_ASPECT = 3.5

export interface ResolveDensityStepOptions {
  containerWidth: number
  currentTargetRowHeight: number
  direction: -1 | 1
  sampleStartIndex?: number
  gap?: number
  padding?: number
  minRowHeight?: number
  maxRowHeight?: number
}

function normalizedAspect(item: LayoutInputItem): number {
  if (item.width <= 0 || item.height <= 0) {
    return DEFAULT_ASPECT
  }
  const raw = item.width / item.height
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, raw))
}

export function computeJustifiedLayout(
  items: readonly LayoutInputItem[],
  options: JustifiedLayoutOptions,
): JustifiedLayoutResult {
  const padding = options.padding ?? 12
  const paddingTop = options.paddingTop ?? padding
  const gap = options.gap ?? 6
  const innerWidth = Math.max(120, options.containerWidth - padding * 2)
  const targetH = Math.max(80, options.targetRowHeight)

  if (items.length === 0) {
    return { rows: [], rowIndexById: new Map(), totalHeight: paddingTop + padding }
  }

  const rows: LayoutRow[] = []
  const rowIndexById = new Map<number, number>()
  let cursorY = paddingTop
  const pending: Array<{ itemIndex: number; id: number; aspect: number }> = []
  let aspectSum = 0

  const commitRow = (justify: boolean) => {
    if (pending.length === 0) {
      return
    }

    const totalGaps = gap * (pending.length - 1)
    const naturalWidth = aspectSum * targetH + totalGaps
    const availableForPhotos = Math.max(40, innerWidth - totalGaps)

    let rowHeight: number
    if (justify || naturalWidth > innerWidth) {
      rowHeight = Math.round(availableForPhotos / aspectSum)
      rowHeight = Math.max(40, rowHeight)
    } else {
      const prevRowHeight = rows.length > 0 ? rows[rows.length - 1].height : targetH
      rowHeight = Math.round(Math.min(targetH, prevRowHeight))
    }

    const rowIndex = rows.length
    const tiles: LayoutTile[] = []
    let cursorX = padding
    const justifyRightEdge = justify || naturalWidth > innerWidth

    for (let i = 0; i < pending.length; i += 1) {
      const entry = pending[i]
      const isLast = i === pending.length - 1
      let tileWidth = Math.max(1, Math.round(entry.aspect * rowHeight))
      if (isLast && justifyRightEdge) {
        const remaining = padding + innerWidth - cursorX
        if (remaining > 0) {
          tileWidth = remaining
        }
      }

      rowIndexById.set(entry.id, rowIndex)
      tiles.push({
        itemIndex: entry.itemIndex,
        id: entry.id,
        left: cursorX,
        width: tileWidth,
        height: rowHeight,
      })
      cursorX += tileWidth + gap
    }

    rows.push({
      index: rowIndex,
      top: cursorY,
      height: rowHeight,
      items: tiles,
    })
    cursorY += rowHeight + gap
    pending.length = 0
    aspectSum = 0
  }

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    const aspect = normalizedAspect(item)
    const nextAspectSum = aspectSum + aspect
    const nextNaturalWidth = nextAspectSum * targetH + gap * pending.length

    if (pending.length > 0 && nextNaturalWidth > innerWidth) {
      const prevGapTotal = gap * (pending.length - 1)
      const prevNaturalWidth = aspectSum * targetH + prevGapTotal
      const errBefore = Math.abs(innerWidth - prevNaturalWidth)
      const errWith = Math.abs(nextNaturalWidth - innerWidth)

      // Pull this photo into the current row when doing so lands closer to targetRowHeight.
      if (errWith < errBefore) {
        pending.push({ itemIndex: i, id: item.id, aspect })
        aspectSum = nextAspectSum
        commitRow(true)
        continue
      }

      commitRow(true)
      pending.push({ itemIndex: i, id: item.id, aspect })
      aspectSum = aspect
    } else {
      pending.push({ itemIndex: i, id: item.id, aspect })
      aspectSum = nextAspectSum
    }
  }

  commitRow(false)

  const totalHeight = Math.max(paddingTop + padding, cursorY - gap + padding)
  return { rows, rowIndexById, totalHeight }
}

export function getVisibleRowRange(
  rows: readonly LayoutRow[],
  scrollTop: number,
  viewportHeight: number,
  overscanTopPx = 600,
  overscanBottomPx = overscanTopPx,
): { start: number; end: number } {
  if (rows.length === 0 || viewportHeight <= 0) {
    return { start: 0, end: 0 }
  }

  const minTop = Math.max(0, scrollTop - overscanTopPx)
  const maxBottom = scrollTop + viewportHeight + overscanBottomPx

  let lo = 0
  let hi = rows.length - 1
  let start = rows.length
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const row = rows[mid]
    if (row.top + row.height >= minTop) {
      start = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }

  if (start >= rows.length) {
    return { start: 0, end: 0 }
  }

  lo = start
  hi = rows.length - 1
  let end = start
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const row = rows[mid]
    if (row.top <= maxBottom) {
      end = mid + 1
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  return { start, end }
}

interface RowSummary {
  sig: string
  median: number
  singleRow: boolean
}

function summarizeRows(rows: readonly LayoutRow[]): RowSummary {
  if (rows.length === 0) {
    return { sig: '', median: 0, singleRow: true }
  }
  if (rows.length === 1) {
    return {
      sig: `1:${rows[0].items.length}:${rows[0].height}`,
      median: rows[0].height,
      singleRow: true,
    }
  }
  // Exclude the final row because an incomplete trailing row stays capped and distorts step checks.
  const evaluated = rows.slice(0, Math.min(6, rows.length - 1))
  const sig = evaluated.map((r) => `${r.items.length}:${r.height}`).join('|')
  const heights = evaluated.map((r) => r.height).sort((a, b) => a - b)
  return {
    sig,
    median: heights[Math.floor(heights.length / 2)] ?? 0,
    singleRow: false,
  }
}

export function resolveNextTargetRowHeight(
  items: readonly LayoutInputItem[],
  options: ResolveDensityStepOptions,
): number {
  const minH = options.minRowHeight ?? MIN_TARGET_ROW_HEIGHT
  const maxH = options.maxRowHeight ?? MAX_TARGET_ROW_HEIGHT
  const gap = options.gap ?? 6
  const padding = options.padding ?? 12
  const cur = clampTargetRowHeight(options.currentTargetRowHeight, minH, maxH)

  if (items.length === 0) {
    const next = options.direction > 0 ? cur * DENSITY_STEP_RATIO : cur / DENSITY_STEP_RATIO
    return clampTargetRowHeight(next, minH, maxH)
  }

  const startIdx = Math.max(0, Math.min(items.length - 1, options.sampleStartIndex ?? 0))
  const sample = items.slice(startIdx, startIdx + 48)
  const baseLayout = computeJustifiedLayout(sample, {
    containerWidth: options.containerWidth,
    targetRowHeight: cur,
    gap,
    padding,
  })
  const base = summarizeRows(baseLayout.rows)
  const startH = base.singleRow ? cur : clampTargetRowHeight(base.median || cur, minH, maxH)
  let probe = startH

  const isStrictlyMonotonic = (candidate: number): boolean =>
    options.direction > 0 ? candidate > cur : candidate < cur

  for (let iter = 0; iter < 48; iter += 1) {
    const prevProbe = probe
    const factor = iter === 0 ? DENSITY_STEP_RATIO : 1.06
    probe =
      options.direction > 0
        ? Math.min(maxH, Math.max(probe + 8, Math.round(probe * factor)))
        : Math.max(minH, Math.min(probe - 8, Math.round(probe / factor)))

    const candLayout = computeJustifiedLayout(sample, {
      containerWidth: options.containerWidth,
      targetRowHeight: probe,
      gap,
      padding,
    })
    const cand = summarizeRows(candLayout.rows)

    if (cand.sig !== base.sig) {
      if (cand.singleRow) {
        if (cand.median > 0 && cand.median < probe) {
          const snapped = clampTargetRowHeight(cand.median, minH, maxH)
          if (isStrictlyMonotonic(snapped)) {
            const check = summarizeRows(
              computeJustifiedLayout(sample, {
                containerWidth: options.containerWidth,
                targetRowHeight: snapped,
                gap,
                padding,
              }).rows,
            )
            if (check.sig === cand.sig) {
              return snapped
            }
          }
        }
        if (isStrictlyMonotonic(probe)) {
          return probe
        }
      } else {
        const snapped = clampTargetRowHeight(cand.median || probe, minH, maxH)
        if (isStrictlyMonotonic(snapped)) {
          const check = summarizeRows(
            computeJustifiedLayout(sample, {
              containerWidth: options.containerWidth,
              targetRowHeight: snapped,
              gap,
              padding,
            }).rows,
          )
          if (check.sig === cand.sig) {
            return snapped
          }
        }
        if (isStrictlyMonotonic(probe)) {
          return probe
        }
      }
    }

    if (probe === prevProbe || (options.direction > 0 && probe >= maxH) || (options.direction < 0 && probe <= minH)) {
      return cur
    }
  }

  return cur
}
