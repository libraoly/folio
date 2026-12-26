import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createFilterForScope } from '@/lib/filter'
import { EMPTY_APP_STATE, LibraryContext, WorkspaceContext, type LibraryStore, type WorkspaceStore } from '@/stores'
import { CreateLibraryDialog } from '@/features/library/create-library-dialog'

function renderCreateLibraryDialog(
  options: {
    initialOpen?: boolean
    createLibrary?: (name: string, customDir: boolean) => Promise<boolean>
  } = {},
) {
  const [open, setOpen] = createSignal(options.initialOpen ?? true)
  const createLibrary = options.createLibrary ?? vi.fn(async () => true)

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
    activeLibraryUUID: () => '',
    viewKey: () => ':0',
    isScanning: () => false,
    totalOnline: () => 0,
    totalMissing: () => 0,
    activeRoots: () => [],
    tags: () => [],
    collections: () => [],
    hasRoots: () => false,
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
    createLibrary,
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
    createLibOpen: open,
    setCreateLibOpen: setOpen,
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

  render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>
        <CreateLibraryDialog />
      </LibraryContext>
    </WorkspaceContext>
  ))

  return { open, setOpen, createLibrary }
}

afterEach(() => {
  cleanup()
})

describe('CreateLibraryDialog', () => {
  it('submits trimmed name with selected location via UI TextField and RadioGroup', async () => {
    const createLibrary = vi.fn(async () => true)
    const { open } = renderCreateLibraryDialog({ createLibrary })

    const nameInput = screen.getByLabelText('Library Name') as HTMLInputElement
    expect(nameInput.className).toContain('folio-text-field__input')

    const submitBtn = screen.getByRole('button', { name: 'Create Library' }) as HTMLButtonElement
    expect(submitBtn.disabled).toBe(true)

    fireEvent.input(nameInput, { target: { value: '  Client Archive  ' } })
    flush()
    expect(submitBtn.disabled).toBe(false)

    const customRadio = screen.getByLabelText('Choose custom folder…') as HTMLInputElement
    expect(customRadio.checked).toBe(false)
    fireEvent.click(customRadio)
    flush()
    expect(customRadio.checked).toBe(true)

    const form = nameInput.closest('form')
    expect(form).not.toBeNull()
    if (!form) {
      throw new Error('Expected form element')
    }
    fireEvent.submit(form)

    await waitFor(() => {
      expect(createLibrary).toHaveBeenCalledWith('Client Archive', true)
      expect(open()).toBe(false)
    })
  })

  it('resets Library Name and Location to defaults when reopened', () => {
    const { setOpen } = renderCreateLibraryDialog({ initialOpen: true })

    const nameInput = screen.getByLabelText('Library Name') as HTMLInputElement
    fireEvent.input(nameInput, { target: { value: 'Temporary' } })
    fireEvent.click(screen.getByLabelText('Choose custom folder…'))
    flush()
    expect(nameInput.value).toBe('Temporary')
    expect((screen.getByLabelText('Choose custom folder…') as HTMLInputElement).checked).toBe(true)

    setOpen(false)
    flush()
    setOpen(true)
    flush()

    const reopenedInput = screen.getByLabelText('Library Name') as HTMLInputElement
    const defaultRadio = screen.getByLabelText('Default folder (~/.folio/libraries/)') as HTMLInputElement
    const customRadio = screen.getByLabelText('Choose custom folder…') as HTMLInputElement

    expect(reopenedInput.value).toBe('')
    expect(defaultRadio.checked).toBe(true)
    expect(customRadio.checked).toBe(false)
  })
})
