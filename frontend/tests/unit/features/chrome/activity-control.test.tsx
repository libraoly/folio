import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createFilterForScope } from '@/lib/filter'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type ExportOutcome,
  type ExportProgressDTO,
  type LibraryStore,
  type PrewarmProgressDTO,
  type RootDTO,
  type ScanOutcome,
  type ScanProgressDTO,
  type ThumbhashProgressDTO,
  type WorkspaceStore,
} from '@/stores'
import { ActivityControl } from '@/features/chrome/activity-control'

function renderActivityControl(
  options: {
    activeLibraryUUID?: Accessor<string>
    activeRoots?: Accessor<RootDTO[]>
    scanning?: Accessor<boolean>
    scanProgress?: Accessor<ScanProgressDTO>
    prewarm?: Accessor<PrewarmProgressDTO>
    thumbhashProgress?: Accessor<ThumbhashProgressDTO>
    prewarmCancelSeq?: Accessor<number>
    lastScanOutcome?: Accessor<ScanOutcome>
    exportProgress?: Accessor<ExportProgressDTO>
    exportCancelSeq?: Accessor<number>
    lastExportOutcome?: Accessor<ExportOutcome>
    isCompact?: Accessor<boolean>
    onCancelPrewarm?: () => void
    onCancelExport?: () => void
  } = {},
) {
  const libraryStore: LibraryStore = {
    wailsConnected: () => true,
    initialized: () => true,
    appState: () => EMPTY_APP_STATE,
    scanProgress: options.scanProgress ?? (() => ({ active: false, scanned: 0, total: 0 })),
    prewarm: options.prewarm ?? (() => ({ active: false, manual: false, completed: 0, total: 0 })),
    thumbhashProgress: options.thumbhashProgress ?? (() => ({ active: false, completed: 0, total: 0 })),
    prewarmCancelSeq: options.prewarmCancelSeq ?? (() => 0),
    lastScanOutcome: options.lastScanOutcome ?? (() => ({ seq: 0, libraryUuid: '', ok: true })),
    assets: () => [],
    assetById: () => new Map(),
    hasOnlineAssets: () => false,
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
    hasActiveFilters: () => false,
    activeFacetCount: () => 0,
    queryLoading: () => false,
    formatFacets: () => [],
    yearFacets: () => [],
    baseViewTotalCount: () => 0,
    thumbEpoch: () => 0,
    retryFailedEpoch: () => 0,
    busy: () => false,
    addingRoot: () => false,
    errorNotice: () => null,
    batchNotice: () => null,
    activeLibrary: () => EMPTY_APP_STATE.activeLibrary,
    activeLibraryUUID: options.activeLibraryUUID ?? (() => 'lib-1'),
    viewKey: () => ':0',
    isScanning: options.scanning ?? (() => false),
    totalOnline: () => 0,
    totalMissing: () => 0,
    activeRoots: options.activeRoots ?? (() => []),
    tags: () => [],
    collections: () => [],
    hasRoots: () => true,
    registeredLibraries: () => [],
    activeWarnings: () => [],
    currentViewTitle: () => 'All Photos',
    currentViewScanning: options.scanning ?? (() => false),
    start: () => () => {},
    refreshData: async () => {},
    selectRoot: vi.fn(),
    selectTag: vi.fn(),
    selectCollection: vi.fn(),
    isPicksView: () => false,
    selectPicks: vi.fn(),
    selectMissing: vi.fn(),
    setSearchQuery: vi.fn(),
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
    rescan: vi.fn(),
    prewarmRoot: vi.fn(),
    cancelPrewarm: options.onCancelPrewarm ?? vi.fn(),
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
    exportProgress:
      options.exportProgress ??
      (() => ({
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
      })),
    supportedExportFormats: () => ['jpeg', 'png', 'webp'],
    defaultExportDir: () => '/tmp/Downloads',
    exportCancelSeq: options.exportCancelSeq ?? (() => 0),
    lastExportOutcome: options.lastExportOutcome ?? (() => ({ seq: 0, libraryUuid: '', ok: true })),
    pickExportDirectory: vi.fn(async () => null),
    pickWatermarkLogo: vi.fn(async () => null),
    inspectWatermarkLogo: vi.fn(async () => null),
    getExportCollectionPreview: vi.fn(async () => null),
    checkExportConflicts: vi.fn(async () => ({ conflictCount: 0, sampleNames: [] })),
    listSystemFonts: vi.fn(async () => []),
    getExportExifSummary: vi.fn(async () => null),
    startExport: vi.fn(async () => null),
    cancelExport: options.onCancelExport ?? vi.fn(),
    openExportFolder: vi.fn(),
    openLogs: vi.fn(),
    emitNotice: vi.fn(),
    reportError: vi.fn(),
    applyExternalAppState: vi.fn(),
  }

  const workspaceStore: WorkspaceStore = {
    appearancePreference: () => 'dark',
    systemDark: () => true,
    mode: () => 'dark',
    setAppearancePreference: vi.fn(),
    languagePreference: () => 'system',
    systemLanguage: () => 'en',
    locale: () => 'en',
    setLanguagePreference: vi.fn(),
    toggleMode: vi.fn(),
    showGallery: () => false,
    setShowGallery: vi.fn(),
    selection: () => ({ ids: new Set<number>(), anchorId: null, leadId: null }),
    selectedAssetIds: () => new Set<number>(),
    selectedCount: () => 0,
    hasSelection: () => false,
    isMultiSelect: () => false,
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
    consumeSpaceHeldClose: () => false,
    selectLightboxAsset: vi.fn(),
    closeLightbox: vi.fn(),
    toggleLightboxChrome: vi.fn(),
    peekAssetId: () => null,
    peekOpen: () => false,
    openPeek: vi.fn(),
    closePeek: vi.fn(),
    compareAssetIds: () => [],
    compareOpen: () => false,
    openCompare: vi.fn(),
    closeCompare: vi.fn(),
    hapticsEnabled: () => true,
    setHapticsEnabled: vi.fn(),
    soundEffectsEnabled: () => false,
    setSoundEffectsEnabled: vi.fn(),
    triggerHapticDetent: vi.fn(),
    collectionViewMode: () => 'grid',
    setCollectionViewMode: vi.fn(),
    galleryFrameTemplate: () => 'classic',
    setGalleryFrameTemplate: vi.fn(),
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
    filterBarOpen: () => false,
    setFilterBarOpen: vi.fn(),
    toggleFilterBar: vi.fn(),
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
    toggleSidebar: vi.fn(),
    isCompact: options.isCompact ?? (() => false),
    isCompactInspector: () => false,
    browseInspectorOpen: () => false,
    toggleBrowseInspector: vi.fn(),
    closeBrowseInspector: vi.fn(),
    lightboxInspectorOpen: () => false,
    toggleLightboxInspector: vi.fn(),
    closeLightboxInspector: vi.fn(),
    isMac: () => true,
    isFullscreen: () => false,
    windowFocused: () => true,
    showTrafficLightInset: () => true,
    sidebarOpenOnDesktop: () => true,
    showTopBarSidebarToggle: () => false,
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
    openExportDialog: vi.fn(),
    closeExportDialog: vi.fn(),
    gridScrolled: () => false,
    setGridScrolled: vi.fn(),
    topChromeHeight: () => 44,
    setTopChromeHeight: vi.fn(),
    start: () => () => {},
  }

  return render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>
        <ActivityControl />
      </LibraryContext>
    </WorkspaceContext>
  ))
}

