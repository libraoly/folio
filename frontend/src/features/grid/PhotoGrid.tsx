import { createEffect, createMemo, createProjection, createSignal, For, onSettled, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { prefersReducedMotion } from '@/lib/media'
import type { AssetDTO, GridBridgeHooks, ViewSwapHooks } from '@/stores'
import {
  computeJustifiedLayout,
  getVisibleRowRange,
  resolveNextTargetRowHeight,
  type JustifiedLayoutResult,
} from './justifiedLayout'
import { buildThumbUrl, clearThumbCache, collectPredecodeUrls, isThumbDecoded, setPredecodeTargets } from './thumbCache'
import { PhotoTile } from './PhotoTile'

const SIDEBAR_WIDTH = 220
const INSPECTOR_WIDTH = 280
const LAYOUT_SETTLE_MS = 260
const FLIP_DURATION_MS = 220
const FLIP_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const ENTER_DURATION_MS = 160
const ENTER_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)'
const PROGRAMMATIC_SCROLL_GUARD_MS = 50
const RENDER_OVERSCAN_IDLE_PX = 600
const RENDER_OVERSCAN_TRAILING_PX = 300
const RENDER_OVERSCAN_MEDIUM_PX = 1100
const RENDER_OVERSCAN_FAST_LEADING_PX = 250
const RENDER_OVERSCAN_FAST_TRAILING_PX = 150
const MEDIUM_SCROLL_VELOCITY_PX_S = 800
const FAST_SCROLL_ENTER_PX_S = 3500
const FAST_SCROLL_EXIT_PX_S = 450
const SCROLL_SETTLE_MS = 100
const PREDECODE_AHEAD_PX = 1600
const PREDECODE_BEHIND_PX = 800

type LayoutTransitionMode = 'idle' | 'reflow' | 'swap'

interface VisualTileRect {
  relLeft: number
  relTop: number
  width: number
  height: number
}

interface ScrollAnchor {
  uuid: string
  viewportOffsetY: number
}

interface ScrollAnchorState {
  wasAtTop: boolean
  anchor: ScrollAnchor | null
}

interface PendingFlip {
  rects: Map<string, VisualTileRect>
  anchorState: ScrollAnchorState | null
  targetScrollTop: number
  fadeNewTiles: boolean
}

interface PositionedTile {
  id: number
  rowIndex: number
  asset: AssetDTO
  left: number
  top: number
  width: number
  height: number
}

interface PhotoGridProps {
  assets: readonly AssetDTO[]
  thumbhashes?: Readonly<Record<number, string>>
  targetRowHeight: number
  selectedAssetId: number | null
  showBadges: boolean
  thumbEpoch: number
  retryFailedEpoch?: number
  sidebarOpenOnDesktop: boolean
  inspectorOpenOnDesktop?: boolean
  lightboxOpen?: boolean
  viewKey: string
  topInset?: number
  onTargetRowHeightChange?: (height: number) => void
  onRegisterDensityStepper?: (stepper: ((direction: -1 | 1) => void) | null) => void
  onRegisterViewSwapHooks?: (hooks: ViewSwapHooks | null) => void
  onRegisterGridBridgeHooks?: (hooks: GridBridgeHooks | null) => void
  onScrolledChange?: (scrolled: boolean) => void
  onSelectAsset: (id: number | null) => void
  onOpenLightbox?: (id: number) => void
}

const scrollContainerClass = css({
  flex: '1',
  minW: '0',
  minH: '0',
  h: 'full',
  overflowY: 'auto',
  overflowX: 'hidden',
  bg: 'bg.canvas',
  position: 'relative',
})

const gridSurfaceClass = css({
  position: 'relative',
  w: 'full',
  contain: 'layout style',
})

function rowRangeEquals(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start === b.start && a.end === b.end
}

