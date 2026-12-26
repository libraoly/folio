import { FolderPlus } from '@lucide/solid'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, createSignal, Loading, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { BatchActionBar } from '@/features/batch'
import { TopBar } from '@/features/chrome'
import { CollectionGalleryWall, CollectionHeader, CollectionPickerDialog } from '@/features/collections'
import { BrowseHotkeys, CommandPalette, preloadCommandPalette, ShortcutsDialog } from '@/features/commands'
import { ExportDialog } from '@/features/export'
import { FilterBar } from '@/features/filter'
import { PhotoGrid } from '@/features/grid'
import type { TileClickModifiers } from '@/features/grid'
import { clearPreviewCache, releasePreviewBitmaps } from '@/lib/preview-cache'
import { clearThumbCache, releaseThumbBitmaps } from '@/lib/thumb-cache'
import { clearThumbHashCache } from '@/lib/thumbhash'
import { InspectorPanel } from '@/features/inspector'
import { CreateLibraryDialog, EmptyLibraryState, Sidebar } from '@/features/library'
import { CompareView, LightboxView, OpticalLoupe, PeekOverlay } from '@/features/lightbox'
import { PurgeCacheDialog, SettingsDialog } from '@/features/settings'
import { PurgeMissingDialog, TagEditorDialog } from '@/features/tags'
import { useLibraryStore, useMessages, useWorkspaceStore, type AssetDTO } from '@/stores'
import { Banner, Button, Toast, ToastRegion } from '@/ui'

function createLazyLatch(open: () => boolean) {
  const [opened, setOpened] = createSignal(Boolean(untrack(open)))
  createEffect(open, (isOpen) => {
    if (isOpen && !untrack(opened)) {
      setOpened(true)
    }
  })
  return opened
}

