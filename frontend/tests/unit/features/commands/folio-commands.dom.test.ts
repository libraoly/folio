import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  EMPTY_APP_STATE,
  type AssetDTO,
  type CollectionDTO,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
import { GLOBAL_USAGE_STORAGE_KEY, LIBRARY_USAGE_STORAGE_PREFIX, recordPaletteUsage } from '@/lib/command-usage'
import { createFolioCommandRegistry } from '@/features/commands/folio-commands'

function makeAsset(id: number, status = 'online'): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `IMG_${id}.JPG`,
    filename: `IMG_${id}.JPG`,
    status,
    format: 'jpeg',
    width: 1200,
    height: 800,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: 1700000000 + id,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

function makeStubs(opts?: {
  lightboxOpen?: boolean
  lightboxAssetId?: number | null
  selectedIds?: number[]
  assets?: AssetDTO[]
  collectionId?: number
  targetCollectionId?: number
  collections?: CollectionDTO[]
  totalMissing?: number
  canUndo?: boolean
  isCompact?: boolean
  drawerOpen?: boolean
  isCompactInspector?: boolean
  browseInspectorOpen?: boolean
  exportActive?: boolean
}) {
  const selectedIds = new Set(opts?.selectedIds ?? [])
  const assets = opts?.assets ?? [makeAsset(1), makeAsset(2), makeAsset(3)]
  const collections = opts?.collections ?? []
  const activeCollection =
    opts?.collectionId && opts.collectionId > 0 ? (collections.find((c) => c.id === opts.collectionId) ?? null) : null
  const targetCollection =
    opts?.targetCollectionId && opts.targetCollectionId > 0
      ? (collections.find((c) => c.id === opts.targetCollectionId) ?? null)
      : null

  const workspace = {
    mode: () => 'dark',
    toggleMode: vi.fn(),
    selectedAssetIds: () => selectedIds,
    hasSelection: () => selectedIds.size > 0,
    primarySelectedAssetId: () => opts?.selectedIds?.[0] ?? null,
    selectAllAssets: vi.fn(),
    clearSelection: vi.fn(),
    openLightbox: vi.fn(),
    closeLightbox: vi.fn(),
    lightboxOpen: () => Boolean(opts?.lightboxOpen),
    lightboxAssetId: () => opts?.lightboxAssetId ?? null,
    toggleSidebar: vi.fn(),
    stepDensity: vi.fn(),
    toggleBadges: vi.fn(),
    showBadges: () => false,
    toggleBrowseInspector: vi.fn(),
    closeBrowseInspector: vi.fn(),
    toggleLightboxInspector: vi.fn(),
    browseInspectorOpen: () => Boolean(opts?.browseInspectorOpen),
    lightboxInspectorOpen: () => false,
    isCompact: () => Boolean(opts?.isCompact),
    isCompactInspector: () => Boolean(opts?.isCompactInspector),
    drawerOpen: () => Boolean(opts?.drawerOpen),
    closeDrawer: vi.fn(),
    setTagEditorOpen: vi.fn(),
    setPurgeMissingIds: vi.fn(),
    toggleCommandPalette: vi.fn(),
    openCommandPalette: vi.fn(),
    toggleShortcutsHelp: vi.fn(),
    openCollectionPicker: vi.fn(),
    setCreateLibOpen: vi.fn(),
    filterBarOpen: () => false,
    setFilterBarOpen: vi.fn(),
    toggleFilterBar: vi.fn(),
    focusSearchInput: vi.fn(),
    exportDialogTarget: () => null,
    exportDialogOpen: () => false,
    openExportDialog: vi.fn(),
    closeExportDialog: vi.fn(),
  } as unknown as WorkspaceStore

  const library = {
    wailsConnected: () => true,
    busy: () => false,
    addingRoot: () => false,
    isScanning: () => false,
    hasRoots: () => true,
    hasActiveFilters: () => true,
    appState: () => EMPTY_APP_STATE,
    assets: () => assets,
    totalMissing: () => opts?.totalMissing ?? 0,
    batchNotice: () => (opts?.canUndo ? { seq: 1, title: 'Marked 2 Pick', onUndo: vi.fn() } : null),
    canUndoBatchNotice: () => Boolean(opts?.canUndo),
    undoBatchNotice: vi.fn(() => Boolean(opts?.canUndo)),
    baseScope: () =>
      opts?.collectionId && opts.collectionId > 0
        ? { kind: 'collection', collectionId: opts.collectionId }
        : { kind: 'all' },
    selectedCollectionId: () => opts?.collectionId ?? 0,
    activeCollection: () => activeCollection,
    targetCollectionId: () => opts?.targetCollectionId ?? 0,
    targetCollection: () => targetCollection,
    collections: () => collections,
    selectRoot: vi.fn(),
    selectCollection: vi.fn(),
    selectMissing: vi.fn(),
    applyRating: vi.fn(),
    applyPickStatus: vi.fn(),
    relocateMissingAssets: vi.fn(),
    rescan: vi.fn(),
    prewarmRoot: vi.fn(),
    relocateRoot: vi.fn(),
    addRoot: vi.fn(),
    clearFilters: vi.fn(),
    addAssetsToCollection: vi.fn(),
    removeAssetsFromCollection: vi.fn(),
    setCollectionCover: vi.fn(),
    setTargetCollection: vi.fn(),
    purgeCache: vi.fn(),
    exportProgress: () => ({
      libraryUuid: 'lib-1',
      jobId: opts?.exportActive ? 'job-1' : '',
      active: Boolean(opts?.exportActive),
      label: opts?.exportActive ? 'Exporting 2 Photos' : '',
      destinationDir: '/tmp/out',
      completed: opts?.exportActive ? 1 : 0,
      succeeded: opts?.exportActive ? 1 : 0,
      skipped: 0,
      failed: 0,
      total: opts?.exportActive ? 2 : 0,
      queuedJobs: 0,
      currentFilename: '',
    }),
    supportedExportFormats: () => ['jpeg', 'png', 'heic', 'webp'],
    exportCancelSeq: () => 0,
    lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    pickExportDirectory: vi.fn(async () => null),
    startExport: vi.fn(async () => null),
    cancelExport: vi.fn(),
    openExportFolder: vi.fn(),
  } as unknown as LibraryStore

  return { workspace, library }
}

