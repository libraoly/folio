import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { token } from 'styled-system/tokens'
import { rgbaToThumbHash } from 'thumbhash'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO, AssetDetailDTO } from '@/platform/bindings'
import { Filmstrip } from './Filmstrip'
import { LightboxView } from './LightboxView'
import { clearPreviewCache, getSharedPreviewCache, markPreviewDecoded } from './previewCache'

function makeAsset(id: number, status = 'online', overrides: Partial<AssetDTO> = {}): AssetDTO {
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
    ...overrides,
  }
}

function makeDetail(id: number): AssetDetailDTO {
  return {
    asset: makeAsset(id),
    title: `Title ${id}`,
    caption: `Caption ${id}`,
    alt: `Alt ${id}`,
    sizeBytes: 1_048_576,
    mtimeMs: id * 1000,
    orientation: 1,
    rootLabel: 'Studio',
    rootStatus: 'online',
    exif: {},
    exifMeta: {
      colorSpace: 'sRGB',
      cameraSerial: '',
      lensSerial: '',
    },
    overrides: {},
    clearedFields: [],
    tags: [],
  }
}

afterEach(() => {
  cleanup()
  clearPreviewCache()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('LightboxView', () => {
  it('shows 800px fallback immediately, softens at 80ms, unmounts when 2560px decodes, and aborts stale preview requests', async () => {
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

    // Fallback 800px layer is present immediately and stays crisp before 80ms; ProgressRing waits 180ms.
    const fallback = view.container.querySelector("[data-lightbox-fallback='true']") as HTMLImageElement
    expect(fallback).not.toBeNull()
    expect(fallback.getAttribute('src')).toBe('/thumbs/lib/uuid-1/1/grid')
    expect(fallback.getAttribute('data-blurred')).toBe('false')
    expect(fallback.getAttribute('data-fading-out')).toBe('false')
    expect(view.queryByRole('status')).toBeNull()

    vi.advanceTimersByTime(85)
    flush()
    expect(fallback.getAttribute('data-blurred')).toBe('true')
    expect(view.queryByRole('status')).toBeNull()

    vi.advanceTimersByTime(100)
    flush()
    expect(view.getByRole('status').textContent).toContain('Loading 2560px')

    // Rapid switch from asset 1 to asset 2 cancels asset 1 preview image request.
    const firstPreviewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    flush()

    expect(activeId()).toBe(2)
    expect(firstPreviewImg.getAttribute('src')).toBeNull()

    // Fast decode (<80ms) on asset 2 swaps immediately to 2560px, unmounts 800px fallback, and hides ring.
    const secondPreviewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    Object.defineProperty(secondPreviewImg, 'naturalWidth', { configurable: true, value: 2560 })
    Object.defineProperty(secondPreviewImg, 'naturalHeight', { configurable: true, value: 1920 })
    fireEvent.load(secondPreviewImg)
    await Promise.resolve()
    flush()

    expect(secondPreviewImg.getAttribute('data-loaded')).toBe('true')
    expect(view.container.querySelector("[data-lightbox-fallback='true']")).toBeNull()
    expect(view.queryByRole('status')).toBeNull()
  })

  it('reopens already-decoded previews immediately without flashing 800px fallback', () => {
    const assets = [makeAsset(1), makeAsset(2)]
    markPreviewDecoded('/thumbs/lib/uuid-1/1/preview')

    const view = render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={1}
        thumbEpoch={0}
        chromeHidden={false}
        inspectorOpen={false}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        onSelectAsset={vi.fn()}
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

    const previewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    expect(previewImg).not.toBeNull()
    expect(previewImg.getAttribute('decoding')).toBe('sync')
    expect(previewImg.getAttribute('data-loaded')).toBe('true')
    expect(view.container.querySelector("[data-lightbox-fallback='true']")).toBeNull()
  })

  it('crossfades cold JPEG loads after 80ms and unmounts PNG fallback immediately to avoid double alpha', async () => {
    vi.useFakeTimers()
    const rgba = new Uint8Array(4 * 4 * 4).fill(180)
    const pngThumbhash = btoa(String.fromCharCode(...rgbaToThumbHash(4, 4, rgba)))
    const jpegAsset = makeAsset(1, 'online', { format: 'jpeg' })
    const pngAsset = makeAsset(2, 'online', {
      format: 'png',
      filename: 'ALPHA.PNG',
      relPath: 'ALPHA.PNG',
      thumbhash: pngThumbhash,
    })
    const [activeId, setActiveId] = createSignal(1)

    const view = render(() => (
      <LightboxView
        assets={[jpegAsset, pngAsset]}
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

    // Wait >80ms so JPEG enters blurred fallback state before 2560px finishes decoding.
    vi.advanceTimersByTime(90)
    flush()

    const fallbackBeforeLoad = view.container.querySelector("[data-lightbox-fallback='true']") as HTMLImageElement
    expect(fallbackBeforeLoad).not.toBeNull()
    expect(fallbackBeforeLoad.getAttribute('data-blurred')).toBe('true')

    const jpegPreview = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    Object.defineProperty(jpegPreview, 'naturalWidth', { configurable: true, value: 2560 })
    Object.defineProperty(jpegPreview, 'naturalHeight', { configurable: true, value: 1920 })
    fireEvent.load(jpegPreview)
    await Promise.resolve()
    flush()

    const jpegFallback = view.container.querySelector("[data-lightbox-fallback='true']") as HTMLImageElement
    expect(jpegFallback).not.toBeNull()
    expect(jpegFallback.getAttribute('data-fading-out')).toBe('true')
    expect(jpegPreview.getAttribute('data-loaded')).toBe('true')
    expect(jpegPreview.getAttribute('data-fade')).toBe('true')

    vi.advanceTimersByTime(165)
    flush()
    expect(view.container.querySelector("[data-lightbox-fallback='true']")).toBeNull()

    // Switch to PNG: wait >80ms so it enters blurred fallback, then finish decode -> fallback unmounts immediately.
    setActiveId(2)
    flush()
    vi.advanceTimersByTime(90)
    flush()

    const pngPreview = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    const frameEl = pngPreview.parentElement as HTMLDivElement
    expect(frameEl.style.backgroundImage).toContain('data:image/png;base64,')
    Object.defineProperty(pngPreview, 'naturalWidth', { configurable: true, value: 2000 })
    Object.defineProperty(pngPreview, 'naturalHeight', { configurable: true, value: 1500 })
    fireEvent.load(pngPreview)
    await Promise.resolve()
    flush()

    expect(view.container.querySelector("[data-lightbox-fallback='true']")).toBeNull()
    expect(pngPreview.getAttribute('data-loaded')).toBe('true')
    expect(frameEl.style.backgroundImage).toBe('')
  })

  it('commits fittedDimensions before open FLIP and defers neighbor predecode until open FLIP settles', () => {
    vi.useFakeTimers()
    const assets = [makeAsset(1, 'online', { width: 6000, height: 4000 }), makeAsset(2)]

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'region' ? 1280 : 1280
    })
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(708)

    const openCalls: Array<{
      width: string
      height: string
      keyframes: Keyframe[]
      anim: {
        onfinish: (() => void) | null
        oncancel: (() => void) | null
        cancel: () => void
        finished: Promise<void>
      }
    }> = []

    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement, keyframes: Keyframe[]) {
        const anim = {
          onfinish: null as (() => void) | null,
          oncancel: null as (() => void) | null,
          cancel: vi.fn(),
          finished: Promise.resolve(),
        }
        if (this.hasAttribute('data-zoomable')) {
          openCalls.push({
            width: this.style.width,
            height: this.style.height,
            keyframes,
            anim,
          })
        }
        return anim
      },
    })

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-zoomable')) {
        const w = Number.parseFloat(this.style.width) || 1280
        const h = Number.parseFloat(this.style.height) || 708
        return new DOMRect((1280 - w) / 2, (708 - h) / 2, w, h)
      }
      return new DOMRect(0, 0, 0, 0)
    })

    const predecodeSpy = vi.spyOn(getSharedPreviewCache(), 'setPredecodeTargets')
    markPreviewDecoded('/thumbs/lib/uuid-1/1/preview')

    render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={1}
        thumbEpoch={0}
        chromeHidden={false}
        inspectorOpen={false}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        getGridTileRect={() => new DOMRect(450, 130, 300, 200)}
        onSelectAsset={vi.fn()}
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

    expect(openCalls).toHaveLength(1)
    // Fitted size for 1280x708 stage (32px padding -> max 1248x676, 3:2 aspect -> 1014x676)
    expect(openCalls[0].width).toBe('1014px')
    expect(openCalls[0].height).toBe('676px')
    expect(openCalls[0].keyframes[1]).toEqual({ transform: 'translate3d(0px, 0px, 0) scale(1, 1)' })
    expect(String((openCalls[0].keyframes[0] as { transform: string }).transform)).toContain('translate3d(')

    // Neighbor predecode must wait until open FLIP finishes.
    vi.advanceTimersByTime(100)
    expect(predecodeSpy).not.toHaveBeenCalled()

    openCalls[0].anim.onfinish?.()
    expect(predecodeSpy).toHaveBeenCalledWith(['/thumbs/lib/uuid-2/1/preview'])
  })

  it('interrupts an in-flight open FLIP smoothly on Escape and disables pointer events while closing', () => {
    vi.useFakeTimers()
    const assets = [makeAsset(1, 'online', { width: 6000, height: 4000 })]
    const onClose = vi.fn()

    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1280)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(708)

    const recordedFrameAnims: Array<{ keyframes: Keyframe[] }> = []
    let midFlight = false

    Object.defineProperty(HTMLElement.prototype, 'animate', {
      configurable: true,
      writable: true,
      value: function (this: HTMLElement, keyframes: Keyframe[]) {
        const anim = {
          onfinish: null as (() => void) | null,
          oncancel: null as (() => void) | null,
          cancel: vi.fn(() => {
            midFlight = false
          }),
          finished: new Promise<void>(() => {}),
        }
        if (this.hasAttribute('data-zoomable')) {
          recordedFrameAnims.push({ keyframes })
        }
        return anim
      },
    })

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-zoomable')) {
        if (midFlight) {
          return new DOMRect(420, 110, 600, 400)
        }
        return new DOMRect(133, 16, 1014, 676)
      }
      return new DOMRect(0, 0, 0, 0)
    })

    const view = render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={1}
        thumbEpoch={0}
        chromeHidden={false}
        inspectorOpen={false}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        getGridTileRect={() => new DOMRect(450, 130, 300, 200)}
        onSelectAsset={vi.fn()}
        onClose={onClose}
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

    expect(recordedFrameAnims).toHaveLength(1)

    midFlight = true
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })

    expect(recordedFrameAnims).toHaveLength(2)
    // Close starts from mid-flight rect (600x400 vs 1014x676), not scale(1, 1).
    const closeStart = String((recordedFrameAnims[1].keyframes[0] as { transform: string }).transform)
    expect(closeStart).not.toContain('scale(1, 1)')
    const rootEl = view.container.querySelector("[data-lightbox='true']") as HTMLDivElement
    expect(rootEl.style.pointerEvents).toBe('none')

    vi.advanceTimersByTime(250)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('preserves zoom mode and preview state when props.assets updates for the same photo', async () => {
    const [assets, setAssets] = createSignal([makeAsset(1), makeAsset(2)])
    const view = render(() => (
      <LightboxView
        assets={assets()}
        activeAssetId={1}
        thumbEpoch={0}
        chromeHidden={false}
        inspectorOpen={false}
        compactInspector={false}
        detail={null}
        detailLoading={false}
        onSelectAsset={vi.fn()}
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

    const previewImg = view.container.querySelector("[data-lightbox-preview='true']") as HTMLImageElement
    Object.defineProperty(previewImg, 'naturalWidth', { configurable: true, value: 2560 })
    Object.defineProperty(previewImg, 'naturalHeight', { configurable: true, value: 1920 })
    fireEvent.load(previewImg)
    await Promise.resolve()
    flush()

    fireEvent.keyDown(window, { key: 'z', code: 'KeyZ' })
    flush()
    expect(view.getByRole('button', { name: 'Zoom to fit' }).getAttribute('aria-pressed')).toBe('true')
    expect(previewImg.getAttribute('data-loaded')).toBe('true')

    // Simulate rating update creating a new asset array and object for id 1.
    setAssets([makeAsset(1, 'online', { rating: 5 }), makeAsset(2)])
    flush()

    expect(view.getByRole('button', { name: 'Zoom to fit' }).getAttribute('aria-pressed')).toBe('true')
    expect(previewImg.getAttribute('data-loaded')).toBe('true')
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

  it('stacks Inspector Add Tag popover above Lightbox, yields Escape/Arrow keys while open, and closes when chrome hides', async () => {
    expect(Number(token('zIndex.popover'))).toBeGreaterThan(Number(token('zIndex.modal')))
    expect(Number(token('zIndex.modal'))).toBeGreaterThan(Number(token('zIndex.lightbox')))
    expect(Number(token('zIndex.lightbox'))).toBeGreaterThan(Number(token('zIndex.drawer')))

    const assets = [makeAsset(1), makeAsset(2)]
    const [activeId, setActiveId] = createSignal(1)
    const [chromeHidden, setChromeHidden] = createSignal(false)
    const onClose = vi.fn()
    const onGetSelectionTags = vi.fn(async () => [])
    const onBatchUpdateTags = vi.fn(async () => null)

    const view = render(() => (
      <LightboxView
        assets={assets}
        activeAssetId={activeId()}
        thumbEpoch={0}
        chromeHidden={chromeHidden()}
        inspectorOpen={true}
        compactInspector={false}
        detail={makeDetail(activeId())}
        detailLoading={false}
        allTags={[{ id: 1, name: '京都', assetCount: 1 }]}
        onSelectAsset={setActiveId}
        onClose={onClose}
        onToggleChrome={() => setChromeHidden((prev) => !prev)}
        onToggleInspector={vi.fn()}
        onCloseInspector={vi.fn()}
        onLoadDetail={vi.fn()}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onGetSelectionTags={onGetSelectionTags}
        onBatchUpdateTags={onBatchUpdateTags}
        onUpdateTextMetadata={vi.fn(async () => true)}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()

    // Click Add Tag -> Popover portals into body above Lightbox.
    fireEvent.click(view.getByRole('button', { name: 'Add Tag' }))
    flush()
    const tagInput = await waitFor(() => {
      const el = document.body.querySelector("input[aria-label='Filter or create tag']") as HTMLInputElement | null
      expect(el).toBeTruthy()
      return el!
    })
    const popoverDialog = document.body.querySelector("[role='dialog']:not([data-lightbox='true'])")
    expect(popoverDialog).toBeTruthy()
    expect(popoverDialog?.contains(tagInput)).toBe(true)

    // While popover is open, ArrowRight and Escape do not navigate or close Lightbox.
    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    flush()
    expect(activeId()).toBe(1)

    fireEvent.keyDown(tagInput, { key: 'Escape', code: 'Escape' })
    fireEvent.keyUp(tagInput, { key: 'Escape', code: 'Escape' })
    flush()
    await waitFor(() => expect(document.body.querySelector("input[aria-label='Filter or create tag']")).toBeNull())
    expect(onClose).not.toHaveBeenCalled()

    // Re-open, move focus onto a tag option button, and press Escape -> closes only popover.
    fireEvent.click(view.getByRole('button', { name: 'Add Tag' }))
    flush()
    await waitFor(() => expect(document.body.querySelector("input[aria-label='Filter or create tag']")).toBeTruthy())
    const optionBtn = document.body.querySelector("[role='option']") as HTMLButtonElement
    expect(optionBtn).toBeTruthy()
    optionBtn.focus()
    fireEvent.keyDown(optionBtn, { key: 'Escape', code: 'Escape' })
    fireEvent.keyUp(optionBtn, { key: 'Escape', code: 'Escape' })
    flush()
    await waitFor(() => expect(document.body.querySelector("input[aria-label='Filter or create tag']")).toBeNull())
    expect(onClose).not.toHaveBeenCalled()

    // Re-open and hide Lightbox chrome -> disabled Inspector automatically closes popover.
    fireEvent.click(view.getByRole('button', { name: 'Add Tag' }))
    flush()
    await waitFor(() => expect(document.body.querySelector("input[aria-label='Filter or create tag']")).toBeTruthy())
    setChromeHidden(true)
    flush()
    await waitFor(() => expect(document.body.querySelector("input[aria-label='Filter or create tag']")).toBeNull())

    // Show chrome again and verify Escape closes Lightbox once no overlay sits above it.
    setChromeHidden(false)
    flush()
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('Filmstrip', () => {
  it('scrolls with behavior auto on mount and viewport resize, and smooth only on active asset change', () => {
    const assets = Array.from({ length: 30 }, (_, i) => makeAsset(i + 1))
    const [activeId, setActiveId] = createSignal(15)
    let mockWidth = 1280
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => mockWidth)

    const scrollCalls: Array<{ left?: number; behavior?: ScrollBehavior }> = []
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      writable: true,
      value: vi.fn((opts: ScrollToOptions) => {
        scrollCalls.push({ left: opts.left, behavior: opts.behavior })
      }),
    })

    const resizeCallbacks: ResizeObserverCallback[] = []
    const origRO = globalThis.ResizeObserver
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallbacks.push(cb)
        }
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )

    try {
      const view = render(() => (
        <Filmstrip assets={assets} activeAssetId={activeId()} thumbEpoch={0} onSelectAsset={setActiveId} />
      ))
      flush()

      expect(scrollCalls.length).toBeGreaterThanOrEqual(1)
      expect(scrollCalls.every((c) => c.behavior === 'auto')).toBe(true)

      scrollCalls.length = 0
      mockWidth = 980
      const region = view.getByRole('region', { name: 'Filmstrip' })
      for (const cb of resizeCallbacks) {
        cb([{ target: region } as unknown as ResizeObserverEntry], {} as ResizeObserver)
      }
      flush()

      expect(scrollCalls).toHaveLength(1)
      expect(scrollCalls[0].behavior).toBe('auto')

      scrollCalls.length = 0
      setActiveId(16)
      flush()

      expect(scrollCalls).toHaveLength(1)
      expect(scrollCalls[0].behavior).toBe('smooth')
    } finally {
      vi.stubGlobal('ResizeObserver', origRO)
    }
  })
})
