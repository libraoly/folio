import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { BatchActionBar } from '@/features/batch'
import { TopBar } from '@/features/chrome/TopBar'
import { CollectionHeader, CollectionPickerDialog } from '@/features/collections'
import { BrowseHotkeys, CommandPalette, ShortcutsDialog } from '@/features/commands'
import { ExportDialog } from '@/features/export'
import { FilterBar } from '@/features/filter'
import { PhotoGrid } from '@/features/grid/PhotoGrid'
import type { TileClickModifiers } from '@/features/grid/PhotoTile'
import { clearThumbCache } from '@/features/grid/thumbCache'
import { clearThumbHashCache } from '@/features/grid/thumbhash'
import { InspectorPanel } from '@/features/inspector'
import { CreateLibraryDialog } from '@/features/library/CreateLibraryDialog'
import { EmptyLibraryState } from '@/features/library/EmptyLibraryState'
import { Sidebar } from '@/features/library/Sidebar'
import { clearPreviewCache, LightboxView } from '@/features/lightbox'
import { PurgeCacheDialog, SettingsDialog } from '@/features/settings'
import { PurgeMissingDialog, TagEditorDialog } from '@/features/tags'
import { useLibraryStore, useWorkspaceStore, type AssetDTO } from '@/stores'
import { Banner, Button, Toast, ToastRegion } from '@/ui'

