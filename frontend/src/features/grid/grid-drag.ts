import { createSignal, untrack } from 'solid-js'
import { areOrdersEqual, moveAssetsToIndex } from '@/lib/collection-order'
import type { AssetDTO } from '@/stores'
import { findJustifiedDropTarget, shouldSuppressDragSwap, type DragSwapHysteresisState } from './grid-drag-geometry'
import type { PendingFlip, VisualTileRect } from './grid-flip'
import type { JustifiedLayoutResult } from './justified-layout'
import { buildThumbUrl } from '@/lib/thumb-cache'

const DRAG_ACTIVATION_PX = 6
const AUTO_SCROLL_EDGE_PX = 56
const AUTO_SCROLL_MAX_PX_PER_FRAME = 18

export interface DragGhostState {
  asset: AssetDTO
  count: number
  width: number
  height: number
  initialX: number
  initialY: number
  thumbUrl: string
}

export interface GridDragFlipAdapter {
  captureVisualRects: () => Map<string, VisualTileRect>
  cancelActiveFlip: () => void
  setPendingFlip: (next: PendingFlip | null) => void
  setLayoutMode: (mode: 'idle' | 'reflow' | 'swap') => void
  scheduleIdleReset: () => void
  bumpFlipSeq: () => void
}

export interface GridDragControllerDeps {
  canReorder: () => boolean
  getScrollEl: () => HTMLDivElement | undefined
  getTopInset: () => number
  getBottomInset: () => number
  getAssets: () => readonly AssetDTO[]
  getSelectedIds: () => ReadonlySet<number>
  getLayout: () => JustifiedLayoutResult
  getThumbEpoch: () => number
  getFlip: () => GridDragFlipAdapter | undefined
  commitScrollTop: (top: number) => void
  onReorderAssets?: (orderedIds: number[]) => void
  onDraggingChange?: (dragging: boolean) => void
}

const EMPTY_ID_SET: ReadonlySet<number> = new Set()

