import { createEffect, createMemo, createProjection, createSignal, For, onSettled, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import type { AssetDTO, GridBridgeHooks, ViewSwapHooks } from '@/stores'
import { createGridFlipController, type PositionedTile, type VisualTileRect } from './gridFlip'
import { createGridKeyDownHandler } from './gridKeyboard'
import { computeJustifiedLayout, getVisibleRowRange, resolveNextTargetRowHeight } from './justifiedLayout'
import { PhotoTile } from './PhotoTile'
import { setPredecodeTargets } from './thumbCache'
import { useGridPredecode, type RowRange } from './useGridPredecode'
import {
  RENDER_OVERSCAN_FAST_TRAILING_PX,
  RENDER_OVERSCAN_IDLE_PX,
  RENDER_OVERSCAN_TRAILING_PX,
  useGridScroll,
} from './useGridScroll'

const SIDEBAR_WIDTH = 220
const INSPECTOR_WIDTH = 280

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

function rowRangeEquals(a: RowRange, b: RowRange): boolean {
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

  let clearFailedUrls = () => {}
  let getRowTilesFn: (rowIndex: number) => PositionedTile[] = () => []

  const scroll = useGridScroll({
    getScrollEl: () => scrollEl,
    getViewportHeight: viewportHeight,
    getLayout: () => layout(),
    getTopInset: () => props.topInset ?? 0,
    onScrolledChange: (scrolled) => props.onScrolledChange?.(scrolled),
    onInterruptReflow: () => flip.interruptReflow(),
  })

  const flip = createGridFlipController({
    getScrollEl: () => scrollEl,
    getContainerWidth: containerWidth,
    setContainerWidth,
    getViewportHeight: viewportHeight,
    setViewportHeight,
    getScrollTop: scroll.scrollTop,
    getLayout: () => layout(),
    getLayoutAssets: layoutAssets,
    getCurrentAssets: currentAssets,
    getRowTiles: (rowIndex) => getRowTilesFn(rowIndex),
    getTopInset: () => props.topInset ?? 0,
    getSelectedAssetId: () => props.selectedAssetId,
    clearPredecodeTargets: () => setPredecodeTargets([]),
    clearFailedUrls: () => clearFailedUrls(),
  })

  const layout = createMemo(() => {
    const assets = layoutAssets()
    const width = containerWidth()
    const targetH = props.targetRowHeight
    const paddingTop = 12 + (props.topInset ?? 0)
    const cached = flip.consumeCachedLayout()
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
  getRowTilesFn = getRowTiles

  const viewportRowRange = createMemo(
    () => getVisibleRowRange(layout().rows, scroll.scrollTop(), viewportHeight(), 0, 0),
    { equals: rowRangeEquals },
  )

  const renderedRowRange = createMemo(
    () => {
      const dir = scroll.scrollDir()
      const lead = scroll.leadingOverscan()
      const trail = scroll.isFastScrolling()
        ? RENDER_OVERSCAN_FAST_TRAILING_PX
        : scroll.isScrolling()
          ? RENDER_OVERSCAN_TRAILING_PX
          : RENDER_OVERSCAN_IDLE_PX
      const overscanTop = dir < 0 ? lead : trail
      const overscanBottom = dir > 0 ? lead : trail
      return getVisibleRowRange(layout().rows, scroll.scrollTop(), viewportHeight(), overscanTop, overscanBottom)
    },
    { equals: rowRangeEquals },
  )

  const predecode = useGridPredecode({
    getRows: () => layout().rows,
    getAssets: currentAssets,
    getScrollTop: scroll.scrollTop,
    getViewportHeight: viewportHeight,
    getScrollDir: scroll.scrollDir,
    isFastScrolling: scroll.isFastScrolling,
    isLightboxOpen: () => Boolean(props.lightboxOpen),
    getThumbEpoch: currentThumbEpoch,
    getRetryFailedEpoch: currentRetryFailedEpoch,
    getViewportRowRange: viewportRowRange,
    getRenderedRowRange: renderedRowRange,
    rowRangeEquals,
  })
  clearFailedUrls = predecode.clearFailedUrls

  const handleDensityStep = (direction: -1 | 1) => {
    const activeTargetH = flip.getPendingTargetRowHeight() ?? untrack(currentTargetRowHeight)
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

    const pending = flip.getPendingFlip()
    const rects = pending ? pending.rects : flip.captureVisualRects()
    const anchorState = pending?.anchorState ?? flip.captureScrollAnchor()
    flip.cancelActiveFlip()

    const nextLayout = flip.precomputeLayout(width, nextH)
    const targetScrollTop = flip.resolveAnchoredScrollTop(nextLayout, anchorState)

    flip.setPendingTargetRowHeight(nextH)
    flip.setPendingFlip({
      rects,
      anchorState,
      targetScrollTop,
      fadeNewTiles: true,
    })

    scroll.resetScrollActivity()
    scroll.commitScrollTop(targetScrollTop)
    flip.setLayoutMode('reflow')
    flip.scheduleIdleReset()
    flip.bumpFlipSeq()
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
          const pending = flip.getPendingFlip()
          const rects = pending ? pending.rects : flip.captureVisualRects()
          const anchorState = pending?.anchorState ?? flip.captureScrollAnchor()
          flip.cancelActiveFlip()

          const activeTargetH = flip.getPendingTargetRowHeight() ?? untrack(currentTargetRowHeight)
          const nextLayout = flip.precomputeLayout(targetWidth, activeTargetH)
          const targetScrollTop = flip.resolveAnchoredScrollTop(nextLayout, anchorState)

          flip.setPendingFlip({
            rects,
            anchorState,
            targetScrollTop,
            fadeNewTiles: true,
          })
          flip.setLockedRootWidth(rootWidth)
          flip.setPanelAnimating(true)
          setContainerWidth(targetWidth)
          scroll.commitScrollTop(targetScrollTop)
          flip.setLayoutMode('reflow')
          flip.scheduleIdleReset()
          flip.bumpFlipSeq()
          return
        }
        flip.setLockedRootWidth(rootWidth)
        flip.setPanelAnimating(true)
      }
      flip.setLayoutMode('reflow')
      flip.scheduleIdleReset()
    },
    { defer: true },
  )

  let lastViewKey = untrack(currentViewKey)
  createEffect(
    () => currentViewKey(),
    (nextKey) => {
      if (nextKey === lastViewKey) {
        return
      }
      lastViewKey = nextKey
      flip.prepareViewSwap()
    },
    { defer: true },
  )

  createEffect(
    () => currentAssets(),
    () => {
      if (scrollEl && scrollEl.clientWidth > 0 && !flip.getPanelAnimating()) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth))
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
      }
      const swapRects: Map<string, VisualTileRect> | null = flip.consumePendingViewSwap()
      if (swapRects) {
        scroll.prepareForViewSwapScrollReset()
        flip.setPendingFlip({
          rects: swapRects,
          anchorState: null,
          targetScrollTop: 0,
          fadeNewTiles: false,
        })
        flip.setLayoutMode('swap')
        flip.scheduleIdleReset()
        flip.bumpFlipSeq()
      }
    },
    { defer: true },
  )

  createEffect(
    () => currentTargetRowHeight(),
    () => {
      flip.setPendingTargetRowHeight(null)
      if (flip.getPendingFlip() !== null || untrack(flip.layoutMode) !== 'idle') {
        return
      }
      flip.setLayoutMode('reflow')
      flip.scheduleIdleReset()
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
        if (flip.getPanelAnimating() && Math.abs(currentRootWidth - flip.getLockedRootWidth()) <= 1) {
          setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)))
          continue
        }
        flip.setPanelAnimating(false)
        setContainerWidth(Math.max(320, Math.floor(entry.contentRect.width)))
        setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)))
      }
    })
    observer.observe(scrollEl)

    const handleKeyDown = createGridKeyDownHandler({
      isLightboxOpen: () => Boolean(props.lightboxOpen),
      getSelectedAssetId: () => props.selectedAssetId,
      getAssets: () => props.assets,
      getLayout: layout,
      onSelectAsset: props.onSelectAsset,
      onOpenLightbox: props.onOpenLightbox,
      ensureRowVisible: scroll.ensureRowVisible,
    })

    props.onRegisterDensityStepper?.(handleDensityStep)
    props.onRegisterViewSwapHooks?.({ prepare: flip.prepareViewSwap, cancel: flip.cancelViewSwap })
    props.onRegisterGridBridgeHooks?.({
      getTileRect: flip.getTileRect,
      ensureAssetVisible: scroll.ensureRowVisible,
    })
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      props.onRegisterDensityStepper?.(null)
      props.onRegisterViewSwapHooks?.(null)
      props.onRegisterGridBridgeHooks?.(null)
      setPredecodeTargets([])
      window.removeEventListener('keydown', handleKeyDown)
      observer.disconnect()
      flip.cleanup()
      scroll.cleanup()
    }
  })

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

  createEffect(
    () => ({ nextLayout: layout(), seq: flip.flipSeq() }),
    ({ nextLayout }) => {
      const nextFlip = flip.takePendingFlip()
      if (!nextFlip) {
        return
      }
      const actualScrollTop = scroll.applyProgrammaticScroll(nextFlip.targetScrollTop)
      flip.playFlipAnimations(nextFlip, nextLayout, actualScrollTop)
    },
    { defer: true },
  )

  return (
    <div
      ref={(el) => {
        scrollEl = el
      }}
      onScroll={scroll.handleScroll}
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
        data-scrolling={scroll.isScrolling() ? 'true' : 'false'}
        data-reflowing={flip.layoutMode() !== 'idle' ? 'true' : 'false'}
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
            const deferColdLoad = createMemo(
              () => scroll.isFastScrolling() || (!isInViewport() && predecode.viewportHasColdPending()),
            )
            return (
              <PhotoTile
                asset={tile().asset}
                thumbhashes={props.thumbhashes}
                left={tile().left}
                top={tile().top}
                width={tile().width}
                height={tile().height}
                animateReflow={flip.layoutMode() !== 'idle'}
                animateEnter={flip.layoutMode() === 'swap'}
                selected={Boolean(selectionMap[tile().id])}
                showBadges={props.showBadges}
                thumbEpoch={currentThumbEpoch()}
                deferColdLoad={deferColdLoad()}
                fastScrolling={scroll.isFastScrolling()}
                retryFailedEpoch={currentRetryFailedEpoch()}
                onTileEl={flip.handleTileEl}
                onThumbSettled={predecode.handleThumbSettled}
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
