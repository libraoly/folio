import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO } from '@/stores'
import { patchAssetThumbhashes } from '@/stores/asset-merge'
import { PhotoGrid } from '@/features/grid/photo-grid'
import { PhotoTile } from '@/features/grid/photo-tile'
import {
  installPhotoGridTestCleanup,
  makeAsset,
  parseTileXY,
  setupScrollMetrics,
} from '@tests/setup/photo-grid-helpers'
import { markThumbDecoded } from '@/lib/thumb-cache'

installPhotoGridTestCleanup()

describe('PhotoGrid thumbnail loading, caching, and scroll deferral', () => {
  it('fast-loads without mounting thumbhash or fading and preserves loaded image on thumbhash patch', () => {
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1), makeAsset(2)])

    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetIds={new Set()}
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
            selectedAssetIds={new Set()}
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
            selectedAssetIds={new Set()}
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
            selectedAssetIds={new Set()}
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
            selectedAssetIds={new Set()}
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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    expect(surface.getAttribute('data-scrolling')).toBe('false')

    const maxTileTop = () => {
      const els = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
      return els.reduce((acc, el) => Math.max(acc, parseTileXY(el).top), 0)
    }

    scrollEl.scrollTop = 150
    fireEvent.scroll(scrollEl)
    flush()
    expect(surface.getAttribute('data-scrolling')).toBe('true')
    expect(maxTileTop()).toBeGreaterThan(1200)
    const mediumTile = view.getByLabelText('IMG_1.JPG')
    expect(mediumTile.querySelector("img[alt='IMG_1.JPG']")).not.toBeNull()

    scrollEl.scrollTop = 3000
    fireEvent.scroll(scrollEl)
    flush()

    expect(surface.getAttribute('data-scrolling')).toBe('true')
    expect(maxTileTop()).toBeLessThan(3900)

    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]
    const inViewportTile = tiles.find((el) => {
      const { top } = parseTileXY(el)
      return top >= 3000 && top <= 3420
    })
    expect(inViewportTile).toBeDefined()
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).toBeNull()
    const placeholder = inViewportTile?.querySelector("img[aria-hidden='true']")
    expect(placeholder).not.toBeNull()
    expect(placeholder?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
    expect(inViewportTile?.querySelectorAll('svg')).toHaveLength(0)
    const tileFrame = inViewportTile?.querySelector("[data-tile-frame='true']") as HTMLDivElement
    expect(tileFrame.style.backgroundColor).toBe('')
    const datePill = scrollEl.querySelector("[data-fast-scroll-date='true']")
    expect(datePill?.textContent).toMatch(/^\d{4}-\d{2}$/)

    vi.advanceTimersByTime(100)
    flush()

    expect(surface.getAttribute('data-scrolling')).toBe('false')
    expect(scrollEl.querySelector("[data-fast-scroll-date='true']")).toBeNull()
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).not.toBeNull()
    expect(inViewportTile?.textContent).toContain('JPG')
  })

  it('keeps cached thumbnails visible during fast scroll without falling back to thumbhash', () => {
    vi.useFakeTimers()

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==',
    }))

    markThumbDecoded('/thumbs/60.jpg')

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
    flush()

    scrollEl.scrollTop = 3000
    fireEvent.scroll(scrollEl)
    flush()

    vi.advanceTimersByTime(100)
    flush()

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    const tiles = Array.from(surface.querySelectorAll('button[aria-label]')) as HTMLButtonElement[]

    const viewportTiles = tiles.filter((el) => {
      const y = parseTileXY(el).top
      const h = Number.parseFloat(el.style.height) || 0
      return y + h >= 3000 && y <= 3720
    })
    const overscanTiles = tiles.filter((el) => {
      const y = parseTileXY(el).top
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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
    flush()

    const firstImg = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(firstImg.getAttribute('src')).toBe('/thumbs/1.jpg')

    scrollEl.scrollTop = 4500
    fireEvent.scroll(scrollEl)
    flush()

    expect(view.queryByLabelText('IMG_1.JPG')).toBeNull()
    expect(firstImg.getAttribute('src')).toBeNull()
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
            selectedAssetIds={new Set()}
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

    setAssets((prev) => prev.map((a) => (a.id === 2 ? { ...a, status: 'online' } : a)))
    flush()

    const retriedImg2 = view.getByLabelText('IMG_2.JPG').querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement
    expect(retriedImg2).not.toBeNull()
    expect(retriedImg2.getAttribute('src')).toBe('/thumbs/2.jpg?r=1')
    expect(img3.getAttribute('src')).toBe('/thumbs/3.jpg')
    expect(img3.getAttribute('data-loaded')).toBe('true')

    setRetryEpoch(1)
    flush()

    const retriedImg1 = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(retriedImg1).not.toBeNull()
    expect(retriedImg1.getAttribute('src')).toBe('/thumbs/1.jpg?r=1')
    expect(img3.getAttribute('src')).toBe('/thumbs/3.jpg')
    expect(img3.getAttribute('data-loaded')).toBe('true')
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
            selectedAssetIds={new Set()}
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

    setDefer(true)
    flush()
    vi.advanceTimersByTime(180)
    flush()

    expect(fadeImg.getAttribute('data-fade')).toBe('false')
    expect(tileView.getByLabelText('IMG_3.JPG').querySelectorAll('img')).toHaveLength(1)
  })

  it('releases already-loaded tile image src when unmounting off-screen', () => {
    const assets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1))

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '900px', height: '420px' }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
    flush()

    const firstImg = view.getByLabelText('IMG_1.JPG').querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    Object.defineProperty(firstImg, 'complete', { configurable: true, value: true })
    Object.defineProperty(firstImg, 'naturalWidth', { configurable: true, value: 800 })
    fireEvent.load(firstImg)
    flush()

    expect(firstImg.getAttribute('data-loaded')).toBe('true')
    expect(firstImg.getAttribute('src')).toBe('/thumbs/1.jpg')

    scrollEl.scrollTop = 4500
    fireEvent.scroll(scrollEl)
    flush()

    expect(view.queryByLabelText('IMG_1.JPG')).toBeNull()
    expect(firstImg.getAttribute('src')).toBeNull()
  })
})
