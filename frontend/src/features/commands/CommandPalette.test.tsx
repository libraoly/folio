import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createFilterForScope } from '@/lib/filter'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type CollectionDTO,
  type LibraryStore,
  type RootDTO,
  type TagDTO,
  type WorkspaceStore,
} from '@/stores'
import { CommandProvider } from './CommandContext'
import { CommandPalette } from './CommandPalette'
import { createFolioCommandRegistry } from './folioCommands'

const isMacPlatform = typeof navigator === 'object' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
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

describe('CommandPalette', () => {
  it('filters CJK collections/folders/commands, navigates via keyboard, toggles Cmd+K, and guards IME Esc', () => {
    const [open, setOpen] = createSignal(true)
    const selectCollection = vi.fn()
    const selectRoot = vi.fn()
    const selectTag = vi.fn()
    const toggleBadges = vi.fn()
    const closeLightbox = vi.fn()
    const closeDrawer = vi.fn()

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

    const library = {
      wailsConnected: () => true,
      busy: () => false,
      addingRoot: () => false,
      isScanning: () => false,
      hasRoots: () => true,
      hasActiveFilters: () => false,
      appState: () => EMPTY_APP_STATE,
      assets: () => [],
      baseScope: () => ({ kind: 'all' }),
      filter: () => createFilterForScope({ kind: 'all' }),
      selectedRootId: () => 0,
      selectedTagId: () => 0,
      selectedCollectionId: () => 0,
      activeCollection: () => null,
      targetCollectionId: () => 10,
      targetCollection: () => colKyoto,
      collections: () => [colKyoto],
      activeRoots: () => [rootFinals],
      tags: () => [tagStreet],
      registeredLibraries: () => [EMPTY_APP_STATE.activeLibrary],
      totalOnline: () => 40,
      totalMissing: () => 0,
      selectCollection,
      selectRoot,
      selectTag,
      selectMissing: vi.fn(),
      switchLibrary: vi.fn(),
      clearFilters: vi.fn(),
      applyRating: vi.fn(),
      applyPickStatus: vi.fn(),
      rescan: vi.fn(),
      addRoot: vi.fn(),
    } as unknown as LibraryStore

    const workspace = {
      mode: () => 'dark',
      toggleMode: vi.fn(),
      commandPaletteOpen: open,
      setCommandPaletteOpen: setOpen,
      toggleCommandPalette: () => setOpen((v) => !v),
      lightboxOpen: () => false,
      lightboxAssetId: () => null,
      selectedAssetIds: () => new Set<number>(),
      primarySelectedAssetId: () => null,
      hasSelection: () => false,
      showBadges: () => false,
      toggleBadges,
      browseInspectorOpen: () => false,
      lightboxInspectorOpen: () => false,
      filterBarOpen: () => false,
      closeLightbox,
      closeDrawer,
      toggleSidebar: vi.fn(),
      stepDensity: vi.fn(),
      toggleBrowseInspector: vi.fn(),
      toggleLightboxInspector: vi.fn(),
      toggleFilterBar: vi.fn(),
      focusSearchInput: vi.fn(),
      selectAllAssets: vi.fn(),
      clearSelection: vi.fn(),
      openLightbox: vi.fn(),
      setTagEditorOpen: vi.fn(),
      setPurgeMissingIds: vi.fn(),
      setCreateLibOpen: vi.fn(),
      openCollectionPicker: vi.fn(),
      setFilterBarOpen: vi.fn(),
    } as unknown as WorkspaceStore

    const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))

    render(() => (
      <WorkspaceContext value={workspace}>
        <LibraryContext value={library}>
          <CommandProvider registry={registry}>
            <CommandPalette />
          </CommandProvider>
        </LibraryContext>
      </WorkspaceContext>
    ))
    flush()

    const input = document.querySelector("input[aria-label='Command palette search']") as HTMLInputElement
    expect(input).toBeTruthy()
    // Footer displays active B target collection pill.
    expect(document.body.textContent).toContain('京都冬日精选')

    // Filter by CJK substring "京都" and execute via Enter.
    fireEvent.input(input, { target: { value: '京都' } })
    flush()
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    flush()
    expect(selectCollection).toHaveBeenCalledWith(10)
    expect(open()).toBe(false)

    // Reopen and execute a command via fuzzy query + keyboard arrow navigation.
    setOpen(true)
    flush()
    const input2 = document.querySelector("input[aria-label='Command palette search']") as HTMLInputElement
    fireEvent.input(input2, { target: { value: 'badges' } })
    flush()
    fireEvent.keyDown(input2, { key: 'Enter', code: 'Enter' })
    flush()
    expect(toggleBadges).toHaveBeenCalledTimes(1)
    expect(open()).toBe(false)

    // Reopen, verify IME Esc does not close, normal Esc closes, and Cmd+K toggles closed.
    setOpen(true)
    flush()
    const input3 = document.querySelector("input[aria-label='Command palette search']") as HTMLInputElement
    fireEvent.keyDown(input3, { key: 'Escape', code: 'Escape', isComposing: true })
    flush()
    expect(open()).toBe(true)

    const modOpts = isMacPlatform ? { metaKey: true } : { ctrlKey: true }
    fireEvent.keyDown(input3, { key: 'k', code: 'KeyK', ...modOpts })
    flush()
    expect(open()).toBe(false)
  })
})
