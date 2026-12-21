import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, createStore, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO, ViewSwapHooks } from '@/stores'
import { patchAssetThumbhashes } from '@/stores/assetMerge'
import { clearThumbCache, markThumbDecoded } from './thumbCache'
import { PhotoGrid } from './PhotoGrid'
import { PhotoTile } from './PhotoTile'

function makeAsset(id: number, width = 3000, height = 2000): AssetDTO {
  return {
    id,
    uuid: `asset-${id}`,
    rootId: 1,
    filename: `IMG_${id}.JPG`,
    relPath: `IMG_${id}.JPG`,
    format: 'jpeg',
    width,
    height,
    capturedAt: 1700000000 + id,
    rating: 0,
    pickStatus: 'none',
    status: 'online',
    rev: 1,
    thumbhash: '',
    thumbUrl: `/thumbs/${id}.jpg`,
    previewUrl: `/thumbs/${id}_preview.jpg`,
  }
}

afterEach(() => {
  clearThumbCache()
  vi.useRealTimers()
  cleanup()
})

describe('PhotoGrid sidebar reflow and view swap transitions', () => {
  it('preserves tile DOM identity and enables reflow animation when sidebar toggles on desktop', () => {
    vi.useFakeTimers()

    const assets = [makeAsset(1), makeAsset(2), makeAsset(3)]
    const [sidebarOpen, setSidebarOpen] = createSignal(true)

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={sidebarOpen()}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(rootEl, 'clientWidth', { configurable: true, value: 1120 })
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 720 })

    const beforeTile = view.getByLabelText('IMG_1.JPG')
    expect(beforeTile.getAttribute('data-reflow')).toBe('false')
    expect(beforeTile.getAttribute('data-enter')).toBe('false')

    setSidebarOpen(false)
    flush()

    const afterTile = view.getByLabelText('IMG_1.JPG')
    expect(afterTile).toBe(beforeTile)
    expect(afterTile.getAttribute('data-reflow')).toBe('true')
    expect(afterTile.getAttribute('data-enter')).toBe('false')

    vi.advanceTimersByTime(260)
    flush()
    expect(afterTile.getAttribute('data-reflow')).toBe('false')
    expect(afterTile.getAttribute('data-enter')).toBe('false')
  })

  it('animates shared tile glide and new tile fade when switching sidebar views', () => {
    vi.useFakeTimers()

    const shared = makeAsset(10)
    const oldOnly = makeAsset(11)
    const newOnly = makeAsset(12)

    const [viewKey, setViewKey] = createSignal('lib-1:0')
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([shared, oldOnly])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={viewKey()}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const sharedBefore = view.getByLabelText('IMG_10.JPG')
    expect(sharedBefore.getAttribute('data-reflow')).toBe('false')
    expect(sharedBefore.getAttribute('data-enter')).toBe('false')

    setViewKey('lib-1:2')
    setAssets([newOnly, shared])
    flush()

    const sharedAfter = view.getByLabelText('IMG_10.JPG')
    const enteredTile = view.getByLabelText('IMG_12.JPG')
    expect(sharedAfter).toBe(sharedBefore)
    expect(sharedAfter.getAttribute('data-reflow')).toBe('true')
    expect(sharedAfter.getAttribute('data-enter')).toBe('true')
    expect(enteredTile.getAttribute('data-reflow')).toBe('true')
    expect(enteredTile.getAttribute('data-enter')).toBe('true')

    vi.advanceTimersByTime(260)
    flush()
    expect(sharedAfter.getAttribute('data-reflow')).toBe('false')
    expect(sharedAfter.getAttribute('data-enter')).toBe('false')
    expect(enteredTile.getAttribute('data-reflow')).toBe('false')
    expect(enteredTile.getAttribute('data-enter')).toBe('false')
  })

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
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 720 })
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
    Object.defineProperty(rootEl, 'clientWidth', { configurable: true, value: 1120 })
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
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
    // Next assets update triggers pendingViewSwap
    scrollEl.scrollTop = 0
    fireEvent.scroll(scrollEl)
    flush()
    expect(onScrolledChange).toHaveBeenLastCalledWith(false)
  })

  it('fast-loads without mounting thumbhash or fading and preserves loaded image on thumbhash patch', () => {
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1), makeAsset(2)])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const tile = view.getByLabelText('IMG_1.JPG')
    const mainImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(mainImg).not.toBeNull()
    expect(mainImg.getAttribute('loading')).toBe('eager')
    expect(mainImg.getAttribute('data-loaded')).toBe('false')
    expect(mainImg.getAttribute('data-fade')).toBe('false')
    expect(tile.querySelectorAll('img')).toHaveLength(1)

    fireEvent.load(mainImg)
    flush()
    expect(mainImg.getAttribute('data-loaded')).toBe('true')
    expect(mainImg.getAttribute('data-fade')).toBe('false')
    expect(mainImg.getAttribute('decoding')).toBe('sync')
    expect(tile.querySelectorAll('img')).toHaveLength(1)

    setAssets((prev) => patchAssetThumbhashes(prev, [{ id: 1, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }]))
    flush()

    const tileAfter = view.getByLabelText('IMG_1.JPG')
    expect(tileAfter).toBe(tile)
    const imgs = tileAfter.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0]).toBe(mainImg)
    expect(mainImg.getAttribute('data-loaded')).toBe('true')
  })

  it('mounts cached thumbnails directly as loaded without thumbhash or fade', () => {
    const asset = {
      ...makeAsset(1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }
    const [viewKey, setViewKey] = createSignal('lib-1:0')
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([asset])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={viewKey()}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const firstImg = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    fireEvent.load(firstImg)
    flush()

    // Unmount tile on view switch, then switch back to trigger remount.
    setViewKey('lib-1:1')
    setAssets([makeAsset(2)])
    flush()
    expect(view.queryByLabelText('IMG_1.JPG')).toBeNull()

    setViewKey('lib-1:0')
    setAssets([asset])
    flush()

    const remountedTile = view.getByLabelText('IMG_1.JPG')
    const imgs = remountedTile.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0].getAttribute('data-loaded')).toBe('true')
    expect(imgs[0].getAttribute('data-fade')).toBe('false')
    expect(imgs[0].getAttribute('decoding')).toBe('sync')
  })

  it('reveals thumbhash after grace period, patches in place, and crossfades smoothly', () => {
    vi.useFakeTimers()

    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1)])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const tile = view.getByLabelText('IMG_1.JPG')
    const mainImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement

    vi.advanceTimersByTime(48)
    flush()
    expect(mainImg.getAttribute('data-fade')).toBe('true')
    expect(mainImg.getAttribute('data-loaded')).toBe('false')

    setAssets((prev) => patchAssetThumbhashes(prev, [{ id: 1, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }]))
    flush()

    expect(view.getByLabelText('IMG_1.JPG')).toBe(tile)
    const placeholderImgs = tile.querySelectorAll('img')
    expect(placeholderImgs).toHaveLength(2)
    expect(placeholderImgs[0].getAttribute('aria-hidden')).toBe('true')
    expect(placeholderImgs[0].getAttribute('decoding')).toBe('sync')
    expect(placeholderImgs[0].getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(placeholderImgs[1]).toBe(mainImg)

    fireEvent.load(mainImg)
    flush()
    expect(mainImg.getAttribute('data-loaded')).toBe('true')
    expect(mainImg.getAttribute('data-fade')).toBe('true')
    expect(tile.querySelectorAll('img')).toHaveLength(2)

    vi.advanceTimersByTime(180)
    flush()
    expect(mainImg.getAttribute('data-loaded')).toBe('true')
    expect(mainImg.getAttribute('data-fade')).toBe('false')
    expect(tile.querySelectorAll('img')).toHaveLength(1)
  })

  it('evicts failed thumbnails with thumbhash fallback and resets cache on thumbEpoch bump', () => {
    const asset = {
      ...makeAsset(1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }
    const [thumbEpoch, setThumbEpoch] = createSignal(0)

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[asset]}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={thumbEpoch()}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const tile = view.getByLabelText('IMG_1.JPG')
    const mainImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    fireEvent.load(mainImg)
    flush()
    expect(mainImg.getAttribute('data-loaded')).toBe('true')

    fireEvent.error(mainImg)
    flush()
    expect(tile.querySelector("img[alt='IMG_1.JPG']")).toBeNull()
    const fallbackImgs = tile.querySelectorAll('img')
    expect(fallbackImgs).toHaveLength(1)
    expect(fallbackImgs[0].getAttribute('aria-hidden')).toBe('true')

    setThumbEpoch(1)
    flush()
    const reloadedImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(reloadedImg).not.toBeNull()
    expect(reloadedImg.getAttribute('src')).toBe('/thumbs/1.jpg?v=1')
    expect(reloadedImg.getAttribute('data-loaded')).toBe('false')
  })

  it('reveals ThumbHash placeholder after 48ms on thumbEpoch bump and retryFailedEpoch bump', () => {
    vi.useFakeTimers()

    const asset: AssetDTO = {
      ...makeAsset(1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }
    const [thumbEpoch, setThumbEpoch] = createSignal(0)
    const [retryFailedEpoch, setRetryFailedEpoch] = createSignal(0)

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[asset]}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={thumbEpoch()}
            retryFailedEpoch={retryFailedEpoch()}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const tile = view.getByLabelText('IMG_1.JPG')
    const initialImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    fireEvent.load(initialImg)
    flush()
    expect(initialImg.getAttribute('data-loaded')).toBe('true')
    expect(tile.querySelector("img[aria-hidden='true']")).toBeNull()

    // Bumping thumbEpoch on an already-loaded (instant) tile must enter pending and reveal placeholder after 48ms.
    setThumbEpoch(1)
    flush()
    expect(tile.querySelector("img[aria-hidden='true']")).toBeNull()
    vi.advanceTimersByTime(48)
    flush()

    expect(tile.querySelector("img[aria-hidden='true']")).not.toBeNull()
    const reloadedImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(reloadedImg.getAttribute('data-fade')).toBe('true')

    // Simulate failure, then retry via retryFailedEpoch: 48ms placeholder timer must run again.
    fireEvent.error(reloadedImg)
    flush()
    expect(tile.querySelector("img[alt='IMG_1.JPG']")).toBeNull()

    setRetryFailedEpoch(1)
    flush()
    expect(tile.querySelector("img[aria-hidden='true']")).toBeNull()
    const retriedImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(retriedImg).not.toBeNull()
    expect(retriedImg.getAttribute('data-loaded')).toBe('false')
    vi.advanceTimersByTime(48)
    flush()
    expect(tile.querySelector("img[aria-hidden='true']")).not.toBeNull()
    expect(retriedImg.getAttribute('data-fade')).toBe('true')
  })

  it('uses inverted-U overscan and defers cold loads on fast scroll, then settles', () => {
    vi.useFakeTimers()

    // 120 assets (~40 rows of 3 at 900px width, ~206px row height -> ~8240px total height).
    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }))

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    expect(surface.getAttribute('data-scrolling')).toBe('false')

    const maxTileTop = () => {
      const els = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
      return els.reduce((acc, el) => {
        const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/)
        return m ? Math.max(acc, Number(m[1])) : acc
      }, 0)
    }

    // Medium scroll (150px / 100ms = 1500 px/s) expands leading overscan to 1100px while keeping main <img>.
    scrollEl.scrollTop = 150
    fireEvent.scroll(scrollEl)
    flush()
    expect(surface.getAttribute('data-scrolling')).toBe('true')
    expect(maxTileTop()).toBeGreaterThan(1200)
    const mediumTile = view.getByLabelText('IMG_1.JPG')
    expect(mediumTile.querySelector("img[alt='IMG_1.JPG']")).not.toBeNull()

    // Ultra-fast jump contracts DOM window tightly around viewport and shows ThumbHash while deferring cold <img>.
    scrollEl.scrollTop = 3000
    fireEvent.scroll(scrollEl)
    flush()

    expect(surface.getAttribute('data-scrolling')).toBe('true')
    expect(maxTileTop()).toBeLessThan(3900)

    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const inViewportTile = tiles.find((el) => {
      const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/)
      const y = m ? Number(m[1]) : 0
      return y >= 3000 && y <= 3420
    })
    expect(inViewportTile).toBeDefined()
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).toBeNull()
    const placeholder = inViewportTile?.querySelector("img[aria-hidden='true']")
    expect(placeholder).not.toBeNull()
    expect(placeholder?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(inViewportTile?.querySelectorAll('svg')).toHaveLength(0)
    const tileFrame = inViewportTile?.querySelector("[data-tile-frame='true']") as HTMLDivElement
    expect(tileFrame.style.backgroundColor).toBe('')

    // After 100ms scroll settle, data-scrolling clears and in-viewport tiles mount cold <img> and badge.
    vi.advanceTimersByTime(100)
    flush()

    expect(surface.getAttribute('data-scrolling')).toBe('false')
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).not.toBeNull()
    expect(inViewportTile?.textContent).toContain('JPG')
  })

  it('omits tile check indicator SVG on hover or selection in S1', () => {
    const [selectedId, setSelectedId] = createSignal<number | null>(null)
    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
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

    const tile = view.getByLabelText('IMG_1.JPG')
    expect(tile.querySelector('svg')).toBeNull()

    fireEvent.pointerEnter(tile, { pointerType: 'mouse' })
    flush()
    expect(tile.querySelector('svg')).toBeNull()

    setSelectedId(1)
    flush()
    expect(tile.querySelector('svg')).toBeNull()
  })

  it('keeps cached thumbnails visible during fast scroll without falling back to thumbhash', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }))

    // Pre-populate decoded pool for asset #60 (around y ~ 4000px).
    markThumbDecoded('/thumbs/60.jpg')

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    scrollEl.scrollTop = 3600
    fireEvent.scroll(scrollEl)
    flush()

    const cachedTile = view.getByLabelText('IMG_60.JPG')
    const imgs = cachedTile.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0].getAttribute('alt')).toBe('IMG_60.JPG')
    expect(imgs[0].getAttribute('data-loaded')).toBe('true')
    expect(imgs[0].getAttribute('decoding')).toBe('sync')
  })

  it('renders all four optical corner ticks only on the selected tile', () => {
    const [selectedId, setSelectedId] = createSignal<number | null>(1)
    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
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

    const selectedTile = view.getByLabelText('IMG_1.JPG')
    const unselectedTile = view.getByLabelText('IMG_2.JPG')

    const overlay = selectedTile.querySelector("[data-selection-overlay='true']")
    expect(overlay).not.toBeNull()
    const ticks = Array.from(overlay!.querySelectorAll('[data-corner-tick]')).map((el) =>
      el.getAttribute('data-corner-tick'),
    )
    expect(ticks).toEqual(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
    expect(unselectedTile.querySelector("[data-selection-overlay='true']")).toBeNull()
  })

  it('prioritizes in-viewport cold loads after fast scroll stop before activating overscan tiles', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }))

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    scrollEl.scrollTop = 3000
    fireEvent.scroll(scrollEl)
    flush()

    vi.advanceTimersByTime(100)
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const tileY = (el: HTMLButtonElement) => {
      const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/)
      return m ? Number(m[1]) : 0
    }

    const viewportTiles = tiles.filter((el) => {
      const y = tileY(el)
      const h = Number.parseFloat(el.style.height) || 0
      return y + h >= 3000 && y <= 3720
    })
    const overscanTiles = tiles.filter((el) => {
      const y = tileY(el)
      const h = Number.parseFloat(el.style.height) || 0
      return y + h < 3000 || y > 3720
    })

    expect(viewportTiles.length).toBeGreaterThan(0)
    expect(overscanTiles.length).toBeGreaterThan(0)

    for (const el of viewportTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).not.toBeNull()
    }
    for (const el of overscanTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).toBeNull()
    }

    for (const el of viewportTiles) {
      const img = el.querySelector("img[alt^='IMG_']") as HTMLImageElement
      fireEvent.load(img)
    }
    flush()

    for (const el of overscanTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).not.toBeNull()
    }
  })

  it('aborts pending cold image loads when tiles unmount during scroll', () => {
    const assets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1))

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    const firstImg = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(firstImg.getAttribute('src')).toBe('/thumbs/1.jpg')

    scrollEl.scrollTop = 4500
    fireEvent.scroll(scrollEl)
    flush()

    expect(view.queryByLabelText('IMG_1.JPG')).toBeNull()
    expect(firstImg.getAttribute('src')).toBeNull()
  })

  it('mounts fresh tile DOM nodes when switching libraries with overlapping numeric IDs', () => {
    const [viewKey, setViewKey] = createSignal('lib-1:0')
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([
      { ...makeAsset(1), uuid: 'lib1-uuid-1', thumbUrl: '/thumbs/lib1/1/1/grid' },
    ])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={viewKey()}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const beforeTile = view.getByLabelText('IMG_1.JPG')

    setViewKey('lib-2:0')
    setAssets([{ ...makeAsset(1), uuid: 'lib2-uuid-1', thumbUrl: '/thumbs/lib2/1/1/grid' }])
    flush()

    const afterTile = view.getByLabelText('IMG_1.JPG')
    expect(afterTile).not.toBe(beforeTile)
    const img = afterTile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/thumbs/lib2/1/1/grid')
  })

  it('retries failed tiles on retryFailedEpoch and missing-to-online transition without clearing healthy tiles', () => {
    const [retryEpoch, setRetryEpoch] = createSignal(0)
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([
      makeAsset(1),
      { ...makeAsset(2), status: 'missing' },
      makeAsset(3),
    ])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            retryFailedEpoch={retryEpoch()}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const img1 = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    const img2 = view.getByLabelText('IMG_2.JPG').querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement
    const img3 = view.getByLabelText('IMG_3.JPG').querySelector("img[alt='IMG_3.JPG']") as HTMLImageElement

    fireEvent.load(img3)
    fireEvent.error(img1)
    fireEvent.error(img2)
    flush()

    expect(view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']")).toBeNull()
    expect(view.getByLabelText('IMG_2.JPG').querySelector("img[alt='IMG_2.JPG']")).toBeNull()

    // Missing -> online transition retries IMG_2 without touching IMG_1 or healthy IMG_3.
    setAssets((prev) => prev.map((a) => (a.id === 2 ? { ...a, status: 'online' } : a)))
    flush()

    const retriedImg2 = view.getByLabelText('IMG_2.JPG').querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement
    expect(retriedImg2).not.toBeNull()
    expect(retriedImg2.getAttribute('src')).toBe('/thumbs/2.jpg?r=1')
    expect(img3.getAttribute('src')).toBe('/thumbs/3.jpg')
    expect(img3.getAttribute('data-loaded')).toBe('true')

    // retryFailedEpoch bump retries remaining failed IMG_1 without touching healthy IMG_3.
    setRetryEpoch(1)
    flush()

    const retriedImg1 = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(retriedImg1).not.toBeNull()
    expect(retriedImg1.getAttribute('src')).toBe('/thumbs/1.jpg?r=1')
    expect(img3.getAttribute('src')).toBe('/thumbs/3.jpg')
    expect(img3.getAttribute('data-loaded')).toBe('true')
  })

  it('preserves scrollTop when appState updates leave viewKey unchanged before thumbhash patches, while still resetting on real view changes', () => {
    vi.useFakeTimers()

    const initialAssets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1))
    const [appState, setAppState] = createSignal({ libraryUuid: 'lib-1', prewarmCompleted: 0 })
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>(initialAssets)
    const onScrolledChange = vi.fn()

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={`${appState().libraryUuid}:0`}
            onScrolledChange={onScrolledChange}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    scrollEl.scrollTop = 2400
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)

    // Mimic onPrewarmChanged replacing appState without changing library UUID or selectedRootId.
    setAppState({ libraryUuid: 'lib-1', prewarmCompleted: 1 })
    flush()

    // Followed by folio:thumbhashes-updated patching assets in the current view.
    setAssets((prev) => patchAssetThumbhashes(prev, [{ id: 45, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }]))
    flush()

    expect(scrollEl.scrollTop).toBe(2400)
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)
    const midTile = view.getByLabelText('IMG_45.JPG')
    expect(midTile.getAttribute('data-enter')).toBe('false')
    expect(midTile.getAttribute('data-reflow')).toBe('false')

    // Switching to another library still resets scrollTop to 0 and triggers swap entrance.
    setAppState({ libraryUuid: 'lib-2', prewarmCompleted: 1 })
    setAssets([
      { ...makeAsset(200), uuid: 'lib2-uuid-200', thumbUrl: '/thumbs/lib2/200.jpg' },
      ...initialAssets.slice(0, 5),
    ])
    flush()

    expect(scrollEl.scrollTop).toBe(0)
    expect(onScrolledChange).toHaveBeenLastCalledWith(false)
    expect(view.getByLabelText('IMG_200.JPG').getAttribute('data-enter')).toBe('true')
  })

  it('does not retry failed online tiles, reset placeholder timers, or cancel settle fade timers on thumbhash or defer updates', () => {
    vi.useFakeTimers()

    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1), makeAsset(2)])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const tile1 = view.getByLabelText('IMG_1.JPG')
    const img1 = tile1.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    fireEvent.error(img1)
    flush()
    expect(tile1.querySelector("img[alt='IMG_1.JPG']")).toBeNull()

    vi.advanceTimersByTime(20)
    flush()

    setAssets((prev) =>
      patchAssetThumbhashes(prev, [
        { id: 1, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' },
        { id: 2, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' },
      ]),
    )
    flush()

    // Failed online tile 1 stays failed; pending tile 2 preserves its remaining 28ms grace timer.
    expect(tile1.querySelector("img[alt='IMG_1.JPG']")).toBeNull()
    vi.advanceTimersByTime(28)
    flush()

    const tile2 = view.getByLabelText('IMG_2.JPG')
    const img2 = tile2.querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement
    expect(img2.getAttribute('data-fade')).toBe('true')
    expect(tile2.querySelectorAll('img')).toHaveLength(2)
    cleanup()

    const [defer, setDefer] = createSignal(false)
    const tileView = render(() => (
      <PhotoTile
        asset={{ ...makeAsset(3), thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }}
        left={0}
        top={0}
        width={200}
        height={150}
        animateReflow={false}
        animateEnter={false}
        selected={false}
        showBadges={false}
        thumbEpoch={0}
        deferColdLoad={defer()}
        onSelect={vi.fn()}
      />
    ))

    vi.advanceTimersByTime(48)
    flush()
    const fadeImg = tileView.getByLabelText('IMG_3.JPG').querySelector("img[alt='IMG_3.JPG']") as HTMLImageElement
    fireEvent.load(fadeImg)
    flush()
    expect(fadeImg.getAttribute('data-fade')).toBe('true')
    expect(tileView.getByLabelText('IMG_3.JPG').querySelectorAll('img')).toHaveLength(2)

    // Toggling deferColdLoad mid-fade must not cancel the 180ms settleFadeTimer.
    setDefer(true)
    flush()
    vi.advanceTimersByTime(180)
    flush()

    expect(fadeImg.getAttribute('data-fade')).toBe('false')
    expect(tileView.getByLabelText('IMG_3.JPG').querySelectorAll('img')).toHaveLength(1)
  })
})

