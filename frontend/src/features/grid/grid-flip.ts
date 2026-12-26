import { createSignal, untrack } from 'solid-js'
import type { GridFilterTransitionRequest, GridScrollBookmark, GridVisibleAnchor } from '@/lib/filter'
import { prefersReducedMotion } from '@/lib/media'
import type { AssetDTO } from '@/stores'
import { computeJustifiedLayout, getVisibleRowRange, type JustifiedLayoutResult } from './justified-layout'

const LAYOUT_SETTLE_MS = 260
const FLIP_DURATION_MS = 220
const FLIP_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const ENTER_DURATION_MS = 160
const ENTER_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)'

export type LayoutTransitionMode = 'idle' | 'reflow' | 'swap'

export interface VisualTileRect {
  relLeft: number
  relTop: number
  width: number
  height: number
}

export interface ScrollAnchor {
  uuid: string
  viewportOffsetY: number
}

export interface ScrollAnchorState {
  wasAtTop: boolean
  anchor: ScrollAnchor | null
}

export interface PendingFlip {
  rects: Map<string, VisualTileRect>
  anchorState: ScrollAnchorState | null
  targetScrollTop: number
  fadeNewTiles: boolean
  skipUuids?: ReadonlySet<string>
}

export interface PendingFilterTransition {
  mode: 'anchor' | 'restore'
  prevScrollTop: number
  visibleAnchors: GridVisibleAnchor[]
  restoreBookmark: GridScrollBookmark | null
  rects: Map<string, VisualTileRect>
  fadeNewTiles: boolean
}

export interface PositionedTile {
  id: number
  rowIndex: number
  itemIndex?: number
  asset: AssetDTO
  left: number
  top: number
  width: number
  height: number
}

export interface GridFlipControllerDeps {
  getScrollEl: () => HTMLDivElement | undefined
  getContainerWidth: () => number
  setContainerWidth: (width: number) => void
  getViewportHeight: () => number
  setViewportHeight: (height: number) => void
  getScrollTop: () => number
  getLayout: () => JustifiedLayoutResult
  getLayoutAssets: () => readonly AssetDTO[]
  getCurrentAssets: () => readonly AssetDTO[]
  getRowTiles: (rowIndex: number) => PositionedTile[]
  getTopInset: () => number
  getHeaderOffset?: () => number
  getSelectedAssetId: () => number | null
  clearPredecodeTargets: () => void
  clearFailedUrls: () => void
}

