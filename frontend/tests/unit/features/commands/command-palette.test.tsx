import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createFilterForScope } from '@/lib/filter'
import { recordPaletteUsage } from '@/lib/command-usage'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  LocaleContext,
  WorkspaceContext,
  type AssetDTO,
  type CollectionDTO,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
import type { AppLocale } from '@/lib/i18n'
import { folioAppHotkeys } from '@/features/commands/app-hotkeys'
import { CommandProvider } from '@/features/commands/command-context'
import { CommandPalette } from '@/features/commands/command-palette'
import { createFolioCommandRegistry } from '@/features/commands/folio-commands'

const isMacPlatform = typeof navigator === 'object' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)
const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  window.localStorage.clear()
})

function makeCollection(id: number, title: string, itemCount: number): CollectionDTO {
  return {
    id,
    title,
    description: '',
    coverAssetId: null,
    effectiveCoverAssetId: null,
    coverThumbUrl: '',
    coverThumbhash: '',
    itemCount,
    createdAt: 100,
    updatedAt: 200,
  }
}

function makeAsset(id: number, overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `L104089${id}.PNG`,
    filename: `L104089${id}.PNG`,
    status: 'online',
    format: 'png',
    width: 1200,
    height: 800,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: 1700000000 + id,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
    ...overrides,
  }
}

