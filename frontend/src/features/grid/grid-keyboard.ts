import type { AssetDTO } from '@/stores'
import type { JustifiedLayoutResult, LayoutRow } from './justified-layout'

export interface GridViewportBounds {
  top: number
  bottom: number
}

export type GridMoveDirection = 'left' | 'right' | 'up' | 'down' | 'home' | 'end' | 'pageUp' | 'pageDown'

export interface GridKeyboardDeps {
  isLightboxOpen: () => boolean
  getPrimarySelectedId: () => number | null
  getAssets: () => readonly AssetDTO[]
  getLayout: () => JustifiedLayoutResult
  getViewportBounds?: () => GridViewportBounds | null
  onSelectSingle: (id: number | null) => void
  onExtendRange?: (targetId: number) => void
  onOpenLightbox?: (id: number, options?: { fromSpaceKey?: boolean }) => void
  canReorder?: () => boolean
  onNudgeOrder?: (delta: -1 | 1) => void
  ensureRowVisible: (targetId: number) => void
  focusTile?: (targetId: number) => void
}

function findRowForAsset(
  layout: JustifiedLayoutResult,
  assetId: number,
): { index: number; row: LayoutRow; center: number } | null {
  const rowIdx = layout.rowIndexById.get(assetId)
  if (rowIdx === undefined) {
    return null
  }
  const row = layout.rows[rowIdx]
  if (!row) {
    return null
  }
  const found = row.items.find((item) => item.id === assetId)
  if (!found) {
    return null
  }
  return { index: rowIdx, row, center: found.left + found.width / 2 }
}

function isRowInViewport(row: LayoutRow, bounds: GridViewportBounds): boolean {
  return row.top + row.height > bounds.top && row.top < bounds.bottom
}

function resolveVisibleViewportRows(rows: readonly LayoutRow[], bounds: GridViewportBounds): LayoutRow[] {
  if (bounds.bottom <= bounds.top) {
    return []
  }
  const fullRows: LayoutRow[] = []
  const majorityRows: LayoutRow[] = []
  const intersectingRows: LayoutRow[] = []

  for (const row of rows) {
    if (row.items.length === 0) {
      continue
    }
    const rowBottom = row.top + row.height
    if (rowBottom <= bounds.top || row.top >= bounds.bottom) {
      continue
    }
    intersectingRows.push(row)
    if (row.top >= bounds.top && rowBottom <= bounds.bottom) {
      fullRows.push(row)
      continue
    }
    const visibleHeight = Math.min(bounds.bottom, rowBottom) - Math.max(bounds.top, row.top)
    if (row.height > 0 && visibleHeight >= row.height * 0.5) {
      majorityRows.push(row)
    }
  }

  if (fullRows.length > 0) {
    return fullRows
  }
  if (majorityRows.length > 0) {
    return majorityRows
  }
  return intersectingRows
}

function pickViewportEntryId(
  rows: readonly LayoutRow[],
  assets: readonly AssetDTO[],
  bounds: GridViewportBounds | null,
  dir: GridMoveDirection,
): number | null {
  if (assets.length === 0) {
    return null
  }
  if (dir === 'home' || dir === 'up' || dir === 'down') {
    const pickFromEnd = dir === 'up'
    if (bounds) {
      const visibleRows = resolveVisibleViewportRows(rows, bounds)
      if (visibleRows.length > 0) {
        if (pickFromEnd) {
          const lastRow = visibleRows[visibleRows.length - 1]
          return lastRow.items[lastRow.items.length - 1]?.id ?? null
        }
        return visibleRows[0].items[0]?.id ?? null
      }
    }
    return pickFromEnd ? assets[assets.length - 1].id : assets[0].id
  }
  const pickFromEnd = dir === 'left' || dir === 'end' || dir === 'pageUp'
  if (bounds) {
    const visibleRows = resolveVisibleViewportRows(rows, bounds)
    if (visibleRows.length > 0) {
      if (pickFromEnd) {
        const lastRow = visibleRows[visibleRows.length - 1]
        return lastRow.items[lastRow.items.length - 1]?.id ?? null
      }
      return visibleRows[0].items[0]?.id ?? null
    }
  }
  return pickFromEnd ? assets[assets.length - 1].id : assets[0].id
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.isContentEditable) {
    return true
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function isNonTileInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.dataset.photoTile === 'true') {
    return false
  }
  return Boolean(
    target.closest("button, a, summary, [role='button'], [role='radio'], [role='switch'], [role='menuitem']"),
  )
}

export interface GridKeyboardActions {
  move: (dir: GridMoveDirection, extend: boolean) => void
  openLightbox: (e: KeyboardEvent) => void
  nudge: (delta: -1 | 1) => void
  clearSelection: () => void
}

