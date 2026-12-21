import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO } from '@/platform/bindings'
import { LightboxView } from './LightboxView'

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
    width: 4000,
    height: 3000,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: id * 1000,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('LightboxView', () => {
  it('shows 800px fallback immediately, unmounts it when 2560px loads, and aborts stale preview requests on rapid navigation', () => {
    vi.useFakeTimers()
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3)]
    const [activeId, setActiveId] = createSignal(1)

    const view = render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={activeId()}
        thumbEpoch={0}
        chromeHidden={false}
        inspectorOpen={false}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        onSelectAsset={setActiveId}
        onClose={vi.fn()}
        onToggleChrome={vi.fn()}
        onToggleInspector={vi.fn()}
        onCloseInspector={vi.fn()}
        onLoadDetail={vi.fn()}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onUpdateTextMetadata={vi.fn(async () => true)}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()

    // Fallback 800px layer is present immediately and ProgressRing waits 180ms.
    const fallback = view.container.querySelector("[data-lightbox-fallback='true']") as HTMLImageElement
    expect(fallback).not.toBeNull()
    expect(fallback.getAttribute('src')).toBe('/thumbs/lib/uuid-1/1/grid')
    expect(view.queryByRole('status')).toBeNull()

    vi.advanceTimersByTime(185)
    flush()
    expect(view.getByRole('status').textContent).toContain('Loading 2560px')

    // Rapid switch from asset 1 to asset 2 cancels asset 1 preview image request.
    const firstPreviewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    flush()

    expect(activeId()).toBe(2)
    expect(firstPreviewImg.getAttribute('src')).toBeNull()

    // Finish loading asset 2's 2560px preview -> unmounts 800px fallback and hides ring.
    const secondPreviewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    Object.defineProperty(secondPreviewImg, 'naturalWidth', { configurable: true, value: 2560 })
    Object.defineProperty(secondPreviewImg, 'naturalHeight', { configurable: true, value: 1920 })
    fireEvent.load(secondPreviewImg)
    flush()

    expect(view.container.querySelector("[data-lightbox-fallback='true']")).toBeNull()
    expect(view.queryByRole('status')).toBeNull()
  })

  it('handles Tab chrome toggle in 0ms, Z zoom toggle, Filmstrip selection, and Esc close', () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3)]
    const [activeId, setActiveId] = createSignal(2)
    const [chromeHidden, setChromeHidden] = createSignal(false)
    const onClose = vi.fn()
    const ensureGridAssetVisible = vi.fn()

    const view = render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={activeId()}
        thumbEpoch={0}
        chromeHidden={chromeHidden()}
        inspectorOpen={true}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        ensureGridAssetVisible={ensureGridAssetVisible}
        onSelectAsset={setActiveId}
        onClose={onClose}
        onToggleChrome={() => setChromeHidden((prev) => !prev)}
        onToggleInspector={vi.fn()}
        onCloseInspector={vi.fn()}
        onLoadDetail={vi.fn()}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onUpdateTextMetadata={vi.fn(async () => true)}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()

    const topBar = view.container.querySelector('header') as HTMLElement
    const filmstrip = view.getByRole('region', { name: 'Filmstrip' })
    const inspectorPanel = view.container.querySelector("[aria-label='Inspector']") as HTMLElement
    expect(topBar.getAttribute('data-hidden')).toBe('false')
    expect(filmstrip.getAttribute('data-hidden')).toBe('false')
    expect(inspectorPanel.getAttribute('data-open')).toBe('true')

    // Tab hides top bar, filmstrip, and inspector at 0ms, and ArrowRight keeps them hidden.
    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab' })
    flush()
    expect(chromeHidden()).toBe(true)
    expect(topBar.getAttribute('data-hidden')).toBe('true')
    expect(filmstrip.getAttribute('data-hidden')).toBe('true')
    expect(inspectorPanel.getAttribute('data-open')).toBe('false')
    expect(inspectorPanel.getAttribute('data-instant')).toBe('true')

    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    flush()
    expect(activeId()).toBe(3)
    expect(chromeHidden()).toBe(true)
    expect(topBar.getAttribute('data-hidden')).toBe('true')
    expect(filmstrip.getAttribute('data-hidden')).toBe('true')
    expect(inspectorPanel.getAttribute('data-open')).toBe('false')

    fireEvent.keyDown(window, { key: 'Tab', code: 'Tab' })
    flush()
    expect(chromeHidden()).toBe(false)
    expect(inspectorPanel.getAttribute('data-open')).toBe('true')

    // Step back to asset 2 for zoom/filmstrip checks below.
    fireEvent.keyDown(window, { key: 'ArrowLeft', code: 'ArrowLeft' })
    flush()
    expect(activeId()).toBe(2)

    // KeyZ toggles Fit <-> 100% zoom state.
    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ' })
    flush()
    expect(view.getByRole('button', { name: 'Zoom to fit' }).getAttribute('aria-pressed')).toBe('true')

    // Clicking a Filmstrip frame selects that photo.
    fireEvent.click(filmstrip.querySelector("button[aria-label='IMG_3.JPG']") as HTMLButtonElement)
    flush()
    expect(activeId()).toBe(3)

    // Escape closes Lightbox and asks Grid to keep the active asset visible.
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    expect(ensureGridAssetVisible).toHaveBeenCalledWith(3)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