function mountPalette(opts?: {
  initialOpen?: boolean
  assets?: AssetDTO[]
  selectedIds?: number[]
  lightboxOpen?: boolean
  lightboxAssetId?: number | null
  collections?: CollectionDTO[]
  roots?: RootDTO[]
  tags?: TagDTO[]
  targetCollectionId?: number
  totalMissing?: number
  selectedRootId?: number
  hasActiveFilters?: boolean
  selectionTags?: Array<{ tagId: number; name: string; count: number }>
  locale?: AppLocale
}) {
  const [open, setOpen] = createSignal(opts?.initialOpen ?? true)
  let pendingInitialQuery = ''
  const [selectedIds, setSelectedIds] = createSignal<ReadonlySet<number>>(new Set(opts?.selectedIds ?? []))
  const selectCollection = vi.fn()
  const selectRoot = vi.fn()
  const selectTag = vi.fn()
  const toggleBadges = vi.fn()
  const closeLightbox = vi.fn()
  const closeDrawer = vi.fn()
  const applyRating = vi.fn()
  const applyPickStatus = vi.fn()
  const relocateMissingAssets = vi.fn(async () => {})
  const addAssetsToCollection = vi.fn(async () => null)
  const createCollection = vi.fn(async () => null)
  const getSelectionTags = vi.fn(async () => opts?.selectionTags ?? [])
  const batchUpdateAssetTags = vi.fn(async () => null)
  const rescan = vi.fn()

  const collections = opts?.collections ?? []
  const targetCollection =
    opts?.targetCollectionId && opts.targetCollectionId > 0
      ? (collections.find((c) => c.id === opts.targetCollectionId) ?? null)
      : null

  const library = {
    wailsConnected: () => true,
    busy: () => false,
    addingRoot: () => false,
    isScanning: () => false,
    hasRoots: () => (opts?.roots ? opts.roots.length > 0 : true),
    hasActiveFilters: () => Boolean(opts?.hasActiveFilters),
    appState: () => EMPTY_APP_STATE,
    activeLibraryUUID: () => 'lib-test-1',
    assets: () => opts?.assets ?? [],
    baseScope: () => ({ kind: 'all' }),
    filter: () => createFilterForScope({ kind: 'all' }),
    selectedRootId: () => opts?.selectedRootId ?? 0,
    selectedTagId: () => 0,
    selectedCollectionId: () => 0,
    activeCollection: () => null,
    targetCollectionId: () => opts?.targetCollectionId ?? 0,
    targetCollection: () => targetCollection,
    collections: () => collections,
    activeRoots: () => opts?.roots ?? [],
    tags: () => opts?.tags ?? [],
    registeredLibraries: () => [EMPTY_APP_STATE.activeLibrary],
    totalOnline: () => 40,
    totalMissing: () => opts?.totalMissing ?? 0,
    batchNotice: () => null,
    canUndoBatchNotice: () => false,
    undoBatchNotice: vi.fn(() => false),
    selectCollection,
    selectRoot,
    selectTag,
    selectMissing: vi.fn(),
    switchLibrary: vi.fn(),
    clearFilters: vi.fn(),
    applyRating,
    applyPickStatus,
    relocateMissingAssets,
    addAssetsToCollection,
    createCollection,
    getSelectionTags,
    batchUpdateAssetTags,
    rescan,
    addRoot: vi.fn(),
    prewarmRoot: vi.fn(),
    relocateRoot: vi.fn(),
    purgeCache: vi.fn(),
    setTargetCollection: vi.fn(),
    setCollectionCover: vi.fn(),
    removeAssetsFromCollection: vi.fn(),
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
    exportCancelSeq: () => 0,
    lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    pickExportDirectory: vi.fn(async () => null),
    startExport: vi.fn(async () => null),
    cancelExport: vi.fn(),
    openExportFolder: vi.fn(),
  } as unknown as LibraryStore

  const setShortcutsHelpOpen = vi.fn()
  const activeLocale = () => opts?.locale ?? 'en'
  const workspace = {
    mode: () => 'dark',
    locale: activeLocale,
    languagePreference: () => 'system',
    systemLanguage: activeLocale,
    setLanguagePreference: vi.fn(),
    toggleMode: vi.fn(),
    commandPaletteOpen: open,
    setCommandPaletteOpen: (next: boolean) => {
      if (!next) {
        pendingInitialQuery = ''
      }
      setOpen(next)
    },
    toggleCommandPalette: () => {
      pendingInitialQuery = ''
      setOpen((v) => !v)
    },
    openCommandPalette: (initialQuery = '') => {
      pendingInitialQuery = initialQuery
      setOpen(true)
    },
    consumeCommandPaletteInitialQuery: () => {
      const q = pendingInitialQuery
      pendingInitialQuery = ''
      return q
    },
    shortcutsHelpOpen: () => false,
    setShortcutsHelpOpen,
    toggleShortcutsHelp: vi.fn(),
    lightboxOpen: () => Boolean(opts?.lightboxOpen),
    lightboxAssetId: () => opts?.lightboxAssetId ?? null,
    selectedAssetIds: selectedIds,
    selectedCount: () => selectedIds().size,
    primarySelectedAssetId: () => Array.from(selectedIds())[0] ?? null,
    hasSelection: () => selectedIds().size > 0,
    showBadges: () => false,
    toggleBadges,
    isCompact: () => false,
    isCompactInspector: () => false,
    drawerOpen: () => false,
    browseInspectorOpen: () => false,
    lightboxInspectorOpen: () => false,
    filterBarOpen: () => false,
    closeLightbox,
    closeDrawer,
    closeBrowseInspector: vi.fn(),
    toggleSidebar: vi.fn(),
    stepDensity: vi.fn(),
    toggleBrowseInspector: vi.fn(),
    toggleLightboxInspector: vi.fn(),
    toggleFilterBar: vi.fn(),
    focusSearchInput: vi.fn(),
    selectAllAssets: vi.fn(),
    clearSelection: () => setSelectedIds(new Set<number>()),
    openLightbox: vi.fn(),
    setTagEditorOpen: vi.fn(),
    setPurgeMissingIds: vi.fn(),
    setCreateLibOpen: vi.fn(),
    openCollectionPicker: vi.fn(),
    setFilterBarOpen: vi.fn(),
    exportDialogTarget: () => null,
    exportDialogOpen: () => false,
    openExportDialog: vi.fn(),
    closeExportDialog: vi.fn(),
  } as unknown as WorkspaceStore

  const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))

  const view = render(() => (
    <HotkeysProvider
      appHotkeys={folioAppHotkeys}
      defaultOptions={{
        platform: isMacPlatform ? 'mac' : 'windows',
        hotkey: { target: window, ignoreDefaultPrevented: true },
      }}
    >
      <LocaleContext value={activeLocale}>
        <WorkspaceContext value={workspace}>
          <LibraryContext value={library}>
            <CommandProvider registry={registry}>
              <CommandPalette />
            </CommandProvider>
          </LibraryContext>
        </WorkspaceContext>
      </LocaleContext>
    </HotkeysProvider>
  ))
  flush()

  return {
    view,
    open,
    workspace,
    setOpen,
    setShortcutsHelpOpen,
    setSelectedIds,
    selectCollection,
    selectRoot,
    selectTag,
    toggleBadges,
    applyRating,
    applyPickStatus,
    relocateMissingAssets,
    addAssetsToCollection,
    createCollection,
    getSelectionTags,
    batchUpdateAssetTags,
    rescan,
  }
}

