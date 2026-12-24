import { createRoot } from 'solid-js'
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
import { GLOBAL_USAGE_STORAGE_KEY, LIBRARY_USAGE_STORAGE_PREFIX, recordPaletteUsage } from '@/lib/commandUsage'
import { createFolioCommandRegistry } from './folioCommands'

const isMacPlatform = typeof navigator === 'object' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)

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
    lightboxOpen: () => Boolean(opts?.lightboxOpen),
    lightboxAssetId: () => opts?.lightboxAssetId ?? null,
    toggleSidebar: vi.fn(),
    stepDensity: vi.fn(),
    toggleBadges: vi.fn(),
    showBadges: () => false,
    toggleBrowseInspector: vi.fn(),
    toggleLightboxInspector: vi.fn(),
    browseInspectorOpen: () => false,
    lightboxInspectorOpen: () => false,
    setTagEditorOpen: vi.fn(),
    setPurgeMissingIds: vi.fn(),
    toggleCommandPalette: vi.fn(),
    openCollectionPicker: vi.fn(),
    setCreateLibOpen: vi.fn(),
    filterBarOpen: () => false,
    toggleFilterBar: vi.fn(),
    focusSearchInput: vi.fn(),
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
    baseScope: () =>
      opts?.collectionId && opts.collectionId > 0
        ? { kind: 'collection', collectionId: opts.collectionId }
        : { kind: 'all' },
    selectedCollectionId: () => opts?.collectionId ?? 0,
    activeCollection: () => activeCollection,
    targetCollectionId: () => opts?.targetCollectionId ?? 0,
    targetCollection: () => targetCollection,
    collections: () => collections,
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
  } as unknown as LibraryStore

  return { workspace, library }
}

