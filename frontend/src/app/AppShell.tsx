import { createEffect, createMemo, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { TopBar } from '@/features/chrome/TopBar'
import { PhotoGrid } from '@/features/grid/PhotoGrid'
import { InspectorPanel } from '@/features/inspector'
import { CreateLibraryDialog } from '@/features/library/CreateLibraryDialog'
import { EmptyLibraryState } from '@/features/library/EmptyLibraryState'
import { Sidebar } from '@/features/library/Sidebar'
import { LightboxView } from '@/features/lightbox'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Banner, Toast, ToastRegion } from '@/ui'

export function AppShell() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  let topChromeEl: HTMLDivElement | undefined

  const hasPhotos = createMemo(() => library.assets().length > 0)
  const selectedAsset = createMemo(() => {
    const id = workspace.selectedAssetId()
    if (id === null) {
      return null
    }
    return library.assets().find((a) => a.id === id) ?? null
  })

  const activeLightboxAsset = createMemo(() => {
    const id = workspace.lightboxAssetId()
    if (id === null) {
      return null
    }
    return library.assets().find((a) => a.id === id) ?? null
  })

  const browseInspectorOpen = createMemo(() => hasPhotos() && workspace.browseInspectorOpen())
  const browseInspectorDesktop = createMemo(
    () => hasPhotos() && workspace.browseInspectorOpen() && !workspace.isCompactInspector(),
  )

  createEffect(
    () => library.assets(),
    (currentAssets) => {
      const selId = workspace.selectedAssetId()
      if (selId !== null && !currentAssets.some((a) => a.id === selId)) {
        workspace.setSelectedAssetId(null)
      }
      const lbId = workspace.lightboxAssetId()
      if (lbId !== null && !currentAssets.some((a) => a.id === lbId)) {
        workspace.closeLightbox()
      }
    },
  )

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

            <Banner
              items={library.activeWarnings()}
              dismissLabel="Dismiss storage warning"
              onDismiss={() => library.dismissWarnings()}
            />
          </div>

          <Show when={library.hasRoots() || library.assets().length > 0} fallback={<EmptyLibraryState />}>
            <Show
              when={library.assets().length > 0}
              fallback={
                <div
                  data-theme-surface="true"
                  style={{ 'padding-top': `${workspace.topChromeHeight() + 24}px` }}
                  class={css({
                    flex: '1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    p: '6',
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
                  <p class={css({ textStyle: 'body', color: 'fg.muted' })}>
                    {library.currentViewScanning()
                      ? 'Scanning folder contents…'
                      : 'No indexed photos in this view yet.'}
                  </p>
                </div>
              }
            >
              <PhotoGrid
                assets={library.assets()}
                thumbhashes={library.thumbhashById}
                targetRowHeight={workspace.targetRowHeight()}
                selectedAssetId={workspace.selectedAssetId()}
                showBadges={workspace.showBadges()}
                thumbEpoch={library.thumbEpoch()}
                retryFailedEpoch={library.retryFailedEpoch()}
                sidebarOpenOnDesktop={workspace.sidebarOpenOnDesktop()}
                inspectorOpenOnDesktop={browseInspectorDesktop()}
                lightboxOpen={workspace.lightboxOpen()}
                viewKey={library.viewKey()}
                topInset={workspace.topChromeHeight()}
                onTargetRowHeightChange={workspace.setTargetRowHeight}
                onRegisterDensityStepper={workspace.registerDensityStepper}
                onRegisterViewSwapHooks={workspace.registerViewSwapHooks}
                onRegisterGridBridgeHooks={workspace.registerGridBridgeHooks}
                onScrolledChange={workspace.setGridScrolled}
                onSelectAsset={workspace.setSelectedAssetId}
                onOpenLightbox={workspace.openLightbox}
              />
            </Show>
          </Show>
        </div>

        <Show when={hasPhotos()}>
          <InspectorPanel
            open={browseInspectorOpen()}
            compact={workspace.isCompactInspector()}
            mode="browse"
            asset={selectedAsset()}
            detail={(() => {
              const id = workspace.selectedAssetId()
              return id !== null ? (library.detailById[id] ?? null) : null
            })()}
            detailLoading={
              workspace.selectedAssetId() !== null && library.detailLoadingId() === workspace.selectedAssetId()
            }
            onLoadDetail={(id) => {
              void library.loadAssetDetail(id)
            }}
            onClose={() => workspace.closeBrowseInspector()}
            onSetRating={library.setAssetRating}
            onSetPickStatus={library.setAssetPickStatus}
            onUpdateTextMetadata={library.updateAssetTextMetadata}
            onUpdateExifOverride={library.updateAssetExifOverride}
          />
        </Show>
      </div>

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
            onUpdateTextMetadata={library.updateAssetTextMetadata}
            onUpdateExifOverride={library.updateAssetExifOverride}
          />
        )}
      </Show>

      <CreateLibraryDialog />

      <ToastRegion topInset={workspace.topChromeHeight()} />
      <Toast
        tone="error"
        message={library.errorNotice()}
        dismissLabel="Dismiss error"
        onDismiss={() => library.dismissError()}
      />
    </div>
  )
}
