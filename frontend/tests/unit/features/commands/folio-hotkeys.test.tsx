import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type AssetDTO,
  type CollectionDTO,
  type LibraryStore,
  type WorkspaceStore,
} from '@/stores'
import { Dialog } from '@/ui'
import { folioAppHotkeys } from '@/features/commands/app-hotkeys'
import { CommandProvider } from '@/features/commands/command-context'
import { BrowseHotkeys, GlobalHotkeys, PhotoHotkeys } from '@/features/commands/folio-hotkeys'
import { createFolioCommandRegistry } from '@/features/commands/folio-commands'
import { ShortcutsDialog } from '@/features/commands/shortcuts-dialog'

function makeAsset(id: number): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `IMG_${id}.JPG`,
    filename: `IMG_${id}.JPG`,
    status: 'online',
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
    keyCode?: number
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
  if (opts.keyCode !== undefined) {
    Object.defineProperty(ev, 'keyCode', { value: opts.keyCode })
  }
  target.dispatchEvent(ev)
  return ev
}

function mountHotkeysHarness(opts?: {
  selectedIds?: number[]
  totalMissing?: number
  targetCollectionId?: number
  canUndo?: boolean
}) {
  const [selectedIds, setSelectedIds] = createSignal<ReadonlySet<number>>(new Set(opts?.selectedIds ?? [1]))
  const [lightboxOpen, setLightboxOpen] = createSignal(false)
  const [dragging, setDragging] = createSignal(false)
  const [dialogOpen, setDialogOpen] = createSignal(false)
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = createSignal(false)
  const [totalMissing] = createSignal(opts?.totalMissing ?? 0)
  const [targetCollectionId] = createSignal(opts?.targetCollectionId ?? 0)
  const [canUndo] = createSignal(Boolean(opts?.canUndo))

  const applyPickStatus = vi.fn()
  const applyRating = vi.fn()
  const stepDensity = vi.fn()
  const toggleSidebar = vi.fn()
  const toggleBadges = vi.fn()
  const openCommandPalette = vi.fn()
  const toggleCommandPalette = vi.fn()
  const undoBatchNotice = vi.fn(() => canUndo())

  const col: CollectionDTO = {
    id: 7,
    title: 'Finals',
    description: '',
    coverAssetId: null,
    effectiveCoverAssetId: 1,
    coverThumbUrl: '',
    coverThumbhash: '',
    itemCount: 2,
    createdAt: 100,
    updatedAt: 200,
  }

  const workspace = {
    mode: () => 'dark',
    toggleMode: vi.fn(),
    selectedAssetIds: selectedIds,
    hasSelection: () => selectedIds().size > 0,
    primarySelectedAssetId: () => Array.from(selectedIds())[0] ?? null,
    selectAllAssets: vi.fn(),
    clearSelection: () => setSelectedIds(new Set<number>()),
    openLightbox: vi.fn(),
    closeLightbox: () => setLightboxOpen(false),
    lightboxOpen,
    lightboxAssetId: () => (lightboxOpen() ? 2 : null),
    toggleSidebar,
    stepDensity,
    toggleBadges,
    showBadges: () => false,
    toggleBrowseInspector: vi.fn(),
    closeBrowseInspector: vi.fn(),
    toggleLightboxInspector: vi.fn(),
    browseInspectorOpen: () => false,
    lightboxInspectorOpen: () => false,
    isCompact: () => false,
    isCompactInspector: () => false,
    drawerOpen: () => false,
    closeDrawer: vi.fn(),
    setTagEditorOpen: vi.fn(),
    setPurgeMissingIds: vi.fn(),
    commandPaletteOpen: () => false,
    setCommandPaletteOpen: vi.fn(),
    toggleCommandPalette,
    openCommandPalette,
    consumeCommandPaletteInitialQuery: () => '',
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    toggleShortcutsHelp: () => setShortcutsHelpOpen((v) => !v),
    openCollectionPicker: vi.fn(),
    setCreateLibOpen: vi.fn(),
    filterBarOpen: () => false,
    setFilterBarOpen: vi.fn(),
    toggleFilterBar: vi.fn(),
    focusSearchInput: vi.fn(),
  } as unknown as WorkspaceStore

  const library = {
    wailsConnected: () => true,
    busy: () => false,
    addingRoot: () => false,
    isScanning: () => false,
    hasRoots: () => true,
    hasActiveFilters: () => false,
    appState: () => EMPTY_APP_STATE,
    assets: () => [makeAsset(1), makeAsset(2)],
    totalMissing,
    batchNotice: () => (canUndo() ? { seq: 1, title: 'Marked Pick', onUndo: vi.fn() } : null),
    canUndoBatchNotice: canUndo,
    undoBatchNotice,
    baseScope: () => ({ kind: 'all' }),
    selectedCollectionId: () => 0,
    activeCollection: () => null,
    targetCollectionId,
    targetCollection: () => (targetCollectionId() > 0 ? col : null),
    collections: () => [col],
    selectRoot: vi.fn(),
    selectCollection: vi.fn(),
    selectMissing: vi.fn(),
    applyRating,
    applyPickStatus,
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

  const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))

  const view = render(() => (
    <HotkeysProvider
      appHotkeys={folioAppHotkeys}
      defaultOptions={{
        platform: 'mac',
        hotkey: { target: window, ignoreDefaultPrevented: true },
      }}
    >
      <WorkspaceContext value={workspace}>
        <LibraryContext value={library}>
          <CommandProvider registry={registry}>
            <GlobalHotkeys />
            <PhotoHotkeys />
            <HotkeysProvider scope="browse" enabled={!lightboxOpen()}>
              <BrowseHotkeys />
              <input data-testid="plain-input" />
            </HotkeysProvider>
            <HotkeysProvider scope="lightbox" exclusive={{ allow: ['global', 'photo'] }} enabled={lightboxOpen()}>
              <div data-testid="lightbox-stub" />
            </HotkeysProvider>
            <HotkeysProvider scope="drag" exclusive enabled={dragging()}>
              {null}
            </HotkeysProvider>
            <Dialog open={dialogOpen()} onOpenChange={setDialogOpen} title="Test Modal">
              <p>Modal content</p>
            </Dialog>
            <ShortcutsDialog />
          </CommandProvider>
        </LibraryContext>
      </WorkspaceContext>
    </HotkeysProvider>
  ))
  flush()

  return {
    view,
    shortcutsHelpOpen,
    setLightboxOpen,
    setDragging,
    setDialogOpen,
    applyPickStatus,
    applyRating,
    stepDensity,
    toggleSidebar,
    toggleBadges,
    openCommandPalette,
    toggleCommandPalette,
    undoBatchNotice,
  }
}