function getInput(): HTMLInputElement {
  const el = document.querySelector("input[aria-label='Command palette search']")
  if (!(el instanceof HTMLInputElement)) {
    throw new Error('Command palette search input not found')
  }
  return el
}

function getOptionTexts(): string[] {
  return Array.from(document.querySelectorAll("[role='option']")).map((el) => el.textContent ?? '')
}

describe('CommandPalette', () => {
  it('filters CJK collections/folders/commands, navigates via keyboard, toggles Cmd+K, and guards IME Esc', () => {
    const colKyoto = makeCollection(10, '京都冬日精选', 12)
    const rootFinals: RootDTO = {
      id: 1,
      absPath: '/Volumes/Photos/Finals',
      label: 'Finals',
      status: 'online',
      onlineCount: 40,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    const tagStreet: TagDTO = { id: 3, name: '街拍', assetCount: 9 }

    const ctx = mountPalette({
      collections: [colKyoto],
      roots: [rootFinals],
      tags: [tagStreet],
      targetCollectionId: 10,
    })

    const input = getInput()
    expect(document.body.textContent).toContain('京都冬日精选')

    fireEvent.input(input, { target: { value: '京都' } })
    flush()
    // Search mode renders accessory label.
    expect(document.body.textContent).toContain('Collection')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    flush()
    expect(ctx.selectCollection).toHaveBeenCalledWith(10)
    expect(ctx.open()).toBe(false)

    ctx.setOpen(true)
    flush()
    const input2 = getInput()
    fireEvent.input(input2, { target: { value: 'badges' } })
    flush()
    fireEvent.keyDown(input2, { key: 'Enter', code: 'Enter' })
    flush()
    expect(ctx.toggleBadges).toHaveBeenCalledTimes(1)
    expect(ctx.open()).toBe(false)

    ctx.setOpen(true)
    flush()
    const input3 = getInput()
    fireEvent.keyDown(input3, { key: 'Escape', code: 'Escape', isComposing: true })
    flush()
    expect(ctx.open()).toBe(true)

    fireEvent.keyDown(input3, { key: 'k', code: 'KeyK', ...modOpts })
    flush()
    expect(ctx.open()).toBe(false)
  })

  it('surfaces photo context section with missing.relocate on top and state-aware demotion', () => {
    const assets = [makeAsset(1, { filename: 'L1040892.PNG', status: 'missing', pickStatus: 'pick', rating: 3 })]
    mountPalette({
      assets,
      selectedIds: [1],
    })

    const options = getOptionTexts()
    expect(document.body.textContent).toContain('Selected Photo · L1040892.PNG')
    expect(document.body.textContent).toContain('Target: L1040892.PNG')
    expect(options[0]).toContain('Relocate Missing Photo…')
    // Set Rating… is primary and Pick is demoted because photo is already Pick.
    const setRatingIdx = options.findIndex((t) => t.includes('Set Rating…'))
    const pickIdx = options.findIndex((t) => t.startsWith('Pick'))
    expect(setRatingIdx).toBeGreaterThan(0)
    expect(pickIdx).toBeGreaterThan(setRatingIdx)
    // Individual triage.rate.0..5 commands are hidden from the root palette.
    expect(options.some((t) => t.includes('Rate 4 Stars'))).toBe(false)
  })

  it('supports merged Set Rating sub-view, 0-5 direct keys, Esc/Backspace back, and inline rate N', () => {
    const assets = [makeAsset(1, { rating: 3 }), makeAsset(2, { rating: 3 })]
    const ctx = mountPalette({
      assets,
      selectedIds: [1, 2],
    })

    const input = getInput()
    fireEvent.input(input, { target: { value: 'set rating' } })
    flush()
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    flush()

    // Pushed rate sub-view without closing palette.
    expect(ctx.open()).toBe(true)
    expect(document.querySelector("[data-palette-breadcrumb='rate']")).toBeTruthy()
    expect(getOptionTexts()[0]).toContain('Clear Rating')

    // Esc pops back to root and restores saved query without closing dialog.
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
    flush()
    expect(ctx.open()).toBe(true)
    expect(document.querySelector("[data-palette-breadcrumb='rate']")).toBeNull()
    expect(getInput().value).toBe('set rating')

    // Re-enter rate view and press Backspace on empty query to pop back.
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter' })
    flush()
    expect(getInput().value).toBe('')
    fireEvent.keyDown(getInput(), { key: 'Backspace', code: 'Backspace' })
    flush()
    expect(document.querySelector("[data-palette-breadcrumb='rate']")).toBeNull()
    expect(getInput().value).toBe('set rating')

    // Enter rate view again and press digit '5' for direct application.
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter' })
    flush()
    fireEvent.keyDown(getInput(), { key: '5', code: 'Digit5' })
    flush()
    expect(ctx.applyRating).toHaveBeenCalledWith([1, 2], 5)
    expect(ctx.open()).toBe(false)

    // Reopen and use inline "rate 4" shortcut.
    ctx.setOpen(true)
    flush()
    const input2 = getInput()
    fireEvent.input(input2, { target: { value: 'rate 4' } })
    flush()
    expect(getOptionTexts()[0]).toContain('Set Rating (2) → 4 Stars')
    fireEvent.keyDown(input2, { key: 'Enter', code: 'Enter' })
    flush()
    expect(ctx.applyRating).toHaveBeenCalledWith([1, 2], 4)
    expect(ctx.open()).toBe(false)
  })

  it('freezes session ranking while open, learns query affinity, and resets via palette.resetRanking', () => {
    const colA = makeCollection(1, 'Alpha Album', 2)
    const colB = makeCollection(2, 'Ambient Shots', 5)
    const ctx = mountPalette({
      initialOpen: false,
      collections: [colA, colB],
    })

    // Seed usage while closed, then open and verify mutation during open does not reorder.
    ctx.setOpen(true)
    flush()
    fireEvent.input(getInput(), { target: { value: 'a' } })
    flush()
    const initialFirst = getOptionTexts()[0]

    // Mutate localStorage behind the scenes while palette stays open.
    recordPaletteUsage('lib-test-1', 'nav:col:2', {
      source: 'palette',
      query: 'a',
    })
    recordPaletteUsage('lib-test-1', 'nav:col:2', {
      source: 'palette',
      query: 'a',
    })
    fireEvent.input(getInput(), { target: { value: 'am' } })
    flush()
    fireEvent.input(getInput(), { target: { value: 'a' } })
    flush()
    expect(getOptionTexts()[0]).toBe(initialFirst)

    // Reopen: frozen snapshot refreshes and now Ambient Shots wins query 'a'.
    ctx.setOpen(false)
    flush()
    ctx.setOpen(true)
    flush()
    fireEvent.input(getInput(), { target: { value: 'a' } })
    flush()
    expect(getOptionTexts()[0]).toContain('Ambient Shots')

    // Execute Reset Command Ranking.
    fireEvent.input(getInput(), { target: { value: 'reset command ranking' } })
    flush()
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter' })
    flush()
    expect(ctx.open()).toBe(false)

    ctx.setOpen(true)
    flush()
    fireEvent.input(getInput(), { target: { value: 'a' } })
    flush()
    expect(getOptionTexts()[0]).toBe(initialFirst)
  })

  it('supports prefix scopes, entity Cmd+Enter secondary actions, Tab entity actions, and fallback creation', async () => {
    const col = makeCollection(10, 'Print Finals', 3)
    const root: RootDTO = {
      id: 4,
      absPath: '/Volumes/Photos/Street',
      label: 'Street',
      status: 'online',
      onlineCount: 12,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    const tag: TagDTO = { id: 8, name: 'Film', assetCount: 4 }
    const ctx = mountPalette({
      assets: [makeAsset(1), makeAsset(2)],
      selectedIds: [1, 2],
      collections: [col],
      roots: [root],
      tags: [tag],
      selectionTags: [{ tagId: 8, name: 'Film', count: 2 }],
    })

    // @ prefix lists only collections and Cmd+Enter adds selected photos.
    fireEvent.input(getInput(), { target: { value: '@Print' } })
    flush()
    const colOptions = getOptionTexts()
    expect(colOptions).toHaveLength(1)
    expect(colOptions[0]).toContain('Print Finals')
    expect(document.body.textContent).toContain('⌘↵ Add 2 photos')
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter', ...modOpts })
    flush()
    expect(ctx.addAssetsToCollection).toHaveBeenCalledWith(10, [1, 2])
    expect(ctx.open()).toBe(false)

    // # prefix + Cmd+Enter toggles tag off because all 2 selected assets already have it.
    ctx.setOpen(true)
    flush()
    fireEvent.input(getInput(), { target: { value: '#Film' } })
    flush()
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter', ...modOpts })
    await Promise.resolve()
    await Promise.resolve()
    flush()
    expect(ctx.getSelectionTags).toHaveBeenCalledWith([1, 2])
    expect(ctx.batchUpdateAssetTags).toHaveBeenCalledWith([1, 2], [], [8])

    // / prefix + Tab opens Folder entity-actions sub-panel.
    ctx.setOpen(true)
    flush()
    fireEvent.input(getInput(), { target: { value: '/Street' } })
    flush()
    fireEvent.keyDown(getInput(), { key: 'Tab', code: 'Tab' })
    flush()
    expect(document.querySelector("[data-palette-breadcrumb='entity-actions']")).toBeTruthy()
    expect(getOptionTexts()).toEqual(
      expect.arrayContaining([expect.stringContaining('Open Folder'), expect.stringContaining('Rescan Folder')]),
    )
    fireEvent.keyDown(getInput(), { key: 'Escape', code: 'Escape' })
    flush()
    expect(getInput().value).toBe('/Street')

    // Zero-result fallback offers collection & tag creation when photos are selected.
    fireEvent.input(getInput(), { target: { value: 'HokkaidoTrip' } })
    flush()
    const fallbacks = getOptionTexts()
    expect(fallbacks).toHaveLength(2)
    expect(fallbacks[0]).toContain('Create Collection “HokkaidoTrip” with 2 selected photos')
    expect(fallbacks[1]).toContain('Create Tag “HokkaidoTrip” and apply to 2 selected photos')
    fireEvent.keyDown(getInput(), { key: 'Enter', code: 'Enter' })
    flush()
    expect(ctx.createCollection).toHaveBeenCalledWith('HokkaidoTrip', '', { initialAssetIds: [1, 2] })
  })

  it('pins and unpins commands with Shift+Cmd+P and truncates Navigation groups at 8 in empty search', () => {
    const collections = Array.from({ length: 10 }, (_, i) => makeCollection(i + 1, `Collection ${i + 1}`, i + 1))
    mountPalette({ collections })

    // 10 collections -> truncated to 8 in empty search with caption.
    const emptyOptions = getOptionTexts()
    expect(emptyOptions.filter((t) => t.includes('Collection '))).toHaveLength(8)
    expect(document.body.textContent).toContain('+2 more — type to search')

    // Pin a command via Shift+Cmd+P.
    fireEvent.input(getInput(), { target: { value: 'Toggle Format Badges' } })
    flush()
    fireEvent.keyDown(getInput(), { key: 'p', code: 'KeyP', shiftKey: true, ...modOpts })
    flush()
    expect(document.body.textContent).toContain('Pinned · 1/5')

    // Clear query -> Pinned section appears at top.
    fireEvent.input(getInput(), { target: { value: '' } })
    flush()
    const sections = Array.from(document.querySelectorAll("[role='listbox'] > div")).map((el) => el.textContent)
    expect(sections[0]).toBe('Pinned')
    expect(getOptionTexts()[0]).toContain('Toggle Format Badges')

    // Unpin with Shift+Cmd+P.
    fireEvent.keyDown(getInput(), { key: 'p', code: 'KeyP', shiftKey: true, ...modOpts })
    flush()
    expect(document.body.textContent).toContain('Unpinned')
  })

  it('prefills initial query via openCommandPalette and resets on toggleCommandPalette', () => {
    const ctx = mountPalette({
      initialOpen: false,
      collections: [makeCollection(10, 'Print Finals', 3)],
    })

    ctx.workspace.openCommandPalette('@')
    flush()
    expect(ctx.open()).toBe(true)
    expect(getInput().value).toBe('@')
    expect(getOptionTexts()).toHaveLength(1)
    expect(getOptionTexts()[0]).toContain('Print Finals')

    ctx.workspace.toggleCommandPalette()
    flush()
    expect(ctx.open()).toBe(false)

    ctx.workspace.toggleCommandPalette()
    flush()
    expect(ctx.open()).toBe(true)
    expect(getInput().value).toBe('')
  })

  it('keeps photo counts in left metadata, preserves Offline/Quick-add badges, and avoids polluting search', () => {
    const colTarget = makeCollection(10, 'Kyoto Finals', 3)
    const onlineRoot: RootDTO = {
      id: 1,
      absPath: '/Volumes/SSD/02-raw-and-pairs',
      label: '02-raw-and-pairs',
      status: 'online',
      onlineCount: 9,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    const offlineRoot: RootDTO = {
      id: 2,
      absPath: '/Volumes/Backup/Archive',
      label: 'Archive',
      status: 'offline',
      onlineCount: 12,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    const dupRootA: RootDTO = {
      id: 3,
      absPath: '/Volumes/SSD/Finals',
      label: 'Finals',
      status: 'online',
      onlineCount: 6,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    const dupRootB: RootDTO = {
      id: 4,
      absPath: '/Users/test/Pictures/Finals',
      label: 'Finals',
      status: 'online',
      onlineCount: 8,
      missingCount: 0,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }

    mountPalette({
      collections: [colTarget],
      roots: [onlineRoot, offlineRoot, dupRootA, dupRootB],
      targetCollectionId: 10,
      totalMissing: 5,
    })

    const optionFor = (label: string): HTMLElement => {
      const match = Array.from(document.querySelectorAll<HTMLElement>("[role='option']")).find((el) =>
        el.textContent?.includes(label),
      )
      if (!match) {
        throw new Error(`Expected option containing ${label}`)
      }
      return match
    }

    const allPhotosOption = optionFor('All Photos')
    const activeStatus = allPhotosOption.querySelector("[data-palette-active='true']")
    expect(activeStatus?.textContent).toContain('Active')
    expect(activeStatus?.className).not.toContain('folio-badge')

    const onlineFolderOption = optionFor('02-raw-and-pairs')
    expect(onlineFolderOption.textContent).toContain('9 photos')
    expect(onlineFolderOption.textContent).not.toContain('/Volumes/SSD/02-raw-and-pairs')
    expect(onlineFolderOption.getAttribute('title')).toBe('/Volumes/SSD/02-raw-and-pairs')
    // Right slot must not show a bare count badge next to shortcuts.
    const onlineRight = onlineFolderOption.lastElementChild
    expect(onlineRight?.textContent).toBe('')

    // Duplicate folder names disambiguate with parent directory only (without repeating folder name).
    const dupFinalsA = document.querySelector<HTMLElement>("[role='option'][title='/Volumes/SSD/Finals']")
    const dupFinalsB = document.querySelector<HTMLElement>("[role='option'][title='/Users/test/Pictures/Finals']")
    expect(dupFinalsA?.textContent).toContain('/Volumes/SSD')
    expect(dupFinalsA?.textContent).not.toContain('/Volumes/SSD/Finals')
    expect(dupFinalsB?.textContent).toContain('/Users/test/Pictures')
    expect(dupFinalsB?.textContent).not.toContain('/Users/test/Pictures/Finals')

    const offlineFolderOption = optionFor('Archive')
    expect(offlineFolderOption.textContent).toContain('12 photos')
    expect(offlineFolderOption.lastElementChild?.textContent).toContain('Offline')

    const missingOption = optionFor('Missing Photos')
    const missingCountEl = missingOption.querySelector("[data-tone='warn']")
    expect(missingCountEl?.textContent).toBe('5 photos')
    // Right slot must not carry a bare "5" badge.
    expect(missingOption.lastElementChild?.textContent).not.toContain('5')

    const targetColOption = optionFor('Kyoto Finals')
    expect(targetColOption.textContent).toContain('3 photos')
    expect(targetColOption.lastElementChild?.textContent).toContain('Quick-add')
    expect(targetColOption.lastElementChild?.textContent).not.toBe('B')

    // Searching by path segment still finds unique folders via keywords.
    fireEvent.input(getInput(), { target: { value: 'SSD' } })
    flush()
    expect(getOptionTexts().some((t) => t.includes('02-raw-and-pairs'))).toBe(true)

    // Searching "photo" must not falsely match collections/folders via their display-only countLabel.
    fireEvent.input(getInput(), { target: { value: 'photo' } })
    flush()
    const texts = getOptionTexts()
    expect(texts.some((t) => t.includes('All Photos'))).toBe(true)
    expect(texts.some((t) => t.includes('Kyoto Finals'))).toBe(false)
    expect(texts.some((t) => t.includes('02-raw-and-pairs'))).toBe(false)
  })

  it('hands off to ShortcutsDialog on ? when query is empty and on Mod+/ when non-empty', () => {
    const ctx = mountPalette({ collections: [], roots: [], tags: [] })
    const input = getInput()
    input.focus()

    fireEvent.keyDown(input, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(ctx.open()).toBe(false)
    expect(ctx.setShortcutsHelpOpen).toHaveBeenCalledWith(true)

    ctx.setOpen(true)
    ctx.setShortcutsHelpOpen.mockClear()
    flush()
    const input2 = getInput()
    input2.focus()
    fireEvent.input(input2, { target: { value: 'theme' } })
    flush()

    fireEvent.keyDown(input2, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(ctx.open()).toBe(true)
    expect(ctx.setShortcutsHelpOpen).not.toHaveBeenCalled()

    fireEvent.keyDown(input2, { key: '/', code: 'Slash', ...modOpts })
    flush()
    expect(ctx.open()).toBe(false)
    expect(ctx.setShortcutsHelpOpen).toHaveBeenCalledWith(true)
  })

  it('renders localized zh-CN sections/labels and supports bilingual command search + truncation note', () => {
    recordPaletteUsage('lib-test-1', 'cmd:settings.open', { source: 'palette', isPhotoContext: false })
    const collections = Array.from({ length: 10 }, (_, i) => makeCollection(i + 1, `精选集 ${i + 1}`, i + 1))
    mountPalette({ collections, tags: [], locale: 'zh-CN' })

    const sectionLabels = Array.from(document.querySelectorAll<HTMLElement>("[role='listbox'] > div"))
      .map((el) => el.textContent)
      .filter(Boolean)
    expect(sectionLabels).toContain('快速跳转')
    expect(sectionLabels).toContain('常用')
    expect(document.body.textContent).toContain('还有 2 项未显示')

    const input = document.querySelector<HTMLInputElement>("input[aria-label='搜索命令面板']")
    expect(input).toBeInstanceOf(HTMLInputElement)
    if (!input) {
      return
    }
    fireEvent.input(input, { target: { value: 'sidebar' } })
    flush()
    expect(getOptionTexts().some((t) => t.includes('切换侧边栏'))).toBe(true)

    fireEvent.input(input, { target: { value: '侧边栏' } })
    flush()
    expect(getOptionTexts().some((t) => t.includes('切换侧边栏'))).toBe(true)
  })
})
