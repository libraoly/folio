import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createFilterForScope } from '@/lib/filter'
import type { AppearanceMode } from '@/lib/theme'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type LibraryStore,
  type PrewarmProgressDTO,
  type ScanProgressDTO,
  type ThumbhashProgressDTO,
  type WorkspaceStore,
} from '@/stores'
import { TopBar } from '@/features/chrome/top-bar'

interface TopBarTestOverrides {
  viewTitle?: string
  photoCount?: number
  scanning?: Accessor<boolean>
  scanProgress?: ScanProgressDTO
  prewarm?: Accessor<PrewarmProgressDTO>
  thumbhashProgress?: Accessor<ThumbhashProgressDTO>
  hasRoots?: boolean
  wailsConnected?: boolean
  mode?: AppearanceMode
  scrolled?: boolean
  showSidebarToggle?: boolean
  showTrafficLightInset?: boolean
  windowFocused?: boolean
  onToggleSidebar?: () => void
  onRescanAll?: () => void
  onCancelPrewarm?: () => void
  onToggleMode?: () => void
  browseInspectorOpen?: Accessor<boolean>
  onToggleBrowseInspector?: () => void
  hasActiveFilters?: Accessor<boolean>
  activeFacetCount?: Accessor<number>
  baseViewTotalCount?: number
  filterBarOpen?: Accessor<boolean>
  onToggleFilterBar?: () => void
  onSetSearchQuery?: (q: string) => void
  assetStatus?: string
  isMultiSelect?: Accessor<boolean>
  onOpenExportDialog?: (target: Parameters<WorkspaceStore['openExportDialog']>[0]) => void
}

