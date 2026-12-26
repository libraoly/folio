import { fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CommandProvider } from '@/features/commands'
import { createEmptySelection, selectRangeTo, selectSingle, toggleSelect } from '@/lib/selection'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type AssetDTO,
  type LibraryStore,
  type WorkspaceStore,
} from '@/stores'
import { PhotoGrid } from '@/features/grid/photo-grid'
import { installPhotoGridTestCleanup, makeAsset, setupScrollMetrics } from '@tests/setup/photo-grid-helpers'

installPhotoGridTestCleanup()

describe('PhotoGrid navigation and keyboard interaction', () => {
  it('deselects on blank canvas click or Escape and navigates with arrow keys', () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3), makeAsset(4)]
    const [selectedId, setSelectedId] = createSignal<number | null>(1)
    const selectedSet = () => {
      const id = selectedId()
      return id === null ? new Set<number>() : new Set([id])
    }

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetIds={selectedSet()}
            primarySelectedId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={(id) => setSelectedId(id)}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 900, 720)
    flush()

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    flush()
    expect(selectedId()).toBe(2)

    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    flush()
    expect(selectedId()).toBe(1)

    fireEvent.keyDown(window, { key: 'ArrowDown' })
    flush()
    expect(selectedId()).toBe(4)

    fireEvent.keyDown(window, { key: 'ArrowUp' })
    flush()
    expect(selectedId()).toBe(1)

    fireEvent.keyDown(window, { key: 'Escape' })
    flush()
    expect(selectedId()).toBeNull()

    fireEvent.click(view.getByLabelText('IMG_2.JPG'))
    flush()
    expect(selectedId()).toBe(2)

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    fireEvent.click(surface)
    flush()
    expect(selectedId()).toBeNull()
  })

  it('offsets rows by topInset, clears top chrome on ArrowUp, and cancels reflow on user scroll', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 12 }, (_, i) => makeAsset(i + 1))
    const [sidebarOpen, setSidebarOpen] = createSignal(true)
    const [viewKey, setViewKey] = createSignal('lib-1:0')
    const onScrolledChange = vi.fn()

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetIds={new Set([4])}
            primarySelectedId={4}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={sidebarOpen()}
            viewKey={viewKey()}
            topInset={44}
            onScrolledChange={onScrolledChange}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 900, 420, rootEl, 1120)
    flush()

    const firstTile = view.getByLabelText('IMG_1.JPG')
    expect(firstTile.style.transform).toContain('56px')

    scrollEl.scrollTop = 180
    fireEvent.scroll(scrollEl)
    flush()
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)

    // ArrowUp into row 0 must scroll enough to clear topInset (44) + 12 = 56
    fireEvent.keyDown(window, { key: 'ArrowUp' })
    flush()
    expect(scrollEl.scrollTop).toBe(0)
    expect(onScrolledChange).toHaveBeenLastCalledWith(false)

    // Trigger sidebar reflow, then interrupt immediately with user scroll
    setSidebarOpen(false)
    flush()
    expect(firstTile.getAttribute('data-reflow')).toBe('true')

    scrollEl.scrollTop = 64
    fireEvent.scroll(scrollEl)
    flush()
    expect(firstTile.getAttribute('data-reflow')).toBe('false')
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)

    // View swap resets scrolled state to false
    setViewKey('lib-1:1')
    flush()
    scrollEl.scrollTop = 0
    fireEvent.scroll(scrollEl)
    flush()
    expect(onScrolledChange).toHaveBeenLastCalledWith(false)
  })

  it('opens Lightbox via double-click and Enter/Space while keeping default online tiles SVG-free and showing triage pills', () => {
    const onOpenLightbox = vi.fn()
    const assets: AssetDTO[] = [
      makeAsset(1),
      { ...makeAsset(2), pickStatus: 'pick', rating: 4 },
      { ...makeAsset(3), pickStatus: 'reject', rating: 0 },
    ]
    const [selectedId, setSelectedId] = createSignal<number | null>(1)
    const [inspectorOpen, setInspectorOpen] = createSignal(false)
    const selectedSet = () => {
      const id = selectedId()
      return id === null ? new Set<number>() : new Set([id])
    }

    const view = render(() => (
      <div style={{ width: '1200px', height: '420px' }}>
        <div style={{ width: '1200px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetIds={selectedSet()}
            primarySelectedId={selectedId()}
            showBadges={false}
            thumbEpoch={0}
            sidebarOpenOnDesktop={false}
            inspectorOpenOnDesktop={inspectorOpen()}
            viewKey="lib-1:0"
            onSelectAsset={(id) => setSelectedId(id)}
            onOpenLightbox={onOpenLightbox}
          />
        </div>
      </div>
    ))
    flush()

    const tile1 = view.getByLabelText('IMG_1.JPG')
    const tile2 = view.getByLabelText('IMG_2.JPG')
    const tile3 = view.getByLabelText('IMG_3.JPG')

    expect(tile1.querySelector('svg')).toBeNull()
    expect(tile2.querySelector('svg')).toBeNull()
    expect(tile2.textContent).toContain('Pick')
    expect(tile2.textContent).toContain('★★★★')
    expect(tile3.textContent).toContain('Reject')

    fireEvent.dblClick(tile1)
    expect(onOpenLightbox).toHaveBeenCalledWith(1)

    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
    expect(onOpenLightbox).toHaveBeenCalledTimes(2)
    expect(onOpenLightbox).toHaveBeenLastCalledWith(1)

    fireEvent.keyDown(window, { key: ' ', code: 'Space', repeat: true })
    expect(onOpenLightbox).toHaveBeenCalledTimes(2)

    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(onOpenLightbox).toHaveBeenCalledTimes(3)
    expect(onOpenLightbox).toHaveBeenLastCalledWith(1, { fromSpaceKey: true })

    // Reflow triggers cleanly when desktop inspector opens.
    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 1200, 420, rootEl, 1200)

    setInspectorOpen(true)
    flush()
    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLElement
    expect(surface.getAttribute('data-reflowing')).toBe('true')
  })

  it('supports Cmd+Click, Shift+Click, tile check circle, Shift+Arrow range, and context menu selection rules', async () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3), makeAsset(4)]
    const [selState, setSelState] = createSignal(selectSingle(1))
    const selectedIds = () => selState().ids
    const primaryId = () => selState().leadId

    const libraryStub = {
      wailsConnected: () => true,
      appState: () => EMPTY_APP_STATE,
      scanProgress: () => ({ active: false, scanned: 0, total: 0 }),
      prewarm: () => ({ active: false, manual: false, completed: 0, total: 0 }),
      thumbhashProgress: () => ({ active: false, completed: 0, total: 0 }),
      prewarmCancelSeq: () => 0,
      lastScanOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
      assets: () => assets,
      thumbhashById: {},
      detailById: {},
      detailLoadingId: () => null,
      baseScope: () => ({ kind: 'all' }),
      selectedRootId: () => 0,
      selectedTagId: () => 0,
      selectedCollectionId: () => 0,
      activeCollection: () => null,
      targetCollectionId: () => 0,
      targetCollection: () => null,
      collections: () => [],
      thumbEpoch: () => 0,
      retryFailedEpoch: () => 0,
      busy: () => false,
      addingRoot: () => false,
      errorNotice: () => null,
      batchNotice: () => null,
      activeLibrary: () => EMPTY_APP_STATE.activeLibrary,
      activeLibraryUUID: () => '',
      viewKey: () => 'lib-1:0',
      isScanning: () => false,
      totalOnline: () => assets.length,
      totalMissing: () => 0,
      activeRoots: () => [],
      tags: () => [],
      hasRoots: () => true,
      registeredLibraries: () => [],
      activeWarnings: () => [],
      currentViewTitle: () => 'All Photos',
      currentViewScanning: () => false,
      start: () => () => {},
      refreshData: async () => {},
      selectRoot: vi.fn(),
      selectTag: vi.fn(),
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
      exportCancelSeq: () => 0,
      lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
      pickExportDirectory: vi.fn(async () => null),
      startExport: vi.fn(async () => null),
      cancelExport: vi.fn(),
      openExportFolder: vi.fn(),
    } as unknown as LibraryStore

    const workspaceStub = {
      selectedAssetIds: selectedIds,
      hasSelection: () => selectedIds().size > 0,
      isMultiSelect: () => selectedIds().size > 1,
      primarySelectedAssetId: primaryId,
      lightboxOpen: () => false,
      lightboxAssetId: () => null,
      openLightbox: vi.fn(),
      clearSelection: () => setSelState({ ids: new Set(), anchorId: null, leadId: null }),
      selectAllAssets: () => setSelState({ ids: new Set([1, 2, 3, 4]), anchorId: 1, leadId: 4 }),
      setTagEditorOpen: vi.fn(),
      setPurgeMissingIds: vi.fn(),
      exportDialogTarget: () => null,
      exportDialogOpen: () => false,
      openExportDialog: vi.fn(),
      closeExportDialog: vi.fn(),
    } as unknown as WorkspaceStore

    const view = render(() => (
      <WorkspaceContext value={workspaceStub}>
        <LibraryContext value={libraryStub}>
          <CommandProvider>
            <div style={{ width: '1120px', height: '720px' }}>
              <div style={{ width: '900px', height: '720px' }}>
                <PhotoGrid
                  assets={assets}
                  targetRowHeight={220}
                  selectedAssetIds={selectedIds()}
                  primarySelectedId={primaryId()}
                  showBadges={true}
                  thumbEpoch={0}
                  sidebarOpenOnDesktop={true}
                  viewKey="lib-1:0"
                  onSelectAsset={(id, mod) => {
                    if (id === null) {
                      setSelState(createEmptySelection())
                      return
                    }
                    const ordered = assets.map((a) => a.id)
                    if (mod?.shiftKey) {
                      setSelState((cur) => selectRangeTo(cur, id, ordered, Boolean(mod.metaKey || mod.ctrlKey)))
                    } else if (mod?.metaKey || mod?.ctrlKey) {
                      setSelState((cur) => toggleSelect(cur, id))
                    } else {
                      setSelState(selectSingle(id))
                    }
                  }}
                  onToggleSelectAsset={(id) => setSelState((cur) => toggleSelect(cur, id))}
                  onExtendSelection={(targetId) =>
                    setSelState((cur) =>
                      selectRangeTo(
                        cur,
                        targetId,
                        assets.map((a) => a.id),
                        false,
                      ),
                    )
                  }
                />
              </div>
            </div>
          </CommandProvider>
        </LibraryContext>
      </WorkspaceContext>
    ))

    const scrollEl = view.container.querySelector("[data-grid-surface='true']")?.parentElement as HTMLDivElement
    setupScrollMetrics(scrollEl, 900, 720)
    flush()

    const tile2 = view.getByLabelText('IMG_2.JPG')
    const tile3 = view.getByLabelText('IMG_3.JPG')
    const tile4 = view.getByLabelText('IMG_4.JPG')

    // Shift+ArrowRight extends selection from 1 -> [1, 2]
    fireEvent.keyDown(window, { key: 'ArrowRight', shiftKey: true })
    flush()
    expect(Array.from(selectedIds())).toEqual([1, 2])
    expect(primaryId()).toBe(2)

    // Clicking check circle toggles tile 4 in/out
    const check4 = tile4.querySelector("[data-tile-check='true']") as HTMLElement
    fireEvent.click(check4)
    flush()
    expect(Array.from(selectedIds())).toEqual([1, 2, 4])

    // Plain click collapses back to single tile, Shift+Click spans range
    fireEvent.click(tile2)
    flush()
    expect(Array.from(selectedIds())).toEqual([2])

    fireEvent.click(tile4, { shiftKey: true })
    flush()
    expect(Array.from(selectedIds())).toEqual([2, 3, 4])

    // Right-click inside multi-select preserves [2, 3, 4] and opens grid context menu with Unflag icon and inline stars.
    fireEvent.contextMenu(tile3)
    await waitFor(() => expect(screen.getByRole('menuitem', { name: /Edit Tags \(3\)/ })).toBeTruthy())
    expect(Array.from(selectedIds())).toEqual([2, 3, 4])

    const unflagItem = screen.getByRole('menuitem', { name: /Unflag/ })
    expect(unflagItem.querySelector('svg')).not.toBeNull()
    expect(screen.queryByRole('menuitem', { name: /Rating/ })).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Rating' })).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: '4 stars' }))
    expect(libraryStub.applyRating).toHaveBeenCalledWith([2, 3, 4], 4)
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: /Edit Tags \(3\)/ })).toBeNull())
  })

  it('focuses inside the visible viewport on arrow keys after scrolling instead of jumping to top, while preserving Shift range extension', () => {
    const assets = Array.from({ length: 48 }, (_, i) => makeAsset(i + 1))
    const [selState, setSelState] = createSignal(createEmptySelection())
    const selectedIds = () => selState().ids
    const primaryId = () => selState().leadId
    const onOpenLightbox = vi.fn()

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <button type="button" data-sidebar-focus="true">
          Folder Focus
        </button>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetIds={selectedIds()}
            primarySelectedId={primaryId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            topInset={44}
            onSelectAsset={(id, mod) => {
              if (id === null) {
                setSelState(createEmptySelection())
                return
              }
              const ordered = assets.map((a) => a.id)
              if (mod?.shiftKey) {
                setSelState((cur) => selectRangeTo(cur, id, ordered, Boolean(mod.metaKey || mod.ctrlKey)))
              } else if (mod?.metaKey || mod?.ctrlKey) {
                setSelState((cur) => toggleSelect(cur, id))
              } else {
                setSelState(selectSingle(id))
              }
            }}
            onExtendSelection={(targetId) =>
              setSelState((cur) =>
                selectRangeTo(
                  cur,
                  targetId,
                  assets.map((a) => a.id),
                  false,
                ),
              )
            }
            onOpenLightbox={onOpenLightbox}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const sidebarBtn = view.getByText('Folder Focus') as HTMLButtonElement
    const gridOuter = rootEl.children[1] as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 900, 420, rootEl, 1120)
    flush()

    // Scroll to the middle of the grid with no selection.
    scrollEl.scrollTop = 1200
    fireEvent.scroll(scrollEl)
    flush()

    // ArrowDown enters at the first fully visible row inside the scrolled viewport without jumping to top.
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    flush()
    const firstPickedId = primaryId()
    expect(firstPickedId).not.toBeNull()
    if (firstPickedId === null) {
      throw new Error('Expected firstPickedId')
    }
    expect(firstPickedId).toBeGreaterThan(6)
    expect(scrollEl.scrollTop).toBeGreaterThanOrEqual(1100)
    const firstPickedTile = view.getByLabelText(`IMG_${firstPickedId}.JPG`)
    expect(document.activeElement).toBe(firstPickedTile)

    // Clear selection, stay scrolled, and press ArrowUp -> enters at last visible row inside viewport.
    fireEvent.keyDown(window, { key: 'Escape' })
    flush()
    expect(primaryId()).toBeNull()

    fireEvent.keyDown(window, { key: 'ArrowUp' })
    flush()
    const lastVisiblePickedId = primaryId()
    expect(lastVisiblePickedId).not.toBeNull()
    if (lastVisiblePickedId === null) {
      throw new Error('Expected lastVisiblePickedId')
    }
    expect(lastVisiblePickedId).toBeGreaterThan(firstPickedId)
    expect(lastVisiblePickedId).toBeLessThan(48)
    expect(scrollEl.scrollTop).toBeGreaterThanOrEqual(1100)
    expect(document.activeElement).toBe(view.getByLabelText(`IMG_${lastVisiblePickedId}.JPG`))

    // Select asset 1 (Row 0), scroll away so Row 0 leaves viewport, focus an external sidebar button,
    // then press ArrowRight -> re-anchors inside the visible viewport and moves DOM focus to that tile.
    setSelState(selectSingle(1))
    flush()
    sidebarBtn.focus()
    expect(document.activeElement).toBe(sidebarBtn)
    scrollEl.scrollTop = 1200
    fireEvent.scroll(scrollEl)
    flush()

    fireEvent.keyDown(sidebarBtn, { key: 'ArrowRight' })
    flush()
    const reanchoredId = primaryId()
    expect(reanchoredId).toBe(firstPickedId)
    expect(scrollEl.scrollTop).toBeGreaterThanOrEqual(1100)
    const reanchoredTile = view.getByLabelText(`IMG_${reanchoredId}.JPG`)
    expect(document.activeElement).toBe(reanchoredTile)

    // Pressing Enter now opens Lightbox for the newly focused visible photo rather than triggering sidebarBtn.
    fireEvent.keyDown(reanchoredTile, { key: 'Enter', code: 'Enter' })
    expect(onOpenLightbox).toHaveBeenCalledTimes(1)
    expect(onOpenLightbox).toHaveBeenCalledWith(reanchoredId)

    // Off-screen Shift+ArrowRight still extends the existing selection range from the original leadId.
    setSelState(selectSingle(1))
    flush()
    scrollEl.scrollTop = 1200
    fireEvent.scroll(scrollEl)
    flush()

    fireEvent.keyDown(window, { key: 'ArrowRight', shiftKey: true })
    flush()
    expect(Array.from(selectedIds())).toEqual([1, 2])
    expect(primaryId()).toBe(2)
  })
})
