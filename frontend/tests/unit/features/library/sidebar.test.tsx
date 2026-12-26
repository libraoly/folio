import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { CommandProvider } from '@/features/commands'
import { createFilterForScope, type AssetFilterState } from '@/lib/filter'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type CollectionDTO,
  type LibraryDTO,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
import { EmptyLibraryState } from '@/features/library/empty-library-state'
import { Sidebar } from '@/features/library/sidebar'

function requireElement<T extends Element>(el: T | null | undefined, label: string): T {
  if (!el) {
    throw new Error(`Expected ${label}`)
  }
  return el
}

const LIBRARIES: readonly LibraryDTO[] = [
  {
    uuid: 'lib-default',
    name: 'Default Library',
    dir: '/Users/test/.folio/libraries/default',
    lastOpened: 100,
    active: true,
    exists: true,
  },
  {
    uuid: 'lib-2026',
    name: '2026 Archive',
    dir: '/Volumes/SSD/Folio',
    lastOpened: 90,
    active: false,
    exists: true,
  },
]

const ROOTS: readonly RootDTO[] = [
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
]

interface StoreOverrides {
  open?: boolean
  isCompact?: boolean
  collapsed?: boolean
  showTrafficLightInset?: boolean
  windowFocused?: boolean
  activeLibrary?: LibraryDTO
  libraries?: LibraryDTO[]
  roots?: Accessor<RootDTO[]>
  collections?: Accessor<CollectionDTO[]>
  targetCollectionId?: number
  tags?: Accessor<TagDTO[]>
  totalOnline?: Accessor<number>
  totalMissing?: number
  selectedRootId?: number
  selectedTagId?: number
  filter?: Accessor<AssetFilterState>
  wailsConnected?: boolean
  scanning?: boolean
  busy?: Accessor<boolean>
  addingRoot?: Accessor<boolean>
  onSwitchLibrary?: (dir: string) => void
  onSelectTag?: (tagID: number) => void
  onSelectMissing?: () => void
  onSetFilterBarOpen?: (open: boolean) => void
  onCreateTag?: (name: string) => Promise<TagDTO | null>
  onRenameTag?: (tagID: number, name: string) => Promise<TagDTO | null>
  onDeleteTag?: (tagID: number) => Promise<boolean>
  onRescan?: (rootIDs?: number[]) => void
  onPrewarmRoot?: (rootID: number) => void
  onRemoveRoot?: (rootID: number) => Promise<boolean>
}

