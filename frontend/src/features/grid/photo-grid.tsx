import { createHotkey, HotkeysProvider, useAppHotkeys, useHotkeysContext } from '@tanstack/solid-hotkeys'
import {
  children,
  createEffect,
  createMemo,
  createProjection,
  createSignal,
  For,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js'
import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import { CommandContext, folioAppHotkeys } from '@/features/commands'
import { areOrdersEqual, nudgeAssetsInOrder } from '@/lib/collection-order'
import type { GridScrollBookmark } from '@/lib/filter'
import type { AssetDTO, GridBridgeHooks, ViewSwapHooks } from '@/stores'
import { useMessages } from '@/stores'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/ui'
import { createGridDragController } from './grid-drag'
import { GridDragGhost } from './grid-drag-ghost'
import { createGridFlipController, type PositionedTile, type VisualTileRect } from './grid-flip'
import { createGridKeyboardActions, type GridKeyboardActions } from './grid-keyboard'
import { computeJustifiedLayout, getVisibleRowRange, resolveNextTargetRowHeight } from './justified-layout'
import { PhotoGridContextMenu, type GridContextTarget, type GridRatingSummary } from './photo-grid-context-menu'
import { PhotoTile, type PhotoTileLabels, type TileClickModifiers } from './photo-tile'
import { setPredecodeTargets } from '@/lib/thumb-cache'
import { useGridPredecode, type RowRange } from './use-grid-predecode'
import {
  RENDER_OVERSCAN_FAST_TRAILING_PX,
  RENDER_OVERSCAN_IDLE_PX,
  RENDER_OVERSCAN_TRAILING_PX,
  useGridScroll,
} from './use-grid-scroll'

const SIDEBAR_WIDTH = 220
const INSPECTOR_WIDTH = 280

export interface PhotoGridProps {
  assets: readonly AssetDTO[]
  thumbhashes?: Readonly<Record<number, string>>
  targetRowHeight: number
  selectedAssetIds: ReadonlySet<number>
  primarySelectedId?: number | null
  showBadges: boolean
  thumbEpoch: number
  retryFailedEpoch?: number
  sidebarOpenOnDesktop: boolean
  inspectorOpenOnDesktop?: boolean
  lightboxOpen?: boolean
  viewKey: string
  topInset?: number
  bottomInset?: number
  header?: JSX.Element
  headerHeightEstimate?: number
  canReorder?: boolean
  onReorderAssets?: (orderedIds: number[]) => void
  onDraggingChange?: (dragging: boolean) => void
  onTargetRowHeightChange?: (height: number) => void
  onRegisterDensityStepper?: (stepper: ((direction: -1 | 1) => void) | null) => void
  onRegisterViewSwapHooks?: (hooks: ViewSwapHooks | null) => void
  onRegisterGridBridgeHooks?: (hooks: GridBridgeHooks | null) => void
  consumePendingMountScrollRestore?: () => GridScrollBookmark | null
  onScrolledChange?: (scrolled: boolean) => void
  onSelectAsset: (id: number | null, modifiers?: TileClickModifiers) => void
  onToggleSelectAsset?: (id: number) => void
  onExtendSelection?: (targetId: number) => void
  onOpenLightbox?: (id: number, options?: { fromSpaceKey?: boolean }) => void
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

const fastScrollDateAnchorClass = css({
  position: 'sticky',
  top: '0',
  zIndex: 'sticky',
  h: '0',
  overflow: 'visible',
  display: 'flex',
  justifyContent: 'flex-end',
  alignItems: 'flex-start',
  pr: '3',
  pointerEvents: 'none',
})

const fastScrollDatePillClass = css({
  pointerEvents: 'none',
  h: 'controlSm',
  px: '2.5',
  borderRadius: 'full',
  bg: 'bg.chrome',
  border: 'hairline',
  boxShadow: 'subtle',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  display: 'inline-flex',
  alignItems: 'center',
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.default',
  transitionProperty: 'opacity',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
  },
  _reducedTransparency: {
    backdropFilter: 'none',
    bg: 'bg.float',
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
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
    if (a[i].id !== b[i].id || a[i].uuid !== b[i].uuid || a[i].width !== b[i].width || a[i].height !== b[i].height) {
      return false
    }
  }
  return true
}

function PhotoGridHotkeys(props: {
  actions: GridKeyboardActions
  enabled: boolean
  canOpenLightbox: boolean
  canNudge: boolean
  registerStandaloneEscape: boolean
}) {
  const ctx = useHotkeysContext()
  const appHotkeys = ctx?.appHotkeysStore ? useAppHotkeys() : null
  const getDef = <K extends keyof typeof folioAppHotkeys>(id: K) =>
    appHotkeys ? appHotkeys()[id] : folioAppHotkeys[id]

  const isEnabled = () => props.enabled

  createHotkey(
    () => getDef('grid.moveLeft'),
    () => props.actions.move('left', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.moveRight'),
    () => props.actions.move('right', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.moveUp'),
    () => props.actions.move('up', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.moveDown'),
    () => props.actions.move('down', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendLeft'),
    () => props.actions.move('left', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendRight'),
    () => props.actions.move('right', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendUp'),
    () => props.actions.move('up', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendDown'),
    () => props.actions.move('down', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.home'),
    () => props.actions.move('home', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.end'),
    () => props.actions.move('end', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.pageUp'),
    () => props.actions.move('pageUp', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.pageDown'),
    () => props.actions.move('pageDown', false),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendHome'),
    () => props.actions.move('home', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendEnd'),
    () => props.actions.move('end', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendPageUp'),
    () => props.actions.move('pageUp', true),
    () => ({ enabled: isEnabled() }),
  )
  createHotkey(
    () => getDef('grid.extendPageDown'),
    () => props.actions.move('pageDown', true),
    () => ({ enabled: isEnabled() }),
  )

  createHotkey(
    () => getDef('collection.nudgeLeft'),
    () => props.actions.nudge(-1),
    () => ({ enabled: isEnabled() && props.canNudge }),
  )
  createHotkey(
    () => getDef('collection.nudgeRight'),
    () => props.actions.nudge(1),
    () => ({ enabled: isEnabled() && props.canNudge }),
  )
  createHotkey(
    () => getDef('asset.openLightbox'),
    (e) => props.actions.openLightbox(e),
    () => ({ enabled: isEnabled() && props.canOpenLightbox }),
  )
  createHotkey(
    () => getDef('selection.clear'),
    () => props.actions.clearSelection(),
    () => ({ enabled: isEnabled() && props.registerStandaloneEscape }),
  )

  return null
}

export function PhotoGrid(props: PhotoGridProps) {
  const m = useMessages()
  const tileLabels = createMemo<PhotoTileLabels>(() => ({
    missingTitle: m().grid.missingTitle,
    missingBadge: m().grid.missingBadge,
    pickPill: m().grid.pickPill,
    rejectPill: m().grid.rejectPill,
    ratingAria: m().grid.ratingAria,
  }))
  let scrollEl: HTMLDivElement | undefined
  const [headerEl, setHeaderEl] = createSignal<HTMLDivElement | undefined>(undefined)
  const commands = useContext(CommandContext)
  const parentHotkeys = useHotkeysContext()
  const [containerWidth, setContainerWidth] = createSignal(900)
  const [viewportHeight, setViewportHeight] = createSignal(720)
  const resolvedHeader = children(() => props.header)
  const hasHeader = createMemo(() => {
    const value = resolvedHeader()
    return Array.isArray(value) ? value.length > 0 : Boolean(value)
  })
  const [measuredHeaderHeight, setMeasuredHeaderHeight] = createSignal<number | null>(null)
  const [contextMenuOpen, setContextMenuOpen] = createSignal(false)
  const [contextTarget, setContextTarget] = createSignal<GridContextTarget>('canvas')
  const headerOffset = createMemo(() => {
    if (!hasHeader()) {
      return 0
    }
    return measuredHeaderHeight() ?? props.headerHeightEstimate ?? 0
  })

  createEffect(
    () => (hasHeader() ? headerEl() : undefined),
    (el) => {
      if (!el) {
        setMeasuredHeaderHeight(null)
        setHeaderEl(undefined)
        return
      }
      if (el.offsetHeight > 0) {
        setMeasuredHeaderHeight(el.offsetHeight)
      }
      if (typeof ResizeObserver === 'undefined') {
        return
      }
      const headerObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          setMeasuredHeaderHeight(Math.round(entry.contentRect.height))
        }
      })
      headerObserver.observe(el)
      return () => {
        headerObserver.disconnect()
      }
    },
  )

  const contextRatingSummary = createMemo<GridRatingSummary>(() => {
    const selectedIds = props.selectedAssetIds
    if (!contextMenuOpen() || selectedIds.size === 0) {
      return { value: 0, mixed: false }
    }
    let first: number | null = null
    for (const asset of props.assets) {
      if (!selectedIds.has(asset.id)) {
        continue
      }
      if (first === null) {
        first = asset.rating
      } else if (asset.rating !== first) {
        return { value: 0, mixed: true }
      }
    }
    return { value: first ?? 0, mixed: false }
  })

  const sidebarOpen = createMemo(() => props.sidebarOpenOnDesktop)
  const inspectorOpen = createMemo(() => Boolean(props.inspectorOpenOnDesktop))
  const currentViewKey = createMemo(() => props.viewKey)
  const canReorder = createMemo(() => Boolean(props.canReorder) && !props.lightboxOpen)
  const currentTargetRowHeight = createMemo(() => props.targetRowHeight)
  const currentThumbEpoch = createMemo(() => props.thumbEpoch)
  const currentRetryFailedEpoch = createMemo(() => props.retryFailedEpoch ?? 0)
  const multiSelectActive = createMemo(() => props.selectedAssetIds.size > 1)
  const resolvedPrimaryId = createMemo(() => {
    if (props.primarySelectedId !== undefined) {
      return props.primarySelectedId
    }
    for (const id of props.selectedAssetIds) {
      return id
    }
    return null
  })

  let prevSelectedIds = new Set<number>()
  const selectionMap = createProjection<Record<number, boolean>>((draft) => {
    const nextIds = props.selectedAssetIds
    for (const id of prevSelectedIds) {
      if (!nextIds.has(id)) {
        delete draft[id]
      }
    }
    for (const id of nextIds) {
      if (!prevSelectedIds.has(id)) {
        draft[id] = true
      }
    }
    prevSelectedIds = new Set(nextIds)
  }, {})

  let prevPrimaryId: number | null = null
  const primaryMap = createProjection<Record<number, boolean>>((draft) => {
    const nextId = resolvedPrimaryId()
    if (prevPrimaryId !== null && prevPrimaryId !== nextId) {
      delete draft[prevPrimaryId]
    }
    if (nextId !== null) {
      draft[nextId] = true
    }
    prevPrimaryId = nextId
  }, {})

  let clearFailedUrls = () => {}
  let getRowTilesFn: (rowIndex: number) => PositionedTile[] = () => []
  let layoutAccessor: () => ReturnType<typeof computeJustifiedLayout> = () => ({
    rows: [],
    rowIndexById: new Map(),
    totalHeight: 0,
  })
  let flipRef: ReturnType<typeof createGridFlipController> | undefined
  let commitScrollTopFn: (top: number) => void = () => {}

  const drag = createGridDragController({
    canReorder,
    getScrollEl: () => scrollEl,
    getTopInset: () => props.topInset ?? 0,
    getBottomInset: () => props.bottomInset ?? 0,
    getAssets: () => props.assets,
    getSelectedIds: () => props.selectedAssetIds,
    getLayout: () => layoutAccessor(),
    getThumbEpoch: currentThumbEpoch,
    getFlip: () => flipRef,
    commitScrollTop: (top) => commitScrollTopFn(top),
    onReorderAssets: (orderedIds) => props.onReorderAssets?.(orderedIds),
    onDraggingChange: (dragging) => props.onDraggingChange?.(dragging),
  })

  let prevDraggingIds = new Set<number>()
  const draggingMap = createProjection<Record<number, boolean>>((draft) => {
    const nextIds = drag.draggingIds()
    for (const id of prevDraggingIds) {
      if (!nextIds.has(id)) {
        delete draft[id]
      }
    }
    for (const id of nextIds) {
      if (!prevDraggingIds.has(id)) {
        draft[id] = true
      }
    }
    prevDraggingIds = new Set(nextIds)
  }, {})

  const currentAssets = createMemo(() => drag.previewAssets() ?? props.assets)
  const layoutAssets = createMemo(() => currentAssets(), { equals: sameLayoutGeometry })

  const scroll = useGridScroll({
    getScrollEl: () => scrollEl,
    getViewportHeight: viewportHeight,
    getLayout: () => layout(),
    getTopInset: () => props.topInset ?? 0,
    getBottomInset: () => props.bottomInset ?? 0,
    onScrolledChange: (scrolled) => props.onScrolledChange?.(scrolled),
    onInterruptReflow: () => flip.interruptReflow(),
    isDragging: () => drag.draggingIds().size > 0,
  })
  commitScrollTopFn = scroll.commitScrollTop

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
    getHeaderOffset: headerOffset,
    getSelectedAssetId: () => resolvedPrimaryId(),
    clearPredecodeTargets: () => setPredecodeTargets([]),
    clearFailedUrls: () => clearFailedUrls(),
  })
  flipRef = flip

  const layout = createMemo(() => {
    const assets = layoutAssets()
    const width = containerWidth()
    const targetH = props.targetRowHeight
    const paddingTop = 12 + (props.topInset ?? 0) + headerOffset()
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
  layoutAccessor = layout

  const positionedRowCache = createMemo(() => {
    const nextLayout = layout()
    return {
      layout: nextLayout,
      assets: untrack(currentAssets),
      cache: Array.from<PositionedTile[] | undefined>({ length: nextLayout.rows.length }),
    }
  })

  const getRowTiles = (rowIndex: number): PositionedTile[] => {
    const { layout: curLayout, assets, cache } = positionedRowCache()
    const cached = cache[rowIndex]
    if (cached) {
      return cached
    }
    const row = curLayout.rows[rowIndex]
    const built: PositionedTile[] = []
    if (row) {
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex]
        if (asset) {
          built.push({
            id: tile.id,
            rowIndex,
            itemIndex: tile.itemIndex,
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
      let targetWidth = untrack(containerWidth)
      let targetVpH = untrack(viewportHeight)
      if (scrollEl && scrollEl.clientWidth > 0 && !flip.getPanelAnimating()) {
        targetWidth = Math.max(320, scrollEl.clientWidth)
        targetVpH = Math.max(200, scrollEl.clientHeight || 720)
        setContainerWidth(targetWidth)
        setViewportHeight(targetVpH)
      }
      const swapRects: Map<string, VisualTileRect> | null = flip.consumePendingViewSwap()
      if (swapRects) {
        flip.consumePendingFilterTransition()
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
        return
      }
      const filterPlan = flip.consumePendingFilterTransition()
      if (filterPlan) {
        const nextLayout = flip.precomputeLayout(targetWidth, untrack(currentTargetRowHeight))
        const nextAssets = untrack(currentAssets)
        const targetScrollTop = flip.resolveFilterScrollTop(nextLayout, nextAssets, filterPlan, targetVpH)
        flip.setPendingFlip({
          rects: filterPlan.rects,
          anchorState: null,
          targetScrollTop,
          fadeNewTiles: filterPlan.fadeNewTiles,
        })
        scroll.resetScrollActivity()
        scroll.commitScrollTop(targetScrollTop)
        flip.setLayoutMode('reflow')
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

  let disposed = false
  let pendingFocusRaf: number | null = null
  let pendingNudgeRaf: number | null = null
  const cancelPendingFocus = () => {
    if (pendingFocusRaf !== null) {
      window.cancelAnimationFrame(pendingFocusRaf)
      pendingFocusRaf = null
    }
    if (pendingNudgeRaf !== null) {
      window.cancelAnimationFrame(pendingNudgeRaf)
      pendingNudgeRaf = null
    }
  }

  const focusTile = (targetId: number) => {
    cancelPendingFocus()
    const tile = scrollEl?.querySelector<HTMLButtonElement>(`[data-photo-tile='true'][data-asset-id='${targetId}']`)
    if (tile) {
      tile.focus({ preventScroll: true })
      return
    }
    pendingFocusRaf = window.requestAnimationFrame(() => {
      pendingFocusRaf = null
      if (disposed || untrack(resolvedPrimaryId) !== targetId) {
        return
      }
      const nextTile = scrollEl?.querySelector<HTMLButtonElement>(
        `[data-photo-tile='true'][data-asset-id='${targetId}']`,
      )
      nextTile?.focus({ preventScroll: true })
    })
  }

  const getViewportBounds = () => {
    if (!scrollEl) {
      return null
    }
    const curScrollTop = scrollEl.scrollTop
    const curHeight = scrollEl.clientHeight > 0 ? scrollEl.clientHeight : untrack(viewportHeight)
    if (curHeight <= 0) {
      return null
    }
    const topInset = props.topInset ?? 0
    const bottomInset = props.bottomInset ?? 0
    const top = curScrollTop + topInset
    const bottom = curScrollTop + curHeight - bottomInset
    if (bottom <= top) {
      return { top: curScrollTop, bottom: curScrollTop + curHeight }
    }
    return { top, bottom }
  }

  const handleNudgeOrder = (delta: -1 | 1) => {
    if (!untrack(canReorder) || !scrollEl) {
      return
    }
    const list = untrack(currentAssets)
    const selected = props.selectedAssetIds
    if (list.length <= 1 || selected.size === 0) {
      return
    }
    const curIds = list.map((a) => a.id)
    const nextIds = nudgeAssetsInOrder(curIds, selected, delta)
    if (areOrdersEqual(nextIds, curIds)) {
      return
    }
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
    props.onReorderAssets?.(nextIds)
    flip.bumpFlipSeq()
    const primaryId = untrack(resolvedPrimaryId)
    if (primaryId !== null) {
      if (pendingNudgeRaf !== null) {
        window.cancelAnimationFrame(pendingNudgeRaf)
      }
      pendingNudgeRaf = window.requestAnimationFrame(() => {
        pendingNudgeRaf = null
        if (!disposed) {
          scroll.ensureRowVisible(primaryId)
        }
      })
    }
  }

  const keyboardActions = createGridKeyboardActions({
    isLightboxOpen: () => Boolean(props.lightboxOpen),
    getPrimarySelectedId: () => resolvedPrimaryId(),
    getAssets: () => props.assets,
    getLayout: layout,
    getViewportBounds,
    onSelectSingle: (id) => props.onSelectAsset(id),
    onExtendRange: props.onExtendSelection,
    onOpenLightbox: props.onOpenLightbox,
    canReorder,
    onNudgeOrder: handleNudgeOrder,
    ensureRowVisible: scroll.ensureRowVisible,
    focusTile,
  })

  onSettled(() => {
    if (!scrollEl) {
      return
    }
    if (scrollEl.clientWidth > 0) {
      setContainerWidth(Math.max(320, scrollEl.clientWidth))
      setViewportHeight(Math.max(200, scrollEl.clientHeight || 720))
    }

    let resizeRaf: number | null = null
    let pendingWidth = 0
    let pendingHeight = 0
    const applyResize = () => {
      resizeRaf = null
      if (disposed || !scrollEl) {
        return
      }
      const currentRootWidth = scrollEl.parentElement?.parentElement?.clientWidth || window.innerWidth || 0
      if (flip.getPanelAnimating() && Math.abs(currentRootWidth - flip.getLockedRootWidth()) <= 1) {
        setViewportHeight(Math.max(200, Math.floor(pendingHeight)))
        return
      }
      flip.setPanelAnimating(false)
      setContainerWidth(Math.max(320, Math.floor(pendingWidth)))
      setViewportHeight(Math.max(200, Math.floor(pendingHeight)))
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      if (!entry) {
        return
      }
      pendingWidth = entry.contentRect.width
      pendingHeight = entry.contentRect.height
      if (resizeRaf === null) {
        resizeRaf = window.requestAnimationFrame(applyResize)
      }
    })
    observer.observe(scrollEl)
    scrollEl.addEventListener('scroll', scroll.handleScroll, { passive: true })

    props.onRegisterDensityStepper?.(handleDensityStep)
    props.onRegisterViewSwapHooks?.({ prepare: flip.prepareViewSwap, cancel: flip.cancelViewSwap })
    props.onRegisterGridBridgeHooks?.({
      getTileRect: flip.getTileRect,
      ensureAssetVisible: scroll.ensureRowVisible,
      captureScrollBookmark: flip.captureScrollBookmark,
      prepareFilterTransition: flip.prepareFilterTransition,
    })

    const mountRestore = props.consumePendingMountScrollRestore?.() ?? null
    if (mountRestore) {
      const width = scrollEl.clientWidth > 0 ? Math.max(320, scrollEl.clientWidth) : untrack(containerWidth)
      const height = scrollEl.clientHeight > 0 ? Math.max(200, scrollEl.clientHeight) : untrack(viewportHeight)
      const nextLayout = flip.precomputeLayout(width, untrack(currentTargetRowHeight))
      const targetScrollTop = flip.resolveFilterScrollTop(
        nextLayout,
        untrack(currentAssets),
        {
          mode: 'restore',
          prevScrollTop: mountRestore.scrollTop,
          visibleAnchors: [],
          restoreBookmark: mountRestore,
        },
        height,
      )
      flip.setPendingFlip({
        rects: new Map(),
        anchorState: null,
        targetScrollTop,
        fadeNewTiles: false,
      })
      scroll.commitScrollTop(targetScrollTop)
      flip.bumpFlipSeq()
    }

    return () => {
      disposed = true
      cancelPendingFocus()
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf)
        resizeRaf = null
      }
      props.onRegisterDensityStepper?.(null)
      props.onRegisterViewSwapHooks?.(null)
      props.onRegisterGridBridgeHooks?.(null)
      setPredecodeTargets([])
      scrollEl?.removeEventListener('scroll', scroll.handleScroll)
      observer.disconnect()
      drag.cleanup()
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

  const handleGridContextMenu = (e: MouseEvent) => {
    const target = e.target
    const tileEl = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-photo-tile='true']") : null
    if (tileEl) {
      const assetId = Number(tileEl.dataset.assetId)
      if (Number.isFinite(assetId) && assetId > 0) {
        if (!props.selectedAssetIds.has(assetId)) {
          props.onSelectAsset(assetId)
        }
        setContextTarget('tile')
        return
      }
    }
    setContextTarget('canvas')
  }

  const fastScrollDateLabel = createMemo(() => {
    if (!scroll.isFastScrolling()) {
      return null
    }
    const vp = viewportRowRange()
    const row = layout().rows[vp.start]
    if (!row || row.items.length === 0) {
      return null
    }
    const assets = currentAssets()
    for (const item of row.items) {
      const asset = assets[item.itemIndex]
      if (asset && asset.capturedAt > 0) {
        const d = new Date(asset.capturedAt)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      }
    }
    return null
  })

  const gridBody = (
    <div
      ref={(el) => {
        scrollEl = el
      }}
      onPointerDown={drag.handlePointerDown}
      onClick={(e) => {
        if (
          props.selectedAssetIds.size > 0 &&
          (e.target === e.currentTarget || (e.target instanceof HTMLElement && e.target.dataset.gridSurface === 'true'))
        ) {
          props.onSelectAsset(null)
        }
      }}
      class={scrollContainerClass}
    >
      <Show when={fastScrollDateLabel()}>
        {(label) => (
          <div class={fastScrollDateAnchorClass} aria-hidden="true">
            <div
              data-fast-scroll-date="true"
              style={{ transform: `translateY(${(props.topInset ?? 0) + 8}px)` }}
              class={fastScrollDatePillClass}
            >
              {label()}
            </div>
          </div>
        )}
      </Show>
      <div
        data-grid-surface="true"
        data-scrolling={scroll.isScrolling() ? 'true' : 'false'}
        data-reflowing={flip.layoutMode() !== 'idle' ? 'true' : 'false'}
        data-reordering={canReorder() ? 'true' : 'false'}
        data-dragging={drag.draggingIds().size > 0 ? 'true' : 'false'}
        style={{ height: `${layout().totalHeight + (props.bottomInset ?? 0)}px` }}
        class={gridSurfaceClass}
      >
        <Show when={hasHeader()}>
          <div
            ref={(el) => setHeaderEl(el)}
            onContextMenu={(e) => e.stopPropagation()}
            style={{ top: `${props.topInset ?? 0}px` }}
            class={css({
              position: 'absolute',
              left: '0',
              right: '0',
              px: '3',
              pt: '2',
              zIndex: 'base',
            })}
          >
            {resolvedHeader()}
          </div>
        </Show>
        <For each={visibleTiles()} keyed={(tile) => tile.asset.uuid}>
          {(tile) => {
            const liveAsset = () => {
              const t = tile()
              return (t.itemIndex !== undefined ? currentAssets()[t.itemIndex] : undefined) ?? t.asset
            }
            const isInViewport = createMemo(() => {
              const vp = viewportRowRange()
              const r = tile().rowIndex
              return r >= vp.start && r < vp.end
            })
            const deferColdLoad = createMemo(
              () => scroll.isFastScrolling() || (predecode.viewportHasColdPending() && !isInViewport()),
            )
            return (
              <PhotoTile
                asset={liveAsset()}
                thumbhashes={props.thumbhashes}
                left={tile().left}
                top={tile().top}
                width={tile().width}
                height={tile().height}
                animateReflow={flip.layoutMode() !== 'idle'}
                animateEnter={flip.layoutMode() === 'swap'}
                selected={Boolean(selectionMap[tile().id])}
                isPrimary={Boolean(primaryMap[tile().id])}
                multiSelectActive={multiSelectActive()}
                showBadges={props.showBadges}
                thumbEpoch={currentThumbEpoch()}
                deferColdLoad={deferColdLoad()}
                fastScrolling={scroll.isFastScrolling()}
                isNearViewport={isInViewport()}
                labels={tileLabels()}
                draggingSource={Boolean(draggingMap[tile().id])}
                retryFailedEpoch={currentRetryFailedEpoch()}
                onTileEl={flip.handleTileEl}
                onThumbSettled={predecode.handleThumbSettled}
                onSelect={props.onSelectAsset}
                onToggleSelect={props.onToggleSelectAsset}
                onOpenLightbox={props.onOpenLightbox}
              />
            )
          }}
        </For>
      </div>
      <GridDragGhost ghost={drag.ghost} setGhostEl={drag.setGhostEl} />
    </div>
  )

  const hotkeysEnabled = () => !props.lightboxOpen && drag.draggingIds().size === 0
  const hasParentHotkeys = Boolean(parentHotkeys)

  return (
    <Show
      when={commands}
      fallback={
        <Show
          when={hasParentHotkeys}
          fallback={
            <HotkeysProvider
              appHotkeys={folioAppHotkeys}
              scope="browse"
              enabled={!props.lightboxOpen}
              defaultOptions={{
                hotkey: {
                  target: typeof window !== 'undefined' ? window : undefined,
                  ignoreDefaultPrevented: true,
                },
              }}
            >
              <PhotoGridHotkeys
                actions={keyboardActions}
                enabled={hotkeysEnabled()}
                canOpenLightbox={resolvedPrimaryId() !== null}
                canNudge={canReorder() && resolvedPrimaryId() !== null}
                registerStandaloneEscape={true}
              />
              {gridBody}
            </HotkeysProvider>
          }
        >
          <PhotoGridHotkeys
            actions={keyboardActions}
            enabled={hotkeysEnabled()}
            canOpenLightbox={resolvedPrimaryId() !== null}
            canNudge={canReorder() && resolvedPrimaryId() !== null}
            registerStandaloneEscape={false}
          />
          {gridBody}
        </Show>
      }
    >
      <ContextMenu onOpenChange={setContextMenuOpen}>
        <Show
          when={hasParentHotkeys}
          fallback={
            <HotkeysProvider
              appHotkeys={folioAppHotkeys}
              scope="browse"
              enabled={!props.lightboxOpen}
              defaultOptions={{
                hotkey: {
                  target: typeof window !== 'undefined' ? window : undefined,
                  ignoreDefaultPrevented: true,
                },
              }}
            >
              <PhotoGridHotkeys
                actions={keyboardActions}
                enabled={hotkeysEnabled()}
                canOpenLightbox={resolvedPrimaryId() !== null}
                canNudge={canReorder() && resolvedPrimaryId() !== null}
                registerStandaloneEscape={true}
              />
            </HotkeysProvider>
          }
        >
          <PhotoGridHotkeys
            actions={keyboardActions}
            enabled={hotkeysEnabled()}
            canOpenLightbox={resolvedPrimaryId() !== null}
            canNudge={canReorder() && resolvedPrimaryId() !== null}
            registerStandaloneEscape={false}
          />
        </Show>
        <ContextMenuTrigger
          onContextMenu={handleGridContextMenu}
          class={css({ flex: '1', minW: '0', minH: '0', h: 'full', display: 'flex' })}
        >
          {gridBody}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <PhotoGridContextMenu target={contextTarget()} ratingSummary={contextRatingSummary()} />
        </ContextMenuContent>
      </ContextMenu>
    </Show>
  )
}