export function createGridDragController(deps: GridDragControllerDeps) {
  const [previewAssets, setPreviewAssets] = createSignal<AssetDTO[] | null>(null)
  const [draggingIds, setDraggingIds] = createSignal<ReadonlySet<number>>(EMPTY_ID_SET)
  const [ghost, setGhost] = createSignal<DragGhostState | null>(null)

  let ghostEl: HTMLDivElement | undefined
  let activeDrag: {
    pointerId: number
    assetId: number
    tileEl: HTMLElement
    startX: number
    startY: number
    offsetX: number
    offsetY: number
    tileWidth: number
    tileHeight: number
    lastClientX: number
    lastClientY: number
    activated: boolean
    draggedIds: Set<number>
    draggedUuids: Set<string>
    baselineIds: number[]
    scrollRect: DOMRect | null
    lastRowIndex: number
    lastTargetIndex: number
    hysteresis: DragSwapHysteresisState
  } | null = null

  let autoScrollRaf: number | null = null
  let suppressClickTimer: ReturnType<typeof setTimeout> | undefined

  const stopAutoScroll = () => {
    if (autoScrollRaf !== null) {
      window.cancelAnimationFrame(autoScrollRaf)
      autoScrollRaf = null
    }
  }

  const suppressNextClick = () => {
    if (suppressClickTimer !== undefined) {
      clearTimeout(suppressClickTimer)
    }
    const handler = (ev: MouseEvent) => {
      ev.preventDefault()
      ev.stopPropagation()
      window.removeEventListener('click', handler, true)
      if (suppressClickTimer !== undefined) {
        clearTimeout(suppressClickTimer)
        suppressClickTimer = undefined
      }
    }
    window.addEventListener('click', handler, true)
    suppressClickTimer = setTimeout(() => {
      suppressClickTimer = undefined
      window.removeEventListener('click', handler, true)
    }, 80)
  }

  const detachWindowListeners = () => {
    window.removeEventListener('pointermove', handlePointerMove)
    window.removeEventListener('pointerup', handlePointerUp)
    window.removeEventListener('pointercancel', handlePointerCancel)
    window.removeEventListener('blur', handleWindowBlur)
    window.removeEventListener('keydown', handleCaptureKeyDown, true)
  }

  const clearDragState = () => {
    stopAutoScroll()
    detachWindowListeners()
    const drag = activeDrag
    activeDrag = null
    if (drag?.activated) {
      try {
        if (drag.tileEl.hasPointerCapture?.(drag.pointerId)) {
          drag.tileEl.releasePointerCapture(drag.pointerId)
        }
      } catch {
        // Ignore pointer capture release errors on unmounted elements.
      }
      setDraggingIds(EMPTY_ID_SET)
      setGhost(null)
      deps.onDraggingChange?.(false)
    }
  }

  const applySwapPreview = (nextAssets: AssetDTO[], skipUuids: ReadonlySet<string>) => {
    const scrollEl = deps.getScrollEl()
    const flip = deps.getFlip()
    if (!scrollEl || !flip) {
      setPreviewAssets(nextAssets)
      return
    }
    const rects = flip.captureVisualRects()
    flip.cancelActiveFlip()
    flip.setPendingFlip({
      rects,
      anchorState: null,
      targetScrollTop: scrollEl.scrollTop,
      fadeNewTiles: false,
      skipUuids,
    })
    flip.setLayoutMode('reflow')
    flip.scheduleIdleReset()
    setPreviewAssets(nextAssets)
    flip.bumpFlipSeq()
  }

  const isInAutoScrollZone = (rect: DOMRect, clientY: number): boolean =>
    clientY < rect.top + deps.getTopInset() + AUTO_SCROLL_EDGE_PX ||
    clientY > rect.bottom - deps.getBottomInset() - AUTO_SCROLL_EDGE_PX

  const updateDropPosition = (clientX: number, clientY: number) => {
    const drag = activeDrag
    const scrollEl = deps.getScrollEl()
    if (!drag || !drag.activated || !scrollEl) {
      return
    }

    const scrollRect = drag.scrollRect ?? (drag.scrollRect = scrollEl.getBoundingClientRect())
    const pointerX = clientX - scrollRect.left + scrollEl.scrollLeft
    const pointerY = clientY - scrollRect.top + scrollEl.scrollTop
    const currentAssets = untrack(previewAssets) ?? untrack(deps.getAssets)
    const currentIds = currentAssets.map((a) => a.id)

    const drop = findJustifiedDropTarget(untrack(deps.getLayout), currentIds, drag.draggedIds, pointerX, pointerY)
    if (!drop) {
      return
    }
    if (drop.targetIndex === drag.lastTargetIndex) {
      return
    }

    const nextIds = moveAssetsToIndex(currentIds, drag.draggedIds, drop.targetIndex)
    if (areOrdersEqual(nextIds, currentIds)) {
      drag.lastTargetIndex = drop.targetIndex
      return
    }

    const now = performance.now()
    const isCrossRow = drag.lastRowIndex !== -1 && drop.targetRowIndex !== drag.lastRowIndex
    if (shouldSuppressDragSwap(drag.hysteresis, nextIds, isCrossRow, now, clientX, clientY)) {
      return
    }

    const byId = new Map(currentAssets.map((a) => [a.id, a]))
    const nextAssets: AssetDTO[] = []
    for (const id of nextIds) {
      const item = byId.get(id)
      if (item) {
        nextAssets.push(item)
      }
    }

    drag.hysteresis = {
      prevOrder: currentIds,
      lastSwapAt: now,
      lastSwapX: clientX,
      lastSwapY: clientY,
    }
    drag.lastRowIndex = drop.targetRowIndex
    drag.lastTargetIndex = drop.targetIndex
    applySwapPreview(nextAssets, drag.draggedUuids)
  }

  const stepAutoScroll = () => {
    autoScrollRaf = null
    const drag = activeDrag
    const scrollEl = deps.getScrollEl()
    if (!drag || !drag.activated || !scrollEl) {
      return
    }
    const rect = drag.scrollRect ?? (drag.scrollRect = scrollEl.getBoundingClientRect())
    const topZoneEnd = rect.top + deps.getTopInset() + AUTO_SCROLL_EDGE_PX
    const bottomZoneStart = rect.bottom - deps.getBottomInset() - AUTO_SCROLL_EDGE_PX

    let delta = 0
    if (drag.lastClientY < topZoneEnd && scrollEl.scrollTop > 0) {
      const ratio = Math.min(1, (topZoneEnd - drag.lastClientY) / AUTO_SCROLL_EDGE_PX)
      delta = -Math.max(2, Math.round(ratio * AUTO_SCROLL_MAX_PX_PER_FRAME))
    } else if (drag.lastClientY > bottomZoneStart) {
      const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight)
      if (scrollEl.scrollTop < maxScroll) {
        const ratio = Math.min(1, (drag.lastClientY - bottomZoneStart) / AUTO_SCROLL_EDGE_PX)
        delta = Math.max(2, Math.round(ratio * AUTO_SCROLL_MAX_PX_PER_FRAME))
      }
    }

    if (delta !== 0) {
      const prevTop = scrollEl.scrollTop
      scrollEl.scrollTop = Math.max(0, prevTop + delta)
      if (scrollEl.scrollTop !== prevTop) {
        deps.commitScrollTop(scrollEl.scrollTop)
        updateDropPosition(drag.lastClientX, drag.lastClientY)
      }
    }

    if (activeDrag?.activated && delta !== 0 && isInAutoScrollZone(rect, drag.lastClientY)) {
      autoScrollRaf = window.requestAnimationFrame(stepAutoScroll)
    }
  }

  const ensureAutoScrollLoop = () => {
    if (autoScrollRaf === null && activeDrag?.activated) {
      autoScrollRaf = window.requestAnimationFrame(stepAutoScroll)
    }
  }

  const cancelAndRevertDrag = () => {
    const drag = activeDrag
    if (!drag) {
      return
    }
    const wasActivated = drag.activated
    const scrollEl = deps.getScrollEl()
    const curPreview = untrack(previewAssets)
    clearDragState()
    if (!wasActivated) {
      return
    }

    const flip = deps.getFlip()
    if (curPreview && scrollEl && flip) {
      const rects = flip.captureVisualRects()
      flip.cancelActiveFlip()
      flip.setPendingFlip({
        rects,
        anchorState: null,
        targetScrollTop: scrollEl.scrollTop,
        fadeNewTiles: false,
      })
      flip.setLayoutMode('reflow')
      flip.scheduleIdleReset()
      setPreviewAssets(null)
      flip.bumpFlipSeq()
    } else {
      setPreviewAssets(null)
    }
    suppressNextClick()
  }

  function handleCaptureKeyDown(e: KeyboardEvent) {
    if (!activeDrag?.activated) {
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      cancelAndRevertDrag()
    }
  }

  function handleWindowBlur() {
    cancelAndRevertDrag()
  }

  function handlePointerCancel() {
    cancelAndRevertDrag()
  }

  function handlePointerMove(e: PointerEvent) {
    const drag = activeDrag
    if (!drag || e.pointerId !== drag.pointerId) {
      return
    }

    if (!drag.activated) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_ACTIVATION_PX) {
        return
      }
      if (!deps.canReorder()) {
        clearDragState()
        return
      }

      const assets = untrack(deps.getAssets)
      const selected = untrack(deps.getSelectedIds)
      const draggedIds =
        selected.has(drag.assetId) && selected.size > 1 ? new Set<number>(selected) : new Set<number>([drag.assetId])

      const grabbedAsset = assets.find((a) => a.id === drag.assetId)
      if (!grabbedAsset) {
        clearDragState()
        return
      }

      const draggedUuids = new Set<string>()
      for (const a of assets) {
        if (draggedIds.has(a.id)) {
          draggedUuids.add(a.uuid)
        }
      }

      const baselineIds = assets.map((a) => a.id)
      let initialAssets: AssetDTO[] = [...assets]
      let initialOrderChanged = false
      if (draggedIds.size > 1) {
        let remainingBefore = 0
        for (const a of assets) {
          if (a.id === drag.assetId) {
            break
          }
          if (!draggedIds.has(a.id)) {
            remainingBefore += 1
          }
        }
        const compactedIds = moveAssetsToIndex(baselineIds, draggedIds, remainingBefore)
        if (!areOrdersEqual(compactedIds, baselineIds)) {
          initialOrderChanged = true
          const byId = new Map(assets.map((a) => [a.id, a]))
          initialAssets = compactedIds.map((id) => byId.get(id)).filter((a): a is AssetDTO => a !== undefined)
        }
      }

      drag.activated = true
      drag.draggedIds = draggedIds
      drag.draggedUuids = draggedUuids
      drag.baselineIds = baselineIds
      drag.scrollRect = deps.getScrollEl()?.getBoundingClientRect() ?? null

      try {
        drag.tileEl.setPointerCapture?.(drag.pointerId)
      } catch {
        // Ignore when synthetic pointerId is absent in unit tests.
      }

      deps.onDraggingChange?.(true)
      setDraggingIds(draggedIds)
      setGhost({
        asset: grabbedAsset,
        count: draggedIds.size,
        width: drag.tileWidth,
        height: drag.tileHeight,
        initialX: e.clientX - drag.offsetX,
        initialY: e.clientY - drag.offsetY,
        thumbUrl: buildThumbUrl(grabbedAsset.thumbUrl, untrack(deps.getThumbEpoch)),
      })

      if (initialOrderChanged) {
        applySwapPreview(initialAssets, draggedUuids)
      } else {
        setPreviewAssets(initialAssets)
      }
    }

    drag.lastClientX = e.clientX
    drag.lastClientY = e.clientY

    const scrollEl = deps.getScrollEl()
    if (scrollEl) {
      const rect = drag.scrollRect ?? (drag.scrollRect = scrollEl.getBoundingClientRect())
      if (isInAutoScrollZone(rect, e.clientY)) {
        ensureAutoScrollLoop()
      } else {
        stopAutoScroll()
      }
    }

    if (ghostEl) {
      const x = e.clientX - drag.offsetX
      const y = e.clientY - drag.offsetY
      ghostEl.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.03)`
    }

    updateDropPosition(e.clientX, e.clientY)
  }

  function handlePointerUp(e: PointerEvent) {
    const drag = activeDrag
    if (!drag || e.pointerId !== drag.pointerId) {
      return
    }
    if (!drag.activated) {
      clearDragState()
      return
    }

    const preview = untrack(previewAssets)
    if (!preview) {
      clearDragState()
      setPreviewAssets(null)
      suppressNextClick()
      return
    }
    const finalIds = preview.map((a) => a.id)
    const changed = !areOrdersEqual(finalIds, drag.baselineIds)

    clearDragState()
    if (changed) {
      // Commit optimistically into store BEFORE clearing previewAssets to avoid a 1-frame snap-back flash.
      deps.onReorderAssets?.(finalIds)
    }
    setPreviewAssets(null)
    suppressNextClick()
  }

  const handlePointerDown = (e: PointerEvent) => {
    if (!deps.canReorder() || e.button !== 0 || !e.isPrimary || e.altKey || e.ctrlKey || e.metaKey) {
      return
    }
    const target = e.target
    if (!(target instanceof HTMLElement)) {
      return
    }
    if (target.closest("[data-tile-check='true']")) {
      return
    }
    const tileEl = target.closest<HTMLElement>("[data-photo-tile='true']")
    if (!tileEl) {
      return
    }
    const assetId = Number(tileEl.dataset.assetId)
    if (!Number.isFinite(assetId) || assetId <= 0) {
      return
    }

    const tileRect = tileEl.getBoundingClientRect()
    const tileWidth = tileRect.width > 0 ? tileRect.width : tileEl.offsetWidth || 160
    const tileHeight = tileRect.height > 0 ? tileRect.height : tileEl.offsetHeight || 120

    activeDrag = {
      pointerId: e.pointerId,
      assetId,
      tileEl,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: tileRect.width > 0 ? e.clientX - tileRect.left : tileWidth / 2,
      offsetY: tileRect.height > 0 ? e.clientY - tileRect.top : tileHeight / 2,
      tileWidth,
      tileHeight,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      activated: false,
      draggedIds: new Set(),
      draggedUuids: new Set(),
      baselineIds: [],
      scrollRect: null,
      lastRowIndex: -1,
      lastTargetIndex: -1,
      hysteresis: {
        prevOrder: null,
        lastSwapAt: 0,
        lastSwapX: e.clientX,
        lastSwapY: e.clientY,
      },
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('blur', handleWindowBlur)
    window.addEventListener('keydown', handleCaptureKeyDown, true)
  }

  const cleanup = () => {
    clearDragState()
    setPreviewAssets(null)
    if (suppressClickTimer !== undefined) {
      clearTimeout(suppressClickTimer)
      suppressClickTimer = undefined
    }
  }

  return {
    previewAssets,
    draggingIds,
    ghost,
    setGhostEl: (el: HTMLDivElement | undefined) => {
      ghostEl = el
    },
    handlePointerDown,
    cleanup,
  }
}
