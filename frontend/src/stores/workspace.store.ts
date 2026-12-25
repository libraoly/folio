import { createContext, createEffect, createMemo, createSignal, useContext, type Accessor } from 'solid-js'
import { clampTargetRowHeight, DEFAULT_TARGET_ROW_HEIGHT, stepTargetRowHeightFallback } from '@/lib/density'
import type { GridFilterTransitionRequest, GridScrollBookmark } from '@/lib/filter'
import {
  clearSelection,
  createEmptySelection,
  getPrimarySelectedId,
  reconcileSelection,
  selectAll,
  selectRangeTo,
  selectSingle,
  toggleSelect,
  type SelectionState,
} from '@/lib/selection'
import { triggerThemeTransition, type AppearanceMode } from '@/lib/theme'
import { detectIsMacDesktop } from '@/platform/runtime'
import { shouldReserveTrafficLights, subscribeWindowChrome, syncWindowBackground } from '@/platform/window'

const COMPACT_SIDEBAR_QUERY = '(max-width: 860px)'
const COMPACT_INSPECTOR_QUERY = '(max-width: 1023px)'

export interface ViewSwapHooks {
  prepare: () => void
  cancel: () => void
}

export interface GridBridgeHooks {
  getTileRect: (uuid: string) => DOMRect | null
  ensureAssetVisible: (assetId: number) => void
  captureScrollBookmark: () => GridScrollBookmark
  prepareFilterTransition: (req: GridFilterTransitionRequest) => void
}

export type ExportDialogTarget =
  | { kind: 'selection'; assetIds: number[] }
  | { kind: 'collection'; collectionId: number; selectedAssetIds: number[] }
  | { kind: 'view'; assetIds: number[] }

export interface WorkspaceStore {
  mode: Accessor<AppearanceMode>
  toggleMode: () => void
  showGallery: Accessor<boolean>
  setShowGallery: (show: boolean) => void
  selection: Accessor<SelectionState>
  selectedAssetIds: Accessor<ReadonlySet<number>>
  selectedCount: Accessor<number>
  hasSelection: Accessor<boolean>
  isMultiSelect: Accessor<boolean>
  primarySelectedAssetId: Accessor<number | null>
  selectionAnchorId: Accessor<number | null>
  selectionLeadId: Accessor<number | null>
  selectSingleAsset: (id: number | null) => void
  toggleSelectAsset: (id: number) => void
  selectRangeToAsset: (id: number, orderedIds: readonly number[], additive?: boolean) => void
  selectAllAssets: (orderedIds: readonly number[]) => void
  clearSelection: () => void
  reconcileSelection: (orderedIds: readonly number[]) => void
  lightboxAssetId: Accessor<number | null>
  lightboxOpen: Accessor<boolean>
  lightboxChromeHidden: Accessor<boolean>
  openLightbox: (id: number) => void
  selectLightboxAsset: (id: number) => void
  closeLightbox: () => void
  toggleLightboxChrome: () => void
  targetRowHeight: Accessor<number>
  setTargetRowHeight: (height: number) => void
  stepDensity: (direction: -1 | 1) => void
  registerDensityStepper: (stepper: ((direction: -1 | 1) => void) | null) => void
  registerViewSwapHooks: (hooks: ViewSwapHooks | null) => void
  prepareViewSwap: () => void
  cancelViewSwap: () => void
  registerGridBridgeHooks: (hooks: GridBridgeHooks | null) => void
  getGridTileRect: (uuid: string) => DOMRect | null
  ensureGridAssetVisible: (assetId: number) => void
  captureGridScrollBookmark: () => GridScrollBookmark | null
  prepareGridFilterTransition: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => void
  setPendingMountScrollRestore: (bookmark: GridScrollBookmark | null) => void
  consumePendingMountScrollRestore: () => GridScrollBookmark | null
  filterBarOpen: Accessor<boolean>
  setFilterBarOpen: (open: boolean) => void
  toggleFilterBar: () => void
  registerSearchInputFocus: (fn: (() => void) | null) => void
  focusSearchInput: () => void
  showBadges: Accessor<boolean>
  toggleBadges: () => void
  sidebarCollapsed: Accessor<boolean>
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebarCollapse: () => void
  drawerOpen: Accessor<boolean>
  setDrawerOpen: (open: boolean) => void
  closeDrawer: () => void
  toggleSidebar: () => void
  isCompact: Accessor<boolean>
  isCompactInspector: Accessor<boolean>
  browseInspectorOpen: Accessor<boolean>
  toggleBrowseInspector: () => void
  closeBrowseInspector: () => void
  lightboxInspectorOpen: Accessor<boolean>
  toggleLightboxInspector: () => void
  closeLightboxInspector: () => void
  isMac: Accessor<boolean>
  isFullscreen: Accessor<boolean>
  windowFocused: Accessor<boolean>
  showTrafficLightInset: Accessor<boolean>
  sidebarOpenOnDesktop: Accessor<boolean>
  showTopBarSidebarToggle: Accessor<boolean>
  createLibOpen: Accessor<boolean>
  setCreateLibOpen: (open: boolean) => void
  tagEditorOpen: Accessor<boolean>
  setTagEditorOpen: (open: boolean) => void
  commandPaletteOpen: Accessor<boolean>
  setCommandPaletteOpen: (open: boolean) => void
  toggleCommandPalette: () => void
  openCommandPalette: (initialQuery?: string) => void
  consumeCommandPaletteInitialQuery: () => string
  shortcutsHelpOpen: Accessor<boolean>
  setShortcutsHelpOpen: (open: boolean) => void
  toggleShortcutsHelp: () => void
  collectionPickerOpen: Accessor<boolean>
  collectionPickerForQuickAdd: Accessor<boolean>
  openCollectionPicker: (options?: { forQuickAdd?: boolean }) => void
  closeCollectionPicker: () => void
  draggingCollection: Accessor<boolean>
  setDraggingCollection: (dragging: boolean) => void
  purgeMissingIds: Accessor<number[] | null>
  setPurgeMissingIds: (ids: number[] | null) => void
  exportDialogTarget: Accessor<ExportDialogTarget | null>
  exportDialogOpen: Accessor<boolean>
  openExportDialog: (target: ExportDialogTarget) => void
  closeExportDialog: () => void
  gridScrolled: Accessor<boolean>
  setGridScrolled: (scrolled: boolean) => void
  topChromeHeight: Accessor<number>
  setTopChromeHeight: (height: number) => void
  start: () => () => void
}