function renderTopBar(overrides: TopBarTestOverrides = {}) {
  const photoCount = overrides.photoCount ?? 4
  const fakeAssets = Array.from({ length: photoCount }, (_, idx) => ({
    id: idx + 1,
    uuid: `asset-${idx + 1}`,
    rev: 1,
    rootId: 1,
    relPath: `img_${idx + 1}.jpg`,
    filename: `img_${idx + 1}.jpg`,
    status: overrides.assetStatus ?? 'online',
    format: 'jpeg',
    width: 120,
    height: 80,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: 100,
    thumbUrl: `/thumbs/lib/asset-${idx + 1}/1/grid`,
    previewUrl: `/thumbs/lib/asset-${idx + 1}/1/preview`,
  }))

  const libraryStore: LibraryStore = {
    wailsConnected: () => overrides.wailsConnected ?? true,
    initialized: () => true,
    appState: () => EMPTY_APP_STATE,
    scanProgress: () => overrides.scanProgress ?? { active: false, scanned: 0, total: 0 },
    prewarm: overrides.prewarm ?? (() => ({ active: false, manual: false, completed: 0, total: 0 })),
    thumbhashProgress: overrides.thumbhashProgress ?? (() => ({ active: false, completed: 0, total: 0 })),
    prewarmCancelSeq: () => 0,
    lastScanOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    assets: () => fakeAssets,
    assetById: () => new Map(fakeAssets.map((a) => [a.id, a])),
    hasOnlineAssets: () => fakeAssets.some((a) => a.status === 'online'),
    thumbhashById: {},
    detailById: {},
    detailLoadingId: () => null,
    baseScope: () => ({ kind: 'all' }),
    filter: () => createFilterForScope({ kind: 'all' }),
    selectedRootId: () => 0,
    selectedTagId: () => 0,
    selectedCollectionId: () => 0,
    activeCollection: () => null,
    targetCollectionId: () => 0,
    targetCollection: () => null,
    canReorderActiveCollection: () => false,
    hasActiveFilters: overrides.hasActiveFilters ?? (() => false),
    activeFacetCount: overrides.activeFacetCount ?? (() => 0),
    queryLoading: () => false,
    formatFacets: () => [],
    yearFacets: () => [],
    baseViewTotalCount: () => overrides.baseViewTotalCount ?? photoCount,
    thumbEpoch: () => 0,
    retryFailedEpoch: () => 0,
    busy: () => false,
    addingRoot: () => false,
    errorNotice: () => null,
    batchNotice: () => null,
    activeLibrary: () => EMPTY_APP_STATE.activeLibrary,
    activeLibraryUUID: () => '',
    viewKey: () => ':0',
    isScanning: overrides.scanning ?? (() => false),
    totalOnline: () => photoCount,
    totalMissing: () => 0,
    activeRoots: () => [],
    tags: () => [],
    collections: () => [],
    hasRoots: () => overrides.hasRoots ?? true,
    registeredLibraries: () => [],
    activeWarnings: () => [],
    currentViewTitle: () => overrides.viewTitle ?? 'Wallpaper',
    currentViewScanning: overrides.scanning ?? (() => false),
    start: () => () => {},
    refreshData: async () => {},
    selectRoot: vi.fn(),
    selectTag: vi.fn(),
    selectCollection: vi.fn(),
    selectMissing: vi.fn(),
    setSearchQuery: overrides.onSetSearchQuery ?? vi.fn(),
    setFilterRootId: vi.fn(),
    setFilterAssetStatus: vi.fn(),
    toggleFilterFormat: vi.fn(),
    clearFilterFormats: vi.fn(),
    setFilterMinRating: vi.fn(),
    toggleFilterPickStatus: vi.fn(),
    clearFilterPickStatuses: vi.fn(),
    toggleFilterTagId: vi.fn(),
    clearFilterTags: vi.fn(),
    setFilterCaptureYear: vi.fn(),
    clearFilters: vi.fn(),
    switchLibrary: vi.fn(),
    createLibrary: vi.fn(async () => true),
    openLibraryDialog: vi.fn(),
    addRoot: vi.fn(),
    relocateRoot: vi.fn(),
    removeRoot: vi.fn(async () => true),
    rescan: overrides.onRescanAll ?? vi.fn(),
    prewarmRoot: vi.fn(),
    cancelPrewarm: overrides.onCancelPrewarm ?? vi.fn(),
    purgeCache: vi.fn(),
    dismissWarnings: vi.fn(),
    dismissError: vi.fn(),
    dismissBatchNotice: vi.fn(),
    canUndoBatchNotice: () => false,
    undoBatchNotice: vi.fn(() => false),
    loadAssetDetail: vi.fn(async () => null),
    setAssetRating: vi.fn(),
    setAssetPickStatus: vi.fn(),
    applyRating: vi.fn(async () => {}),
    applyPickStatus: vi.fn(async () => {}),
    createTag: vi.fn(async () => null),
    renameTag: vi.fn(async () => null),
    deleteTag: vi.fn(async () => true),
    getSelectionTags: vi.fn(async () => []),
    batchUpdateAssetTags: vi.fn(async () => null),
    setTargetCollection: vi.fn(),
    createCollection: vi.fn(async () => null),
    updateCollection: vi.fn(async () => null),
    deleteCollection: vi.fn(async () => true),
    setCollectionCover: vi.fn(async () => null),
    getSelectionCollections: vi.fn(async () => []),
    addAssetsToCollection: vi.fn(async () => null),
    removeAssetsFromCollection: vi.fn(async () => null),
    reorderActiveCollection: vi.fn(async () => true),
    relocateMissingAssets: vi.fn(async () => {}),
    purgeMissingAssets: vi.fn(async () => true),
    updateAssetTextMetadata: vi.fn(async () => true),
    updateAssetExifOverride: vi.fn(async () => true),
    exportProgress: () => ({
      libraryUuid: '',
      jobId: '',
      active: false,
      label: '',
      destinationDir: '',
      completed: 0,
      succeeded: 0,
      skipped: 0,
      failed: 0,
      total: 0,
      queuedJobs: 0,
      currentFilename: '',
    }),
    supportedExportFormats: () => ['jpeg', 'png', 'webp'],
    defaultExportDir: () => '/tmp/Downloads',
    exportCancelSeq: () => 0,
    lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    pickExportDirectory: vi.fn(async () => null),
    pickWatermarkLogo: vi.fn(async () => null),
    inspectWatermarkLogo: vi.fn(async () => null),
    getExportCollectionPreview: vi.fn(async () => null),
    checkExportConflicts: vi.fn(async () => ({ conflictCount: 0, sampleNames: [] })),
    listSystemFonts: vi.fn(async () => []),
    getExportExifSummary: vi.fn(async () => null),
    startExport: vi.fn(async () => null),
    cancelExport: vi.fn(),
    openExportFolder: vi.fn(),
    openLogs: vi.fn(),
    emitNotice: vi.fn(),
    reportError: vi.fn(),
    applyExternalAppState: vi.fn(),
  }

  const workspaceStore: WorkspaceStore = {
    appearancePreference: () => overrides.mode ?? 'dark',
    systemDark: () => true,
    mode: () => overrides.mode ?? 'dark',
    setAppearancePreference: vi.fn(),
    languagePreference: () => 'system',
    systemLanguage: () => 'en',
    locale: () => 'en',
    setLanguagePreference: vi.fn(),
    toggleMode: overrides.onToggleMode ?? vi.fn(),
    showGallery: () => false,
    setShowGallery: vi.fn(),
    selection: () => ({ ids: new Set<number>(), anchorId: null, leadId: null }),
    selectedAssetIds: () => (overrides.isMultiSelect?.() ? new Set([1, 2]) : new Set<number>()),
    selectedCount: () => (overrides.isMultiSelect?.() ? 2 : 0),
    hasSelection: () => Boolean(overrides.isMultiSelect?.()),
    isMultiSelect: () => Boolean(overrides.isMultiSelect?.()),
    primarySelectedAssetId: () => null,
    selectionAnchorId: () => null,
    selectionLeadId: () => null,
    selectSingleAsset: vi.fn(),
    toggleSelectAsset: vi.fn(),
    selectRangeToAsset: vi.fn(),
    selectAllAssets: vi.fn(),
    clearSelection: vi.fn(),
    reconcileSelection: vi.fn(),
    lightboxAssetId: () => null,
    lightboxOpen: () => false,
    lightboxChromeHidden: () => false,
    openLightbox: vi.fn(),
    selectLightboxAsset: vi.fn(),
    closeLightbox: vi.fn(),
    toggleLightboxChrome: vi.fn(),
    targetRowHeight: () => 220,
    setTargetRowHeight: vi.fn(),
    stepDensity: vi.fn(),
    registerDensityStepper: vi.fn(),
    registerViewSwapHooks: vi.fn(),
    prepareViewSwap: vi.fn(),
    cancelViewSwap: vi.fn(),
    registerGridBridgeHooks: vi.fn(),
    getGridTileRect: () => null,
    ensureGridAssetVisible: vi.fn(),
    captureGridScrollBookmark: () => null,
    prepareGridFilterTransition: vi.fn(),
    setPendingMountScrollRestore: vi.fn(),
    consumePendingMountScrollRestore: () => null,
    filterBarOpen: overrides.filterBarOpen ?? (() => false),
    setFilterBarOpen: vi.fn(),
    toggleFilterBar: overrides.onToggleFilterBar ?? vi.fn(),
    registerSearchInputFocus: vi.fn(),
    focusSearchInput: vi.fn(),
    showBadges: () => false,
    toggleBadges: vi.fn(),
    sidebarCollapsed: () => false,
    setSidebarCollapsed: vi.fn(),
    toggleSidebarCollapse: vi.fn(),
    drawerOpen: () => false,
    setDrawerOpen: vi.fn(),
    closeDrawer: vi.fn(),
    toggleSidebar: overrides.onToggleSidebar ?? vi.fn(),
    isCompact: () => false,
    isCompactInspector: () => false,
    browseInspectorOpen: overrides.browseInspectorOpen ?? (() => false),
    toggleBrowseInspector: overrides.onToggleBrowseInspector ?? vi.fn(),
    closeBrowseInspector: vi.fn(),
    lightboxInspectorOpen: () => false,
    toggleLightboxInspector: vi.fn(),
    closeLightboxInspector: vi.fn(),
    isMac: () => true,
    isFullscreen: () => false,
    windowFocused: () => overrides.windowFocused ?? true,
    showTrafficLightInset: () => overrides.showTrafficLightInset ?? true,
    sidebarOpenOnDesktop: () => !(overrides.showSidebarToggle ?? false),
    showTopBarSidebarToggle: () => overrides.showSidebarToggle ?? false,
    createLibOpen: () => false,
    setCreateLibOpen: vi.fn(),
    tagEditorOpen: () => false,
    setTagEditorOpen: vi.fn(),
    commandPaletteOpen: () => false,
    setCommandPaletteOpen: vi.fn(),
    toggleCommandPalette: vi.fn(),
    openCommandPalette: vi.fn(),
    consumeCommandPaletteInitialQuery: () => '',
    shortcutsHelpOpen: () => false,
    setShortcutsHelpOpen: vi.fn(),
    toggleShortcutsHelp: vi.fn(),
    settingsOpen: () => false,
    settingsSection: () => 'general',
    setSettingsSection: vi.fn(),
    openSettings: vi.fn(),
    closeSettings: vi.fn(),
    purgeCacheConfirmOpen: () => false,
    setPurgeCacheConfirmOpen: vi.fn(),
    collectionPickerOpen: () => false,
    collectionPickerForQuickAdd: () => false,
    openCollectionPicker: vi.fn(),
    closeCollectionPicker: vi.fn(),
    draggingCollection: () => false,
    setDraggingCollection: vi.fn(),
    purgeMissingIds: () => null,
    setPurgeMissingIds: vi.fn(),
    exportDialogTarget: () => null,
    exportDialogOpen: () => false,
    openExportDialog: overrides.onOpenExportDialog ?? vi.fn(),
    closeExportDialog: vi.fn(),
    gridScrolled: () => overrides.scrolled ?? false,
    setGridScrolled: vi.fn(),
    topChromeHeight: () => 44,
    setTopChromeHeight: vi.fn(),
    start: () => () => {},
  }

  return render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>
        <TopBar />
      </LibraryContext>
    </WorkspaceContext>
  ))
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('TopBar minimal browse chrome', () => {
  it('omits Badges (J), Add Folder, and Token Gallery buttons while keeping core controls', () => {
    const view = renderTopBar()

    expect(view.queryByText('Badges (J)')).toBeNull()
    expect(view.queryByText('Add Folder')).toBeNull()
    expect(view.queryByText('Rescan')).toBeNull()
    expect(view.queryByLabelText('Open Design System Gallery')).toBeNull()
    expect(view.queryByLabelText('Grid thumbnail size')).toBeNull()
    const inspectorBtn = view.getByLabelText('Toggle inspector')
    expect(inspectorBtn.getAttribute('aria-pressed')).toBe('false')
    expect(view.getByText('Wallpaper')).toBeTruthy()
    expect(view.getByText('4')).toBeTruthy()
    expect(view.getByLabelText('Rescan folders')).toBeTruthy()
    expect(view.getByLabelText('Toggle Darkroom / Paper Light theme')).toBeTruthy()

    const header = view.container.querySelector('header')
    expect(header?.getAttribute('data-scrolled')).toBe('false')
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull()
  })

  it('marks header data-scrolled when canvas scrolls and renders scan progress in top-bar Activity pill without bottom scan bar', () => {
    const view = renderTopBar({
      scanning: () => true,
      scanProgress: { active: true, scanned: 10, total: 40 },
      mode: 'light',
      scrolled: true,
    })

    const header = view.container.querySelector('header')
    expect(header?.getAttribute('data-scrolled')).toBe('true')
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull()
    expect(view.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('pill')
    expect(view.getByText('Scanning')).toBeTruthy()
    expect(view.getByText('10 / 40')).toBeTruthy()
  })

  it('renders traffic-light spacer and sidebar toggle only when sidebar is collapsed or compact', () => {
    const expanded = renderTopBar({ showSidebarToggle: false, showTrafficLightInset: true })
    expect(expanded.container.querySelector("[data-traffic-lights-spacer='true']")).toBeNull()
    expect(expanded.queryByLabelText('Toggle sidebar')).toBeNull()
    cleanup()

    const collapsedMac = renderTopBar({ showSidebarToggle: true, showTrafficLightInset: true })
    expect(collapsedMac.container.querySelector("[data-traffic-lights-spacer='true']")).not.toBeNull()
    expect(collapsedMac.getByLabelText('Toggle sidebar')).toBeTruthy()
    cleanup()

    const collapsedFullscreen = renderTopBar({
      showSidebarToggle: true,
      showTrafficLightInset: false,
    })
    expect(collapsedFullscreen.container.querySelector("[data-traffic-lights-spacer='true']")).toBeNull()
    const sidebarToggle = collapsedFullscreen.getByLabelText('Toggle sidebar')
    expect(sidebarToggle).toBeTruthy()
    expect(sidebarToggle.className).toContain('folio-btn')
    expect(collapsedFullscreen.getByLabelText('Rescan folders').className).toContain('folio-btn')
    expect(collapsedFullscreen.getByLabelText('Toggle Darkroom / Paper Light theme').className).toContain('folio-btn')
  })

  it('toggles Browse Inspector from TopBar button and disables it when no photos exist', () => {
    const emptyView = renderTopBar({ photoCount: 0, hasRoots: false })
    expect((emptyView.getByLabelText('Toggle inspector') as HTMLButtonElement).disabled).toBe(true)
    cleanup()

    const [open, setOpen] = createSignal(false)
    const view = renderTopBar({
      browseInspectorOpen: open,
      onToggleBrowseInspector: () => setOpen((v) => !v),
    })
    const btn = view.getByLabelText('Toggle inspector') as HTMLButtonElement
    expect(btn.disabled).toBe(false)
    expect(btn.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(btn)
    flush()
    expect(btn.getAttribute('aria-pressed')).toBe('true')
  })

  it('disables Rescan button with aria-busy during active scan and shows unified Activity control', () => {
    const onRescanAll = vi.fn()
    const onCancelPrewarm = vi.fn()
    const view = renderTopBar({
      scanning: () => true,
      scanProgress: { active: true, scanned: 12, total: 50 },
      prewarm: () => ({ active: true, manual: true, completed: 3, total: 10 }),
      onRescanAll,
      onCancelPrewarm,
    })

    expect(view.getByText('Scanning')).toBeTruthy()
    expect(view.getByText('12 / 50')).toBeTruthy()
    expect(view.getByText('· +1')).toBeTruthy()

    const activityTrigger = view.getByLabelText('Activity')
    expect(activityTrigger.className).toContain('folio-btn')
    fireEvent.click(activityTrigger)
    flush()

    const cancelPrewarmBtn = screen.getByLabelText('Cancel thumbnail generation')
    expect(cancelPrewarmBtn.className).toContain('folio-btn')
    fireEvent.click(cancelPrewarmBtn)
    expect(onCancelPrewarm).toHaveBeenCalledTimes(1)

    const rescanBtn = view.getByLabelText('Rescan folders') as HTMLButtonElement
    expect(rescanBtn.disabled).toBe(true)
    expect(rescanBtn.getAttribute('aria-busy')).toBe('true')
    expect(rescanBtn.getAttribute('data-scanning')).toBe('true')
    expect(rescanBtn.querySelector("[data-rescan-spinner='true']")).toBeNull()
    fireEvent.click(rescanBtn)
    expect(onRescanAll).not.toHaveBeenCalled()

    cleanup()

    const onRescanDuringPrewarm = vi.fn()
    const prewarmOnly = renderTopBar({
      scanning: () => false,
      prewarm: () => ({ active: true, manual: false, completed: 3, total: 10 }),
      onRescanAll: onRescanDuringPrewarm,
    })
    expect(prewarmOnly.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('ring')
    const rescanPrewarm = prewarmOnly.getByLabelText('Rescan folders') as HTMLButtonElement
    expect(rescanPrewarm.disabled).toBe(false)
    expect(rescanPrewarm.getAttribute('data-scanning')).toBe('false')
    fireEvent.click(rescanPrewarm)
    expect(onRescanDuringPrewarm).toHaveBeenCalledTimes(1)
  })

  it('keeps Rescan icon static across trigger, active scan, and scan completion', () => {
    const [scanning, setScanning] = createSignal(false)
    const onRescanAll = vi.fn()
    const view = renderTopBar({ scanning, onRescanAll })

    const rescanBtn = view.getByLabelText('Rescan folders') as HTMLButtonElement
    expect(rescanBtn.disabled).toBe(false)
    expect(rescanBtn.querySelector("[data-rescan-spinner='true']")).toBeNull()

    fireEvent.click(rescanBtn)
    flush()
    expect(onRescanAll).toHaveBeenCalledTimes(1)
    expect(rescanBtn.querySelector("[data-rescan-spinner='true']")).toBeNull()

    setScanning(true)
    flush()
    expect(rescanBtn.disabled).toBe(true)
    expect(rescanBtn.getAttribute('aria-busy')).toBe('true')
    expect(rescanBtn.querySelector("[data-rescan-spinner='true']")).toBeNull()

    setScanning(false)
    flush()
    expect(rescanBtn.disabled).toBe(false)
    expect(rescanBtn.getAttribute('aria-busy')).toBeNull()
    expect(rescanBtn.querySelector("[data-rescan-spinner='true']")).toBeNull()
  })

  it('delays indeterminate scan chrome by 180ms and suppresses it for shorter scans', () => {
    vi.useFakeTimers()

    const [scanning, setScanning] = createSignal(true)
    const view = renderTopBar({
      scanning,
      scanProgress: { active: true, scanned: 0, total: 0 },
    })

    // Before 180ms, indeterminate scan pill stays hidden.
    expect(view.queryByText('Scanning…')).toBeNull()
    expect(view.queryByLabelText('Activity')).toBeNull()

    vi.advanceTimersByTime(179)
    flush()
    expect(view.queryByText('Scanning…')).toBeNull()
    expect(view.queryByLabelText('Activity')).toBeNull()

    // At 180ms, Activity pill appears.
    vi.advanceTimersByTime(1)
    flush()
    expect(view.getByText('Scanning…')).toBeTruthy()
    expect(view.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('pill')

    // Ending scanning transitions to settled Done, and shorter scans (<180ms) never flash.
    setScanning(false)
    flush()
    expect(view.queryByText('Scanning…')).toBeNull()
    expect(view.getByText('Done')).toBeTruthy()

    setScanning(true)
    flush()
    vi.advanceTimersByTime(100)
    flush()
    setScanning(false)
    flush()
    vi.advanceTimersByTime(100)
    flush()
    expect(view.queryByText('Scanning…')).toBeNull()
    expect(view.queryByLabelText('Activity')).toBeNull()
  })

  it('keeps indeterminate 180ms scan delay timer intact across unrelated parent prewarm updates', () => {
    vi.useFakeTimers()

    const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>({
      active: true,
      manual: false,
      completed: 0,
      total: 10,
    })
    const view = renderTopBar({
      scanning: () => true,
      scanProgress: { active: true, scanned: 0, total: 0 },
      prewarm,
    })

    vi.advanceTimersByTime(100)
    flush()
    setPrewarm({ active: true, manual: false, completed: 1, total: 10 })
    flush()
    vi.advanceTimersByTime(50)
    flush()
    setPrewarm({ active: true, manual: false, completed: 2, total: 10 })
    flush()
    expect(view.queryByText('Scanning…')).toBeNull()

    vi.advanceTimersByTime(30)
    flush()
    expect(view.getByText('Scanning…')).toBeTruthy()
    expect(view.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('pill')
  })

  it('renders SearchInput, filter bar toggle with active facet count, filtered count ratio, and suppresses scrolled hairline when filter bar is open', () => {
    const onToggleFilterBar = vi.fn()
    const [filterBarOpen, setFilterBarOpen] = createSignal(false)

    const view = renderTopBar({
      photoCount: 3,
      baseViewTotalCount: 24,
      hasActiveFilters: () => true,
      activeFacetCount: () => 2,
      scrolled: true,
      filterBarOpen,
      onToggleFilterBar: () => {
        onToggleFilterBar()
        setFilterBarOpen((v) => !v)
      },
    })

    expect(view.getByLabelText('Search photos')).toBeTruthy()
    expect(view.getByText('3 / 24')).toBeTruthy()

    const filterBtn = view.getByLabelText('Toggle filter bar')
    expect(filterBtn.getAttribute('aria-pressed')).toBe('false')
    expect(filterBtn.getAttribute('data-active')).toBe('true')
    expect(filterBtn.textContent).toContain('2')

    const header = view.container.querySelector('header')
    expect(header?.getAttribute('data-scrolled')).toBe('true')

    fireEvent.click(filterBtn)
    flush()
    expect(onToggleFilterBar).toHaveBeenCalledTimes(1)
    expect(filterBtn.getAttribute('aria-pressed')).toBe('true')
    expect(header?.getAttribute('data-scrolled')).toBe('false')
  })

  it('opens Export dialog from TopBar, disables when unavailable, and steps down during multi-select', () => {
    const onOpenExportDialog = vi.fn()
    const [multi, setMulti] = createSignal(false)

    const view = renderTopBar({
      photoCount: 3,
      isMultiSelect: multi,
      onOpenExportDialog,
    })

    const exportBtn = view.getByLabelText('Export photos') as HTMLButtonElement
    expect(exportBtn.disabled).toBe(false)
    expect(exportBtn.className).toContain('variant_primary')

    fireEvent.click(exportBtn)
    expect(onOpenExportDialog).toHaveBeenCalledWith({
      kind: 'view',
      assetIds: [1, 2, 3],
    })

    setMulti(true)
    flush()
    expect(exportBtn.className).toContain('variant_secondary')

    cleanup()

    const missingOnlyView = renderTopBar({
      photoCount: 2,
      assetStatus: 'missing',
    })
    expect((missingOnlyView.getByLabelText('Export photos') as HTMLButtonElement).disabled).toBe(true)

    cleanup()

    const offlineView = renderTopBar({
      photoCount: 2,
      wailsConnected: false,
    })
    expect((offlineView.getByLabelText('Export photos') as HTMLButtonElement).disabled).toBe(true)
  })
})