describe('FolioHotkeys architecture', () => {
  afterEach(() => {
    vi.useRealTimers()
    cleanup()
    document.body.innerHTML = ''
  })

  it('isolates scopes across browse, lightbox, exclusive dialog, and drag state', () => {
    const h = mountHotkeysHarness({ selectedIds: [1] })

    dispatchKey(document.body, { key: 'j', code: 'KeyJ' })
    dispatchKey(document.body, { key: 'p', code: 'KeyP' })
    expect(h.toggleBadges).toHaveBeenCalledTimes(1)
    expect(h.applyPickStatus).toHaveBeenCalledWith([1], 'pick')

    // Lightbox suspends browse-only shortcuts (J, [) while allowing photo shortcuts (P) targeting lightbox asset 2.
    h.setLightboxOpen(true)
    flush()
    dispatchKey(document.body, { key: 'j', code: 'KeyJ' })
    dispatchKey(document.body, { key: '[', code: 'BracketLeft' })
    dispatchKey(document.body, { key: 'p', code: 'KeyP' })
    expect(h.toggleBadges).toHaveBeenCalledTimes(1)
    expect(h.stepDensity).not.toHaveBeenCalled()
    expect(h.applyPickStatus).toHaveBeenLastCalledWith([2], 'pick')

    // Modal Dialog mounts exclusive scope and suspends photo/global/navigation shortcuts.
    h.setLightboxOpen(false)
    h.setDialogOpen(true)
    flush()
    dispatchKey(document.body, { key: 'p', code: 'KeyP' })
    dispatchKey(document.body, { key: 'k', code: 'KeyK', metaKey: true })
    expect(h.applyPickStatus).toHaveBeenCalledTimes(2)
    expect(h.toggleCommandPalette).not.toHaveBeenCalled()

    h.setDialogOpen(false)
    flush()

    // Drag exclusive scope suspends all browse/photo shortcuts.
    h.setDragging(true)
    flush()
    dispatchKey(document.body, { key: 'p', code: 'KeyP' })
    expect(h.applyPickStatus).toHaveBeenCalledTimes(2)
  })

  it('handles Chinese IME punctuation, ? cheat sheet variants, and composition guards', () => {
    const h = mountHotkeysHarness({ selectedIds: [1] })

    // Ignored during IME composition or keyCode 229.
    dispatchKey(document.body, { key: 'j', code: 'KeyJ', isComposing: true })
    dispatchKey(document.body, { key: 'j', code: 'KeyJ', keyCode: 229 })
    expect(h.toggleBadges).not.toHaveBeenCalled()

    // Chinese IME punctuation fallbacks.
    dispatchKey(document.body, { key: '、', code: 'Backslash', metaKey: true })
    dispatchKey(document.body, { key: '【', code: 'BracketLeft', repeat: true })
    dispatchKey(document.body, { key: '】', code: 'BracketRight' })
    expect(h.toggleSidebar).toHaveBeenCalledTimes(1)
    expect(h.stepDensity).toHaveBeenCalledTimes(2)
    expect(h.stepDensity).toHaveBeenNthCalledWith(1, -1)
    expect(h.stepDensity).toHaveBeenNthCalledWith(2, 1)

    // Chinese full-width '？' (Shift+Slash) opens ShortcutsDialog once; pressing '?' closes it once.
    dispatchKey(document.body, { key: '？', code: 'Slash', shiftKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(true)
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeTruthy()

    dispatchKey(document.body, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(false)
    expect(document.body.querySelector("[role='dialog'][data-open]")).toBeNull()

    // Mod+/ also opens ShortcutsDialog.
    dispatchKey(document.body, { key: '/', code: 'Slash', metaKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(true)
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeTruthy()
  })

  it('triggers Mod+Z batch undo outside inputs and yields inside inputs', () => {
    const h = mountHotkeysHarness({ canUndo: true })

    const input = h.view.getByTestId('plain-input') as HTMLInputElement
    input.focus()
    const inputEv = dispatchKey(input, { key: 'z', code: 'KeyZ', metaKey: true })
    expect(inputEv.defaultPrevented).toBe(false)
    expect(h.undoBatchNotice).not.toHaveBeenCalled()

    input.blur()
    const canvasEv = dispatchKey(document.body, { key: 'z', code: 'KeyZ', metaKey: true })
    expect(canvasEv.defaultPrevented).toBe(true)
    expect(h.undoBatchNotice).toHaveBeenCalledTimes(1)
  })

  it('focuses shortcut search on open, supports ?/Mod+/ close, layered Esc, and Mod+K handoff', async () => {
    const h = mountHotkeysHarness()

    dispatchKey(document.body, { key: '?', code: 'Slash', shiftKey: true })
    flush()

    const dialog = screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })
    expect(dialog.textContent).toContain('Rate 0–5 Stars')
    expect(dialog.textContent).toContain('Move Selection')
    expect(dialog.textContent).not.toContain('Rate 3 Stars')

    const searchInput = screen.getByLabelText('Search keyboard shortcuts') as HTMLInputElement
    await waitFor(() => {
      expect(document.activeElement).toBe(searchInput)
    })

    // Empty search input + '?' closes the dialog without typing '?' into the input.
    const qEv = dispatchKey(searchInput, { key: '？', code: 'Slash', shiftKey: true })
    flush()
    expect(qEv.defaultPrevented).toBe(true)
    expect(h.shortcutsHelpOpen()).toBe(false)
    expect(searchInput.value).toBe('')

    // Reopen and type a query: '?' does not close while query is non-empty, Mod+/ does, and Esc clears query first.
    dispatchKey(document.body, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(true)
    const searchInput2 = screen.getByLabelText('Search keyboard shortcuts') as HTMLInputElement
    await waitFor(() => {
      expect(document.activeElement).toBe(searchInput2)
    })

    fireEvent.input(searchInput2, { target: { value: 'Undo' } })
    flush()
    const dialog2 = screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })
    expect(dialog2.textContent).toContain('Undo Batch Action')
    expect(dialog2.textContent).not.toContain('Move Selection')

    dispatchKey(searchInput2, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(true)

    // First Escape clears the search filter while keeping the dialog open; second Escape closes it.
    dispatchKey(searchInput2, { key: 'Escape', code: 'Escape' })
    flush()
    expect(searchInput2.value).toBe('')
    expect(h.shortcutsHelpOpen()).toBe(true)

    dispatchKey(searchInput2, { key: 'Escape', code: 'Escape' })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(false)

    // Mod+/ closes even when query is non-empty; Mod+K hands off to CommandPalette.
    dispatchKey(document.body, { key: '/', code: 'Slash', metaKey: true })
    flush()
    const searchInput3 = screen.getByLabelText('Search keyboard shortcuts') as HTMLInputElement
    fireEvent.input(searchInput3, { target: { value: 'Pick' } })
    flush()
    dispatchKey(searchInput3, { key: '/', code: 'Slash', metaKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(false)

    dispatchKey(document.body, { key: '?', code: 'Slash', shiftKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(true)
    dispatchKey(document.body, { key: 'k', code: 'KeyK', metaKey: true })
    flush()
    expect(h.shortcutsHelpOpen()).toBe(false)
    expect(h.openCommandPalette).toHaveBeenCalledTimes(1)
  })
})
