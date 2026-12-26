import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { CommandProvider } from '@/features/commands'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type AssetDTO,
  type LibraryStore,
  type WorkspaceStore,
} from '@/stores'
import { BatchActionBar } from '@/features/batch/batch-action-bar'

afterEach(() => {
  cleanup()
})

function makeAsset(id: number, overrides: Partial<AssetDTO> = {}): AssetDTO {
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
    rating: 3,
    pickStatus: 'pick',
    capturedAt: 1700000000 + id,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
    ...overrides,
  }
}

function mountBar(opts: { assets: AssetDTO[]; selectedIds: number[]; lightboxOpen?: boolean }) {
  const [selectedIds, setSelectedIds] = createSignal<ReadonlySet<number>>(new Set(opts.selectedIds))
  const [lightboxOpen, setLightboxOpen] = createSignal(Boolean(opts.lightboxOpen))
  const applyRating = vi.fn(async () => {})
  const applyPickStatus = vi.fn(async () => {})
  const relocateMissingAssets = vi.fn(async () => {})
  const setPurgeMissingIds = vi.fn()

  const libraryStore = {
    wailsConnected: () => true,
    appState: () => EMPTY_APP_STATE,
    baseScope: () => ({ kind: 'all' }),
    assets: () => opts.assets,
    tags: () => [{ id: 1, name: '旅行', assetCount: 2 }],
    collections: () => [],
    selectedCollectionId: () => 0,
    activeCollection: () => null,
    targetCollectionId: () => 0,
    targetCollection: () => null,
    busy: () => false,
    applyRating,
    applyPickStatus,
    getSelectionTags: vi.fn(async () => []),
    batchUpdateAssetTags: vi.fn(async () => null),
    getSelectionCollections: vi.fn(async () => []),
    addAssetsToCollection: vi.fn(async () => null),
    removeAssetsFromCollection: vi.fn(async () => null),
    createCollection: vi.fn(async () => null),
    setTargetCollection: vi.fn(),
    relocateMissingAssets,
  } as unknown as LibraryStore

  const workspaceStore = {
    selectedAssetIds: selectedIds,
    selectedCount: () => selectedIds().size,
    hasSelection: () => selectedIds().size > 0,
    isMultiSelect: () => selectedIds().size > 1,
    primarySelectedAssetId: () => opts.selectedIds[0] ?? null,
    lightboxOpen,
    lightboxAssetId: () => (lightboxOpen() ? 1 : null),
    isCompact: () => false,
    isCompactInspector: () => false,
    drawerOpen: () => false,
    browseInspectorOpen: () => false,
    closeDrawer: vi.fn(),
    closeBrowseInspector: vi.fn(),
    clearSelection: () => setSelectedIds(new Set<number>()),
    setTagEditorOpen: vi.fn(),
    setPurgeMissingIds,
  } as unknown as WorkspaceStore

  const view = render(() => (
    <WorkspaceContext value={workspaceStore}>
      <LibraryContext value={libraryStore}>
        <CommandProvider>
          <BatchActionBar />
        </CommandProvider>
      </LibraryContext>
    </WorkspaceContext>
  ))

  return {
    view,
    setSelectedIds,
    setLightboxOpen,
    applyRating,
    applyPickStatus,
    relocateMissingAssets,
    setPurgeMissingIds,
  }
}

describe('BatchActionBar', () => {
  it('stays hidden for single selection or open lightbox and dispatches batch actions in multi-select', () => {
    const assets = [
      makeAsset(1, { rating: 4, pickStatus: 'pick' }),
      makeAsset(2, { rating: 2, pickStatus: 'none', status: 'missing' }),
    ]

    const ctx = mountBar({ assets, selectedIds: [1] })
    flush()
    expect(ctx.view.queryByRole('toolbar', { name: 'Batch actions' })).toBeNull()

    ctx.setSelectedIds(new Set([1, 2]))
    flush()

    const toolbar = ctx.view.getByRole('toolbar', { name: 'Batch actions' })
    expect(toolbar.textContent).toContain('2 selected')

    fireEvent.click(ctx.view.getByRole('radio', { name: '5 stars' }))
    expect(ctx.applyRating).toHaveBeenCalledWith([1, 2], 5)

    fireEvent.click(ctx.view.getByRole('button', { name: 'Reject' }))
    expect(ctx.applyPickStatus).toHaveBeenCalledWith([1, 2], 'reject')

    fireEvent.click(ctx.view.getByRole('button', { name: 'Relocate (1)' }))
    expect(ctx.relocateMissingAssets).toHaveBeenCalledWith([2])

    fireEvent.click(ctx.view.getByRole('button', { name: 'Purge (1)' }))
    expect(ctx.setPurgeMissingIds).toHaveBeenCalledWith([2])

    ctx.setLightboxOpen(true)
    flush()
    expect(ctx.view.queryByRole('toolbar', { name: 'Batch actions' })).toBeNull()

    ctx.setLightboxOpen(false)
    flush()
    fireEvent.click(ctx.view.getByRole('button', { name: 'Clear selection' }))
    flush()
    expect(ctx.view.queryByRole('toolbar', { name: 'Batch actions' })).toBeNull()
  })

  it('omits missing-asset buttons when all selected photos are online', () => {
    const assets = [makeAsset(1), makeAsset(2)]
    const ctx = mountBar({ assets, selectedIds: [1, 2] })
    flush()

    expect(ctx.view.getByRole('toolbar', { name: 'Batch actions' })).toBeTruthy()
    expect(ctx.view.queryByRole('button', { name: /Relocate/ })).toBeNull()
    expect(ctx.view.queryByRole('button', { name: /Purge/ })).toBeNull()
  })
})
