import { fireEvent, render } from '@solidjs/testing-library'
import { createSignal, createStore, flush, Show } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO } from '@/stores'
import { PhotoGrid } from '@/features/grid/photo-grid'
import { tileCheckClass } from '@/features/grid/photo-tile.styles'
import { installPhotoGridTestCleanup, makeAsset, parseTileXY } from '@tests/setup/photo-grid-helpers'
import { markThumbDecoded } from '@/lib/thumb-cache'

installPhotoGridTestCleanup()

describe('PhotoGrid reactivity, tile DOM isolation, and predecode gating', () => {
  it('omits tile check indicator SVG on hover or selection in S1', () => {
    const [selectedId, setSelectedId] = createSignal<number | null>(null)
    const selectedSet = () => {
      const id = selectedId()
      return id === null ? new Set<number>() : new Set([id])
    }
    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
            targetRowHeight={220}
            selectedAssetIds={selectedSet()}
            primarySelectedId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={(id) => setSelectedId(id)}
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

  it('renders all four optical corner ticks only on selected tiles', () => {
    const [selectedIds, setSelectedIds] = createSignal<ReadonlySet<number>>(new Set([1]))
    const view = render(() => (
      <div style={{ width: '1120px', height: '720px' }}>
        <div style={{ width: '900px', height: '720px' }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
            targetRowHeight={220}
            selectedAssetIds={selectedIds()}
            primarySelectedId={1}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ))

    const selectedTile = view.getByLabelText('IMG_1.JPG')
    const unselectedTile = view.getByLabelText('IMG_2.JPG')

    const overlay = selectedTile.querySelector("[data-selection-overlay='true']")
    expect(overlay).not.toBeNull()
    expect(selectedTile.getAttribute('data-selected')).toBe('true')
    expect(selectedTile.getAttribute('data-multi-active')).toBe('false')
    expect(tileCheckClass).toContain("button[data-multi-active='true'][data-selected='true']")
    expect(tileCheckClass).not.toMatch(/\[button\[data-selected='true'\]_/)
    expect(tileCheckClass).not.toContain(':hover')
    const ticks = Array.from(overlay?.querySelectorAll('[data-corner-tick]') ?? []).map((el) =>
      el.getAttribute('data-corner-tick'),
    )
    expect(ticks).toEqual(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
    expect(unselectedTile.querySelector("[data-selection-overlay='true']")).toBeNull()

    setSelectedIds(new Set([1, 2]))
    flush()
    expect(selectedTile.getAttribute('data-multi-active')).toBe('true')
    expect(unselectedTile.getAttribute('data-multi-active')).toBe('true')
    expect(unselectedTile.getAttribute('data-selected')).toBe('true')
    expect(unselectedTile.querySelector('svg')).toBeNull()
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

    const beforeTile = view.getByLabelText('IMG_1.JPG')

    setViewKey('lib-2:0')
    setAssets([{ ...makeAsset(1), uuid: 'lib2-uuid-1', thumbUrl: '/thumbs/lib2/1/1/grid' }])
    flush()

    const afterTile = view.getByLabelText('IMG_1.JPG')
    expect(afterTile).not.toBe(beforeTile)
    const img = afterTile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/thumbs/lib2/1/1/grid')
  })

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
          selectedAssetIds={new Set()}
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
    const selectedSet = () => {
      const id = selectedId()
      return id === null ? new Set<number>() : new Set([id])
    }

    const view = render(() => (
      <div style={{ width: '900px', height: '720px' }}>
        <PhotoGrid
          assets={assets}
          targetRowHeight={220}
          selectedAssetIds={selectedSet()}
          primarySelectedId={selectedId()}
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
            selectedAssetIds={new Set()}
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

  it('resolves Show-wrapped header once, preserves instance across updates, and unmounts cleanly on null', () => {
    let mountCount = 0
    let unmountCount = 0

    function ProbeHeader(props: { data: { id: number; itemCount: number } }) {
      mountCount += 1
      return (
        <div
          data-probe-header="true"
          ref={() => {
            return () => {
              unmountCount += 1
            }
          }}
        >
          {props.data.id}:{props.data.itemCount}
        </div>
      )
    }

    const [headerData, setHeaderData] = createSignal<{ id: number; itemCount: number } | null>({
      id: 1,
      itemCount: 3,
    })

    const view = render(() => (
      <div style={{ width: '900px', height: '720px' }}>
        <PhotoGrid
          assets={[makeAsset(1)]}
          targetRowHeight={220}
          selectedAssetIds={new Set()}
          showBadges={false}
          thumbEpoch={0}
          sidebarOpenOnDesktop={false}
          viewKey="lib-1:c:1"
          header={<Show when={headerData()}>{(data) => <ProbeHeader data={data()} />}</Show>}
          headerHeightEstimate={headerData() ? 88 : 0}
          onSelectAsset={vi.fn()}
        />
      </div>
    ))
    flush()

    expect(mountCount).toBe(1)
    expect(unmountCount).toBe(0)
    const firstNode = view.container.querySelector("[data-probe-header='true']")
    expect(firstNode?.textContent).toBe('1:3')
    expect(parseTileXY(view.getByLabelText('IMG_1.JPG')).top).toBe(100)

    setHeaderData({ id: 1, itemCount: 5 })
    flush()
    expect(mountCount).toBe(1)
    expect(view.container.querySelector("[data-probe-header='true']")).toBe(firstNode)
    expect(firstNode?.textContent).toBe('1:5')

    setHeaderData(null)
    flush()
    expect(view.container.querySelector("[data-probe-header='true']")).toBeNull()
    expect(parseTileXY(view.getByLabelText('IMG_1.JPG')).top).toBe(12)

    setHeaderData({ id: 2, itemCount: 7 })
    flush()
    expect(mountCount).toBe(2)
    expect(view.container.querySelector("[data-probe-header='true']")?.textContent).toBe('2:7')
    expect(parseTileXY(view.getByLabelText('IMG_1.JPG')).top).toBe(100)

    setHeaderData(null)
    flush()
    expect(view.container.querySelector("[data-probe-header='true']")).toBeNull()
    expect(parseTileXY(view.getByLabelText('IMG_1.JPG')).top).toBe(12)

    // Also verify starting from null -> non-null -> null.
    const [lateData, setLateData] = createSignal<{ id: number; itemCount: number } | null>(null)
    const lateView = render(() => (
      <div style={{ width: '900px', height: '720px' }}>
        <PhotoGrid
          assets={[makeAsset(2)]}
          targetRowHeight={220}
          selectedAssetIds={new Set()}
          showBadges={false}
          thumbEpoch={0}
          sidebarOpenOnDesktop={false}
          viewKey="lib-1:all"
          header={<Show when={lateData()}>{(data) => <ProbeHeader data={data()} />}</Show>}
          headerHeightEstimate={lateData() ? 88 : 0}
          onSelectAsset={vi.fn()}
        />
      </div>
    ))
    flush()
    expect(lateView.container.querySelector("[data-probe-header='true']")).toBeNull()
    expect(parseTileXY(lateView.getByLabelText('IMG_2.JPG')).top).toBe(12)

    setLateData({ id: 3, itemCount: 9 })
    flush()
    expect(mountCount).toBe(3)
    expect(lateView.container.querySelector("[data-probe-header='true']")?.textContent).toBe('3:9')
    expect(parseTileXY(lateView.getByLabelText('IMG_2.JPG')).top).toBe(100)

    setLateData(null)
    flush()
    expect(lateView.container.querySelector("[data-probe-header='true']")).toBeNull()
    expect(parseTileXY(lateView.getByLabelText('IMG_2.JPG')).top).toBe(12)
  })
})