export function AppShell() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  let topChromeEl: HTMLDivElement | undefined

  const hasPhotos = createMemo(() => library.assets().length > 0)
  const assetById = createMemo(() => {
    const map = new Map<number, AssetDTO>()
    for (const asset of library.assets()) {
      map.set(asset.id, asset)
    }
    return map
  })

  const browseInspectorOpen = createMemo(() => hasPhotos() && workspace.browseInspectorOpen())
  const browseInspectorDesktop = createMemo(
    () => hasPhotos() && workspace.browseInspectorOpen() && !workspace.isCompactInspector(),
  )

  const selectedAsset = createMemo(() => {
    const id = workspace.primarySelectedAssetId()
    if (id === null) {
      return null
    }
    return assetById().get(id) ?? null
  })
  const selectedAssets = createMemo(() => {
    if (!browseInspectorOpen() && !workspace.isMultiSelect()) {
      return []
    }
    const ids = workspace.selectedAssetIds()
    if (ids.size === 0) {
      return []
    }
    const byId = assetById()
    const out: AssetDTO[] = []
    for (const id of ids) {
      const asset = byId.get(id)
      if (asset) {
        out.push(asset)
      }
    }
    return out
  })

  const activeLightboxAsset = createMemo(() => {
    const id = workspace.lightboxAssetId()
    if (id === null) {
      return null
    }
    return assetById().get(id) ?? null
  })

  const previewCacheScope = createMemo(() => `${library.activeLibraryUUID()}:${library.thumbEpoch()}`)
  createEffect(
    () => previewCacheScope(),
    () => {
      clearPreviewCache()
    },
    { defer: true },
  )

  createEffect(
    () => library.activeLibraryUUID(),
    () => {
      clearThumbCache()
      clearThumbHashCache()
    },
    { defer: true },
  )

  createEffect(
    () => library.assets(),
    (currentAssets) => {
      workspace.reconcileSelection(currentAssets.map((a) => a.id))
      const lbId = workspace.lightboxAssetId()
      if (lbId !== null && !assetById().has(lbId)) {
        workspace.closeLightbox()
      }
    },
  )

  const handleGridSelectAsset = (id: number | null, modifiers?: TileClickModifiers) => {
    if (id === null) {
      workspace.clearSelection()
      return
    }
    if (modifiers?.shiftKey) {
      const orderedIds = library.assets().map((a) => a.id)
      workspace.selectRangeToAsset(id, orderedIds, Boolean(modifiers.metaKey || modifiers.ctrlKey))
      return
    }
    if (modifiers?.metaKey || modifiers?.ctrlKey) {
      workspace.toggleSelectAsset(id)
      return
    }
    workspace.selectSingleAsset(id)
  }

  onSettled(() => {
    let topChromeObserver: ResizeObserver | undefined
    if (topChromeEl) {
      if (topChromeEl.offsetHeight > 0) {
        workspace.setTopChromeHeight(topChromeEl.offsetHeight)
      }
      if (typeof ResizeObserver !== 'undefined') {
        topChromeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const nextH = Math.round(entry.contentRect.height)
            if (nextH > 0) {
              workspace.setTopChromeHeight(nextH)
            }
          }
        })
        topChromeObserver.observe(topChromeEl)
      }
    }

    return () => {
      topChromeObserver?.disconnect()
    }
  })

  return (
    <div
      class={css({
        h: 'screen',
        bg: 'bg.canvas',
        color: 'fg.default',
        display: 'flex',
        flexDirection: 'row',
        overflow: 'hidden',
      })}
    >
      <HotkeysProvider scope="browse" enabled={!workspace.lightboxOpen()}>
        <BrowseHotkeys />
        <div
          inert={workspace.lightboxOpen()}
          aria-hidden={workspace.lightboxOpen() ? 'true' : undefined}
          class={css({
            flex: '1',
            minW: '0',
            h: 'full',
            display: 'flex',
            flexDirection: 'row',
            overflow: 'hidden',
          })}
        >
          <Sidebar />

          <div
            class={css({
              flex: '1',
              minH: '0',
              minW: '0',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              overflow: 'hidden',
            })}
          >
            <div
              ref={(el) => {
                topChromeEl = el
              }}
              class={css({
                position: 'absolute',
                top: '0',
                left: '0',
                right: '0',
                zIndex: 'sticky',
                display: 'flex',
                flexDirection: 'column',
                pointerEvents: 'none',
              })}
            >
              <TopBar />

              <Show when={workspace.filterBarOpen() && (library.hasRoots() || library.assets().length > 0)}>
                <FilterBar />
              </Show>

              <Banner
                items={library.activeWarnings()}
                dismissLabel="Dismiss storage warning"
                onDismiss={() => library.dismissWarnings()}
              />
            </div>

            <Show
              when={library.hasRoots() || library.assets().length > 0 || library.activeCollection() !== null}
              fallback={<EmptyLibraryState />}
            >
              <Show
                when={library.assets().length > 0}
                fallback={
                  <div
                    data-theme-surface="true"
                    style={{ 'padding-top': `${workspace.topChromeHeight() + 12}px` }}
                    class={css({
                      flex: '1',
                      display: 'flex',
                      flexDirection: 'column',
                      px: '3',
                      bg: 'bg.canvas',
                      opacity: 1,
                      transitionProperty: 'opacity',
                      transitionDuration: 'popover',
                      transitionTimingFunction: 'out',
                      _starting: {
                        opacity: 0,
                      },
                    })}
                  >
                    <Show when={library.activeCollection()}>
                      {(col) => (
                        <CollectionHeader
                          collection={col()}
                          filteredCount={0}
                          hasActiveFilters={library.hasActiveFilters()}
                        />
                      )}
                    </Show>
                    <div
                      class={css({
                        flex: '1',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '3',
                        p: '6',
                      })}
                    >
                      <p class={css({ textStyle: 'body', color: 'fg.muted', textAlign: 'center' })}>
                        <Show
                          when={library.hasActiveFilters()}
                          fallback={
                            library.activeCollection()
                              ? 'This collection is empty. Select photos in All Photos or Folders and press B to add them.'
                              : library.currentViewScanning()
                                ? 'Scanning folder contents…'
                                : 'No indexed photos in this view yet.'
                          }
                        >
                          No photos match the current filters.
                        </Show>
                      </p>
                      <Show when={library.hasActiveFilters()}>
                        <Button variant="secondary" size="sm" onClick={() => library.clearFilters()}>
                          Clear Filters
                        </Button>
                      </Show>
                    </div>
                  </div>
                }
              >
                <PhotoGrid
                  assets={library.assets()}
                  thumbhashes={library.thumbhashById}
                  targetRowHeight={workspace.targetRowHeight()}
                  selectedAssetIds={workspace.selectedAssetIds()}
                  primarySelectedId={workspace.primarySelectedAssetId()}
                  showBadges={workspace.showBadges()}
                  thumbEpoch={library.thumbEpoch()}
                  retryFailedEpoch={library.retryFailedEpoch()}
                  sidebarOpenOnDesktop={workspace.sidebarOpenOnDesktop()}
                  inspectorOpenOnDesktop={browseInspectorDesktop()}
                  lightboxOpen={workspace.lightboxOpen()}
                  viewKey={library.viewKey()}
                  topInset={workspace.topChromeHeight()}
                  bottomInset={workspace.isMultiSelect() && !workspace.lightboxOpen() ? 64 : 0}
                  header={
                    <Show when={library.activeCollection()}>
                      {(col) => (
                        <CollectionHeader
                          collection={col()}
                          filteredCount={library.assets().length}
                          hasActiveFilters={library.hasActiveFilters()}
                        />
                      )}
                    </Show>
                  }
                  headerHeightEstimate={library.activeCollection() ? 88 : 0}
                  canReorder={library.canReorderActiveCollection()}
                  onReorderAssets={(orderedIds) => {
                    void library.reorderActiveCollection(orderedIds)
                  }}
                  onDraggingChange={workspace.setDraggingCollection}
                  onTargetRowHeightChange={workspace.setTargetRowHeight}
                  onRegisterDensityStepper={workspace.registerDensityStepper}
                  onRegisterViewSwapHooks={workspace.registerViewSwapHooks}
                  onRegisterGridBridgeHooks={workspace.registerGridBridgeHooks}
                  consumePendingMountScrollRestore={workspace.consumePendingMountScrollRestore}
                  onScrolledChange={workspace.setGridScrolled}
                  onSelectAsset={handleGridSelectAsset}
                  onToggleSelectAsset={workspace.toggleSelectAsset}
                  onExtendSelection={(targetId) => {
                    workspace.selectRangeToAsset(
                      targetId,
                      library.assets().map((a) => a.id),
                      false,
                    )
                  }}
                  onOpenLightbox={workspace.openLightbox}
                />
              </Show>

              <BatchActionBar />
            </Show>
          </div>

          <Show when={hasPhotos()}>
            <InspectorPanel
              open={browseInspectorOpen()}
              compact={workspace.isCompactInspector()}
              mode="browse"
              asset={selectedAsset()}
              selectedAssets={selectedAssets()}
              detail={(() => {
                const id = workspace.primarySelectedAssetId()
                return id !== null ? (library.detailById[id] ?? null) : null
              })()}
              detailLoading={
                workspace.primarySelectedAssetId() !== null &&
                library.detailLoadingId() === workspace.primarySelectedAssetId()
              }
              allTags={library.tags()}
              allCollections={library.collections()}
              targetCollectionId={library.targetCollectionId()}
              onLoadDetail={(id) => {
                void library.loadAssetDetail(id)
              }}
              onClose={() => workspace.closeBrowseInspector()}
              onSetRating={library.setAssetRating}
              onSetPickStatus={library.setAssetPickStatus}
              onBatchSetRating={(ids, rating) => {
                library.applyRating(ids, rating)
              }}
              onBatchSetPickStatus={(ids, pickStatus) => {
                library.applyPickStatus(ids, pickStatus)
              }}
              onGetSelectionTags={library.getSelectionTags}
              onBatchUpdateTags={library.batchUpdateAssetTags}
              onSelectCollection={(cid) => library.selectCollection(cid)}
              onGetSelectionCollections={library.getSelectionCollections}
              onAddAssetsToCollection={(cid, ids) => library.addAssetsToCollection(cid, ids)}
              onRemoveAssetsFromCollection={(cid, ids) => library.removeAssetsFromCollection(cid, ids)}
              onCreateCollection={(title, ids, setAsTarget) =>
                library.createCollection(title, '', { initialAssetIds: ids, setAsTarget })
              }
              onSetTargetCollection={(cid) => library.setTargetCollection(cid)}
              onRelocateMissing={(ids) => {
                void library.relocateMissingAssets(ids)
              }}
              onPurgeMissing={(ids) => workspace.setPurgeMissingIds([...ids])}
              onUpdateTextMetadata={library.updateAssetTextMetadata}
              onUpdateExifOverride={library.updateAssetExifOverride}
            />
          </Show>
        </div>
      </HotkeysProvider>

      <HotkeysProvider scope="drag" exclusive enabled={workspace.draggingCollection()}>
        {null}
      </HotkeysProvider>

      <Show when={workspace.lightboxOpen() && activeLightboxAsset()}>
        {(asset) => (
          <LightboxView
            assets={library.assets()}
            activeAssetId={asset().id}
            thumbEpoch={library.thumbEpoch()}
            chromeHidden={workspace.lightboxChromeHidden()}
            inspectorOpen={workspace.lightboxInspectorOpen()}
            compactInspector={workspace.isCompactInspector()}
            showTrafficLightInset={workspace.showTrafficLightInset()}
            detail={library.detailById[asset().id] ?? null}
            detailLoading={library.detailLoadingId() === asset().id}
            allTags={library.tags()}
            allCollections={library.collections()}
            targetCollectionId={library.targetCollectionId()}
            getGridTileRect={workspace.getGridTileRect}
            ensureGridAssetVisible={workspace.ensureGridAssetVisible}
            onSelectAsset={workspace.selectLightboxAsset}
            onClose={workspace.closeLightbox}
            onToggleChrome={workspace.toggleLightboxChrome}
            onToggleInspector={workspace.toggleLightboxInspector}
            onCloseInspector={workspace.closeLightboxInspector}
            onLoadDetail={(id) => {
              void library.loadAssetDetail(id)
            }}
            onSetRating={library.setAssetRating}
            onSetPickStatus={library.setAssetPickStatus}
            onGetSelectionTags={library.getSelectionTags}
            onBatchUpdateTags={library.batchUpdateAssetTags}
            onSelectCollection={(cid) => {
              workspace.closeLightbox()
              library.selectCollection(cid)
            }}
            onGetSelectionCollections={library.getSelectionCollections}
            onAddAssetsToCollection={(cid, ids) => library.addAssetsToCollection(cid, ids)}
            onRemoveAssetsFromCollection={(cid, ids) => library.removeAssetsFromCollection(cid, ids)}
            onCreateCollection={(title, ids, setAsTarget) =>
              library.createCollection(title, '', { initialAssetIds: ids, setAsTarget })
            }
            onSetTargetCollection={(cid) => library.setTargetCollection(cid)}
            onRelocateMissing={(ids) => {
              void library.relocateMissingAssets(ids)
            }}
            onPurgeMissing={(ids) => workspace.setPurgeMissingIds([...ids])}
            onUpdateTextMetadata={library.updateAssetTextMetadata}
            onUpdateExifOverride={library.updateAssetExifOverride}
            onExport={() => workspace.openExportDialog({ kind: 'selection', assetIds: [asset().id] })}
          />
        )}
      </Show>

      <CreateLibraryDialog />
      <TagEditorDialog />
      <CollectionPickerDialog />
      <ExportDialog />
      <CommandPalette />
      <ShortcutsDialog />
      <SettingsDialog />
      <PurgeCacheDialog />
      <PurgeMissingDialog />

      <ToastRegion topInset={workspace.topChromeHeight()} />
      <Toast
        tone={library.batchNotice()?.tone ?? 'default'}
        title={library.batchNotice()?.title ?? null}
        description={library.batchNotice()?.description ?? null}
        seq={library.batchNotice()?.seq}
        persistent={false}
        duration={library.batchNotice()?.duration ?? 5000}
        actionLabel={library.batchNotice()?.actionLabel ?? (library.batchNotice()?.onUndo ? 'Undo' : undefined)}
        onAction={library.batchNotice()?.onAction ?? library.batchNotice()?.onUndo}
        onDismiss={() => library.dismissBatchNotice()}
      />
      <Toast
        tone="error"
        title={library.errorNotice()?.title ?? null}
        description={library.errorNotice()?.description ?? null}
        seq={library.errorNotice()?.seq}
        persistent={library.errorNotice()?.persistent ?? true}
        duration={6500}
        dismissLabel="Dismiss error"
        onDismiss={() => library.dismissError()}
      />
    </div>
  )
}