describe('PhotoGrid density zoom, scroll anchoring, and WAAPI FLIP', () => {
  const parseTileXY = (el: HTMLElement) => {
    const m = el.style.transform.match(/translate(?:3d)?\(([-\d.]+)px,\s*([-\d.]+)px/)
    return {
      left: m ? Number(m[1]) : 0,
      top: m ? Number(m[2]) : 0,
    }
  }

  it('steps density past dead zones, toggles reflow attributes, and stops cleanly at visual bounds', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 30 }, (_, i) => makeAsset(i + 1, 3000, 2000))
    const [targetRowHeight, setTargetRowHeight] = createSignal(220)
    let stepper: ((dir: -1 | 1) => void) | null = null

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={targetRowHeight()}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onTargetRowHeightChange={setTargetRowHeight}
            onRegisterDensityStepper={(fn) => {
              stepper = fn
            }}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 720 })
    flush()

    expect(stepper).not.toBeNull()
    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    const tile1 = view.getByLabelText('IMG_1.JPG')
    expect(tile1.getAttribute('data-reflow')).toBe('false')
    expect(surface.getAttribute('data-reflowing')).toBe('false')

    // At 900px width, steps 220 (3 cols) -> 290 (2 cols) -> 420 (1 col), then hits visual ceiling.
    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(290)
    expect(tile1.getAttribute('data-reflow')).toBe('true')
    expect(surface.getAttribute('data-reflowing')).toBe('true')

    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(420)

    // Pressing +1 again at the 1-column visual ceiling is a no-op with zero hidden debt.
    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(420)

    // Pressing -1 responds immediately on the very first press.
    stepper!(-1)
    flush()
    expect(targetRowHeight()).toBe(290)

    vi.advanceTimersByTime(260)
    flush()
    expect(tile1.getAttribute('data-reflow')).toBe('false')
    expect(surface.getAttribute('data-reflowing')).toBe('false')
  })

  it('anchors scroll position on density zoom and preserves reflow across programmatic scroll events', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1, 3000, 2000),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }))
    const [targetRowHeight, setTargetRowHeight] = createSignal(220)
    let stepper: ((dir: -1 | 1) => void) | null = null

    const view = render(() => (
      <div style={{ width: '1280px', height: '420px' }}>
        <div style={{ width: '1060px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={targetRowHeight()}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onTargetRowHeightChange={setTargetRowHeight}
            onRegisterDensityStepper={(fn) => {
              stepper = fn
            }}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 1060 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 1060 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    scrollEl.scrollTop = 2400
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    expect(surface.getAttribute('data-scrolling')).toBe('false')

    const midY = 2400 + 210
    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const anchorTile = tiles.find((el) => {
      const { top } = parseTileXY(el)
      const h = Number.parseFloat(el.style.height) || 0
      return top <= midY && top + h >= midY
    })!
    expect(anchorTile).toBeDefined()
    const anchorLabel = anchorTile.getAttribute('aria-label')!
    const oldOffset = parseTileXY(anchorTile).top - 2400

    stepper!(-1)
    flush()

    const afterOut = view.getByLabelText(anchorLabel)
    expect(afterOut).toBe(anchorTile)
    const newOffsetOut = parseTileXY(afterOut).top - scrollEl.scrollTop
    expect(Math.abs(newOffsetOut - oldOffset)).toBeLessThanOrEqual(1)
    expect(afterOut.getAttribute('data-reflow')).toBe('true')
    expect(surface.getAttribute('data-reflowing')).toBe('true')

    // Firing the async browser scroll event for the programmatic scrollTop must not cancel reflow or trigger fast-scroll mode.
    fireEvent.scroll(scrollEl)
    flush()
    expect(afterOut.getAttribute('data-reflow')).toBe('true')
    expect(surface.getAttribute('data-reflowing')).toBe('true')
    expect(surface.getAttribute('data-scrolling')).toBe('false')
    expect(afterOut.textContent).toContain('JPG')

    const nextMidY = scrollEl.scrollTop + 210
    const nextTiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const nextAnchorTile = nextTiles.find((el) => {
      const { top } = parseTileXY(el)
      const h = Number.parseFloat(el.style.height) || 0
      return top <= nextMidY && top + h >= nextMidY
    })!
    expect(nextAnchorTile).toBeDefined()
    const nextAnchorLabel = nextAnchorTile.getAttribute('aria-label')!
    const prevInOffset = parseTileXY(nextAnchorTile).top - scrollEl.scrollTop

    stepper!(1)
    flush()
    const afterIn = view.getByLabelText(nextAnchorLabel)
    expect(afterIn).toBe(nextAnchorTile)
    const newOffsetIn = parseTileXY(afterIn).top - scrollEl.scrollTop
    expect(Math.abs(newOffsetIn - prevInOffset)).toBeLessThanOrEqual(1)
  })

  it('prioritizes visible selected tile for scroll anchoring and pins top when scrollTop is 0', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1, 3000, 2000))
    const [targetRowHeight, setTargetRowHeight] = createSignal(220)
    const [selectedId, setSelectedId] = createSignal<number | null>(null)
    let stepper: ((dir: -1 | 1) => void) | null = null

    const view = render(() => (
      <div style={{ width: '1280px', height: '420px' }}>
        <div style={{ width: '1060px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={targetRowHeight()}
            selectedAssetId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onTargetRowHeightChange={setTargetRowHeight}
            onRegisterDensityStepper={(fn) => {
              stepper = fn
            }}
            onSelectAsset={setSelectedId}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 1060 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 1060 })
    Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
    flush()

    // At scrollTop = 0 without visible selection, zoom keeps scrollTop = 0.
    stepper!(1)
    flush()
    expect(scrollEl.scrollTop).toBe(0)
    stepper!(-1)
    flush()
    expect(scrollEl.scrollTop).toBe(0)

    // Scroll to 2400 and select a tile near the top edge of the viewport (not midpoint).
    scrollEl.scrollTop = 2400
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const topVisibleTile = tiles.find((el) => {
      const { top } = parseTileXY(el)
      return top >= 2380 && top <= 2460
    })!
    expect(topVisibleTile).toBeDefined()
    const label = topVisibleTile.getAttribute('aria-label')!
    const id = Number(label.match(/IMG_(\d+)/)?.[1])
    setSelectedId(id)
    flush()

    const oldSelectedOffset = parseTileXY(topVisibleTile).top - 2400
    stepper!(-1)
    flush()

    const afterSelected = view.getByLabelText(label)
    const newSelectedOffset = parseTileXY(afterSelected).top - scrollEl.scrollTop
    expect(Math.abs(newSelectedOffset - oldSelectedOffset)).toBeLessThanOrEqual(1)
  })

  it('drives compositor-only WAAPI FLIP animations, interrupts mid-flight, cancels on user scroll, and respects reduced motion', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 30 }, (_, i) => ({
      ...makeAsset(i + 1, 3000, 2000),
      pickStatus: i === 8 ? ('reject' as const) : ('none' as const),
    }))
    const [targetRowHeight, setTargetRowHeight] = createSignal(220)
    let stepper: ((dir: -1 | 1) => void) | null = null

    const animRecords: Array<{
      el: HTMLElement
      keyframes: Keyframe[]
      options: KeyframeAnimationOptions
      cancel: ReturnType<typeof vi.fn>
    }> = []

    const animateSpy = vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (
      this: HTMLElement,
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ) {
      const cancel = vi.fn()
      const anim = {
        cancel,
        finished: Promise.resolve(),
        onfinish: null,
        oncancel: null,
      } as unknown as Animation
      animRecords.push({
        el: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === 'object' && options ? options : {},
        cancel,
      })
      return anim
    })

    try {
      const view = render(() => (
        <div style={{ width: '1120px', height: '420px' }}>
          <div style={{ width: '900px', height: '420px' }}>
            <PhotoGrid
              assets={assets}
              targetRowHeight={targetRowHeight()}
              selectedAssetId={null}
              showBadges={false}
              thumbEpoch={0}
              sidebarOpenOnDesktop={true}
              viewKey="lib-1:0"
              onTargetRowHeightChange={setTargetRowHeight}
              onRegisterDensityStepper={(fn) => {
                stepper = fn
              }}
              onSelectAsset={vi.fn()}
            />
          </div>
        </div>
      ))

      const rootEl = view.container.firstElementChild as HTMLDivElement
      const gridOuter = rootEl.firstElementChild as HTMLDivElement
      const scrollEl = gridOuter.firstElementChild as HTMLDivElement
      Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 900 })
      Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 900 })
      Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
      flush()

      scrollEl.getBoundingClientRect = () =>
        ({
          left: 0,
          top: 0,
          width: 900,
          height: 420,
          right: 900,
          bottom: 420,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect

      // Return current style geometry for each tile button unless overridden for mid-flight check.
      const midFlightOverride = new Map<HTMLElement, DOMRect>()
      const installTileRects = () => {
        const btns = Array.from(scrollEl.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
        for (const btn of btns) {
          btn.getBoundingClientRect = () => {
            const ov = midFlightOverride.get(btn)
            if (ov) {
              return ov
            }
            const { left, top } = parseTileXY(btn)
            const w = Number.parseFloat(btn.style.width) || 0
            const h = Number.parseFloat(btn.style.height) || 0
            return {
              left,
              top: top - scrollEl.scrollTop,
              width: w,
              height: h,
              right: left + w,
              bottom: top - scrollEl.scrollTop + h,
              x: left,
              y: top - scrollEl.scrollTop,
              toJSON: () => ({}),
            } as DOMRect
          }
        }
      }

      installTileRects()
      animRecords.length = 0

      // Step 1: zoom in (220 -> 343). Verify compositor-only transform keyframes.
      stepper!(1)
      flush()

      const tile2 = view.getByLabelText('IMG_2.JPG')
      const tile2Anim1 = animRecords.find((r) => r.el === tile2)
      expect(tile2Anim1).toBeDefined()
      expect(tile2Anim1!.keyframes).toHaveLength(2)
      expect(Object.keys(tile2Anim1!.keyframes[0])).toEqual(['transform'])
      expect(String(tile2Anim1!.keyframes[0].transform)).toMatch(
        /^translate3d\([-\d.]+px,\s*[-\d.]+px,\s*0\) scale\([-\d.]+,\s*[-\d.]+\)$/,
      )
      expect(String(tile2Anim1!.keyframes[1].transform)).toMatch(
        /^translate3d\([-\d.]+px,\s*[-\d.]+px,\s*0\) scale\(1,\s*1\)$/,
      )
      expect(tile2Anim1!.options).toEqual({
        duration: 220,
        easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
        fill: 'none',
      })

      // Step 2: interrupt mid-flight with a mocked interpolated rect on IMG_2.JPG.
      midFlightOverride.set(tile2, {
        left: 250,
        top: 60,
        width: 400,
        height: 266,
        right: 650,
        bottom: 326,
        x: 250,
        y: 60,
        toJSON: () => ({}),
      } as DOMRect)

      const firstBatchCount = animRecords.length
      stepper!(-1)
      flush()

      // Prior animation must have been canceled AFTER reading the mid-flight rect.
      expect(tile2Anim1!.cancel).toHaveBeenCalledTimes(1)
      const tile2Anim2 = animRecords.slice(firstBatchCount).find((r) => r.el === tile2)
      expect(tile2Anim2).toBeDefined()
      expect(String(tile2Anim2!.keyframes[0].transform)).toContain('translate3d(250px, 60px, 0)')
      midFlightOverride.clear()

      // Step 3: user scroll cancels active WAAPI animations.
      const secondBatch = animRecords.slice(firstBatchCount)
      scrollEl.scrollTop = 90
      fireEvent.scroll(scrollEl)
      flush()
      for (const rec of secondBatch) {
        expect(rec.cancel).toHaveBeenCalled()
      }

      // Step 4: zooming out from 290px (2 cols) to 192px (3 cols) brings previously unmounted rejected tile #9 into the 420px viewport with opacity 0 -> 0.42.
      scrollEl.scrollTop = 0
      fireEvent.scroll(scrollEl)
      flush()
      vi.advanceTimersByTime(100)
      flush()

      stepper!(1)
      flush()
      vi.advanceTimersByTime(260)
      flush()
      installTileRects()
      animRecords.length = 0
      expect(view.queryByLabelText('IMG_9.JPG')).toBeNull()

      stepper!(-1)
      flush()
      const tile9 = view.getByLabelText('IMG_9.JPG')
      const tile9Anim = animRecords.find((r) => r.el === tile9)
      expect(tile9Anim).toBeDefined()
      expect(tile9Anim!.keyframes).toEqual([{ opacity: 0 }, { opacity: 0.42 }])
      expect(tile9Anim!.options).toEqual({
        duration: 160,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
        fill: 'none',
      })

      // Step 5: prefers-reduced-motion: reduce skips WAAPI el.animate while preserving density step.
      vi.advanceTimersByTime(260)
      flush()
      const origMatchMedia = window.matchMedia
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
      try {
        animRecords.length = 0
        const prevH = targetRowHeight()
        stepper!(1)
        flush()
        expect(targetRowHeight()).toBeGreaterThan(prevH)
        expect(animRecords).toHaveLength(0)
      } finally {
        window.matchMedia = origMatchMedia
      }
    } finally {
      animateSpy.mockRestore()
    }
  })
})

