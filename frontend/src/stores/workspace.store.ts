import { createContext, createEffect, createMemo, createSignal, useContext, type Accessor } from 'solid-js'
import { clampTargetRowHeight, DEFAULT_TARGET_ROW_HEIGHT, stepTargetRowHeightFallback } from '@/lib/density'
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
}

export interface WorkspaceStore {
  mode: Accessor<AppearanceMode>
  toggleMode: () => void
  showGallery: Accessor<boolean>
  setShowGallery: (show: boolean) => void
  selectedAssetId: Accessor<number | null>
  setSelectedAssetId: (id: number | null) => void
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
  const [selectedAssetId, setSelectedAssetId] = createSignal<number | null>(null)
  const [lightboxAssetId, setLightboxAssetId] = createSignal<number | null>(null)
  const [lightboxChromeHidden, setLightboxChromeHidden] = createSignal(false)
  const [lightboxInspectorOpen, setLightboxInspectorOpen] = createSignal(false)
  const [targetRowHeight, setTargetRowHeightSignal] = createSignal(DEFAULT_TARGET_ROW_HEIGHT)
  let densityStepper: ((direction: -1 | 1) => void) | null = null
  let viewSwapHooks: ViewSwapHooks | null = null
  let gridBridgeHooks: GridBridgeHooks | null = null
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
    selectedAssetId,
    setSelectedAssetId,
    lightboxAssetId,
    lightboxOpen,
    lightboxChromeHidden,
    openLightbox: (id: number) => {
      setSelectedAssetId(id)
      setLightboxAssetId(id)
      setLightboxChromeHidden(false)
      setLightboxInspectorOpen(false)
    },
    selectLightboxAsset: (id: number) => {
      if (lightboxAssetId() === null) {
        return
      }
      setSelectedAssetId(id)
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
