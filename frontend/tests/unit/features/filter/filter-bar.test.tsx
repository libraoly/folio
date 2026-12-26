import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  createFilterForScope,
  isFilterActive,
  type AssetFilterState,
  type AssetStatusFilter,
  type BaseScope,
  type PickStatusValue,
} from '@/lib/filter'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
import { FilterBar } from '@/features/filter/filter-bar'
import { SearchInput } from '@/features/filter/search-input'

function makeRoots(): RootDTO[] {
  return [
    {
      id: 1,
      absPath: '/Users/test/Pictures/Finals',
      label: 'Finals',
      status: 'online',
      onlineCount: 12,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    },
    {
      id: 2,
      absPath: '/Users/test/Pictures/Archive',
      label: 'Archive',
      status: 'online',
      onlineCount: 8,
      missingCount: 1,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    },
  ]
}

function makeTags(count: number): TagDTO[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    name: idx === 0 ? '京都' : idx === 1 ? '胶片' : `Tag_${idx + 1}`,
    assetCount: 10 - (idx % 5),
  }))
}

function renderFilterUI(options: { tags?: TagDTO[]; baseScope?: BaseScope } = {}) {
  const [baseScope, setBaseScope] = createSignal<BaseScope>(options.baseScope ?? { kind: 'all' })
  const [filter, setFilter] = createSignal<AssetFilterState>(createFilterForScope(baseScope()))
  const setSearchQuery = vi.fn((query: string) => setFilter((prev) => ({ ...prev, query: query.trim() })))
  const setFilterRootId = vi.fn((rootId: number) => setFilter((prev) => ({ ...prev, rootId })))
  const setFilterAssetStatus = vi.fn((status: AssetStatusFilter) =>
    setFilter((prev) => ({ ...prev, status: prev.status === status ? '' : status })),
  )
  const toggleFilterFormat = vi.fn((fmt: string) =>
    setFilter((prev) => ({
      ...prev,
      formats: prev.formats.includes(fmt) ? prev.formats.filter((f) => f !== fmt) : [...prev.formats, fmt],
    })),
  )
  const setFilterMinRating = vi.fn((r: number) =>
    setFilter((prev) => ({ ...prev, minRating: prev.minRating === r ? 0 : r })),
  )
  const toggleFilterPickStatus = vi.fn((st: PickStatusValue) =>
    setFilter((prev) => ({
      ...prev,
      pickStatuses: prev.pickStatuses.includes(st)
        ? prev.pickStatuses.filter((s) => s !== st)
        : [...prev.pickStatuses, st],
    })),
  )
  const toggleFilterTagId = vi.fn((id: number) =>
    setFilter((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(id) ? prev.tagIds.filter((t) => t !== id) : [...prev.tagIds, id],
    })),
  )
  const setFilterCaptureYear = vi.fn((y: number) =>
    setFilter((prev) => ({ ...prev, captureYear: prev.captureYear === y ? 0 : y })),
  )
  const clearFilters = vi.fn(() => setFilter(createFilterForScope(baseScope())))

  const tagList = options.tags ?? makeTags(8)
  const hasActiveFilters = () => isFilterActive(filter(), baseScope())

  const libraryStore: LibraryStore = {
    wailsConnected: () => true,
    initialized: () => true,
    appState: () => EMPTY_APP_STATE,
    scanProgress: () => ({ active: false, scanned: 0, total: 0 }),
    prewarm: () => ({ active: false, manual: false, completed: 0, total: 0 }),
    thumbhashProgress: () => ({ active: false, completed: 0, total: 0 }),
    prewarmCancelSeq: () => 0,
    lastScanOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    assets: () => [],
    assetById: () => new Map(),
    hasOnlineAssets: () => false,
    thumbhashById: {},
    detailById: {},
    detailLoadingId: () => null,
    baseScope,
    filter,
    selectedRootId: () => {
      const s = baseScope()
      return s.kind === 'root' ? s.rootId : 0
    },
    selectedTagId: () => {
      const s = baseScope()
      return s.kind === 'tag' ? s.tagId : 0
    },
    selectedCollectionId: () => {
      const s = baseScope()
      return s.kind === 'collection' ? s.collectionId : 0
    },
    activeCollection: () => null,
    targetCollectionId: () => 0,
    targetCollection: () => null,
    canReorderActiveCollection: () => false,
    hasActiveFilters,
    activeFacetCount: () => 0,
    queryLoading: () => false,
    formatFacets: () => [
      { format: 'png', count: 14 },
      { format: 'raw', count: 7 },
    ],
    yearFacets: () => [
      { year: 2026, count: 11 },
      { year: 2025, count: 10 },
    ],
    baseViewTotalCount: () => 21,
    thumbEpoch: () => 0,
    retryFailedEpoch: () => 0,
    busy: () => false,
    addingRoot: () => false,
    errorNotice: () => null,
    batchNotice: () => null,
    activeLibrary: () => EMPTY_APP_STATE.activeLibrary,
    activeLibraryUUID: () => 'lib-1',
    viewKey: () => 'lib-1:all',
    isScanning: () => false,
    totalOnline: () => 20,
    totalMissing: () => 1,
    activeRoots: makeRoots,
    tags: () => tagList,
    collections: () => [],
    hasRoots: () => true,
    registeredLibraries: () => [],
    activeWarnings: () => [],
    currentViewTitle: () => 'All Photos',
    currentViewScanning: () => false,
    start: () => () => {},
    refreshData: async () => {},
    selectRoot: vi.fn(),
    selectTag: vi.fn(),
    selectCollection: vi.fn(),
    isPicksView: () => false,
    selectPicks: vi.fn(),
    selectMissing: vi.fn(),
    setSearchQuery,
    setFilterRootId,
    setFilterAssetStatus,
    toggleFilterFormat,
    clearFilterFormats: () => setFilter((prev) => ({ ...prev, formats: [] })),
    setFilterMinRating,
    toggleFilterPickStatus,
    clearFilterPickStatuses: () => setFilter((prev) => ({ ...prev, pickStatuses: [] })),
    toggleFilterTagId,
    clearFilterTags: () => setFilter((prev) => ({ ...prev, tagIds: [] })),
    setFilterCaptureYear,
    clearFilters,
    switchLibrary: vi.fn(),
    createLibrary: vi.fn(async () => true),
    openLibraryDialog: vi.fn(),
    addRoot: vi.fn(),
    relocateRoot: vi.fn(),
    removeRoot: vi.fn(async () => true),
    rescan: vi.fn(),
    prewarmRoot: vi.fn(),
    cancelPrewarm: vi.fn(),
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

  let focusFn: (() => void) | null = null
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
    filterBarOpen: () => true,
    setFilterBarOpen: vi.fn(),
    toggleFilterBar: vi.fn(),
    registerSearchInputFocus: (fn) => {
      focusFn = fn
    },
    focusSearchInput: () => focusFn?.(),
    showBadges: () => false,
    toggleBadges: vi.fn(),
    sidebarCollapsed: () => false,
    setSidebarCollapsed: vi.fn(),
    toggleSidebarCollapse: vi.fn(),
    drawerOpen: () => false,
    setDrawerOpen: vi.fn(),
    closeDrawer: vi.fn(),
    toggleSidebar: vi.fn(),
    isCompact: () => false,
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
    topChromeHeight: () => 84,
    setTopChromeHeight: vi.fn(),
    start: () => () => {},
  }

  const view = render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>
        <SearchInput />
        <FilterBar />
      </LibraryContext>
    </WorkspaceContext>
  ))

  return {
    view,
    filter,
    setBaseScope,
    setSearchQuery,
    clearFilters,
    focusSearchInput: () => workspaceStore.focusSearchInput(),
  }
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('SearchInput and FilterBar', () => {
  it('isolates CJK IME composition, debounces typing, flushes on Enter, and clears on Escape/button', () => {
    vi.useFakeTimers()
    const { view, setSearchQuery, focusSearchInput } = renderFilterUI()

    const input = view.getByLabelText('Search photos') as HTMLInputElement
    focusSearchInput()
    expect(document.activeElement).toBe(input)

    // CJK IME composition must not fire queries before compositionend.
    fireEvent.compositionStart(input)
    fireEvent.input(input, { target: { value: 'jingdu' } })
    vi.advanceTimersByTime(200)
    flush()
    expect(setSearchQuery).not.toHaveBeenCalled()

    // Composition commits '京都' -> flushes after 60ms.
    input.value = '京都'
    fireEvent.compositionEnd(input, { target: { value: '京都' } })
    vi.advanceTimersByTime(59)
    flush()
    expect(setSearchQuery).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    flush()
    expect(setSearchQuery).toHaveBeenCalledWith('京都')

    // Escape clears non-empty draft immediately without waiting for debounce.
    fireEvent.keyDown(input, { key: 'Escape' })
    flush()
    expect(input.value).toBe('')
    expect(setSearchQuery).toHaveBeenLastCalledWith('')

    // Enter flushes immediately without waiting for 120ms debounce.
    fireEvent.input(input, { target: { value: '胶片' } })
    flush()
    expect(setSearchQuery).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(input, { key: 'Enter' })
    flush()
    expect(setSearchQuery).toHaveBeenCalledTimes(3)
    expect(setSearchQuery).toHaveBeenLastCalledWith('胶片')

    // Clear button clears immediately.
    fireEvent.click(view.getByLabelText('Clear search'))
    flush()
    expect(input.value).toBe('')
    expect(setSearchQuery).toHaveBeenLastCalledWith('')
  })

  it('operates all 6 facet popovers (single-select, multi-select, searchable tags) and Clear button', async () => {
    const { view, filter, clearFilters } = renderFilterUI({ tags: makeTags(8) })

    // 1. Format (multi-select stays open across toggles).
    const formatChip = view.getByLabelText('Filter by format')
    fireEvent.click(formatChip)
    await waitFor(() => expect(screen.getByRole('option', { name: /PNG/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: /PNG/ }))
    fireEvent.click(screen.getByRole('option', { name: /RAW/ }))
    flush()
    expect(filter().formats).toEqual(['png', 'raw'])
    expect(formatChip.textContent).toContain('PNG / RAW')
    expect(formatChip.getAttribute('data-active')).toBe('true')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    flush()

    // 2. Rating (single-select closes on pick).
    const ratingChip = view.getByLabelText('Filter by rating')
    fireEvent.click(ratingChip)
    await waitFor(() => expect(screen.getByRole('option', { name: '≥ 4★' })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: '≥ 4★' }))
    flush()
    expect(filter().minRating).toBe(4)
    expect(ratingChip.textContent).toContain('≥ 4★')

    // 3. Status (multi-select).
    const statusChip = view.getByLabelText('Filter by pick status')
    fireEvent.click(statusChip)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Picked' })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: 'Picked' }))
    flush()
    expect(filter().pickStatuses).toEqual(['pick'])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    flush()

    // 4. Tag (>6 tags renders inline tag search input).
    const tagChip = view.getByLabelText('Filter by tags')
    fireEvent.click(tagChip)
    await waitFor(() => expect(screen.getByLabelText('Filter tags…')).toBeTruthy())
    const tagSearch = screen.getByLabelText('Filter tags…') as HTMLInputElement
    fireEvent.input(tagSearch, { target: { value: '京都' } })
    flush()
    expect(screen.queryByRole('option', { name: /Tag_8/ })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /京都/ }))
    flush()
    expect(filter().tagIds).toEqual([1])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    flush()

    // 5. Year (single-select).
    const yearChip = view.getByLabelText('Filter by capture year')
    fireEvent.click(yearChip)
    await waitFor(() => expect(screen.getByRole('option', { name: /2025/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: /2025/ }))
    flush()
    expect(filter().captureYear).toBe(2025)

    // 6. Folder (single-select).
    const folderChip = view.getByLabelText('Filter by folder')
    fireEvent.click(folderChip)
    await waitFor(() => expect(screen.getByRole('option', { name: /Archive/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: /Archive/ }))
    flush()
    expect(filter().rootId).toBe(2)

    // 7. File status (Missing / Online).
    const fileChip = view.getByLabelText('Filter by file status')
    fireEvent.click(fileChip)
    await waitFor(() => expect(screen.getByRole('option', { name: /Missing/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: /Missing/ }))
    flush()
    expect(filter().status).toBe('missing')
    expect(fileChip.textContent).toContain('Missing')
    expect(fileChip.getAttribute('data-active')).toBe('true')

    // Clear button resets all active facets.
    const clearAllBtn = view.getByRole('button', { name: 'Clear' })
    fireEvent.click(clearAllBtn)
    flush()
    expect(clearFilters).toHaveBeenCalledTimes(1)
    expect(filter()).toEqual(createFilterForScope({ kind: 'all' }))
  })

  it('hides Folder chip in folder scope and Tag chip in tag scope, keeping both in All Photos', () => {
    const { view, setBaseScope } = renderFilterUI({ baseScope: { kind: 'root', rootId: 1 } })

    expect(view.queryByLabelText('Filter by folder')).toBeNull()
    expect(view.getByLabelText('Filter by tags')).toBeTruthy()
    expect(view.getByLabelText('Filter by format')).toBeTruthy()
    expect(view.getByLabelText('Filter by rating')).toBeTruthy()
    expect(view.getByLabelText('Filter by pick status')).toBeTruthy()
    expect(view.getByLabelText('Filter by file status')).toBeTruthy()
    expect(view.getByLabelText('Filter by capture year')).toBeTruthy()

    setBaseScope({ kind: 'tag', tagId: 1 })
    flush()
    expect(view.queryByLabelText('Filter by folder')).toBeTruthy()
    expect(view.queryByLabelText('Filter by tags')).toBeNull()
    expect(view.getByLabelText('Filter by format')).toBeTruthy()
    expect(view.getByLabelText('Filter by rating')).toBeTruthy()
    expect(view.getByLabelText('Filter by pick status')).toBeTruthy()
    expect(view.getByLabelText('Filter by file status')).toBeTruthy()
    expect(view.getByLabelText('Filter by capture year')).toBeTruthy()

    setBaseScope({ kind: 'all' })
    flush()
    expect(view.queryByLabelText('Filter by folder')).toBeTruthy()
    expect(view.queryByLabelText('Filter by tags')).toBeTruthy()

    setBaseScope({ kind: 'root', rootId: 2 })
    flush()
    expect(view.queryByLabelText('Filter by folder')).toBeNull()
    expect(view.queryByLabelText('Filter by tags')).toBeTruthy()
  })
})
