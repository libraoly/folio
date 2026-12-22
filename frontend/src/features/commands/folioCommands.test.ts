import { createRoot } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  EMPTY_APP_STATE,
  type AssetDTO,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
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
}) {
  const selectedIds = new Set(opts?.selectedIds ?? [])
  const assets = opts?.assets ?? [makeAsset(1), makeAsset(2), makeAsset(3)]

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
    applyRating: vi.fn(),
    applyPickStatus: vi.fn(),
    relocateMissingAssets: vi.fn(),
    rescan: vi.fn(),
    prewarmRoot: vi.fn(),
    relocateRoot: vi.fn(),
    addRoot: vi.fn(),
    clearFilters: vi.fn(),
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
})