export function createGridKeyboardActions(deps: GridKeyboardDeps): GridKeyboardActions {
  const move = (dir: GridMoveDirection, extend: boolean) => {
    if (deps.isLightboxOpen()) {
      return
    }
    const currentAssets = deps.getAssets()
    if (currentAssets.length === 0) {
      return
    }

    const selectedId = deps.getPrimarySelectedId()
    const currentLayout = deps.getLayout()
    const rows = currentLayout.rows
    const bounds = deps.getViewportBounds?.() ?? null
    const selectedRowInfo = selectedId !== null ? findRowForAsset(currentLayout, selectedId) : null
    let nextId: number | null = null

    if (dir === 'home') {
      nextId = currentAssets[0].id
    } else if (dir === 'end') {
      nextId = currentAssets[currentAssets.length - 1].id
    } else if (selectedId === null) {
      nextId = pickViewportEntryId(rows, currentAssets, bounds, dir)
    } else if (!extend && bounds && (!selectedRowInfo || !isRowInViewport(selectedRowInfo.row, bounds))) {
      nextId = pickViewportEntryId(rows, currentAssets, bounds, dir)
    } else if (dir === 'left' || dir === 'right') {
      const currentIndex = currentAssets.findIndex((a) => a.id === selectedId)
      if (currentIndex === -1) {
        nextId = pickViewportEntryId(rows, currentAssets, bounds, dir)
      } else {
        const delta = dir === 'right' ? 1 : -1
        const nextIndex = Math.max(0, Math.min(currentAssets.length - 1, currentIndex + delta))
        nextId = currentAssets[nextIndex].id
      }
    } else if (dir === 'pageUp' || dir === 'pageDown') {
      if (rows.length > 0) {
        let anchorRowIdx = selectedRowInfo?.index ?? -1
        let anchorCenter = selectedRowInfo?.center ?? 0
        if (anchorRowIdx < 0) {
          const visible = bounds ? resolveVisibleViewportRows(rows, bounds) : []
          const fallbackRow =
            visible.length > 0 ? (dir === 'pageDown' ? visible[0] : visible[visible.length - 1]) : rows[0]
          anchorRowIdx = Math.max(0, rows.indexOf(fallbackRow))
          const firstItem = fallbackRow.items[0]
          anchorCenter = firstItem ? firstItem.left + firstItem.width / 2 : 0
        }
        const anchorRow = rows[anchorRowIdx]
        const stepPx = Math.max(200, bounds && bounds.bottom > bounds.top ? (bounds.bottom - bounds.top) * 0.85 : 600)
        const targetY = anchorRow.top + (dir === 'pageDown' ? stepPx : -stepPx)
        let targetRowIdx = anchorRowIdx
        if (dir === 'pageDown') {
          targetRowIdx = Math.min(rows.length - 1, anchorRowIdx + 1)
          while (targetRowIdx < rows.length - 1 && rows[targetRowIdx].top < targetY) {
            targetRowIdx += 1
          }
        } else {
          targetRowIdx = Math.max(0, anchorRowIdx - 1)
          while (targetRowIdx > 0 && rows[targetRowIdx].top > targetY) {
            targetRowIdx -= 1
          }
        }
        const candidateRow = rows[targetRowIdx]?.items ?? []
        let best = candidateRow[0]
        let bestDist = Infinity
        for (const cand of candidateRow) {
          const dist = Math.abs(cand.left + cand.width / 2 - anchorCenter)
          if (dist < bestDist) {
            bestDist = dist
            best = cand
          }
        }
        if (best) {
          nextId = best.id
        }
      }
    } else {
      const rowInfo = selectedRowInfo
      if (!rowInfo) {
        nextId = pickViewportEntryId(rows, currentAssets, bounds, dir)
      } else {
        const targetRowIdx = dir === 'down' ? rowInfo.index + 1 : rowInfo.index - 1
        if (targetRowIdx >= 0 && targetRowIdx < rows.length) {
          const candidateRow = rows[targetRowIdx].items
          let best = candidateRow[0]
          let bestDist = Infinity
          for (const cand of candidateRow) {
            const dist = Math.abs(cand.left + cand.width / 2 - rowInfo.center)
            if (dist < bestDist) {
              bestDist = dist
              best = cand
            }
          }
          if (best) {
            nextId = best.id
          }
        }
      }
    }

    if (nextId !== null && nextId !== selectedId) {
      if (extend && deps.onExtendRange) {
        deps.onExtendRange(nextId)
      } else {
        deps.onSelectSingle(nextId)
      }
      deps.ensureRowVisible(nextId)
      deps.focusTile?.(nextId)
    }
  }

  const openLightbox = (e: KeyboardEvent) => {
    if (e.repeat || deps.isLightboxOpen()) {
      return
    }
    const selectedId = deps.getPrimarySelectedId()
    if (selectedId === null) {
      return
    }
    if (isEditableKeyboardTarget(e.target) || isNonTileInteractiveTarget(e.target)) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (e.code === 'Space' || e.key === ' ') {
      deps.onOpenLightbox?.(selectedId, { fromSpaceKey: true })
    } else {
      deps.onOpenLightbox?.(selectedId)
    }
  }

  const nudge = (delta: -1 | 1) => {
    if (deps.isLightboxOpen() || !deps.canReorder?.() || deps.getPrimarySelectedId() === null) {
      return
    }
    deps.onNudgeOrder?.(delta)
  }

  const clearSelection = () => {
    if (deps.isLightboxOpen() || deps.getPrimarySelectedId() === null) {
      return
    }
    deps.onSelectSingle(null)
  }

  return {
    move,
    openLightbox,
    nudge,
    clearSelection,
  }
}
