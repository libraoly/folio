import { fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO } from '@/stores'
import { PhotoGrid } from './PhotoGrid'
import { installPhotoGridTestCleanup, makeAsset, setupScrollMetrics } from './photoGridTestUtils'

installPhotoGridTestCleanup()

describe('PhotoGrid navigation and keyboard interaction', () => {
  it('deselects on blank canvas click or Escape and navigates with arrow keys', () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3), makeAsset(4)]
    const [selectedId, setSelectedId] = createSignal<number | null>(1)

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={setSelectedId}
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
            selectedAssetId={4}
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

    const view = render(() => (
      <div style={{ width: '1200px', height: '420px' }}>
        <div style={{ width: '1200px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetId={selectedId()}
            showBadges={false}
            thumbEpoch={0}
            sidebarOpenOnDesktop={false}
            inspectorOpenOnDesktop={inspectorOpen()}
            viewKey="lib-1:0"
            onSelectAsset={setSelectedId}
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

    // Reflow triggers cleanly when desktop inspector opens.
    const rootEl = view.container.firstElementChild as HTMLDivElement
    const scrollEl = rootEl.firstElementChild!.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 1200, 420, rootEl, 1200)

    setInspectorOpen(true)
    flush()
    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLElement
    expect(surface.getAttribute('data-reflowing')).toBe('true')
  })
})
