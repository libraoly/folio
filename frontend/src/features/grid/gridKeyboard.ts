import type { AssetDTO } from '@/stores'
import type { JustifiedLayoutResult, LayoutRow } from './justifiedLayout'

export interface GridViewportBounds {
  top: number
  bottom: number
}

export interface GridKeyboardDeps {
  isLightboxOpen: () => boolean
  getPrimarySelectedId: () => number | null
  getAssets: () => readonly AssetDTO[]
  getLayout: () => JustifiedLayoutResult
  getViewportBounds?: () => GridViewportBounds | null
  onSelectSingle: (id: number | null) => void
  onExtendRange?: (targetId: number) => void
  onOpenLightbox?: (id: number) => void
  canReorder?: () => boolean
  onNudgeOrder?: (delta: -1 | 1) => void
  ensureRowVisible: (targetId: number) => void
  focusTile?: (targetId: number) => void
}

function findRowForAsset(
  rows: readonly LayoutRow[],
  assetId: number,
): { index: number; row: LayoutRow; center: number } | null {
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]
    const found = row.items.find((item) => item.id === assetId)
    if (found) {
      return { index: r, row, center: found.left + found.width / 2 }
    }
  }
  return null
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
  key: string,
): number | null {
  if (assets.length === 0) {
    return null
  }
  const pickFromEnd = key === 'ArrowLeft' || key === 'ArrowUp'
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

export function createGridKeyDownHandler(deps: GridKeyboardDeps) {
  return (e: KeyboardEvent) => {
    if (deps.isLightboxOpen() || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey) {
      return
    }
    if (e.altKey && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
      return
    }
    const target = e.target
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return
    }
    if (document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) {
      return
    }

    const selectedId = deps.getPrimarySelectedId()
    if ((e.code === 'Space' || e.key === ' ' || e.key === 'Enter') && !e.shiftKey && selectedId !== null) {
      const isOtherInteractive =
        target instanceof HTMLElement &&
        target.dataset.photoTile !== 'true' &&
        Boolean(
          target.closest("button, a, summary, [role='button'], [role='radio'], [role='switch'], [role='menuitem']"),
        )
      if (!isOtherInteractive) {
        e.preventDefault()
        if (!e.repeat) {
          deps.onOpenLightbox?.(selectedId)
        }
        return
      }
    }

    if (e.key === 'Escape' && !e.shiftKey) {
      if (selectedId !== null) {
        e.preventDefault()
        deps.onSelectSingle(null)
      }
      return
    }

    if (
      e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      deps.canReorder?.() &&
      selectedId !== null
    ) {
      e.preventDefault()
      if (!e.repeat) {
        deps.onNudgeOrder?.(e.key === 'ArrowRight' ? 1 : -1)
      }
      return
    }

    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
      return
    }

    const currentAssets = deps.getAssets()
    if (currentAssets.length === 0) {
      return
    }

    const rows = deps.getLayout().rows
    const bounds = deps.getViewportBounds?.() ?? null
    const selectedRowInfo = selectedId !== null ? findRowForAsset(rows, selectedId) : null
    let nextId: number | null = null

    if (selectedId === null) {
      nextId = pickViewportEntryId(rows, currentAssets, bounds, e.key)
    } else if (!e.shiftKey && bounds && (!selectedRowInfo || !isRowInViewport(selectedRowInfo.row, bounds))) {
      nextId = pickViewportEntryId(rows, currentAssets, bounds, e.key)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const currentIndex = currentAssets.findIndex((a) => a.id === selectedId)
      if (currentIndex === -1) {
        nextId = pickViewportEntryId(rows, currentAssets, bounds, e.key)
      } else {
        const delta = e.key === 'ArrowRight' ? 1 : -1
        const nextIndex = Math.max(0, Math.min(currentAssets.length - 1, currentIndex + delta))
        nextId = currentAssets[nextIndex].id
      }
    } else {
      const rowInfo = selectedRowInfo
      if (!rowInfo) {
        nextId = pickViewportEntryId(rows, currentAssets, bounds, e.key)
      } else {
        const targetRowIdx = e.key === 'ArrowDown' ? rowInfo.index + 1 : rowInfo.index - 1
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

    e.preventDefault()
    if (nextId !== null && nextId !== selectedId) {
      if (e.shiftKey && deps.onExtendRange) {
        deps.onExtendRange(nextId)
      } else {
        deps.onSelectSingle(nextId)
      }
      deps.ensureRowVisible(nextId)
      deps.focusTile?.(nextId)
    }
  }
}
