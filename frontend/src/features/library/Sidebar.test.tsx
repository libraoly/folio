import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type LibraryDTO,
  type LibraryStore,
  type RootDTO,
  type WorkspaceStore,
} from '@/stores'
import { EmptyLibraryState } from './EmptyLibraryState'
import { Sidebar } from './Sidebar'

const LIBRARIES: readonly LibraryDTO[] = [
  {
    uuid: 'lib-default',
    name: 'Default Library',
    dir: '/Users/test/.folio/libraries/default',
    lastOpened: 100,
    active: true,
  },
  {
    uuid: 'lib-2026',
    name: '2026 Archive',
    dir: '/Volumes/SSD/Folio',
    lastOpened: 90,
    active: false,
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
  totalOnline?: Accessor<number>
  totalMissing?: number
  selectedRootId?: number
  wailsConnected?: boolean
  scanning?: boolean
  busy?: Accessor<boolean>
  addingRoot?: Accessor<boolean>
  onSwitchLibrary?: (dir: string) => void
  onRescan?: (rootIDs?: number[]) => void
  onPrewarmRoot?: (rootID: number) => void
  onRemoveRoot?: (rootID: number) => Promise<boolean>
}

function renderWithStores(ui: () => ReturnType<typeof Sidebar>, overrides: StoreOverrides = {}) {
  const roots = overrides.roots ?? (() => [...ROOTS])
  const totalOnline = overrides.totalOnline ?? (() => 4)

  const libraryStore: LibraryStore = {
    wailsConnected: () => overrides.wailsConnected ?? true,
    appState: () => EMPTY_APP_STATE,
    scanProgress: () => ({ active: false, scanned: 0, total: 0 }),
    prewarm: () => ({ active: false, manual: false, completed: 0, total: 0 }),
    thumbhashProgress: () => ({ active: false, completed: 0, total: 0 }),
    prewarmCancelSeq: () => 0,
    lastScanOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    assets: () => [],
    thumbhashById: {},
    detailById: {},
    detailLoadingId: () => null,
    selectedRootId: () => overrides.selectedRootId ?? 1,
    thumbEpoch: () => 0,
    retryFailedEpoch: () => 0,
    busy: overrides.busy ?? (() => false),
    addingRoot: overrides.addingRoot ?? (() => false),
    errorNotice: () => null,
    activeLibrary: () => overrides.activeLibrary ?? LIBRARIES[0],
    activeLibraryUUID: () => (overrides.activeLibrary ?? LIBRARIES[0]).uuid,
    viewKey: () => `lib:${overrides.selectedRootId ?? 1}`,
    isScanning: () => overrides.scanning ?? false,
    totalOnline,
    totalMissing: () => overrides.totalMissing ?? 0,
    activeRoots: roots,
    hasRoots: () => roots().length > 0,
    registeredLibraries: () => overrides.libraries ?? [...LIBRARIES],
    activeWarnings: () => [],
    currentViewTitle: () => 'All Photos',
    currentViewScanning: () => overrides.scanning ?? false,
    start: () => () => {},
    refreshData: async () => {},
    selectRoot: vi.fn(),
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
    loadAssetDetail: vi.fn(async () => null),
    setAssetRating: vi.fn(),
    setAssetPickStatus: vi.fn(),
    updateAssetTextMetadata: vi.fn(async () => true),
    updateAssetExifOverride: vi.fn(async () => true),
  }

  const workspaceStore: WorkspaceStore = {
    mode: () => 'dark',
    toggleMode: vi.fn(),
    showGallery: () => false,
    setShowGallery: vi.fn(),
    selectedAssetId: () => null,
    setSelectedAssetId: vi.fn(),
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
    gridScrolled: () => false,
    setGridScrolled: vi.fn(),
    topChromeHeight: () => 44,
    setTopChromeHeight: vi.fn(),
    start: () => () => {},
  }

  return render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>{ui()}</LibraryContext>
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

    const trigger = view.getByTitle('/Users/test/.folio/libraries/default')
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
      const purgeItem = screen.getByRole('menuitem', { name: 'Purge Thumbnail Cache' })
      expect(purgeItem).toBeTruthy()
      expect(purgeItem.className).toContain('folio-menu__item--tone_danger')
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

    const folderRow = view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement
    expect(folderRow).not.toBeNull()
    fireEvent.contextMenu(folderRow!)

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

  it('shows scanning indicator per root, keeps rescan enabled during prewarm, and warns on remove', async () => {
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

    expect(view.getByLabelText('Scanning Wallpaper')).toBeTruthy()
    expect(view.queryByLabelText('Scanning Portraits')).toBeNull()

    const portraitsRow = view.getByTitle('/Users/test/Pictures/Portraits').parentElement!
    fireEvent.contextMenu(portraitsRow)
    await waitFor(() => {
      const rescanPortraits = screen.getByRole('menuitem', { name: 'Rescan Folder' })
      expect(rescanPortraits.getAttribute('aria-disabled')).not.toBe('true')
      const prewarmPortraits = screen.getByRole('menuitem', { name: 'Pre-generate Thumbnails' })
      expect(prewarmPortraits.getAttribute('aria-disabled')).toBe('true')
    })

    const wallpaperRow = view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement!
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

    const initialRow = view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement!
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

    const currentRow = view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement!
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

  it('disables Add photo folder and shows spinner while addingRoot or busy is active', () => {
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
    expect(addBtn.getAttribute('title')).toBe('Opening folder picker…')
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).not.toBeNull()

    setAddingRoot(false)
    setBusy(true)
    flush()

    expect(addBtn.disabled).toBe(true)
    expect(addBtn.getAttribute('aria-busy')).toBeNull()
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull()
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

    const row = view.getByTitle('/Users/test/Pictures/Wallpaper').parentElement!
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
