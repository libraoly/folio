import { render } from '@solidjs/testing-library'
import { createSignal, flush, Show } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CommandProvider, createFolioCommandRegistry } from '@/features/commands'
import { PhotoGrid } from '@/features/grid/PhotoGrid'
import { installPhotoGridTestCleanup, makeAsset } from '@/features/grid/photoGridTestUtils'
import { createFilterForScope } from '@/lib/filter'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type CollectionDTO,
  type LibraryStore,
  type WorkspaceStore,
} from '@/stores'
import { CollectionHeader } from './CollectionHeader'

installPhotoGridTestCleanup()

function makeCollection(id: number, title: string, itemCount: number): CollectionDTO {
  return {
    id,
    title,
    description: 'Selected frames',
    coverAssetId: null,
    effectiveCoverAssetId: null,
    coverThumbUrl: '',
    coverThumbhash: '',
    itemCount,
    createdAt: 100,
    updatedAt: 200,
  }
}

function createTestStores(activeCollection: () => CollectionDTO | null) {
  const library = {
    wailsConnected: () => true,
    busy: () => false,
    addingRoot: () => false,
    isScanning: () => false,
    hasRoots: () => true,
    hasActiveFilters: () => false,
    appState: () => EMPTY_APP_STATE,
    assets: () => [],
    baseScope: () => {
      const col = activeCollection()
      return col ? { kind: 'collection', collectionId: col.id } : { kind: 'all' }
    },
    filter: () => {
      const col = activeCollection()
      return createFilterForScope(col ? { kind: 'collection', collectionId: col.id } : { kind: 'all' })
    },
    selectedRootId: () => 0,
    selectedTagId: () => 0,
    selectedCollectionId: () => activeCollection()?.id ?? 0,
    activeCollection,
    targetCollectionId: () => 0,
    targetCollection: () => null,
    thumbEpoch: () => 0,
    collections: () => {
      const col = activeCollection()
      return col ? [col] : []
    },
    activeRoots: () => [],
    tags: () => [],
    registeredLibraries: () => [EMPTY_APP_STATE.activeLibrary],
    totalOnline: () => 0,
    totalMissing: () => 0,
    setTargetCollection: vi.fn(),
    clearFilters: vi.fn(),
  } as unknown as LibraryStore

  const workspace = {
    mode: () => 'dark',
    lightboxOpen: () => false,
    lightboxAssetId: () => null,
    selectedAssetIds: () => new Set<number>(),
    primarySelectedAssetId: () => null,
    hasSelection: () => false,
    showBadges: () => false,
    browseInspectorOpen: () => false,
    lightboxInspectorOpen: () => false,
    filterBarOpen: () => false,
  } as unknown as WorkspaceStore

  const registry = createFolioCommandRegistry(() => ({ workspace, library, dialogs: {} }))
  return { library, workspace, registry }
}

describe('CollectionHeader inside PhotoGrid', () => {
  it('updates and unmounts cleanly without reading null when leaving or deleting an active collection', () => {
    const [activeCollection, setActiveCollection] = createSignal<CollectionDTO | null>(
      makeCollection(10, 'Kyoto Autumn', 3),
    )
    const { library, workspace, registry } = createTestStores(activeCollection)
    const viewKey = () => {
      const col = activeCollection()
      return col ? `lib-1:c:${col.id}` : 'lib-1:all'
    }

    const view = render(() => (
      <WorkspaceContext value={workspace}>
        <LibraryContext value={library}>
          <CommandProvider registry={registry}>
            <div style={{ width: '900px', height: '720px' }}>
              <PhotoGrid
                assets={[makeAsset(1), makeAsset(2)]}
                targetRowHeight={220}
                selectedAssetIds={new Set()}
                showBadges={false}
                thumbEpoch={0}
                sidebarOpenOnDesktop={false}
                viewKey={viewKey()}
                header={
                  <Show when={activeCollection()}>
                    {(col) => <CollectionHeader collection={col()} filteredCount={2} hasActiveFilters={false} />}
                  </Show>
                }
                headerHeightEstimate={activeCollection() ? 88 : 0}
                onSelectAsset={vi.fn()}
              />
            </div>
          </CommandProvider>
        </LibraryContext>
      </WorkspaceContext>
    ))
    flush()

    const header = () => view.container.querySelector("[data-collection-header='true']")
    expect(header()).not.toBeNull()
    expect(header()?.textContent).toContain('3 photos')

    setActiveCollection(makeCollection(10, 'Kyoto Autumn', 5))
    flush()
    expect(header()).not.toBeNull()
    expect(header()?.textContent).toContain('5 photos')

    setActiveCollection(null)
    flush()
    expect(header()).toBeNull()

    setActiveCollection(makeCollection(11, 'Tokyo Winter', 2))
    flush()
    expect(header()).not.toBeNull()
    expect(header()?.textContent).toContain('2 photos')

    setActiveCollection(null)
    flush()
    expect(header()).toBeNull()
  })

  it('mounts cleanly when entering a collection from null and leaving back to null', () => {
    const [activeCollection, setActiveCollection] = createSignal<CollectionDTO | null>(null)
    const { library, workspace, registry } = createTestStores(activeCollection)
    const viewKey = () => {
      const col = activeCollection()
      return col ? `lib-1:c:${col.id}` : 'lib-1:all'
    }

    const view = render(() => (
      <WorkspaceContext value={workspace}>
        <LibraryContext value={library}>
          <CommandProvider registry={registry}>
            <div style={{ width: '900px', height: '720px' }}>
              <PhotoGrid
                assets={[makeAsset(1), makeAsset(2)]}
                targetRowHeight={220}
                selectedAssetIds={new Set()}
                showBadges={false}
                thumbEpoch={0}
                sidebarOpenOnDesktop={false}
                viewKey={viewKey()}
                header={
                  <Show when={activeCollection()}>
                    {(col) => <CollectionHeader collection={col()} filteredCount={2} hasActiveFilters={false} />}
                  </Show>
                }
                headerHeightEstimate={activeCollection() ? 88 : 0}
                onSelectAsset={vi.fn()}
              />
            </div>
          </CommandProvider>
        </LibraryContext>
      </WorkspaceContext>
    ))
    flush()

    const header = () => view.container.querySelector("[data-collection-header='true']")
    expect(header()).toBeNull()

    setActiveCollection(makeCollection(12, 'Hokkaido Snow', 2))
    flush()
    expect(header()).not.toBeNull()
    expect(header()?.textContent).toContain('2 photos')

    setActiveCollection(null)
    flush()
    expect(header()).toBeNull()
  })
})