describe('PhotoGrid reactivity and predecode gating regressions', () => {
  it('patches only the targeted tile placeholder when thumbhashes store updates', () => {
    vi.useFakeTimers()

    const assets = [makeAsset(1), makeAsset(2)]
    const [thumbhashes, setThumbhashes] = createStore<Record<number, string>>({})

    const view = render(() => (
      <div style={{ width: '900px', height: '720px' }}>
        <PhotoGrid
          assets={assets}
          thumbhashes={thumbhashes}
          targetRowHeight={220}
          selectedAssetId={null}
          showBadges={false}
          thumbEpoch={0}
          sidebarOpenOnDesktop={false}
          viewKey="lib-1:0"
          onSelectAsset={vi.fn()}
        />
      </div>
    ))
    flush()

    vi.advanceTimersByTime(48)
    flush()

    const tile1 = view.getByLabelText('IMG_1.JPG')
    const tile2 = view.getByLabelText('IMG_2.JPG')
    expect(tile1.querySelector("img[aria-hidden='true']")).toBeNull()
    expect(tile2.querySelector("img[aria-hidden='true']")).toBeNull()

    setThumbhashes((draft) => {
      draft[1] = '1QcSHQRnh493V4dIh4eHh1h4eA=='
    })
    flush()

    expect(tile1.querySelector("img[aria-hidden='true']")).not.toBeNull()
    expect(tile2.querySelector("img[aria-hidden='true']")).toBeNull()
  })

  it('updates only previously and newly selected tiles on selection changes', () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3)]
    const [selectedId, setSelectedId] = createSignal<number | null>(1)

    const view = render(() => (
      <div style={{ width: '900px', height: '720px' }}>
        <PhotoGrid
          assets={assets}
          targetRowHeight={220}
          selectedAssetId={selectedId()}
          showBadges={false}
          thumbEpoch={0}
          sidebarOpenOnDesktop={false}
          viewKey="lib-1:0"
          onSelectAsset={vi.fn()}
        />
      </div>
    ))
    flush()

    const tile1 = view.getByLabelText('IMG_1.JPG')
    const tile2 = view.getByLabelText('IMG_2.JPG')
    const tile3 = view.getByLabelText('IMG_3.JPG')

    expect(tile1.getAttribute('data-selected')).toBe('true')
    expect(tile2.getAttribute('data-selected')).toBe('false')
    expect(tile3.getAttribute('data-selected')).toBe('false')

    setSelectedId(3)
    flush()

    expect(tile1.getAttribute('data-selected')).toBe('false')
    expect(tile1.querySelector("[data-selection-overlay='true']")).toBeNull()
    expect(tile2.getAttribute('data-selected')).toBe('false')
    expect(tile3.getAttribute('data-selected')).toBe('true')
    expect(tile3.querySelector("[data-selection-overlay='true']")).not.toBeNull()
  })

  it('gates predecode image allocation while fast-scrolling', () => {
    vi.useFakeTimers()

    const OrigImage = globalThis.Image
    let constructedImages = 0
    class CountingImage extends OrigImage {
      constructor() {
        super()
        constructedImages += 1
      }
    }
    vi.stubGlobal('Image', CountingImage)

    try {
      const assets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1))
      for (const a of assets) {
        markThumbDecoded(a.thumbUrl)
      }

      const view = render(() => (
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={false}
            thumbEpoch={0}
            sidebarOpenOnDesktop={false}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      ))
      flush()

      const surface = view.container.querySelector("[data-grid-surface='true']") as HTMLElement
      const scrollEl = surface.parentElement as HTMLDivElement
      Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: 420 })
      flush()

      // First jump activates fast-scroll mode; predecodeEnabled flips to false and stops predecode Image allocations.
      scrollEl.scrollTop = 1000
      fireEvent.scroll(scrollEl)
      flush()
      const countAfterFastEnter = constructedImages

      vi.advanceTimersByTime(10)
      scrollEl.scrollTop = 2400
      fireEvent.scroll(scrollEl)
      flush()

      expect(constructedImages).toBe(countAfterFastEnter)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('supports registered viewSwapHooks prepare and cancel around asset updates', () => {
    vi.useFakeTimers()

    const [assets, setAssets] = createSignal([makeAsset(1)])
    let hooks: ViewSwapHooks | null = null

    const view = render(() => (
      <div style={{ width: '900px', height: '420px' }}>
        <PhotoGrid
          assets={assets()}
          targetRowHeight={220}
          selectedAssetId={null}
          showBadges={false}
          thumbEpoch={0}
          sidebarOpenOnDesktop={false}
          viewKey="lib-1:0"
          onRegisterViewSwapHooks={(next) => {
            hooks = next
          }}
          onSelectAsset={vi.fn()}
        />
      </div>
    ))
    flush()
    expect(hooks).not.toBeNull()

    // Prepare then cancel must prevent swap mode when assets update later.
    hooks!.prepare()
    hooks!.cancel()
    setAssets([makeAsset(2)])
    flush()
    expect(view.getByLabelText('IMG_2.JPG').getAttribute('data-enter')).toBe('false')

    // Prepare without cancel activates swap mode on asset replacement.
    hooks!.prepare()
    setAssets([makeAsset(3)])
    flush()
    expect(view.getByLabelText('IMG_3.JPG').getAttribute('data-enter')).toBe('true')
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
    Object.defineProperty(rootEl, 'clientWidth', { configurable: true, value: 1200 })
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: 1200 })
    Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: 1200 })

    setInspectorOpen(true)
    flush()
    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLElement
    expect(surface.getAttribute('data-reflowing')).toBe('true')
  })
})