describe('folioCommands', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('executes single, multi-selection, and lightbox commands consistently', () => {
    const { workspace, library } = makeStubs({ selectedIds: [1, 2] })
    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))

    expect(registry.execute('triage.pick', undefined, 'shortcut')).toBe(true)
    expect(library.applyPickStatus).toHaveBeenCalledWith([1, 2], 'pick')

    expect(registry.execute('triage.rate.4', undefined, 'menu')).toBe(true)
    expect(library.applyRating).toHaveBeenCalledWith([1, 2], 4)

    expect(registry.execute('tags.editSelection', undefined, 'shortcut')).toBe(true)
    expect(workspace.setTagEditorOpen).toHaveBeenCalledWith(true)

    expect(registry.execute('selection.selectAll', undefined, 'shortcut')).toBe(true)
    expect(workspace.selectAllAssets).toHaveBeenCalledWith([1, 2, 3])

    const lb = makeStubs({ lightboxOpen: true, lightboxAssetId: 3, selectedIds: [1, 2] })
    const lbReg = createFolioCommandRegistry(() => ({ workspace: lb.workspace, library: lb.library, dialogs: {} }))
    lbReg.execute('view.toggleInspector')
    expect(lb.workspace.toggleLightboxInspector).toHaveBeenCalledTimes(1)
    lbReg.execute('triage.reject')
    expect(lb.library.applyPickStatus).toHaveBeenCalledWith([3], 'reject')
  })

  it('routes undo, help, and layered selection.clear commands', () => {
    const col: CollectionDTO = {
      id: 7,
      title: 'Print Finals',
      description: '',
      coverAssetId: null,
      effectiveCoverAssetId: 1,
      coverThumbUrl: '',
      coverThumbhash: '',
      itemCount: 3,
      createdAt: 100,
      updatedAt: 200,
    }
    const s = makeStubs({
      lightboxOpen: true,
      lightboxAssetId: 1,
      selectedIds: [1, 2],
      collections: [col],
      targetCollectionId: 7,
      totalMissing: 2,
      canUndo: true,
    })
    const reg = createFolioCommandRegistry(() => ({ workspace: s.workspace, library: s.library, dialogs: {} }))

    expect(reg.getTitle('edit.undo')).toBe('Undo: Marked 2 Pick')
    expect(reg.execute('edit.undo')).toBe(true)
    expect(s.library.undoBatchNotice).toHaveBeenCalledTimes(1)

    expect(reg.execute('help.shortcuts')).toBe(true)
    expect(s.workspace.toggleShortcutsHelp).toHaveBeenCalledTimes(1)

    // Layered selection.clear: drawer -> compact inspector -> selection
    const layered = makeStubs({
      selectedIds: [1],
      isCompact: true,
      drawerOpen: true,
      isCompactInspector: true,
      browseInspectorOpen: true,
    })
    const layeredReg = createFolioCommandRegistry(() => ({
      workspace: layered.workspace,
      library: layered.library,
      dialogs: {},
    }))
    layeredReg.execute('selection.clear')
    expect(layered.workspace.closeDrawer).toHaveBeenCalledTimes(1)
    expect(layered.workspace.closeBrowseInspector).not.toHaveBeenCalled()
    expect(layered.workspace.clearSelection).not.toHaveBeenCalled()
  })

  it('filters missing-only, folder, tag, and B quick-add fallback commands', () => {
    const { workspace, library } = makeStubs({
      selectedIds: [1, 2],
      assets: [makeAsset(1, 'online'), makeAsset(2, 'missing')],
    })
    const requestRemoveRoot = vi.fn()
    const requestRenameTag = vi.fn()
    const registry = createFolioCommandRegistry(() => ({
      workspace,
      library,
      dialogs: { requestRemoveRoot, requestRenameTag },
    }))

    expect(registry.isVisible('missing.relocate')).toBe(true)
    expect(registry.getTitle('missing.relocate')).toBe('Relocate Missing Photo…')
    registry.execute('missing.relocate')
    expect(library.relocateMissingAssets).toHaveBeenCalledWith([2])

    registry.execute('missing.purge')
    expect(workspace.setPurgeMissingIds).toHaveBeenCalledWith([2])

    const root: RootDTO = {
      id: 1,
      absPath: '/tmp/photos',
      label: 'Photos',
      status: 'online',
      onlineCount: 1,
      missingCount: 1,
      lastScanAt: 100,
      scanning: false,
      prewarming: false,
    }
    registry.execute('folder.remove', root)
    expect(requestRemoveRoot).toHaveBeenCalledWith(root)

    const tag: TagDTO = { id: 9, name: '京都', assetCount: 2 }
    registry.execute('tag.rename', tag)
    expect(requestRenameTag).toHaveBeenCalledWith(tag)

    const col: CollectionDTO = {
      id: 7,
      title: 'Print Finals',
      description: '',
      coverAssetId: null,
      effectiveCoverAssetId: 1,
      coverThumbUrl: '',
      coverThumbhash: '',
      itemCount: 3,
      createdAt: 100,
      updatedAt: 200,
    }

    const s1 = makeStubs({ selectedIds: [1, 2], collections: [col], targetCollectionId: 7, collectionId: 7 })
    const r1 = createFolioCommandRegistry(() => ({ workspace: s1.workspace, library: s1.library, dialogs: {} }))
    r1.execute('collection.quickAdd')
    expect(s1.library.addAssetsToCollection).toHaveBeenCalledWith(7, [1, 2])
    r1.execute('collection.removeSelected')
    expect(s1.library.removeAssetsFromCollection).toHaveBeenCalledWith(7, [1, 2])

    const s2 = makeStubs({ selectedIds: [1], collections: [col], targetCollectionId: 0 })
    const r2 = createFolioCommandRegistry(() => ({ workspace: s2.workspace, library: s2.library, dialogs: {} }))
    r2.execute('collection.quickAdd')
    expect(s2.workspace.openCollectionPicker).toHaveBeenCalledWith({ forQuickAdd: true })

    const requestCreateCollection = vi.fn()
    const s3 = makeStubs({ selectedIds: [1, 3], collections: [], targetCollectionId: 0 })
    const r3 = createFolioCommandRegistry(() => ({
      workspace: s3.workspace,
      library: s3.library,
      dialogs: { requestCreateCollection },
    }))
    r3.execute('collection.quickAdd')
    expect(requestCreateCollection).toHaveBeenCalledWith({ initialAssetIds: [1, 3], setAsTarget: true })
  })

  it('hides triage.rate.0..5 from palette, sets metadata, and resets usage ranking', () => {
    const assets = [makeAsset(1), makeAsset(2)]
    assets[0].pickStatus = 'pick'
    assets[1].pickStatus = 'pick'

    const { workspace, library } = makeStubs({
      selectedIds: [1, 2],
      assets,
      collections: [
        {
          id: 7,
          title: 'Target',
          description: '',
          coverAssetId: null,
          effectiveCoverAssetId: null,
          coverThumbUrl: '',
          coverThumbhash: '',
          itemCount: 0,
          createdAt: 100,
          updatedAt: 200,
        },
      ],
      targetCollectionId: 0,
    })

    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
    expect(registry.get('triage.rate.4')?.palette).toBe(false)
    expect(registry.get('triage.setRating')?.targetScope).toBe('photo')
    expect(registry.get('triage.setRating')?.palettePriority).toBe('primary')
    expect(registry.get('triage.setRating')?.shortcutHint).toBe('0–5')
    expect(registry.getTitle('triage.setRating')).toBe('Set Rating (2)…')

    expect(registry.isActive('triage.pick')).toBe(true)
    expect(registry.isActive('triage.reject')).toBe(false)
    expect(registry.transfersFocus('collection.quickAdd')).toBe(true)

    const events: Array<{ id: string; source: string }> = []
    const unsub = registry.subscribeExecution((ev) => events.push({ id: ev.id, source: ev.source }))
    registry.execute('triage.pick', undefined, 'batchbar')
    expect(events).toEqual([{ id: 'triage.pick', source: 'batchbar' }])
    unsub()

    const libUuid = 'lib-test-1'
    const libWithUuid = { ...library, activeLibraryUUID: () => libUuid } as unknown as LibraryStore
    const regWithUuid = createFolioCommandRegistry(() => ({ workspace, library: libWithUuid, dialogs: {} }))
    recordPaletteUsage(libUuid, 'cmd:triage.pick', { source: 'palette' })
    recordPaletteUsage(libUuid, 'nav:col:7', { source: 'sidebar' })
    expect(window.localStorage.getItem(GLOBAL_USAGE_STORAGE_KEY)).not.toBeNull()
    expect(window.localStorage.getItem(`${LIBRARY_USAGE_STORAGE_PREFIX}${libUuid}`)).not.toBeNull()

    regWithUuid.execute('palette.resetRanking')
    expect(window.localStorage.getItem(GLOBAL_USAGE_STORAGE_KEY)).toBeNull()
    expect(window.localStorage.getItem(`${LIBRARY_USAGE_STORAGE_PREFIX}${libUuid}`)).toBeNull()
  })

  it('registers export.open, collection.export, and export.cancel with expected state guards', () => {
    const col = {
      id: 5,
      title: 'Selection Set',
      description: '',
      coverAssetId: null,
      effectiveCoverAssetId: null,
      coverThumbUrl: '',
      coverThumbhash: '',
      itemCount: 3,
      createdAt: 100,
      updatedAt: 200,
    }

    const s1 = makeStubs({ selectedIds: [1, 2], collections: [col], collectionId: 5 })
    const r1 = createFolioCommandRegistry(() => ({ workspace: s1.workspace, library: s1.library, dialogs: {} }))
    expect(r1.getTitle('export.open')).toBe('Export 2 Photos…')
    expect(r1.execute('export.open', undefined, 'shortcut')).toBe(true)
    expect(s1.workspace.openExportDialog).toHaveBeenCalledWith({
      kind: 'collection',
      collectionId: 5,
      selectedAssetIds: [1, 2],
    })

    expect(r1.execute('collection.export', col, 'menu')).toBe(true)
    expect(s1.workspace.openExportDialog).toHaveBeenCalledWith({
      kind: 'collection',
      collectionId: 5,
      selectedAssetIds: [],
    })
    expect(r1.isVisible('export.cancel')).toBe(false)

    const s2 = makeStubs({ lightboxOpen: true, lightboxAssetId: 2, exportActive: true })
    const r2 = createFolioCommandRegistry(() => ({ workspace: s2.workspace, library: s2.library, dialogs: {} }))
    expect(r2.getTitle('export.open')).toBe('Export Photo…')
    expect(r2.execute('export.open', undefined, 'shortcut')).toBe(true)
    expect(s2.workspace.openExportDialog).toHaveBeenCalledWith({
      kind: 'selection',
      assetIds: [2],
    })
    expect(r2.isVisible('export.cancel')).toBe(true)
    expect(r2.execute('export.cancel', undefined, 'palette')).toBe(true)
    expect(s2.library.cancelExport).toHaveBeenCalledTimes(1)
  })

  it('registers settings.open and routes library.purgeCache through confirmation dialog', () => {
    const { workspace, library } = makeStubs()
    const openSettings = vi.fn()
    const setPurgeCacheConfirmOpen = vi.fn()
    const ws = { ...workspace, openSettings, setPurgeCacheConfirmOpen } as unknown as WorkspaceStore

    const registry = createFolioCommandRegistry(() => ({ workspace: ws, library, dialogs: {} }))
    expect(registry.execute('settings.open', undefined, 'shortcut')).toBe(true)
    expect(openSettings).toHaveBeenCalledTimes(1)

    expect(registry.execute('library.purgeCache', undefined, 'palette')).toBe(true)
    expect(setPurgeCacheConfirmOpen).toHaveBeenCalledWith(true)
    expect(library.purgeCache).not.toHaveBeenCalled()
  })
})