function dispatchKey(
  target: EventTarget,
  opts: {
    key: string
    code: string
    metaKey?: boolean
    ctrlKey?: boolean
    altKey?: boolean
    shiftKey?: boolean
    repeat?: boolean
    isComposing?: boolean
  },
) {
  const ev = new KeyboardEvent('keydown', {
    key: opts.key,
    code: opts.code,
    metaKey: Boolean(opts.metaKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
    repeat: Boolean(opts.repeat),
    isComposing: Boolean(opts.isComposing),
    bubbles: true,
    cancelable: true,
  })
  target.dispatchEvent(ev)
  return ev
}

describe('folioCommands', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
    document.body.innerHTML = ''
  })

  it('routes shortcuts and menu execution identically across single and multi-selection', () => {
    const { workspace, library } = makeStubs({ selectedIds: [1, 2] })
    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
    cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => workspace.lightboxOpen() }))

    dispatchKey(window, { key: 'p', code: 'KeyP' })
    expect(library.applyPickStatus).toHaveBeenCalledWith([1, 2], 'pick')

    registry.execute('triage.pick')
    expect(library.applyPickStatus).toHaveBeenCalledTimes(2)
    expect(library.applyPickStatus).toHaveBeenLastCalledWith([1, 2], 'pick')

    dispatchKey(window, { key: '4', code: 'Digit4' })
    expect(library.applyRating).toHaveBeenCalledWith([1, 2], 4)

    dispatchKey(window, { key: 't', code: 'KeyT' })
    expect(workspace.setTagEditorOpen).toHaveBeenCalledWith(true)

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }
    dispatchKey(window, { key: 'a', code: 'KeyA', ...modOpts })
    expect(workspace.selectAllAssets).toHaveBeenCalledWith([1, 2, 3])
  })

  it('targets active lightbox asset when lightbox is open and blocks browse-only shortcuts', () => {
    const { workspace, library } = makeStubs({
      lightboxOpen: true,
      lightboxAssetId: 3,
      selectedIds: [1, 2],
    })
    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
    cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => workspace.lightboxOpen() }))

    const lightbox = document.createElement('div')
    lightbox.setAttribute('role', 'dialog')
    lightbox.setAttribute('data-lightbox', 'true')
    document.body.appendChild(lightbox)

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }
    dispatchKey(window, { key: 'a', code: 'KeyA', ...modOpts })
    dispatchKey(window, { key: '[', code: 'BracketLeft' })
    dispatchKey(window, { key: 'j', code: 'KeyJ' })
    expect(workspace.selectAllAssets).not.toHaveBeenCalled()
    expect(workspace.stepDensity).not.toHaveBeenCalled()
    expect(workspace.toggleBadges).not.toHaveBeenCalled()

    dispatchKey(window, { key: 'i', code: 'KeyI' })
    expect(workspace.toggleLightboxInspector).toHaveBeenCalledTimes(1)

    dispatchKey(window, { key: 'x', code: 'KeyX' })
    expect(library.applyPickStatus).toHaveBeenCalledWith([3], 'reject')
  })

  it('filters missing-only commands, folder commands, and tag commands via registry predicates', () => {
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
  })

  it('handles Chinese IME backslash and brackets safely inside createRoot', () => {
    createRoot((dispose) => {
      cleanups.push(dispose)
      const { workspace, library } = makeStubs()
      const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
      cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => false }))

      const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }
      dispatchKey(window, { key: '、', code: 'Backslash', ...modOpts })
      dispatchKey(window, { key: '【', code: 'BracketLeft', repeat: true })
      dispatchKey(window, { key: '】', code: 'BracketRight' })
      expect(workspace.toggleSidebar).toHaveBeenCalledTimes(1)
      expect(workspace.stepDensity).toHaveBeenCalledTimes(2)
      expect(workspace.stepDensity).toHaveBeenNthCalledWith(1, -1)
      expect(workspace.stepDensity).toHaveBeenNthCalledWith(2, 1)
    })
  })

  it('triggers filter.focusSearch via Cmd+F (even in inputs) and /, filter.toggleBar via F, and filter.clearAll via Cmd+Shift+Backspace', () => {
    const { workspace, library } = makeStubs()
    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
    cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => false }))

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }

    dispatchKey(window, { key: '/', code: 'Slash' })
    expect(workspace.focusSearchInput).toHaveBeenCalledTimes(1)

    const input = document.createElement('input')
    document.body.appendChild(input)
    dispatchKey(input, { key: '/', code: 'Slash' })
    expect(workspace.focusSearchInput).toHaveBeenCalledTimes(1)

    dispatchKey(input, { key: 'f', code: 'KeyF', ...modOpts })
    expect(workspace.focusSearchInput).toHaveBeenCalledTimes(2)

    dispatchKey(window, { key: 'f', code: 'KeyF' })
    expect(workspace.toggleFilterBar).toHaveBeenCalledTimes(1)

    dispatchKey(window, { key: 'Backspace', code: 'Backspace', shiftKey: true, ...modOpts })
    expect(library.clearFilters).toHaveBeenCalledTimes(1)
  })

  it('routes Cmd+K palette, B quick-add fallbacks, collection cover/remove, and blocks shortcuts while dragging', () => {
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

    // 1. Target collection set -> B adds directly
    const s1 = makeStubs({ selectedIds: [1, 2], collections: [col], targetCollectionId: 7, collectionId: 7 })
    const r1 = createFolioCommandRegistry(() => ({ workspace: s1.workspace, library: s1.library, dialogs: {} }))
    let blocked = false
    cleanups.push(r1.attachShortcuts({ isLightboxOpen: () => false, isBlocked: () => blocked }))

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }
    dispatchKey(window, { key: 'k', code: 'KeyK', ...modOpts })
    expect(s1.workspace.toggleCommandPalette).toHaveBeenCalledTimes(1)

    dispatchKey(window, { key: 'b', code: 'KeyB' })
    expect(s1.library.addAssetsToCollection).toHaveBeenCalledWith(7, [1, 2])

    dispatchKey(window, { key: 'Backspace', code: 'Backspace' })
    expect(s1.library.removeAssetsFromCollection).toHaveBeenCalledWith(7, [1, 2])

    // While blocked (dragging), shortcuts do not fire.
    blocked = true
    dispatchKey(window, { key: 'p', code: 'KeyP' })
    expect(s1.library.applyPickStatus).not.toHaveBeenCalled()

    // 2. Collections exist, no target -> B opens quick-add picker
    const s2 = makeStubs({ selectedIds: [1], collections: [col], targetCollectionId: 0 })
    const r2 = createFolioCommandRegistry(() => ({ workspace: s2.workspace, library: s2.library, dialogs: {} }))
    r2.execute('collection.quickAdd')
    expect(s2.workspace.openCollectionPicker).toHaveBeenCalledWith({ forQuickAdd: true })

    // 3. Zero collections -> B opens Create Collection pre-bound to selection & target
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

  it('hides triage.rate.0..5 from palette while preserving shortcuts, sets metadata, and resets usage ranking', () => {
    window.localStorage.clear()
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
    expect(registry.getShortcutDisplay('triage.setRating')).toBe('0–5')
    expect(registry.getTitle('triage.setRating')).toBe('Set Rating (2)…')

    expect(registry.isActive('triage.pick')).toBe(true)
    expect(registry.isActive('triage.reject')).toBe(false)

    // Dynamic transfersFocus on collection.quickAdd.
    expect(registry.transfersFocus('collection.quickAdd')).toBe(true)

    // Execution source tracking.
    const events: Array<{ id: string; source: string }> = []
    cleanups.push(registry.subscribeExecution((ev) => events.push({ id: ev.id, source: ev.source })))
    registry.execute('triage.pick', undefined, 'batchbar')
    expect(events).toEqual([{ id: 'triage.pick', source: 'batchbar' }])

    // palette.resetRanking clears both global and library buckets.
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
    window.localStorage.clear()
  })
})