function sameLayoutGeometry(a: readonly AssetDTO[], b: readonly AssetDTO[]): boolean {
  if (a === b) {
    return true
  }
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].width !== b[i].width || a[i].height !== b[i].height) {
      return false
    }
  }
  return true
}

export function PhotoGrid(props: PhotoGridProps) {
  let scrollEl: HTMLDivElement | undefined
  const [containerWidth, setContainerWidth] = createSignal(900)
  const [viewportHeight, setViewportHeight] = createSignal(720)
  const [scrollTop, setScrollTop] = createSignal(0)
  const [scrollDir, setScrollDir] = createSignal<1 | -1>(1)
  const [isScrolling, setIsScrolling] = createSignal(false)
  const [isFastScrolling, setIsFastScrolling] = createSignal(false)
  const [leadingOverscan, setLeadingOverscan] = createSignal(RENDER_OVERSCAN_IDLE_PX)
  const [layoutMode, setLayoutMode] = createSignal<LayoutTransitionMode>('idle')
  const [settledVersion, setSettledVersion] = createSignal(0)
  const [flipSeq, setFlipSeq] = createSignal(0)

  let panelAnimating = false
  let lockedRootWidth = 0
  let pendingViewSwap = false
  let viewportPendingCached = false
  const failedUrls = new Set<string>()
  const tileEls = new Map<string, HTMLButtonElement>()
  const activeFlipAnims = new Map<string, Animation>()
  let pendingFlip: PendingFlip | null = null
  let pendingSwapRects: Map<string, VisualTileRect> | null = null
  let pendingTargetRowHeight: number | null = null
  let cachedPrecomputedLayout: {
    assets: readonly AssetDTO[]
    containerWidth: number
    targetRowHeight: number
    paddingTop: number
    result: JustifiedLayoutResult
  } | null = null
  let programmaticScrollTop: number | null = null
  let programmaticScrollTimer: ReturnType<typeof setTimeout> | undefined
  let lastScrollTop = 0
  let lastScrollTime = 0
  let prevCommittedScrollTop = 0
  let lastScrolled = false
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let scrollSettleTimer: ReturnType<typeof setTimeout> | undefined

  const sidebarOpen = createMemo(() => props.sidebarOpenOnDesktop)
  const inspectorOpen = createMemo(() => Boolean(props.inspectorOpenOnDesktop))
  const currentViewKey = createMemo(() => props.viewKey)
  const currentAssets = createMemo(() => props.assets)
  const layoutAssets = createMemo(() => props.assets, { equals: sameLayoutGeometry })
  const currentTargetRowHeight = createMemo(() => props.targetRowHeight)
  const currentThumbEpoch = createMemo(() => props.thumbEpoch)
  const currentRetryFailedEpoch = createMemo(() => props.retryFailedEpoch ?? 0)

  let prevSelectedId: number | null = null
  const selectionMap = createProjection<Record<number, boolean>>((draft) => {
    const nextId = props.selectedAssetId
    if (prevSelectedId !== null && prevSelectedId !== nextId) {
      delete draft[prevSelectedId]
    }
    if (nextId !== null) {
      draft[nextId] = true
    }
    prevSelectedId = nextId
  }, {})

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
    const assets = untrack(layoutAssets)
    const paddingTop = 12 + (untrack(() => props.topInset) ?? 0)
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

  const captureScrollAnchor = (): ScrollAnchorState => {
    const curScrollTop = scrollEl ? scrollEl.scrollTop : untrack(scrollTop)
    const vpH = scrollEl?.clientHeight || untrack(viewportHeight)
    const curLayout = untrack(layout)
    const curAssets = untrack(currentAssets)
    const topInset = untrack(() => props.topInset ?? 0)
    const selectedId = untrack(() => props.selectedAssetId)

    if (selectedId !== null) {
      for (const row of curLayout.rows) {
        const hit = row.items.find((item) => item.id === selectedId)
        if (hit) {
          if (row.top + row.height >= curScrollTop + topInset && row.top <= curScrollTop + vpH) {
            const asset = curAssets[hit.itemIndex]
            if (asset) {
              return {
                wasAtTop: false,
                anchor: { uuid: asset.uuid, viewportOffsetY: row.top - curScrollTop },
              }
            }
          }
          break
        }
      }
    }

    if (curScrollTop <= 2 || curLayout.rows.length === 0) {
      return { wasAtTop: true, anchor: null }
    }

    const midY = curScrollTop + topInset + Math.max(0, vpH - topInset) / 2
    let targetRow = curLayout.rows[0]
    for (const row of curLayout.rows) {
      if (row.top + row.height >= midY) {
        targetRow = row
        break
      }
    }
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
    const vpH = scrollEl?.clientHeight || untrack(viewportHeight)
    const maxScrollTop = Math.max(0, nextLayout.totalHeight - vpH)
    if (anchorState.wasAtTop || !anchorState.anchor) {
      return 0
    }
    const curAssets = untrack(currentAssets)
    const targetUuid = anchorState.anchor.uuid
    for (const row of nextLayout.rows) {
      for (const tile of row.items) {
        if (curAssets[tile.itemIndex]?.uuid === targetUuid) {
          return Math.max(0, Math.min(maxScrollTop, Math.round(row.top - anchorState.anchor.viewportOffsetY)))
        }
      }
    }
    return Math.max(0, Math.min(maxScrollTop, scrollEl?.scrollTop ?? untrack(scrollTop)))
  }

  const clearProgrammaticScrollGuard = () => {
    if (programmaticScrollTimer !== undefined) {
      clearTimeout(programmaticScrollTimer)
      programmaticScrollTimer = undefined
    }
    programmaticScrollTop = null
  }

  const syncScrolledState = (nextTop: number) => {
    const nextScrolled = nextTop > 2
    if (nextScrolled !== lastScrolled) {
      lastScrolled = nextScrolled
      props.onScrolledChange?.(nextScrolled)
    }
  }

  const resetScrollActivity = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer)
      scrollSettleTimer = undefined
    }
    setIsScrolling(false)
    setIsFastScrolling(false)
    setLeadingOverscan(RENDER_OVERSCAN_IDLE_PX)
  }

  const scheduleScrollSettle = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer)
    }
    scrollSettleTimer = setTimeout(() => {
      scrollSettleTimer = undefined
      resetScrollActivity()
    }, SCROLL_SETTLE_MS)
  }

  const scheduleIdleReset = () => {
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer)
    }
    settleTimer = setTimeout(() => {
      settleTimer = undefined
      panelAnimating = false
      pendingFlip = null
      pendingTargetRowHeight = null
      cachedPrecomputedLayout = null
      setLayoutMode('idle')
      if (scrollEl && scrollEl.clientWidth > 0) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth))
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
      }
    }, LAYOUT_SETTLE_MS)
  }

  const commitScrollTop = (nextTop: number) => {
    if (nextTop > prevCommittedScrollTop + 2) {
      setScrollDir(1)
    } else if (nextTop < prevCommittedScrollTop - 2) {
      setScrollDir(-1)
    }
    prevCommittedScrollTop = nextTop
    lastScrollTop = nextTop
    setScrollTop(nextTop)
    syncScrolledState(nextTop)
  }

  const applyProgrammaticScroll = (targetTop: number): number => {
    if (!scrollEl) {
      commitScrollTop(targetTop)
      return targetTop
    }
    clearProgrammaticScrollGuard()
    scrollEl.scrollTop = targetTop
    const actualTop = scrollEl.scrollTop
    programmaticScrollTop = actualTop
    commitScrollTop(actualTop)
    programmaticScrollTimer = setTimeout(() => {
      programmaticScrollTimer = undefined
      programmaticScrollTop = null
    }, PROGRAMMATIC_SCROLL_GUARD_MS)
    return actualTop
  }

  const handleScroll = () => {
    if (!scrollEl) {
      return
    }
    const currentTop = scrollEl.scrollTop
    if (programmaticScrollTop !== null && Math.abs(currentTop - programmaticScrollTop) <= 2) {
      clearProgrammaticScrollGuard()
      lastScrollTop = currentTop
      syncScrolledState(currentTop)
      return
    }
    clearProgrammaticScrollGuard()

    const now = performance.now()
    const absDelta = Math.abs(currentTop - lastScrollTop)

    if (layoutMode() !== 'idle' && absDelta > 2) {
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer)
        settleTimer = undefined
      }
      panelAnimating = false
      pendingFlip = null
      pendingTargetRowHeight = null
      cachedPrecomputedLayout = null
      cancelActiveFlip()
      setLayoutMode('idle')
    }

    if (absDelta > 0) {
      const dt = lastScrollTime > 0 ? Math.min(100, Math.max(8, now - lastScrollTime)) : 100
      const velocity = (absDelta / dt) * 1000
      const vh = viewportHeight()
      const isJump = absDelta >= Math.max(480, vh * 0.9)

      setIsScrolling(true)
      if (velocity >= FAST_SCROLL_ENTER_PX_S || isJump) {
        setIsFastScrolling(true)
        setLeadingOverscan(RENDER_OVERSCAN_FAST_LEADING_PX)
      } else if (isFastScrolling() && velocity <= FAST_SCROLL_EXIT_PX_S && absDelta < 48) {
        setIsFastScrolling(false)
        setLeadingOverscan(
          velocity >= MEDIUM_SCROLL_VELOCITY_PX_S ? RENDER_OVERSCAN_MEDIUM_PX : RENDER_OVERSCAN_IDLE_PX,
        )
      } else if (!isFastScrolling() && velocity >= MEDIUM_SCROLL_VELOCITY_PX_S) {
        setLeadingOverscan(RENDER_OVERSCAN_MEDIUM_PX)
      }
      scheduleScrollSettle()
    }

    lastScrollTime = now
    commitScrollTop(currentTop)
  }

  const handleDensityStep = (direction: -1 | 1) => {
    const activeTargetH = pendingTargetRowHeight ?? untrack(currentTargetRowHeight)
    const width = untrack(containerWidth)
    const curLayout = untrack(layout)
    const vp = untrack(viewportRowRange)
    const sampleStartIndex = curLayout.rows[vp.start]?.items[0]?.itemIndex ?? 0

    const nextH = resolveNextTargetRowHeight(untrack(layoutAssets), {
      containerWidth: width,
      currentTargetRowHeight: activeTargetH,
      direction,
      sampleStartIndex,
      gap: 6,
      padding: 12,
    })
    if (nextH === activeTargetH) {
      return
    }

    const rects = pendingFlip ? pendingFlip.rects : captureVisualRects()
    const anchorState = pendingFlip?.anchorState ?? captureScrollAnchor()
    cancelActiveFlip()

    const nextLayout = precomputeLayout(width, nextH)
    const targetScrollTop = resolveAnchoredScrollTop(nextLayout, anchorState)

    pendingTargetRowHeight = nextH
    pendingFlip = {
      rects,
      anchorState,
      targetScrollTop,
      fadeNewTiles: true,
    }

    resetScrollActivity()
    commitScrollTop(targetScrollTop)
    setLayoutMode('reflow')
    scheduleIdleReset()
    setFlipSeq((n) => n + 1)
    props.onTargetRowHeightChange?.(nextH)
  }

  createEffect(
    () => [sidebarOpen(), inspectorOpen()] as const,
    ([openSidebar, openInspector]) => {
      if (!scrollEl) {
        return
      }
      const rootWidth = scrollEl.parentElement?.parentElement?.clientWidth || window.innerWidth || 0
      if (rootWidth > 0) {
        const scrollbarWidth = Math.max(0, scrollEl.offsetWidth - scrollEl.clientWidth)
        const chromeOffset = (openSidebar ? SIDEBAR_WIDTH : 0) + (openInspector ? INSPECTOR_WIDTH : 0)
        const targetWidth = Math.max(320, Math.floor(rootWidth - chromeOffset - scrollbarWidth))
        if (targetWidth !== untrack(containerWidth)) {
          const rects = pendingFlip ? pendingFlip.rects : captureVisualRects()
          const anchorState = pendingFlip?.anchorState ?? captureScrollAnchor()
          cancelActiveFlip()

          const activeTargetH = pendingTargetRowHeight ?? untrack(currentTargetRowHeight)
          const nextLayout = precomputeLayout(targetWidth, activeTargetH)
          const targetScrollTop = resolveAnchoredScrollTop(nextLayout, anchorState)

          pendingFlip = {
            rects,
            anchorState,
            targetScrollTop,
            fadeNewTiles: true,
          }
          lockedRootWidth = rootWidth
          panelAnimating = true
          setContainerWidth(targetWidth)
          commitScrollTop(targetScrollTop)
          setLayoutMode('reflow')
          scheduleIdleReset()
          setFlipSeq((n) => n + 1)
          return
        }
        lockedRootWidth = rootWidth
        panelAnimating = true
      }
      setLayoutMode('reflow')
      scheduleIdleReset()
    },
    { defer: true },
  )

  const prepareViewSwap = () => {
    if (pendingViewSwap) {
      return
    }
    pendingViewSwap = true
    pendingSwapRects = captureVisualRects()
    cancelActiveFlip()
    setPredecodeTargets([])
    failedUrls.clear()
  }

  const cancelViewSwap = () => {
    pendingViewSwap = false
    pendingSwapRects = null
  }

  let lastViewKey = untrack(currentViewKey)
  createEffect(
    () => currentViewKey(),
    (nextKey) => {
      if (nextKey === lastViewKey) {
        return
      }
      lastViewKey = nextKey
      prepareViewSwap()
    },
    { defer: true },
  )

  createEffect(
    () => currentAssets(),
    () => {
      if (scrollEl && scrollEl.clientWidth > 0 && !panelAnimating) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth))
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
      }
      if (pendingViewSwap) {
        pendingViewSwap = false
        resetScrollActivity()
        lastScrollTime = 0
        const swapRects = pendingSwapRects ?? new Map<string, VisualTileRect>()
        pendingSwapRects = null
        prevCommittedScrollTop = 0
        setScrollDir(1)
        applyProgrammaticScroll(0)
        pendingFlip = {
          rects: swapRects,
          anchorState: null,
          targetScrollTop: 0,
          fadeNewTiles: false,
        }
        setLayoutMode('swap')
        scheduleIdleReset()
        setFlipSeq((n) => n + 1)
      }
    },
    { defer: true },
  )

  createEffect(
    () => currentTargetRowHeight(),
    () => {
      pendingTargetRowHeight = null
      if (pendingFlip !== null || untrack(layoutMode) !== 'idle') {
        return
      }
      setLayoutMode('reflow')
      scheduleIdleReset()
    },
    { defer: true },
  )

  onSettled(() => {
    if (!scrollEl) {
      return
    }
    if (scrollEl.clientWidth > 0) {
      setContainerWidth(Math.max(320, scrollEl.clientWidth))
      setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const currentRootWidth = scrollEl?.parentElement?.parentElement?.clientWidth || window.innerWidth || 0
        if (panelAnimating && Math.abs(currentRootWidth - lockedRootWidth) <= 1) {
          setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)))
          continue
        }
        panelAnimating = false
        setContainerWidth(Math.max(320, Math.floor(entry.contentRect.width)))
        setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)))
      }
    })
    observer.observe(scrollEl)

    const ensureRowVisible = (targetId: number) => {
      if (!scrollEl) {
        return
      }
      const targetRow = layout().rows.find((row) => row.items.some((item) => item.id === targetId))
      if (!targetRow) {
        return
      }
      const topClearance = (props.topInset ?? 0) + 12
      const bottomClearance = 12
      const viewTop = scrollEl.scrollTop
      const viewHeight = scrollEl.clientHeight
      if (viewHeight <= 0) {
        return
      }
      if (targetRow.top - topClearance < viewTop) {
        scrollEl.scrollTop = Math.max(0, targetRow.top - topClearance)
        commitScrollTop(scrollEl.scrollTop)
      } else if (targetRow.top + targetRow.height + bottomClearance > viewTop + viewHeight) {
        scrollEl.scrollTop = targetRow.top + targetRow.height + bottomClearance - viewHeight
        commitScrollTop(scrollEl.scrollTop)
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (props.lightboxOpen || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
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

      if ((e.key === 'Enter' || e.key === ' ') && props.selectedAssetId !== null) {
        const isOtherInteractive =
          target instanceof HTMLElement &&
          target.dataset.photoTile !== 'true' &&
          Boolean(
            target.closest("button, a, summary, [role='button'], [role='radio'], [role='switch'], [role='menuitem']"),
          )
        if (!isOtherInteractive) {
          e.preventDefault()
          props.onOpenLightbox?.(props.selectedAssetId)
          return
        }
      }

      if (e.key === 'Escape') {
        if (props.selectedAssetId !== null) {
          e.preventDefault()
          props.onSelectAsset(null)
        }
        return
      }

      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
        return
      }

      const currentAssets = props.assets
      if (currentAssets.length === 0) {
        return
      }

      const currentId = props.selectedAssetId
      let nextId: number | null = null

      if (currentId === null) {
        nextId =
          e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? currentAssets[currentAssets.length - 1].id
            : currentAssets[0].id
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const currentIndex = currentAssets.findIndex((a) => a.id === currentId)
        if (currentIndex === -1) {
          nextId = currentAssets[0].id
        } else {
          const delta = e.key === 'ArrowRight' ? 1 : -1
          const nextIndex = Math.max(0, Math.min(currentAssets.length - 1, currentIndex + delta))
          nextId = currentAssets[nextIndex].id
        }
      } else {
        const rows = layout().rows
        let currentRowIdx = -1
        let currentCenter = 0
        for (let r = 0; r < rows.length; r += 1) {
          const found = rows[r].items.find((item) => item.id === currentId)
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
      if (nextId !== null && nextId !== currentId) {
        props.onSelectAsset(nextId)
        ensureRowVisible(nextId)
      }
    }

    props.onRegisterDensityStepper?.(handleDensityStep)
    props.onRegisterViewSwapHooks?.({ prepare: prepareViewSwap, cancel: cancelViewSwap })
    props.onRegisterGridBridgeHooks?.({
      getTileRect: (uuid) => tileEls.get(uuid)?.getBoundingClientRect() ?? null,
      ensureAssetVisible: ensureRowVisible,
    })
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      props.onRegisterDensityStepper?.(null)
      props.onRegisterViewSwapHooks?.(null)
      props.onRegisterGridBridgeHooks?.(null)
      setPredecodeTargets([])
      window.removeEventListener('keydown', handleKeyDown)
      observer.disconnect()
      cancelActiveFlip()
      pendingFlip = null
      pendingSwapRects = null
      pendingTargetRowHeight = null
      cachedPrecomputedLayout = null
      clearProgrammaticScrollGuard()
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer)
      }
      if (scrollSettleTimer !== undefined) {
        clearTimeout(scrollSettleTimer)
      }
    }
  })

  createEffect(
    () => currentThumbEpoch(),
    () => {
      clearThumbCache()
      failedUrls.clear()
      setSettledVersion((v) => v + 1)
    },
    { defer: true },
  )

  createEffect(
    () => currentRetryFailedEpoch(),
    () => {
      failedUrls.clear()
      setSettledVersion((v) => v + 1)
    },
    { defer: true },
  )

  const layout = createMemo(() => {
    const assets = layoutAssets()
    const width = containerWidth()
    const targetH = props.targetRowHeight
    const paddingTop = 12 + (props.topInset ?? 0)
    const cached = cachedPrecomputedLayout
    cachedPrecomputedLayout = null
    if (
      cached &&
      cached.assets === assets &&
      cached.containerWidth === width &&
      cached.targetRowHeight === targetH &&
      cached.paddingTop === paddingTop
    ) {
      return cached.result
    }
    return computeJustifiedLayout(assets, {
      containerWidth: width,
      targetRowHeight: targetH,
      gap: 6,
      padding: 12,
      paddingTop,
    })
  })

  const positionedRowCache = createMemo(() => ({
    assets: currentAssets(),
    cache: Array.from<PositionedTile[] | undefined>({ length: layout().rows.length }),
  }))

  const getRowTiles = (rowIndex: number): PositionedTile[] => {
    const { assets, cache } = positionedRowCache()
    const cached = cache[rowIndex]
    if (cached) {
      return cached
    }
    const row = layout().rows[rowIndex]
    const built: PositionedTile[] = []
    if (row) {
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex]
        if (asset) {
          built.push({
            id: tile.id,
            rowIndex,
            asset,
            left: tile.left,
            top: row.top,
            width: tile.width,
            height: tile.height,
          })
        }
      }
    }
    cache[rowIndex] = built
    return built
  }

  const viewportRowRange = createMemo(() => getVisibleRowRange(layout().rows, scrollTop(), viewportHeight(), 0, 0), {
    equals: rowRangeEquals,
  })

  const viewportHasColdPending = createMemo(() => {
    settledVersion()
    if (isFastScrolling()) {
      viewportPendingCached = true
      return true
    }
    const vp = viewportRowRange()
    const rows = layout().rows
    const assets = currentAssets()
    const epoch = currentThumbEpoch()
    for (let r = vp.start; r < vp.end; r += 1) {
      const row = rows[r]
      if (!row) {
        continue
      }
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex]
        if (!asset) {
          continue
        }
        const url = buildThumbUrl(asset.thumbUrl, epoch)
        if (!url) {
          continue
        }
        if (!isThumbDecoded(url) && !failedUrls.has(url)) {
          viewportPendingCached = true
          return true
        }
      }
    }
    viewportPendingCached = false
    return false
  })

  const handleThumbSettled = (url: string, ok: boolean) => {
    if (!url) {
      return
    }
    if (ok) {
      failedUrls.delete(url)
    } else {
      failedUrls.add(url)
    }
    if (viewportPendingCached) {
      setSettledVersion((v) => v + 1)
    }
  }

  const renderedRowRange = createMemo(
    () => {
      const dir = scrollDir()
      const lead = leadingOverscan()
      const trail = isFastScrolling()
        ? RENDER_OVERSCAN_FAST_TRAILING_PX
        : isScrolling()
          ? RENDER_OVERSCAN_TRAILING_PX
          : RENDER_OVERSCAN_IDLE_PX
      const overscanTop = dir < 0 ? lead : trail
      const overscanBottom = dir > 0 ? lead : trail
      return getVisibleRowRange(layout().rows, scrollTop(), viewportHeight(), overscanTop, overscanBottom)
    },
    { equals: rowRangeEquals },
  )

  const predecodeRowRange = createMemo(
    () => {
      const dir = scrollDir()
      const aheadTop = dir < 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX
      const aheadBottom = dir > 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX
      return getVisibleRowRange(layout().rows, scrollTop(), viewportHeight(), aheadTop, aheadBottom)
    },
    { equals: rowRangeEquals },
  )

  const visibleTiles = createMemo<PositionedTile[]>(() => {
    const range = renderedRowRange()
    const out: PositionedTile[] = []
    for (let r = range.start; r < range.end; r += 1) {
      const rowTiles = getRowTiles(r)
      for (let i = 0; i < rowTiles.length; i += 1) {
        out.push(rowTiles[i])
      }
    }
    return out
  })

  const predecodeEnabled = createMemo(() => !props.lightboxOpen && !isFastScrolling() && !viewportHasColdPending())

  createEffect(
    () => {
      if (!predecodeEnabled()) {
        return null
      }
      return {
        rows: layout().rows,
        assets: currentAssets(),
        renderedRange: renderedRowRange(),
        preRange: predecodeRowRange(),
        dir: scrollDir(),
        epoch: currentThumbEpoch(),
      }
    },
    (input) => {
      if (!input) {
        setPredecodeTargets([])
        return
      }
      setPredecodeTargets(
        collectPredecodeUrls(input.rows, input.assets, input.renderedRange, input.preRange, input.dir, input.epoch),
      )
    },
  )

  const playFlipAnimations = (flip: PendingFlip, nextLayout: JustifiedLayoutResult, actualScrollTop: number) => {
    if (prefersReducedMotion()) {
      return
    }
    untrack(() => {
      const vpH = scrollEl?.clientHeight || viewportHeight()
      const range = getVisibleRowRange(nextLayout.rows, actualScrollTop, vpH, 200, 200)

      for (let r = range.start; r < range.end; r += 1) {
        const tiles = getRowTiles(r)
        for (const tile of tiles) {
          const uuid = tile.asset.uuid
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

  createEffect(
    () => ({ nextLayout: layout(), seq: flipSeq() }),
    ({ nextLayout }) => {
      if (!pendingFlip) {
        return
      }
      const flip = pendingFlip
      pendingFlip = null
      pendingTargetRowHeight = null
      const actualScrollTop = applyProgrammaticScroll(flip.targetScrollTop)
      playFlipAnimations(flip, nextLayout, actualScrollTop)
    },
    { defer: true },
  )

  return (
    <div
      ref={(el) => {
        scrollEl = el
      }}
      onScroll={handleScroll}
      onClick={(e) => {
        if (
          props.selectedAssetId !== null &&
          (e.target === e.currentTarget || (e.target instanceof HTMLElement && e.target.dataset.gridSurface === 'true'))
        ) {
          props.onSelectAsset(null)
        }
      }}
      class={scrollContainerClass}
    >
      <div
        data-grid-surface="true"
        data-scrolling={isScrolling() ? 'true' : 'false'}
        data-reflowing={layoutMode() !== 'idle' ? 'true' : 'false'}
        style={{ height: `${layout().totalHeight}px` }}
        class={gridSurfaceClass}
      >
        <For each={visibleTiles()} keyed={(tile) => tile.asset.uuid}>
          {(tile) => {
            const isInViewport = createMemo(() => {
              const vp = viewportRowRange()
              const r = tile().rowIndex
              return r >= vp.start && r < vp.end
            })
            const deferColdLoad = createMemo(() => isFastScrolling() || (!isInViewport() && viewportHasColdPending()))
            return (
              <PhotoTile
                asset={tile().asset}
                thumbhashes={props.thumbhashes}
                left={tile().left}
                top={tile().top}
                width={tile().width}
                height={tile().height}
                animateReflow={layoutMode() !== 'idle'}
                animateEnter={layoutMode() === 'swap'}
                selected={Boolean(selectionMap[tile().id])}
                showBadges={props.showBadges}
                thumbEpoch={currentThumbEpoch()}
                deferColdLoad={deferColdLoad()}
                fastScrolling={isFastScrolling()}
                retryFailedEpoch={currentRetryFailedEpoch()}
                onTileEl={handleTileEl}
                onThumbSettled={handleThumbSettled}
                onSelect={props.onSelectAsset}
                onOpenLightbox={props.onOpenLightbox}
              />
            )
          }}
        </For>
      </div>
    </div>
  )
}