export function createWorkspaceStore(): WorkspaceStore {
  const [mode, setMode] = createSignal<AppearanceMode>('dark')
  const [showGallery, setShowGallery] = createSignal(
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('gallery') === '1',
  )
  const [selection, setSelection] = createSignal<SelectionState>(createEmptySelection())
  const [lightboxAssetId, setLightboxAssetId] = createSignal<number | null>(null)
  const [lightboxChromeHidden, setLightboxChromeHidden] = createSignal(false)
  const [lightboxInspectorOpen, setLightboxInspectorOpen] = createSignal(false)
  const [targetRowHeight, setTargetRowHeightSignal] = createSignal(DEFAULT_TARGET_ROW_HEIGHT)
  let densityStepper: ((direction: -1 | 1) => void) | null = null
  let viewSwapHooks: ViewSwapHooks | null = null
  let gridBridgeHooks: GridBridgeHooks | null = null
  let searchInputFocusFn: (() => void) | null = null
  let pendingMountScrollRestore: GridScrollBookmark | null = null
  const [filterBarOpen, setFilterBarOpen] = createSignal(false)
  const [showBadges, setShowBadges] = createSignal(false)
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(false)
  const [drawerOpen, setDrawerOpen] = createSignal(false)
  const [isCompact, setIsCompact] = createSignal(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_SIDEBAR_QUERY).matches
      : false,
  )
  const [isCompactInspector, setIsCompactInspector] = createSignal(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_INSPECTOR_QUERY).matches
      : false,
  )
  const [browseInspectorOpen, setBrowseInspectorOpen] = createSignal(false)
  const [isMac, setIsMac] = createSignal(detectIsMacDesktop())
  const [isFullscreen, setIsFullscreen] = createSignal(false)
  const [windowFocused, setWindowFocused] = createSignal(true)
  const [createLibOpen, setCreateLibOpen] = createSignal(false)
  const [tagEditorOpen, setTagEditorOpen] = createSignal(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = createSignal(false)
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = createSignal(false)
  let pendingCommandPaletteQuery = ''
  const [collectionPickerState, setCollectionPickerState] = createSignal<{ open: boolean; forQuickAdd: boolean }>({
    open: false,
    forQuickAdd: false,
  })
  const [draggingCollection, setDraggingCollection] = createSignal(false)
  const [purgeMissingIds, setPurgeMissingIds] = createSignal<number[] | null>(null)
  const [exportDialogTarget, setExportDialogTarget] = createSignal<ExportDialogTarget | null>(null)
  const [gridScrolled, setGridScrolled] = createSignal(false)
  const [topChromeHeight, setTopChromeHeight] = createSignal(44)

  createEffect(
    () => mode(),
    (current) => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = current
      }
      syncWindowBackground(current)
    },
  )

  const selectedAssetIds = createMemo(() => selection().ids)
  const selectedCount = createMemo(() => selection().ids.size)
  const hasSelection = createMemo(() => selection().ids.size > 0)
  const isMultiSelect = createMemo(() => selection().ids.size > 1)
  const primarySelectedAssetId = createMemo(() => getPrimarySelectedId(selection()))
  const selectionAnchorId = createMemo(() => selection().anchorId)
  const selectionLeadId = createMemo(() => selection().leadId)

  const lightboxOpen = createMemo(() => lightboxAssetId() !== null)
  const showTrafficLightInset = createMemo(() =>
    shouldReserveTrafficLights({ isMac: isMac(), isFullscreen: isFullscreen() }),
  )
  const sidebarOpenOnDesktop = createMemo(() => !isCompact() && !sidebarCollapsed())
  const showTopBarSidebarToggle = createMemo(() => isCompact() || sidebarCollapsed())

  const start = () => {
    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(COMPACT_SIDEBAR_QUERY)
        : null
    if (mediaQuery) {
      setIsCompact(mediaQuery.matches)
    }
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsCompact(e.matches)
      if (!e.matches) {
        setDrawerOpen(false)
      }
    }
    mediaQuery?.addEventListener('change', handleMediaChange)

    const inspectorQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(COMPACT_INSPECTOR_QUERY)
        : null
    if (inspectorQuery) {
      setIsCompactInspector(inspectorQuery.matches)
    }
    const handleInspectorChange = (e: MediaQueryListEvent) => {
      setIsCompactInspector(e.matches)
    }
    inspectorQuery?.addEventListener('change', handleInspectorChange)

    const unsubChrome = subscribeWindowChrome({
      onMacChange: setIsMac,
      onFullscreenChange: setIsFullscreen,
      onFocusChange: setWindowFocused,
    })

    return () => {
      mediaQuery?.removeEventListener('change', handleMediaChange)
      inspectorQuery?.removeEventListener('change', handleInspectorChange)
      unsubChrome()
    }
  }

  return {
    mode,
    toggleMode: () => {
      triggerThemeTransition()
      setMode((current) => (current === 'dark' ? 'light' : 'dark'))
    },
    showGallery,
    setShowGallery,
    selection,
    selectedAssetIds,
    selectedCount,
    hasSelection,
    isMultiSelect,
    primarySelectedAssetId,
    selectionAnchorId,
    selectionLeadId,
    selectSingleAsset: (id: number | null) => {
      if (id === null) {
        setSelection((cur) => (cur.ids.size === 0 ? cur : clearSelection()))
        return
      }
      setSelection(selectSingle(id))
    },
    toggleSelectAsset: (id: number) => {
      setSelection((cur) => toggleSelect(cur, id))
    },
    selectRangeToAsset: (id: number, orderedIds: readonly number[], additive = false) => {
      setSelection((cur) => selectRangeTo(cur, id, orderedIds, additive))
    },
    selectAllAssets: (orderedIds: readonly number[]) => {
      setSelection((cur) => selectAll(cur, orderedIds))
    },
    clearSelection: () => {
      setSelection((cur) => (cur.ids.size === 0 ? cur : clearSelection()))
    },
    reconcileSelection: (orderedIds: readonly number[]) => {
      setSelection((cur) => reconcileSelection(cur, orderedIds))
    },
    lightboxAssetId,
    lightboxOpen,
    lightboxChromeHidden,
    openLightbox: (id: number) => {
      setSelection(selectSingle(id))
      setLightboxAssetId(id)
      setLightboxChromeHidden(false)
      setLightboxInspectorOpen(false)
    },
    selectLightboxAsset: (id: number) => {
      if (lightboxAssetId() === null) {
        return
      }
      setSelection(selectSingle(id))
      setLightboxAssetId(id)
    },
    closeLightbox: () => {
      setLightboxAssetId(null)
      setLightboxChromeHidden(false)
      setLightboxInspectorOpen(false)
    },
    toggleLightboxChrome: () => {
      if (lightboxAssetId() === null) {
        return
      }
      setLightboxChromeHidden((prev) => !prev)
    },
    targetRowHeight,
    setTargetRowHeight: (height: number) => {
      setTargetRowHeightSignal(clampTargetRowHeight(height))
    },
    stepDensity: (direction: -1 | 1) => {
      if (densityStepper) {
        densityStepper(direction)
        return
      }
      setTargetRowHeightSignal((prev) => stepTargetRowHeightFallback(prev, direction))
    },
    registerDensityStepper: (stepper: ((direction: -1 | 1) => void) | null) => {
      densityStepper = stepper
    },
    registerViewSwapHooks: (hooks: ViewSwapHooks | null) => {
      viewSwapHooks = hooks
    },
    prepareViewSwap: () => {
      viewSwapHooks?.prepare()
    },
    cancelViewSwap: () => {
      viewSwapHooks?.cancel()
    },
    registerGridBridgeHooks: (hooks: GridBridgeHooks | null) => {
      gridBridgeHooks = hooks
    },
    getGridTileRect: (uuid: string) => gridBridgeHooks?.getTileRect(uuid) ?? null,
    ensureGridAssetVisible: (assetId: number) => {
      gridBridgeHooks?.ensureAssetVisible(assetId)
    },
    captureGridScrollBookmark: () => gridBridgeHooks?.captureScrollBookmark() ?? null,
    prepareGridFilterTransition: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => {
      gridBridgeHooks?.prepareFilterTransition({
        mode,
        prevScrollTop: 0,
        visibleAnchors: [],
        restoreBookmark: restoreBookmark ?? null,
      })
    },
    setPendingMountScrollRestore: (bookmark: GridScrollBookmark | null) => {
      pendingMountScrollRestore = bookmark
    },
    consumePendingMountScrollRestore: () => {
      const next = pendingMountScrollRestore
      pendingMountScrollRestore = null
      return next
    },
    filterBarOpen,
    setFilterBarOpen,
    toggleFilterBar: () => setFilterBarOpen((prev) => !prev),
    registerSearchInputFocus: (fn: (() => void) | null) => {
      searchInputFocusFn = fn
    },
    focusSearchInput: () => {
      searchInputFocusFn?.()
    },
    showBadges,
    toggleBadges: () => setShowBadges((prev) => !prev),
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebarCollapse: () => setSidebarCollapsed((prev) => !prev),
    drawerOpen,
    setDrawerOpen,
    closeDrawer: () => setDrawerOpen(false),
    toggleSidebar: () => {
      if (isCompact()) {
        setDrawerOpen((prev) => !prev)
      } else {
        setSidebarCollapsed((prev) => !prev)
      }
    },
    isCompact,
    isCompactInspector,
    browseInspectorOpen,
    toggleBrowseInspector: () => setBrowseInspectorOpen((prev) => !prev),
    closeBrowseInspector: () => setBrowseInspectorOpen(false),
    lightboxInspectorOpen,
    toggleLightboxInspector: () => {
      if (lightboxAssetId() === null) {
        return
      }
      if (lightboxChromeHidden()) {
        setLightboxChromeHidden(false)
        setLightboxInspectorOpen(true)
        return
      }
      setLightboxInspectorOpen((prev) => !prev)
    },
    closeLightboxInspector: () => setLightboxInspectorOpen(false),
    isMac,
    isFullscreen,
    windowFocused,
    showTrafficLightInset,
    sidebarOpenOnDesktop,
    showTopBarSidebarToggle,
    createLibOpen,
    setCreateLibOpen,
    tagEditorOpen,
    setTagEditorOpen,
    commandPaletteOpen,
    setCommandPaletteOpen: (open: boolean) => {
      if (!open) {
        pendingCommandPaletteQuery = ''
      }
      setCommandPaletteOpen(open)
    },
    toggleCommandPalette: () => {
      pendingCommandPaletteQuery = ''
      setCommandPaletteOpen((prev) => !prev)
    },
    openCommandPalette: (initialQuery = '') => {
      pendingCommandPaletteQuery = initialQuery
      setCommandPaletteOpen(true)
    },
    consumeCommandPaletteInitialQuery: () => {
      const q = pendingCommandPaletteQuery
      pendingCommandPaletteQuery = ''
      return q
    },
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    toggleShortcutsHelp: () => setShortcutsHelpOpen((prev) => !prev),
    collectionPickerOpen: () => collectionPickerState().open,
    collectionPickerForQuickAdd: () => collectionPickerState().forQuickAdd,
    openCollectionPicker: (options?: { forQuickAdd?: boolean }) => {
      setCollectionPickerState({ open: true, forQuickAdd: Boolean(options?.forQuickAdd) })
    },
    closeCollectionPicker: () => {
      setCollectionPickerState({ open: false, forQuickAdd: false })
    },
    draggingCollection,
    setDraggingCollection,
    purgeMissingIds,
    setPurgeMissingIds,
    exportDialogTarget,
    exportDialogOpen: () => exportDialogTarget() !== null,
    openExportDialog: (target: ExportDialogTarget) => {
      setExportDialogTarget(target)
    },
    closeExportDialog: () => {
      setExportDialogTarget(null)
    },
    gridScrolled,
    setGridScrolled,
    topChromeHeight,
    setTopChromeHeight,
    start,
  }
}

export const WorkspaceContext = createContext<WorkspaceStore>()

export function useWorkspaceStore(): WorkspaceStore {
  return useContext(WorkspaceContext)
}