export function createGridFlipController(deps: GridFlipControllerDeps) {
  const [layoutMode, setLayoutMode] = createSignal<LayoutTransitionMode>('idle')
  const [flipSeq, setFlipSeq] = createSignal(0)

  const tileEls = new Map<string, HTMLButtonElement>()
  const activeFlipAnims = new Map<string, Animation>()

  let panelAnimating = false
  let lockedRootWidth = 0
  let pendingViewSwap = false
  let pendingFlip: PendingFlip | null = null
  let pendingSwapRects: Map<string, VisualTileRect> | null = null
  let pendingFilterTransition: PendingFilterTransition | null = null
  let pendingTargetRowHeight: number | null = null
  let cachedPrecomputedLayout: {
    assets: readonly AssetDTO[]
    containerWidth: number
    targetRowHeight: number
    paddingTop: number
    result: JustifiedLayoutResult
  } | null = null
  let settleTimer: ReturnType<typeof setTimeout> | undefined

  const clearSettleTimer = () => {
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer)
      settleTimer = undefined
    }
  }

  const cancelActiveFlip = () => {
    for (const anim of activeFlipAnims.values()) {
      anim.cancel()
    }
    activeFlipAnims.clear()
  }

  const trackFlipAnim = (uuid: string, anim: Animation) => {
    const prev = activeFlipAnims.get(uuid)
    if (prev && prev !== anim) {
      prev.cancel()
    }
    activeFlipAnims.set(uuid, anim)
    const clear = () => {
      if (activeFlipAnims.get(uuid) === anim) {
        activeFlipAnims.delete(uuid)
      }
    }
    anim.onfinish = clear
    anim.oncancel = clear
    // WAAPI rejects anim.finished with AbortError when canceled.
    void anim.finished?.catch((err: unknown) => {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      throw err
    })
  }

  const handleTileEl = (uuid: string, el: HTMLButtonElement | null) => {
    if (el) {
      tileEls.set(uuid, el)
      return
    }
    tileEls.delete(uuid)
    const anim = activeFlipAnims.get(uuid)
    if (anim) {
      anim.cancel()
      activeFlipAnims.delete(uuid)
    }
  }

  const captureVisualRects = (): Map<string, VisualTileRect> => {
    const rects = new Map<string, VisualTileRect>()
    const scrollEl = deps.getScrollEl()
    if (!scrollEl) {
      return rects
    }
    const scrollRect = scrollEl.getBoundingClientRect()
    for (const [uuid, el] of tileEls) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        rects.set(uuid, {
          relLeft: r.left - scrollRect.left,
          relTop: r.top - scrollRect.top,
          width: r.width,
          height: r.height,
        })
      }
    }
    return rects
  }

  const precomputeLayout = (width: number, targetH: number): JustifiedLayoutResult => {
    const assets = untrack(deps.getLayoutAssets)
    const paddingTop = 12 + untrack(deps.getTopInset) + untrack(() => deps.getHeaderOffset?.() ?? 0)
    const result = computeJustifiedLayout(assets, {
      containerWidth: width,
      targetRowHeight: targetH,
      gap: 6,
      padding: 12,
      paddingTop,
    })
    cachedPrecomputedLayout = {
      assets,
      containerWidth: width,
      targetRowHeight: targetH,
      paddingTop,
      result,
    }
    return result
  }

  const consumeCachedLayout = () => {
    const cached = cachedPrecomputedLayout
    cachedPrecomputedLayout = null
    return cached
  }

  const captureScrollAnchor = (): ScrollAnchorState => {
    const scrollEl = deps.getScrollEl()
    const curScrollTop = scrollEl ? scrollEl.scrollTop : untrack(deps.getScrollTop)
    const vpH = scrollEl?.clientHeight || untrack(deps.getViewportHeight)
    const curLayout = untrack(deps.getLayout)
    const curAssets = untrack(deps.getCurrentAssets)
    const topInset = untrack(deps.getTopInset)
    const selectedId = untrack(deps.getSelectedAssetId)

    if (selectedId !== null) {
      const rowIdx = curLayout.rowIndexById.get(selectedId)
      const row = rowIdx !== undefined ? curLayout.rows[rowIdx] : undefined
      const hit = row?.items.find((item) => item.id === selectedId)
      if (row && hit && row.top + row.height >= curScrollTop + topInset && row.top <= curScrollTop + vpH) {
        const asset = curAssets[hit.itemIndex]
        if (asset) {
          return {
            wasAtTop: false,
            anchor: { uuid: asset.uuid, viewportOffsetY: row.top - curScrollTop },
          }
        }
      }
    }

    if (curScrollTop <= 2 || curLayout.rows.length === 0) {
      return { wasAtTop: true, anchor: null }
    }

    const midY = curScrollTop + topInset + Math.max(0, vpH - topInset) / 2
    const midRange = getVisibleRowRange(curLayout.rows, midY, 1, 0, 0)
    const targetRow = midRange.start < midRange.end ? curLayout.rows[midRange.start] : curLayout.rows[0]
    const firstTile = targetRow?.items[0]
    const asset = firstTile ? curAssets[firstTile.itemIndex] : undefined
    if (targetRow && asset) {
      return {
        wasAtTop: false,
        anchor: { uuid: asset.uuid, viewportOffsetY: targetRow.top - curScrollTop },
      }
    }

    return { wasAtTop: false, anchor: null }
  }

  const resolveAnchoredScrollTop = (nextLayout: JustifiedLayoutResult, anchorState: ScrollAnchorState): number => {
    const scrollEl = deps.getScrollEl()
    const vpH = scrollEl?.clientHeight || untrack(deps.getViewportHeight)
    const maxScrollTop = Math.max(0, nextLayout.totalHeight - vpH)
    if (anchorState.wasAtTop || !anchorState.anchor) {
      return 0
    }
    const curAssets = untrack(deps.getCurrentAssets)
    const targetUuid = anchorState.anchor.uuid
    for (const row of nextLayout.rows) {
      for (const tile of row.items) {
        if (curAssets[tile.itemIndex]?.uuid === targetUuid) {
          return Math.max(0, Math.min(maxScrollTop, Math.round(row.top - anchorState.anchor.viewportOffsetY)))
        }
      }
    }
    return Math.max(0, Math.min(maxScrollTop, scrollEl?.scrollTop ?? untrack(deps.getScrollTop)))
  }

  const collectVisibleAnchors = (
    curScrollTop: number,
    vpH: number,
    curLayout: JustifiedLayoutResult,
    curAssets: readonly AssetDTO[],
    topInset: number,
    selectedId: number | null,
  ): GridVisibleAnchor[] => {
    const anchors: GridVisibleAnchor[] = []
    const seen = new Set<string>()
    const visibleTop = curScrollTop + topInset
    const visibleBottom = curScrollTop + vpH

    if (selectedId !== null) {
      const rowIdx = curLayout.rowIndexById.get(selectedId)
      const row = rowIdx !== undefined ? curLayout.rows[rowIdx] : undefined
      const hit = row?.items.find((item) => item.id === selectedId)
      if (row && hit && row.top + row.height >= visibleTop && row.top <= visibleBottom) {
        const asset = curAssets[hit.itemIndex]
        if (asset) {
          seen.add(asset.uuid)
          anchors.push({ uuid: asset.uuid, viewportOffsetY: row.top - curScrollTop })
        }
      }
    }

    const visibleRange = getVisibleRowRange(curLayout.rows, visibleTop, Math.max(0, visibleBottom - visibleTop), 0, 0)
    for (let r = visibleRange.start; r < visibleRange.end; r += 1) {
      const row = curLayout.rows[r]
      for (const item of row.items) {
        const asset = curAssets[item.itemIndex]
        if (!asset || seen.has(asset.uuid)) {
          continue
        }
        seen.add(asset.uuid)
        anchors.push({ uuid: asset.uuid, viewportOffsetY: row.top - curScrollTop })
      }
    }

    return anchors
  }

  const captureScrollBookmark = (): GridScrollBookmark => {
    const scrollEl = deps.getScrollEl()
    const curScrollTop = scrollEl ? scrollEl.scrollTop : untrack(deps.getScrollTop)
    const vpH = scrollEl?.clientHeight || untrack(deps.getViewportHeight)
    const curLayout = untrack(deps.getLayout)
    const curAssets = untrack(deps.getCurrentAssets)
    const topInset = untrack(deps.getTopInset)
    const selectedId = untrack(deps.getSelectedAssetId)

    if (curScrollTop <= 2 || curLayout.rows.length === 0) {
      return { scrollTop: 0, anchorUuid: null, anchorOffsetY: 0 }
    }

    const anchors = collectVisibleAnchors(curScrollTop, vpH, curLayout, curAssets, topInset, selectedId)
    if (anchors.length > 0) {
      return {
        scrollTop: curScrollTop,
        anchorUuid: anchors[0].uuid,
        anchorOffsetY: anchors[0].viewportOffsetY,
      }
    }
    return { scrollTop: curScrollTop, anchorUuid: null, anchorOffsetY: 0 }
  }

  const prepareFilterTransition = (req: GridFilterTransitionRequest) => {
    const scrollEl = deps.getScrollEl()
    const curScrollTop = scrollEl ? scrollEl.scrollTop : untrack(deps.getScrollTop)
    const vpH = scrollEl?.clientHeight || untrack(deps.getViewportHeight)
    const visibleAnchors =
      req.visibleAnchors.length > 0
        ? req.visibleAnchors
        : collectVisibleAnchors(
            curScrollTop,
            vpH,
            untrack(deps.getLayout),
            untrack(deps.getCurrentAssets),
            untrack(deps.getTopInset),
            untrack(deps.getSelectedAssetId),
          )
    const prevScrollTop = req.visibleAnchors.length > 0 ? req.prevScrollTop : curScrollTop

    const rects = captureVisualRects()
    cancelActiveFlip()
    pendingFilterTransition = {
      mode: req.mode,
      prevScrollTop,
      visibleAnchors,
      restoreBookmark: req.restoreBookmark ?? null,
      rects,
      fadeNewTiles: true,
    }
  }

  const consumePendingFilterTransition = (): PendingFilterTransition | null => {
    const next = pendingFilterTransition
    pendingFilterTransition = null
    return next
  }

  const resolveFilterScrollTop = (
    nextLayout: JustifiedLayoutResult,
    nextAssets: readonly AssetDTO[],
    plan: Pick<PendingFilterTransition, 'mode' | 'prevScrollTop' | 'visibleAnchors' | 'restoreBookmark'>,
    explicitVpH?: number,
  ): number => {
    const scrollEl = deps.getScrollEl()
    const vpH = explicitVpH ?? (scrollEl?.clientHeight || untrack(deps.getViewportHeight))
    const maxScrollTop = Math.max(0, nextLayout.totalHeight - vpH)

    if (plan.mode === 'restore') {
      const bm = plan.restoreBookmark
      if (!bm || bm.scrollTop <= 2) {
        return 0
      }
      if (bm.anchorUuid) {
        for (const row of nextLayout.rows) {
          for (const tile of row.items) {
            if (nextAssets[tile.itemIndex]?.uuid === bm.anchorUuid) {
              return Math.max(0, Math.min(maxScrollTop, Math.round(row.top - bm.anchorOffsetY)))
            }
          }
        }
      }
      return Math.max(0, Math.min(maxScrollTop, bm.scrollTop))
    }

    if (plan.prevScrollTop <= 2) {
      return 0
    }
    if (plan.visibleAnchors.length > 0) {
      const priority = new Map<string, { idx: number; offsetY: number }>()
      for (let i = 0; i < plan.visibleAnchors.length; i += 1) {
        const a = plan.visibleAnchors[i]
        if (!priority.has(a.uuid)) {
          priority.set(a.uuid, { idx: i, offsetY: a.viewportOffsetY })
        }
      }
      let bestIdx = Infinity
      let bestTop = 0
      let bestOffsetY = 0
      for (const row of nextLayout.rows) {
        for (const tile of row.items) {
          const asset = nextAssets[tile.itemIndex]
          if (!asset) {
            continue
          }
          const hit = priority.get(asset.uuid)
          if (hit && hit.idx < bestIdx) {
            bestIdx = hit.idx
            bestTop = row.top
            bestOffsetY = hit.offsetY
            if (bestIdx === 0) {
              return Math.max(0, Math.min(maxScrollTop, Math.round(bestTop - bestOffsetY)))
            }
          }
        }
      }
      if (bestIdx < Infinity) {
        return Math.max(0, Math.min(maxScrollTop, Math.round(bestTop - bestOffsetY)))
      }
    }

    return Math.max(0, Math.min(maxScrollTop, plan.prevScrollTop))
  }

  const scheduleIdleReset = () => {
    clearSettleTimer()
    settleTimer = setTimeout(() => {
      settleTimer = undefined
      panelAnimating = false
      pendingFlip = null
      pendingTargetRowHeight = null
      cachedPrecomputedLayout = null
      setLayoutMode('idle')
      const scrollEl = deps.getScrollEl()
      if (scrollEl && scrollEl.clientWidth > 0) {
        deps.setContainerWidth(Math.max(320, scrollEl.clientWidth))
        deps.setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
      }
    }, LAYOUT_SETTLE_MS)
  }

  const interruptReflow = () => {
    if (layoutMode() === 'idle') {
      return
    }
    clearSettleTimer()
    panelAnimating = false
    pendingFlip = null
    pendingTargetRowHeight = null
    cachedPrecomputedLayout = null
    cancelActiveFlip()
    setLayoutMode('idle')
  }

  const prepareViewSwap = () => {
    if (pendingViewSwap) {
      return
    }
    pendingViewSwap = true
    pendingSwapRects = captureVisualRects()
    cancelActiveFlip()
    deps.clearPredecodeTargets()
    deps.clearFailedUrls()
  }

  const cancelViewSwap = () => {
    pendingViewSwap = false
    pendingSwapRects = null
  }

  const consumePendingViewSwap = (): Map<string, VisualTileRect> | null => {
    if (!pendingViewSwap) {
      return null
    }
    pendingViewSwap = false
    const swapRects = pendingSwapRects ?? new Map<string, VisualTileRect>()
    pendingSwapRects = null
    return swapRects
  }

  const playFlipAnimations = (flip: PendingFlip, nextLayout: JustifiedLayoutResult, actualScrollTop: number) => {
    if (prefersReducedMotion()) {
      return
    }
    untrack(() => {
      const scrollEl = deps.getScrollEl()
      const vpH = scrollEl?.clientHeight || deps.getViewportHeight()
      const range = getVisibleRowRange(nextLayout.rows, actualScrollTop, vpH, 200, 200)

      for (let r = range.start; r < range.end; r += 1) {
        const tiles = deps.getRowTiles(r)
        for (const tile of tiles) {
          const uuid = tile.asset.uuid
          if (flip.skipUuids?.has(uuid)) {
            continue
          }
          const el = tileEls.get(uuid)
          if (!el || typeof el.animate !== 'function') {
            continue
          }
          const first = flip.rects.get(uuid)
          if (first) {
            const dx = first.relLeft - tile.left
            const dy = first.relTop - (tile.top - actualScrollTop)
            const sx = tile.width > 0 ? first.width / tile.width : 1
            const sy = tile.height > 0 ? first.height / tile.height : 1
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.005 && Math.abs(sy - 1) < 0.005) {
              continue
            }
            const anim = el.animate(
              [
                {
                  transform: `translate3d(${tile.left + dx}px, ${tile.top + dy}px, 0) scale(${sx}, ${sy})`,
                },
                {
                  transform: `translate3d(${tile.left}px, ${tile.top}px, 0) scale(1, 1)`,
                },
              ],
              {
                duration: FLIP_DURATION_MS,
                easing: FLIP_EASING,
                fill: 'none',
              },
            )
            trackFlipAnim(uuid, anim)
          } else if (
            flip.fadeNewTiles &&
            tile.top + tile.height >= actualScrollTop &&
            tile.top <= actualScrollTop + vpH
          ) {
            const targetOpacity = tile.asset.pickStatus === 'reject' ? 0.42 : 1
            const anim = el.animate([{ opacity: 0 }, { opacity: targetOpacity }], {
              duration: ENTER_DURATION_MS,
              easing: ENTER_EASING,
              fill: 'none',
            })
            trackFlipAnim(uuid, anim)
          }
        }
      }
    })
  }

  const cleanup = () => {
    cancelActiveFlip()
    pendingFlip = null
    pendingSwapRects = null
    pendingFilterTransition = null
    pendingTargetRowHeight = null
    cachedPrecomputedLayout = null
    clearSettleTimer()
  }

  return {
    layoutMode,
    setLayoutMode,
    flipSeq,
    bumpFlipSeq: () => setFlipSeq((n) => n + 1),
    getTileRect: (uuid: string) => tileEls.get(uuid)?.getBoundingClientRect() ?? null,
    getPanelAnimating: () => panelAnimating,
    setPanelAnimating: (next: boolean) => {
      panelAnimating = next
    },
    getLockedRootWidth: () => lockedRootWidth,
    setLockedRootWidth: (next: number) => {
      lockedRootWidth = next
    },
    getPendingFlip: () => pendingFlip,
    setPendingFlip: (next: PendingFlip | null) => {
      pendingFlip = next
    },
    takePendingFlip: () => {
      const flip = pendingFlip
      pendingFlip = null
      pendingTargetRowHeight = null
      return flip
    },
    getPendingTargetRowHeight: () => pendingTargetRowHeight,
    setPendingTargetRowHeight: (next: number | null) => {
      pendingTargetRowHeight = next
    },
    handleTileEl,
    captureVisualRects,
    cancelActiveFlip,
    precomputeLayout,
    consumeCachedLayout,
    captureScrollAnchor,
    resolveAnchoredScrollTop,
    captureScrollBookmark,
    prepareFilterTransition,
    consumePendingFilterTransition,
    resolveFilterScrollTop,
    scheduleIdleReset,
    interruptReflow,
    prepareViewSwap,
    cancelViewSwap,
    consumePendingViewSwap,
    playFlipAnimations,
    cleanup,
  }
}