export function AppShell() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  let topChromeEl: HTMLDivElement | undefined
  let fileDragDepth = 0
  const [fileDragActive, setFileDragActive] = createSignal(false)

  const hasExternalFiles = (e: DragEvent) =>
    !workspace.draggingCollection() && Boolean(e.dataTransfer?.types?.includes('Files'))

  const handleDragEnter = (e: DragEvent) => {
    if (!hasExternalFiles(e)) {
      return
    }
    e.preventDefault()
    fileDragDepth += 1
    setFileDragActive(true)
  }

  const handleDragOver = (e: DragEvent) => {
    if (!hasExternalFiles(e)) {
      return
    }
    e.preventDefault()
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy'
    }
  }

  const handleDragLeave = (e: DragEvent) => {
    if (fileDragDepth <= 0) {
      return
    }
    if (!hasExternalFiles(e) && !fileDragActive()) {
      return
    }
    fileDragDepth = Math.max(0, fileDragDepth - 1)
    if (fileDragDepth === 0) {
      setFileDragActive(false)
    }
  }

  const handleDrop = (e: DragEvent) => {
    fileDragDepth = 0
    setFileDragActive(false)
    if (hasExternalFiles(e)) {
      e.preventDefault()
    }
  }

  const hasPhotos = createMemo(() => library.assets().length > 0)
  const assetById = library.assetById

  const browseInspectorOpen = createMemo(() => hasPhotos() && workspace.browseInspectorOpen())
  const browseInspectorDesktop = createMemo(
    () => hasPhotos() && workspace.browseInspectorOpen() && !workspace.isCompactInspector(),
  )
  const inspectorLatched = createLazyLatch(browseInspectorOpen)
  const createLibLatched = createLazyLatch(() => workspace.createLibOpen())
  const tagEditorLatched = createLazyLatch(() => workspace.tagEditorOpen())
  const collectionPickerLatched = createLazyLatch(() => workspace.collectionPickerOpen())
  const exportLatched = createLazyLatch(() => workspace.exportDialogOpen())
  const commandPaletteLatched = createLazyLatch(() => workspace.commandPaletteOpen())
  const shortcutsLatched = createLazyLatch(() => workspace.shortcutsHelpOpen())
  const settingsLatched = createLazyLatch(() => workspace.settingsOpen())
  const purgeCacheLatched = createLazyLatch(() => workspace.purgeCacheConfirmOpen())
  const purgeMissingLatched = createLazyLatch(() => workspace.purgeMissingIds() !== null)

  onSettled(() => {
    if (typeof window === 'undefined') {
      return
    }
    const ric = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback
    const cancelRic = (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback
    if (ric && cancelRic) {
      const id = ric(() => preloadCommandPalette(), { timeout: 2000 })
      return () => cancelRic(id)
    }
    const timer = setTimeout(() => preloadCommandPalette(), 1500)
    return () => clearTimeout(timer)
  })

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

  const activePeekAsset = createMemo(() => {
    const id = workspace.peekAssetId()
    if (id === null) {
      return null
    }
    return assetById().get(id) ?? null
  })

  const compareAssets = createMemo(() => {
    const ids = workspace.compareAssetIds()
    if (ids.length < 2) {
      return []
    }
    const byId = assetById()
    const out: AssetDTO[] = []
    for (const id of ids) {
      const a = byId.get(id)
      if (a && a.status === 'online') {
        out.push(a)
      }
    }
    return out
  })

  const modalBlockingLoupe = createMemo(
    () =>
      workspace.createLibOpen() ||
      workspace.tagEditorOpen() ||
      workspace.collectionPickerOpen() ||
      workspace.exportDialogOpen() ||
      workspace.commandPaletteOpen() ||
      workspace.shortcutsHelpOpen() ||
      workspace.settingsOpen() ||
      workspace.purgeCacheConfirmOpen() ||
      workspace.purgeMissingIds() !== null,
  )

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

  onSettled(() => {
    if (typeof document === 'undefined') {
      return
    }
    const handleVisibilityChange = () => {
      if (document.hidden) {
        releaseThumbBitmaps()
        releasePreviewBitmaps()
        clearThumbHashCache()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  })

  let prevOrderedAssetIds: number[] = []
  createEffect(
    () => library.assets(),
    (currentAssets) => {
      let sameOrder = prevOrderedAssetIds.length === currentAssets.length
      if (sameOrder) {
        for (let i = 0; i < currentAssets.length; i += 1) {
          if (prevOrderedAssetIds[i] !== currentAssets[i].id) {
            sameOrder = false
            break
          }
        }
      }
      if (!sameOrder) {
        const nextIds = currentAssets.map((a) => a.id)
        prevOrderedAssetIds = nextIds
        workspace.reconcileSelection(nextIds)
      }
      const lbId = untrack(workspace.lightboxAssetId)
      if (lbId !== null && !untrack(assetById).has(lbId)) {
        workspace.closeLightbox()
      }
    },
  )

  const handleGridSelectAsset = (id: number | null, modifiers?: TileClickModifiers) => {
    if (id === null) {
      workspace.clearSelection()
      return
    }
    if (modifiers?.altKey && !modifiers.shiftKey && !modifiers.metaKey && !modifiers.ctrlKey) {
      workspace.openPeek(id)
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
      data-file-drop-target=""
      data-theme-surface="true"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      class={css({
        h: 'screen',
        bg: 'bg.sidebar',
        color: 'fg.default',
        display: 'flex',
        flexDirection: 'row',
        overflow: 'hidden',
      })}
    >
      <HotkeysProvider
        scope="browse"
        enabled={!workspace.lightboxOpen() && !workspace.compareOpen() && !workspace.peekOpen()}
      >
        <BrowseHotkeys />
        <div
          inert={workspace.lightboxOpen() || workspace.compareOpen() || workspace.peekOpen()}
          aria-hidden={workspace.lightboxOpen() || workspace.compareOpen() || workspace.peekOpen() ? 'true' : undefined}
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
            data-canvas-frame="true"
            data-theme-surface="true"
            data-inset={!workspace.isCompact() && !workspace.isFullscreen() ? 'true' : 'false'}
            data-sidebar-open={workspace.sidebarOpenOnDesktop() ? 'true' : 'false'}
            class={css({
              flex: '1',
              minH: '0',
              minW: '0',
              bg: 'bg.canvas',
              display: 'flex',
              flexDirection: 'column',
              position: 'relative',
              overflow: 'hidden',
              "&[data-inset='true']": {
                my: '1.5',
                mr: '1.5',
                ml: '1.5',
                borderRadius: 'canvas',
                border: 'subtle',
              },
              "&[data-inset='true'][data-sidebar-open='true']": {
                ml: '0',
              },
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
                <Loading fallback={null}>
                  <FilterBar />
                </Loading>
              </Show>

              <Banner
                items={library.activeWarnings()}
                dismissLabel={m().common.dismissStorageWarning}
                onDismiss={() => library.dismissWarnings()}
              />
            </div>

            <Show
              when={library.hasRoots() || library.assets().length > 0 || library.activeCollection() !== null}
              fallback={
                <Show when={library.initialized()}>
                  <EmptyLibraryState />
                </Show>
              }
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
                        <Loading fallback={null}>
                          <CollectionHeader
                            collection={col()}
                            filteredCount={0}
                            hasActiveFilters={library.hasActiveFilters()}
                          />
                        </Loading>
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
                              ? m().views.emptyCollection
                              : library.currentViewScanning()
                                ? m().views.emptyScanning
                                : m().views.emptyView
                          }
                        >
                          {m().views.emptyFiltered}
                        </Show>
                      </p>
                      <Show when={library.hasActiveFilters()}>
                        <Button variant="secondary" size="sm" onClick={() => library.clearFilters()}>
                          {m().views.clearFilters}
                        </Button>
                      </Show>
                    </div>
                  </div>
                }
              >
                <Show
                  when={library.activeCollection() !== null && workspace.collectionViewMode() === 'gallery'}
                  fallback={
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
                            <Loading fallback={null}>
                              <CollectionHeader
                                collection={col()}
                                filteredCount={library.assets().length}
                                hasActiveFilters={library.hasActiveFilters()}
                              />
                            </Loading>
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
                  }
                >
                  <Loading fallback={null}>
                    <CollectionGalleryWall
                      assets={library.assets()}
                      selectedAssetIds={workspace.selectedAssetIds()}
                      thumbEpoch={library.thumbEpoch()}
                      frameTemplate={workspace.galleryFrameTemplate()}
                      topInset={workspace.topChromeHeight()}
                      bottomInset={workspace.isMultiSelect() && !workspace.lightboxOpen() ? 64 : 0}
                      header={
                        <Show when={library.activeCollection()}>
                          {(col) => (
                            <Loading fallback={null}>
                              <CollectionHeader
                                collection={col()}
                                filteredCount={library.assets().length}
                                hasActiveFilters={library.hasActiveFilters()}
                              />
                            </Loading>
                          )}
                        </Show>
                      }
                      onScrolledChange={workspace.setGridScrolled}
                      onSelectAsset={handleGridSelectAsset}
                      onOpenLightbox={workspace.openLightbox}
                    />
                  </Loading>
                </Show>
              </Show>

              <Show when={workspace.isMultiSelect() && !workspace.lightboxOpen()}>
                <Loading fallback={null}>
                  <BatchActionBar />
                </Loading>
              </Show>
            </Show>
          </div>

          <Show when={hasPhotos() && inspectorLatched()}>
            <Loading fallback={null}>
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
                onRevealInFileManager={(id) => {
                  void library.revealAssetInFileManager?.(id)
                }}
                onCopyPath={(id) => {
                  void library.copyAssetPath?.(id)
                }}
                onUpdateTextMetadata={library.updateAssetTextMetadata}
                onUpdateExifOverride={library.updateAssetExifOverride}
              />
            </Loading>
          </Show>
        </div>
      </HotkeysProvider>

      <HotkeysProvider scope="drag" exclusive enabled={workspace.draggingCollection()}>
        {null}
      </HotkeysProvider>

      <Show when={workspace.lightboxOpen() && activeLightboxAsset()}>
        {(asset) => (
          <Loading fallback={null}>
            <LightboxView
              assets={library.assets()}
              activeAssetId={asset().id}
              thumbEpoch={library.thumbEpoch()}
              chromeHidden={workspace.lightboxChromeHidden()}
              inspectorOpen={workspace.lightboxInspectorOpen()}
              compactInspector={workspace.isCompactInspector()}
              showTrafficLightInset={workspace.showTrafficLightInset()}
              windowFocused={workspace.windowFocused()}
              exportProgress={library.exportProgress()}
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
              onRevealInFileManager={(id) => {
                void library.revealAssetInFileManager?.(id)
              }}
              onCopyPath={(id) => {
                void library.copyAssetPath?.(id)
              }}
              onUpdateTextMetadata={library.updateAssetTextMetadata}
              onUpdateExifOverride={library.updateAssetExifOverride}
              onExport={() => workspace.openExportDialog({ kind: 'selection', assetIds: [asset().id] })}
              onHapticDetent={workspace.triggerHapticDetent}
              consumeSpaceHeldClose={workspace.consumeSpaceHeldClose}
            />
          </Loading>
        )}
      </Show>

      <Show when={workspace.peekOpen() && activePeekAsset()}>
        {(asset) => (
          <PeekOverlay asset={asset()} thumbEpoch={library.thumbEpoch()} onClose={() => workspace.closePeek()} />
        )}
      </Show>

      <Show when={workspace.compareOpen() && compareAssets().length >= 2}>
        <Loading fallback={null}>
          <CompareView
            assets={compareAssets()}
            thumbEpoch={library.thumbEpoch()}
            showTrafficLightInset={workspace.showTrafficLightInset()}
            windowFocused={workspace.windowFocused()}
            onSetRating={library.setAssetRating}
            onSetPickStatus={library.setAssetPickStatus}
            onHapticDetent={workspace.triggerHapticDetent}
            onClose={() => workspace.closeCompare()}
          />
        </Loading>
      </Show>

      <OpticalLoupe
        enabled={
          !modalBlockingLoupe() && !workspace.compareOpen() && !workspace.peekOpen() && library.assets().length > 0
        }
        assets={library.assets()}
        thumbEpoch={library.thumbEpoch()}
      />

      <Show when={createLibLatched()}>
        <Loading fallback={null}>
          <CreateLibraryDialog />
        </Loading>
      </Show>
      <Show when={tagEditorLatched()}>
        <Loading fallback={null}>
          <TagEditorDialog />
        </Loading>
      </Show>
      <Show when={collectionPickerLatched()}>
        <Loading fallback={null}>
          <CollectionPickerDialog />
        </Loading>
      </Show>
      <Show when={exportLatched()}>
        <Loading fallback={null}>
          <ExportDialog />
        </Loading>
      </Show>
      <Show when={commandPaletteLatched()}>
        <Loading fallback={null}>
          <CommandPalette />
        </Loading>
      </Show>
      <Show when={shortcutsLatched()}>
        <Loading fallback={null}>
          <ShortcutsDialog />
        </Loading>
      </Show>
      <Show when={settingsLatched()}>
        <Loading fallback={null}>
          <SettingsDialog />
        </Loading>
      </Show>
      <Show when={purgeCacheLatched()}>
        <Loading fallback={null}>
          <PurgeCacheDialog />
        </Loading>
      </Show>
      <Show when={purgeMissingLatched()}>
        <Loading fallback={null}>
          <PurgeMissingDialog />
        </Loading>
      </Show>

      <Show when={fileDragActive()}>
        <div
          aria-hidden="true"
          class={css({
            position: 'fixed',
            inset: '0',
            zIndex: 'modal',
            pointerEvents: 'none',
            bg: 'bg.scrim',
            backdropFilter: 'auto',
            backdropBlur: 'badge',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            p: '6',
            transitionProperty: 'opacity',
            transitionDuration: 'press',
            transitionTimingFunction: 'out',
            _starting: {
              opacity: 0,
            },
            _reducedTransparency: {
              backdropFilter: 'none',
            },
            _motionReduce: {
              transitionDuration: 'instant',
            },
          })}
        >
          <div
            class={css({
              px: '6',
              py: '6',
              borderRadius: 'panel',
              bg: 'bg.float',
              border: 'accent',
              boxShadow: 'float',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2',
              textAlign: 'center',
            })}
          >
            <FolderPlus size={22} class={css({ color: 'accent.default' })} />
            <p class={css({ textStyle: 'title', color: 'fg.default' })}>{m().emptyLibrary.dropOverlayTitle}</p>
            <p class={css({ textStyle: 'meta', color: 'fg.secondary' })}>{m().emptyLibrary.dropOverlayDesc}</p>
          </div>
        </div>
      </Show>

      <ToastRegion topInset={workspace.topChromeHeight()} />
      <Toast
        tone={library.batchNotice()?.tone ?? 'default'}
        title={library.batchNotice()?.title ?? null}
        description={library.batchNotice()?.description ?? null}
        seq={library.batchNotice()?.seq}
        persistent={false}
        duration={library.batchNotice()?.duration ?? 5000}
        actionLabel={
          library.batchNotice()?.actionLabel ?? (library.batchNotice()?.onUndo ? m().notices.undo : undefined)
        }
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
        dismissLabel={m().common.dismissError}
        onDismiss={() => library.dismissError()}
      />
    </div>
  )
}
