import type { AssetDTO } from '@/stores'
import type { JustifiedLayoutResult } from './justifiedLayout'

export interface GridKeyboardDeps {
  isLightboxOpen: () => boolean
  getPrimarySelectedId: () => number | null
  getAssets: () => readonly AssetDTO[]
  getLayout: () => JustifiedLayoutResult
  onSelectSingle: (id: number | null) => void
  onExtendRange?: (targetId: number) => void
  onOpenLightbox?: (id: number) => void
  ensureRowVisible: (targetId: number) => void
}

export function createGridKeyDownHandler(deps: GridKeyboardDeps) {
  return (e: KeyboardEvent) => {
    if (deps.isLightboxOpen() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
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
    if ((e.key === 'Enter' || e.key === ' ') && !e.shiftKey && selectedId !== null) {
      const isOtherInteractive =
        target instanceof HTMLElement &&
        target.dataset.photoTile !== 'true' &&
        Boolean(
          target.closest("button, a, summary, [role='button'], [role='radio'], [role='switch'], [role='menuitem']"),
        )
      if (!isOtherInteractive) {
        e.preventDefault()
        deps.onOpenLightbox?.(selectedId)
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

    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
      return
    }

    const currentAssets = deps.getAssets()
    if (currentAssets.length === 0) {
      return
    }

    let nextId: number | null = null

    if (selectedId === null) {
      nextId =
        e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? currentAssets[currentAssets.length - 1].id : currentAssets[0].id
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const currentIndex = currentAssets.findIndex((a) => a.id === selectedId)
      if (currentIndex === -1) {
        nextId = currentAssets[0].id
      } else {
        const delta = e.key === 'ArrowRight' ? 1 : -1
        const nextIndex = Math.max(0, Math.min(currentAssets.length - 1, currentIndex + delta))
        nextId = currentAssets[nextIndex].id
      }
    } else {
      const rows = deps.getLayout().rows
      let currentRowIdx = -1
      let currentCenter = 0
      for (let r = 0; r < rows.length; r += 1) {
        const found = rows[r].items.find((item) => item.id === selectedId)
        if (found) {
          currentRowIdx = r
          currentCenter = found.left + found.width / 2
          break
        }
      }
      if (currentRowIdx === -1) {
        nextId = currentAssets[0].id
      } else {
        const targetRowIdx = e.key === 'ArrowDown' ? currentRowIdx + 1 : currentRowIdx - 1
        if (targetRowIdx >= 0 && targetRowIdx < rows.length) {
          const candidateRow = rows[targetRowIdx].items
          let best = candidateRow[0]
          let bestDist = Infinity
          for (const cand of candidateRow) {
            const dist = Math.abs(cand.left + cand.width / 2 - currentCenter)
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
    }
  }
}