function renderWithStores(ui: () => ReturnType<typeof Sidebar>, overrides: StoreOverrides = {}) {
  const roots = overrides.roots ?? (() => [...ROOTS])
  const tags = overrides.tags ?? (() => [])
  const totalOnline = overrides.totalOnline ?? (() => 4)

  const libraryStore: LibraryStore = {
    wailsConnected: () => overrides.wailsConnected ?? true,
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
    filter: overrides.filter ?? (() => createFilterForScope({ kind: 'all' })),
    selectedRootId: () => overrides.selectedRootId ?? 1,
    selectedTagId: () => overrides.selectedTagId ?? 0,
    selectedCollectionId: () => 0,
    activeCollection: () => null,
    targetCollectionId: () => overrides.targetCollectionId ?? 0,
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
    busy: overrides.busy ?? (() => false),
    addingRoot: overrides.addingRoot ?? (() => false),
    errorNotice: () => null,
    batchNotice: () => null,
    activeLibrary: () => overrides.activeLibrary ?? LIBRARIES[0],
    activeLibraryUUID: () => (overrides.activeLibrary ?? LIBRARIES[0]).uuid,
    viewKey: () => `lib:${overrides.selectedRootId ?? 1}:t:${overrides.selectedTagId ?? 0}`,
    isScanning: () => overrides.scanning ?? false,
    totalOnline,
    totalMissing: () => overrides.totalMissing ?? 0,
    activeRoots: roots,
    tags,
    collections: overrides.collections ?? (() => []),
    hasRoots: () => roots().length > 0,
    registeredLibraries: () => overrides.libraries ?? [...LIBRARIES],
    activeWarnings: () => [],
    currentViewTitle: () => 'All Photos',
    currentViewScanning: () => overrides.scanning ?? false,
    start: () => () => {},
    refreshData: async () => {},
    selectRoot: vi.fn(),
    selectTag: overrides.onSelectTag ?? vi.fn(),
    selectCollection: vi.fn(),
    isPicksView: () => false,
    selectPicks: vi.fn(),
    selectMissing: overrides.onSelectMissing ?? vi.fn(),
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
    switchLibrary: overrides.onSwitchLibrary ?? vi.fn(),
    createLibrary: vi.fn(async () => true),
    openLibraryDialog: vi.fn(),
    addRoot: vi.fn(),
    relocateRoot: vi.fn(),
    removeRoot: overrides.onRemoveRoot ?? vi.fn(async () => true),
    rescan: overrides.onRescan ?? vi.fn(),
    prewarmRoot: overrides.onPrewarmRoot ?? vi.fn(),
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
    createTag: overrides.onCreateTag ?? vi.fn(async () => null),
    renameTag: overrides.onRenameTag ?? vi.fn(async () => null),
    deleteTag: overrides.onDeleteTag ?? vi.fn(async () => true),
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
    setFilterBarOpen: overrides.onSetFilterBarOpen ?? vi.fn(),
    toggleFilterBar: vi.fn(),
    registerSearchInputFocus: vi.fn(),
    focusSearchInput: vi.fn(),
    showBadges: () => false,
    toggleBadges: vi.fn(),
    sidebarCollapsed: () => overrides.collapsed ?? false,
    setSidebarCollapsed: vi.fn(),
    toggleSidebarCollapse: vi.fn(),
    drawerOpen: () => overrides.open ?? false,
    setDrawerOpen: vi.fn(),
    closeDrawer: vi.fn(),
    toggleSidebar: vi.fn(),
    isCompact: () => overrides.isCompact ?? false,
    isCompactInspector: () => false,
    browseInspectorOpen: () => false,
    toggleBrowseInspector: vi.fn(),
    closeBrowseInspector: vi.fn(),
    lightboxInspectorOpen: () => false,
    toggleLightboxInspector: vi.fn(),
    closeLightboxInspector: vi.fn(),
    isMac: () => true,
    isFullscreen: () => false,
    windowFocused: () => overrides.windowFocused ?? true,
    showTrafficLightInset: () => overrides.showTrafficLightInset ?? true,
    sidebarOpenOnDesktop: () => !(overrides.isCompact ?? false) && !(overrides.collapsed ?? false),
    showTopBarSidebarToggle: () => (overrides.isCompact ?? false) || (overrides.collapsed ?? false),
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
        <CommandProvider>{ui()}</CommandProvider>
      </LibraryContext>
    </WorkspaceContext>
  ))
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('Sidebar split header and bottom library switcher', () => {
  it('renders traffic-light header strip and bottom library switcher menu', async () => {
    const onSwitchLibrary = vi.fn()
    const view = renderWithStores(() => <Sidebar />, { onSwitchLibrary })

    const header = view.container.querySelector("[data-sidebar-header='true']")
    expect(header).not.toBeNull()
    expect(header?.querySelector("[data-traffic-lights-spacer='true']")).not.toBeNull()

    const footer = view.container.querySelector("[data-sidebar-footer='true']")
    expect(footer).not.toBeNull()

    const trigger = within(footer as HTMLElement).getByRole('button', { name: 'Default Library' })
    expect(footer?.contains(trigger)).toBe(true)
    expect(trigger.querySelector('svg')).not.toBeNull()
    expect(view.getByText('Default Library')).toBeTruthy()
    expect(view.getByLabelText('Toggle sidebar').className).toContain('folio-btn')
    expect(view.getByLabelText('Add photo folder').className).toContain('folio-btn')
    expect(view.getByLabelText('Actions for Wallpaper').className).toContain('folio-btn')
    const allPhotosButton = view.getByRole('button', { name: /All Photos/ })
    expect(allPhotosButton.className).toContain('folio-nav-row')
    expect(allPhotosButton.getAttribute('data-active')).toBe('false')
    expect(allPhotosButton.getAttribute('aria-current')).toBeNull()

    const folderButton = view.getByTitle('/Users/test/Pictures/Wallpaper')
    expect(folderButton.getAttribute('data-active')).toBe('true')
    expect(folderButton.getAttribute('aria-current')).toBe('page')

    const folderRow = folderButton.parentElement
    expect(folderRow?.className).toContain('folio-nav-row')
    expect(folderRow?.getAttribute('data-active')).toBe('true')

    fireEvent.keyDown(trigger, { key: 'Enter' })

    await waitFor(() => {
      expect(screen.getByText('2026 Archive')).toBeTruthy()
      expect(screen.getByText('New Library…')).toBeTruthy()
      expect(screen.getByText('Open Library Folder…')).toBeTruthy()
      const settingsItem = screen.getByRole('menuitem', { name: /Settings…/ })
      expect(settingsItem).toBeTruthy()
    })

    const targetItem = screen.getByRole('menuitem', { name: '2026 Archive' })
    fireEvent.pointerDown(targetItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(targetItem, { button: 0, pointerType: 'mouse' })
    expect(onSwitchLibrary).toHaveBeenCalledWith('/Volumes/SSD/Folio')
  })

  it('omits traffic-light spacer in sidebar header when fullscreen or non-macOS', () => {
    const { container } = renderWithStores(() => <Sidebar />, { showTrafficLightInset: false })

    const header = container.querySelector("[data-sidebar-header='true']")
    expect(header).not.toBeNull()
    expect(header?.querySelector("[data-traffic-lights-spacer='true']")).toBeNull()
  })

  it('marks All Photos with aria-current when selectedRootId is 0 and clears folder active state', () => {
    const view = renderWithStores(() => <Sidebar />, { selectedRootId: 0 })

    const allPhotosButton = view.getByRole('button', { name: /All Photos/ })
    expect(allPhotosButton.getAttribute('data-active')).toBe('true')
    expect(allPhotosButton.getAttribute('aria-current')).toBe('page')

    const folderButton = view.getByTitle('/Users/test/Pictures/Wallpaper')
    expect(folderButton.getAttribute('data-active')).toBe('false')
    expect(folderButton.getAttribute('aria-current')).toBeNull()
  })

  it('keeps sidebar mounted for interruptible collapse and compact drawer transitions', () => {
    const desktopCollapsed = renderWithStores(() => <Sidebar />, { collapsed: true })

    const aside = desktopCollapsed.container.querySelector("aside[aria-label='Library Navigation']")
    expect(aside).not.toBeNull()
    expect(aside?.className).toContain('folio-drawer__panel')
    expect(aside?.getAttribute('data-open')).toBe('false')
    expect(aside?.getAttribute('aria-hidden')).toBe('true')
    expect(aside?.hasAttribute('inert')).toBe(true)
    expect(aside?.parentElement?.className).toContain('folio-drawer__shell')
    expect(aside?.parentElement?.getAttribute('data-open')).toBe('false')
    expect(desktopCollapsed.container.querySelector('.folio-drawer__backdrop')).toBeNull()
    cleanup()

    const compactClosed = renderWithStores(() => <Sidebar />, { isCompact: true, open: false })

    const backdrop = compactClosed.container.querySelector('.folio-drawer__backdrop')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.getAttribute('data-open')).toBe('false')
    expect(
      compactClosed.container.querySelector("aside[aria-label='Library Navigation']")?.getAttribute('data-open'),
    ).toBe('false')
  })

  it('opens folder right-click context menu and triggers Rescan Folder', async () => {
    const onRescan = vi.fn()
    const view = renderWithStores(() => <Sidebar />, { onRescan })

    const folderRow = requireElement(view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement, 'folder row')
    fireEvent.contextMenu(folderRow)

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: 'Rescan Folder' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Pre-generate Thumbnails' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Relocate Folder…' })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: 'Remove Folder…' })).toBeTruthy()
    })

    const rescanItem = screen.getByRole('menuitem', { name: 'Rescan Folder' })
    fireEvent.pointerDown(rescanItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(rescanItem, { button: 0, pointerType: 'mouse' })
    expect(onRescan).toHaveBeenCalledWith([1])
  })

  it('keeps folder row icon static during scan, keeps rescan enabled during prewarm, and warns on remove', async () => {
    const stateRoots: RootDTO[] = [
      {
        id: 1,
        absPath: '/Users/test/Pictures/Wallpaper',
        label: 'Wallpaper',
        status: 'online',
        onlineCount: 4,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
      {
        id: 2,
        absPath: '/Users/test/Pictures/Portraits',
        label: 'Portraits',
        status: 'online',
        onlineCount: 2,
        missingCount: 0,
        lastScanAt: 100,
        scanning: false,
        prewarming: true,
      },
    ]

    const view = renderWithStores(() => <Sidebar />, {
      roots: () => stateRoots,
      totalOnline: () => 6,
      scanning: true,
    })

    expect(view.queryByLabelText('Scanning Wallpaper')).toBeNull()
    expect(view.queryByLabelText('Scanning Portraits')).toBeNull()

    const portraitsRow = requireElement(
      view.getByTitle('/Users/test/Pictures/Portraits').parentElement,
      'portraits row',
    )
    fireEvent.contextMenu(portraitsRow)
    await waitFor(() => {
      const rescanPortraits = screen.getByRole('menuitem', { name: 'Rescan Folder' })
      expect(rescanPortraits.getAttribute('aria-disabled')).not.toBe('true')
      const prewarmPortraits = screen.getByRole('menuitem', { name: 'Pre-generate Thumbnails' })
      expect(prewarmPortraits.getAttribute('aria-disabled')).toBe('true')
    })

    const wallpaperRow = requireElement(
      view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement,
      'wallpaper row',
    )
    fireEvent.contextMenu(wallpaperRow)
    await waitFor(() => {
      const rescanWallpaper = screen.getByRole('menuitem', { name: 'Rescan Folder' })
      expect(rescanWallpaper.getAttribute('aria-disabled')).toBe('true')
    })

    const removeItem = screen.getByRole('menuitem', { name: 'Remove Folder…' })
    fireEvent.pointerDown(removeItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(removeItem, { button: 0, pointerType: 'mouse' })

    await waitFor(() => {
      expect(screen.getByText(/Active indexing for this folder will be canceled\./)).toBeTruthy()
    })
  })

  it('keeps folder dropdown menu open and row DOM stable when streaming updates replace RootDTO objects', async () => {
    const [roots, setRoots] = createSignal<RootDTO[]>([
      {
        id: 1,
        absPath: '/Users/test/Pictures/Wallpaper',
        label: 'Wallpaper',
        status: 'online',
        onlineCount: 4,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
    ])

    const view = renderWithStores(() => <Sidebar />, {
      roots,
      totalOnline: () => roots()[0].onlineCount,
      scanning: true,
    })

    const initialRow = requireElement(view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement, 'initial row')
    const actionsBtn = view.getByLabelText('Actions for Wallpaper')
    fireEvent.keyDown(actionsBtn, { key: 'Enter' })

    let removeItem: HTMLElement | null = null
    await waitFor(() => {
      removeItem = screen.getByRole('menuitem', { name: 'Remove Folder…' })
      expect(removeItem).toBeTruthy()
    })

    // Simulate repeated streaming scan batches and prewarm ticks allocating fresh RootDTO objects.
    setRoots([
      {
        id: 1,
        absPath: '/Users/test/Pictures/Wallpaper',
        label: 'Wallpaper',
        status: 'online',
        onlineCount: 54,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
    ])
    setRoots([
      {
        id: 1,
        absPath: '/Users/test/Pictures/Wallpaper',
        label: 'Wallpaper',
        status: 'online',
        onlineCount: 104,
        missingCount: 0,
        lastScanAt: 100,
        scanning: false,
        prewarming: true,
      },
    ])

    await waitFor(() => {
      expect(view.getAllByText('104')).toHaveLength(2)
    })

    const currentRow = requireElement(view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement, 'current row')
    expect(currentRow).toBe(initialRow)

    const persistedRemoveItem = screen.getByRole('menuitem', { name: 'Remove Folder…' })
    expect(persistedRemoveItem).toBe(removeItem)

    fireEvent.pointerDown(persistedRemoveItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(persistedRemoveItem, { button: 0, pointerType: 'mouse' })

    await waitFor(() => {
      expect(screen.getByText('Remove Folder from Library?')).toBeTruthy()
      expect(screen.getByText(/Active indexing for this folder will be canceled\./)).toBeTruthy()
    })
  })

  it('disables Add photo folder and shows sidebar spinner only when library is non-empty', () => {
    const [addingRoot, setAddingRoot] = createSignal(false)
    const [busy, setBusy] = createSignal(false)

    const view = renderWithStores(() => <Sidebar />, { addingRoot, busy })

    const addBtn = view.getByLabelText('Add photo folder') as HTMLButtonElement
    expect(addBtn.disabled).toBe(false)
    expect(addBtn.getAttribute('aria-busy')).toBeNull()
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull()

    setAddingRoot(true)
    flush()

    expect(addBtn.disabled).toBe(true)
    expect(addBtn.getAttribute('aria-busy')).toBe('true')
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).not.toBeNull()

    setAddingRoot(false)
    setBusy(true)
    flush()

    expect(addBtn.disabled).toBe(true)
    expect(addBtn.getAttribute('aria-busy')).toBeNull()
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull()
    cleanup()

    // When library is empty, EmptyLibraryState owns the add-folder spinner; Sidebar stays static.
    const [emptyAddingRoot, setEmptyAddingRoot] = createSignal(false)
    const emptyView = renderWithStores(() => <Sidebar />, {
      roots: () => [],
      totalOnline: () => 0,
      addingRoot: emptyAddingRoot,
    })
    const emptyAddBtn = emptyView.getByLabelText('Add photo folder') as HTMLButtonElement
    setEmptyAddingRoot(true)
    flush()

    expect(emptyAddBtn.disabled).toBe(true)
    expect(emptyAddBtn.getAttribute('aria-busy')).toBeNull()
    expect(emptyAddBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull()
  })
})

describe('EmptyLibraryState add folder pending state', () => {
  it('renders disabled Opening Folder Picker state with spinner while addingRoot is true', () => {
    const [addingRoot, setAddingRoot] = createSignal(false)
    const view = renderWithStores(() => <EmptyLibraryState />, { addingRoot })

    const cta = view.getByRole('button', { name: 'Add Photo Folder…' }) as HTMLButtonElement
    expect(cta.disabled).toBe(false)
    expect(cta.getAttribute('aria-busy')).toBeNull()
    expect(cta.querySelector("[data-add-folder-spinner='true']")).toBeNull()

    setAddingRoot(true)
    flush()

    expect(cta.disabled).toBe(true)
    expect(cta.getAttribute('aria-busy')).toBe('true')
    expect(cta.textContent).toContain('Opening Folder Picker…')
    expect(cta.querySelector("[data-add-folder-spinner='true']")).not.toBeNull()
  })
})

describe('RemoveRootDialog failure handling', () => {
  it('stays open when removeRoot resolves false', async () => {
    const onRemoveRoot = vi.fn(async () => false)
    const view = renderWithStores(() => <Sidebar />, { onRemoveRoot })

    const row = requireElement(view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement, 'folder row')
    fireEvent.contextMenu(row)
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Remove Folder…' })).toBeTruthy())

    const removeMenuItem = screen.getByRole('menuitem', { name: 'Remove Folder…' })
    fireEvent.pointerDown(removeMenuItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(removeMenuItem, { button: 0, pointerType: 'mouse' })

    await waitFor(() => expect(screen.getByText('Remove Folder from Library?')).toBeTruthy())

    const confirmBtn = screen.getByRole('button', { name: 'Remove from Library' })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(onRemoveRoot).toHaveBeenCalledWith(1))
    expect(screen.getByText('Remove Folder from Library?')).toBeTruthy()
  })
})

describe('TagList navigation and CRUD dialogs', () => {
  it('selects a tag view and creates or renames a tag via TagFormDialog', async () => {
    const onSelectTag = vi.fn()
    const onCreateTag = vi.fn(async (name: string) => ({ id: 2, name, assetCount: 0 }))
    const onRenameTag = vi.fn(async (id: number, name: string) => ({ id, name, assetCount: 3 }))
    const [tags] = createSignal<TagDTO[]>([{ id: 1, name: '人像', assetCount: 3 }])

    const view = renderWithStores(() => <Sidebar />, {
      tags,
      selectedRootId: 0,
      selectedTagId: 0,
      onSelectTag,
      onCreateTag,
      onRenameTag,
    })

    const tagBtn = view.getByRole('button', { name: '人像' })
    fireEvent.click(tagBtn)
    expect(onSelectTag).toHaveBeenCalledWith(1)

    fireEvent.click(view.getByLabelText('Create tag'))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Create Tag' })).toBeTruthy())
    const createInput = screen.getByLabelText('Tag Name') as HTMLInputElement
    fireEvent.input(createInput, { target: { value: '夜景' } })
    flush()
    fireEvent.submit(requireElement(createInput.closest('form'), 'create tag form'))
    await waitFor(() => expect(onCreateTag).toHaveBeenCalledWith('夜景'))

    fireEvent.contextMenu(requireElement(view.getByTitle('人像').parentElement, 'tag row'))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename Tag…' })).toBeTruthy())
    const renameItem = screen.getByRole('menuitem', { name: 'Rename Tag…' })
    fireEvent.pointerDown(renameItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(renameItem, { button: 0, pointerType: 'mouse' })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Rename Tag' })).toBeTruthy())

    const renameInput = screen.getByLabelText('Tag Name') as HTMLInputElement
    fireEvent.input(renameInput, { target: { value: 'Portrait' } })
    flush()
    fireEvent.submit(requireElement(renameInput.closest('form'), 'rename tag form'))
    await waitFor(() => expect(onRenameTag).toHaveBeenCalledWith(1, 'Portrait'))
  })

  it('deletes a tag through DeleteTagDialog confirmation', async () => {
    const onDeleteTag = vi.fn(async () => true)
    const [tags] = createSignal<TagDTO[]>([{ id: 1, name: '人像', assetCount: 3 }])

    const view = renderWithStores(() => <Sidebar />, {
      tags,
      selectedRootId: 0,
      selectedTagId: 0,
      onDeleteTag,
    })

    fireEvent.contextMenu(requireElement(view.getByTitle('人像').parentElement, 'tag row'))
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Delete Tag…' })).toBeTruthy())
    const deleteItem = screen.getByRole('menuitem', { name: 'Delete Tag…' })
    fireEvent.pointerDown(deleteItem, { button: 0, pointerType: 'mouse' })
    fireEvent.pointerUp(deleteItem, { button: 0, pointerType: 'mouse' })
    await waitFor(() => expect(screen.getByText('Delete Tag?')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Delete Tag' }))
    await waitFor(() => expect(onDeleteTag).toHaveBeenCalledWith(1))
  })

  it('shows Missing nav row when missing files exist, invokes selectMissing + opens filter bar, and toggles active state with All Photos', () => {
    const base = createFilterForScope({ kind: 'all' })
    const [filter, setFilter] = createSignal<AssetFilterState>(base)
    const onSelectMissing = vi.fn(() => setFilter({ ...base, status: 'missing' }))
    const onSetFilterBarOpen = vi.fn()

    const view = renderWithStores(() => <Sidebar />, {
      totalMissing: 3,
      selectedRootId: 0,
      selectedTagId: 0,
      filter,
      onSelectMissing,
      onSetFilterBarOpen,
    })

    const allPhotosBtn = view.getByRole('button', { name: /All Photos/ })
    const missingBtn = view.getByRole('button', { name: /Missing/ })
    expect(allPhotosBtn.getAttribute('data-active')).toBe('true')
    expect(missingBtn.getAttribute('data-active')).toBe('false')
    expect(missingBtn.textContent).toContain('3')

    fireEvent.click(missingBtn)
    flush()
    expect(onSelectMissing).toHaveBeenCalledTimes(1)
    expect(onSetFilterBarOpen).toHaveBeenCalledWith(true)
    expect(allPhotosBtn.getAttribute('data-active')).toBe('false')
    expect(missingBtn.getAttribute('data-active')).toBe('true')
    expect(missingBtn.getAttribute('aria-current')).toBe('page')
  })

  it('renders collection rows with itemCount and omits any B quick-add target badge in the sidebar', () => {
    const [collections] = createSignal<CollectionDTO[]>([
      {
        id: 10,
        title: 'C1',
        description: '',
        coverAssetId: null,
        effectiveCoverAssetId: null,
        coverThumbUrl: '',
        coverThumbhash: '',
        itemCount: 3,
        createdAt: 100,
        updatedAt: 200,
      },
    ])

    const view = renderWithStores(() => <Sidebar />, {
      collections,
      targetCollectionId: 10,
    })

    const row = requireElement(view.container.querySelector("[data-collection-row='true']"), 'collection row')
    expect(row.textContent).toContain('C1')
    expect(row.textContent).toContain('3')
    expect(row.querySelector("[title='Quick-add target (B)']")).toBeNull()
    expect(view.queryByText('B')).toBeNull()
  })

  it('renders Picks nav item and sidebar footer utility buttons (Rescan, Theme, Settings)', () => {
    const onRescan = vi.fn()
    const view = renderWithStores(() => <Sidebar />, { onRescan })

    expect(view.getByRole('button', { name: /Picks/ })).toBeTruthy()
    const rescanBtn = view.getByLabelText('Rescan folders') as HTMLButtonElement
    expect(rescanBtn.disabled).toBe(false)
    fireEvent.click(rescanBtn)
    expect(onRescan).toHaveBeenCalledWith([])

    expect(view.getByLabelText('Toggle Darkroom / Paper Light theme')).toBeTruthy()
    expect(view.getByLabelText('Settings')).toBeTruthy()
  })
})