describe('ActivityControl', () => {
  afterEach(() => {
    vi.useRealTimers()
    cleanup()
  })

  it('stays hidden when idle, renders a quiet ring for ambient tasks, and a pill for foreground tasks', () => {
    const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>({
      active: false,
      manual: false,
      completed: 0,
      total: 0,
    })
    const [thumbhash, setThumbhash] = createSignal<ThumbhashProgressDTO>({
      active: false,
      completed: 0,
      total: 0,
    })

    renderActivityControl({ prewarm, thumbhashProgress: thumbhash })
    expect(screen.queryByLabelText('Activity')).toBeNull()

    // Ambient ThumbHash backfill -> quiet ring without pill label.
    setThumbhash({ active: true, completed: 1240, total: 4800 })
    flush()
    const ringTrigger = screen.getByLabelText('Activity')
    expect(ringTrigger.getAttribute('data-activity-mode')).toBe('ring')
    expect(screen.queryByText('1,240 / 4,800')).toBeNull()

    // Manual prewarm -> foreground pill on desktop.
    setPrewarm({ active: true, manual: true, completed: 12, total: 167 })
    flush()
    const pillTrigger = screen.getByLabelText('Activity')
    expect(pillTrigger.getAttribute('data-activity-mode')).toBe('pill')
    expect(screen.getByText('Thumbnails')).toBeTruthy()
    expect(screen.getByText('12 / 167')).toBeTruthy()
  })

  it('folds foreground pill into a ring on compact viewports', () => {
    const [isCompact, setIsCompact] = createSignal(false)
    renderActivityControl({
      scanning: () => true,
      scanProgress: () => ({ active: true, scanned: 12, total: 50 }),
      isCompact,
    })

    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('pill')
    expect(screen.getByText('Scanning')).toBeTruthy()

    setIsCompact(true)
    flush()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('ring')
    expect(screen.queryByText('Scanning')).toBeNull()
  })

  it('toggles popover on click only (no hover open) and shows inline counts, background divider, and cancel icon', () => {
    vi.useFakeTimers()

    const onCancelPrewarm = vi.fn()
    renderActivityControl({
      scanning: () => true,
      scanProgress: () => ({ active: true, scanned: 48, total: 167 }),
      prewarm: () => ({ active: true, manual: true, completed: 12, total: 167 }),
      thumbhashProgress: () => ({ active: true, completed: 1240, total: 4800 }),
      onCancelPrewarm,
    })

    const trigger = screen.getByLabelText('Activity')
    expect(screen.getByText('· +1')).toBeTruthy()

    // Hovering should NOT open the popover.
    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' })
    vi.advanceTimersByTime(500)
    flush()
    expect(screen.queryByRole('dialog')).toBeNull()

    // Clicking opens the popover with foreground and background sections.
    fireEvent.click(trigger)
    flush()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Scanning photos')).toBeTruthy()
    expect(screen.getByText('Generating thumbnails')).toBeTruthy()
    expect(screen.getByText('Background')).toBeTruthy()
    expect(screen.getByText('Optimizing previews')).toBeTruthy()
    expect(screen.getByText('1,240 / 4,800')).toBeTruthy()

    const cancelBtn = screen.getByLabelText('Cancel thumbnail generation')
    fireEvent.click(cancelBtn)
    expect(onCancelPrewarm).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    flush()
    vi.advanceTimersByTime(0)
    flush()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('delays indeterminate scan chrome by 180ms and preserves timer across unrelated prewarm updates', () => {
    vi.useFakeTimers()

    const [scanning, setScanning] = createSignal(true)
    const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>({
      active: true,
      manual: false,
      completed: 0,
      total: 10,
    })

    renderActivityControl({
      scanning,
      scanProgress: () => ({ active: true, scanned: 0, total: 0 }),
      prewarm,
    })

    // Before 180ms, only ambient prewarm ring is visible.
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('ring')
    expect(screen.queryByText('Scanning…')).toBeNull()

    vi.advanceTimersByTime(100)
    flush()
    setPrewarm({ active: true, manual: false, completed: 1, total: 10 })
    flush()
    vi.advanceTimersByTime(79)
    flush()
    expect(screen.queryByText('Scanning…')).toBeNull()

    vi.advanceTimersByTime(1)
    flush()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('pill')
    expect(screen.getByText('Scanning…')).toBeTruthy()

    setScanning(false)
    flush()
    expect(screen.queryByText('Scanning…')).toBeNull()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('ring')
  })

  it('shows 1200ms Done settled state after clean foreground finish, suppresses on cancel/switch/background, and keeps open popover open', () => {
    vi.useFakeTimers()

    const [libUUID, setLibUUID] = createSignal('lib-1')
    const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>({
      active: true,
      manual: true,
      completed: 2,
      total: 10,
    })
    const [thumbhash, setThumbhash] = createSignal<ThumbhashProgressDTO>({
      active: false,
      completed: 0,
      total: 0,
    })
    const [cancelSeq, setCancelSeq] = createSignal(0)

    renderActivityControl({
      activeLibraryUUID: libUUID,
      prewarm,
      thumbhashProgress: thumbhash,
      prewarmCancelSeq: cancelSeq,
      onCancelPrewarm: () => {
        setCancelSeq((n) => n + 1)
        setPrewarm({ active: false, manual: false, completed: 0, total: 0 })
      },
    })

    // 1) Clean finish -> settled Done for 1200ms then hides.
    setPrewarm({ active: false, manual: false, completed: 10, total: 10 })
    flush()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('settled-pill')
    expect(screen.getByText('Done')).toBeTruthy()

    vi.advanceTimersByTime(1199)
    flush()
    expect(screen.getByText('Done')).toBeTruthy()

    vi.advanceTimersByTime(1)
    flush()
    expect(screen.queryByLabelText('Activity')).toBeNull()

    // 2) Cancel manual prewarm -> no Done flash.
    setPrewarm({ active: true, manual: true, completed: 1, total: 10 })
    flush()
    fireEvent.click(screen.getByLabelText('Activity'))
    flush()
    fireEvent.click(screen.getByLabelText('Cancel thumbnail generation'))
    flush()
    expect(screen.queryByText('Done')).toBeNull()
    expect(screen.getByText('All tasks finished')).toBeTruthy()

    // Dismissing open popover hides control.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    flush()
    vi.advanceTimersByTime(0)
    flush()
    expect(screen.queryByLabelText('Activity')).toBeNull()

    // 3) Background task still active when foreground finishes -> quiet ring without Done.
    setThumbhash({ active: true, completed: 5, total: 20 })
    setPrewarm({ active: true, manual: true, completed: 5, total: 10 })
    flush()
    setPrewarm({ active: false, manual: false, completed: 10, total: 10 })
    flush()
    expect(screen.queryByText('Done')).toBeNull()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('ring')

    // 4) Switching library clears settled Done immediately.
    setThumbhash({ active: false, completed: 20, total: 20 })
    setPrewarm({ active: true, manual: true, completed: 1, total: 5 })
    flush()
    setPrewarm({ active: false, manual: false, completed: 5, total: 5 })
    flush()
    expect(screen.getByText('Done')).toBeTruthy()

    setLibUUID('lib-2')
    flush()
    expect(screen.queryByLabelText('Activity')).toBeNull()
  })

  it('keeps row DOM elements stable across progress updates inside the open popover', () => {
    const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>({
      active: true,
      manual: true,
      completed: 12,
      total: 167,
    })

    renderActivityControl({ prewarm })

    fireEvent.click(screen.getByLabelText('Activity'))
    flush()

    const progressBarEl = screen.getByLabelText('Generating thumbnails progress')
    const cancelBtnEl = screen.getByLabelText('Cancel thumbnail generation')
    expect(screen.getAllByText('12 / 167').length).toBeGreaterThanOrEqual(2)

    setPrewarm({ active: true, manual: true, completed: 13, total: 167 })
    flush()

    expect(screen.getByLabelText('Generating thumbnails progress')).toBe(progressBarEl)
    expect(screen.getByLabelText('Cancel thumbnail generation')).toBe(cancelBtnEl)
    expect(screen.getAllByText('13 / 167').length).toBeGreaterThanOrEqual(2)
  })

  it('displays the scanning folder name inside Activity popover when a single root is scanning', () => {
    renderActivityControl({
      scanning: () => true,
      scanProgress: () => ({ active: true, scanned: 500, total: 1937 }),
      activeRoots: () => [
        {
          id: 1,
          absPath: '/Users/test/Pictures/Wallpaper',
          label: 'Wallpaper',
          status: 'online',
          onlineCount: 4,
          missingCount: 0,
          lastScanAt: 100,
          scanning: false,
          prewarming: false,
        },
        {
          id: 2,
          absPath: '/Users/test/Pictures/2026.10',
          label: '2026.10 新都桥',
          status: 'online',
          onlineCount: 500,
          missingCount: 0,
          lastScanAt: 100,
          scanning: true,
          prewarming: false,
        },
      ],
    })

    const trigger = screen.getByLabelText('Activity')
    expect(screen.getByText('Scanning')).toBeTruthy()
    fireEvent.click(trigger)
    flush()

    expect(screen.getByText('Scanning 2026.10 新都桥')).toBeTruthy()
  })

  it('renders active export as a cancellable foreground task and settles with Done only on clean completion', () => {
    vi.useFakeTimers()

    const [exportProgress, setExportProgress] = createSignal<ExportProgressDTO>({
      libraryUuid: 'lib-1',
      jobId: 'exp-1',
      active: true,
      label: 'Export “Kyoto”',
      destinationDir: '/tmp/out',
      completed: 3,
      succeeded: 3,
      skipped: 0,
      failed: 0,
      total: 10,
      queuedJobs: 1,
      currentFilename: 'IMG_0003.JPG',
    })
    const [exportCancelSeq, setExportCancelSeq] = createSignal(0)
    const [lastExportOutcome, setLastExportOutcome] = createSignal<ExportOutcome>({
      seq: 0,
      libraryUuid: 'lib-1',
      ok: true,
    })
    const onCancelExport = vi.fn(() => {
      setExportCancelSeq((n) => n + 1)
      setExportProgress((cur) => ({ ...cur, active: false }))
      setLastExportOutcome((prev) => ({ seq: prev.seq + 1, libraryUuid: 'lib-1', ok: false }))
    })

    renderActivityControl({
      exportProgress,
      exportCancelSeq,
      lastExportOutcome,
      onCancelExport,
    })

    const trigger = screen.getByLabelText('Activity')
    expect(trigger.getAttribute('data-activity-mode')).toBe('pill')
    expect(screen.getByText('Exporting')).toBeTruthy()
    expect(screen.getByText('3 / 10')).toBeTruthy()

    fireEvent.click(trigger)
    flush()
    expect(screen.getByText('Export “Kyoto” (+1 queued)')).toBeTruthy()

    const cancelBtn = screen.getByLabelText('Cancel export')
    fireEvent.click(cancelBtn)
    flush()
    expect(onCancelExport).toHaveBeenCalledTimes(1)

    fireEvent.click(trigger)
    flush()
    expect(screen.queryByText('Done')).toBeNull()
    expect(screen.queryByLabelText('Activity')).toBeNull()

    // Clean completion triggers Done settled pill and clears after 1.2s.
    setExportProgress({
      libraryUuid: 'lib-1',
      jobId: 'exp-2',
      active: true,
      label: 'Export 4 Photos',
      destinationDir: '/tmp/out',
      completed: 2,
      succeeded: 2,
      skipped: 0,
      failed: 0,
      total: 4,
      queuedJobs: 0,
      currentFilename: 'IMG_0002.JPG',
    })
    flush()
    setExportProgress((cur) => ({ ...cur, active: false, completed: 4, succeeded: 4 }))
    setLastExportOutcome((prev) => ({ seq: prev.seq + 1, libraryUuid: 'lib-1', ok: true }))
    flush()

    expect(screen.getByText('Done')).toBeTruthy()
    expect(screen.getByLabelText('Activity').getAttribute('data-activity-mode')).toBe('settled-pill')

    vi.advanceTimersByTime(1200)
    flush()
    expect(screen.queryByLabelText('Activity')).toBeNull()
  })
})
