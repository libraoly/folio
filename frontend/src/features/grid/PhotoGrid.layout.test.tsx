import { fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { GridScrollBookmark } from '@/lib/filter'
import type { AssetDTO, GridBridgeHooks, ViewSwapHooks } from '@/stores'
import { patchAssetThumbhashes } from '@/stores/assetMerge'
import { PhotoGrid } from './PhotoGrid'
import { installPhotoGridTestCleanup, makeAsset, parseTileXY, setupScrollMetrics } from './photoGridTestUtils'

installPhotoGridTestCleanup()

describe('PhotoGrid layout, view swaps, scroll anchoring, and WAAPI FLIP', () => {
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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 720, rootEl, 1120)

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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 420)
    flush()

    scrollEl.scrollTop = 2400
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)

    setAppState({ libraryUuid: 'lib-1', prewarmCompleted: 1 })
    flush()

    setAssets((prev) => patchAssetThumbhashes(prev, [{ id: 45, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }]))
    flush()

    expect(scrollEl.scrollTop).toBe(2400)
    expect(onScrolledChange).toHaveBeenLastCalledWith(true)
    const midTile = view.getByLabelText('IMG_45.JPG')
    expect(midTile.getAttribute('data-enter')).toBe('false')
    expect(midTile.getAttribute('data-reflow')).toBe('false')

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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 900, 720)
    flush()

    expect(stepper).not.toBeNull()
    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement
    const tile1 = view.getByLabelText('IMG_1.JPG')
    expect(tile1.getAttribute('data-reflow')).toBe('false')
    expect(surface.getAttribute('data-reflowing')).toBe('false')

    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(290)
    expect(tile1.getAttribute('data-reflow')).toBe('true')
    expect(surface.getAttribute('data-reflowing')).toBe('true')

    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(420)

    stepper!(1)
    flush()
    expect(targetRowHeight()).toBe(420)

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
            selectedAssetIds={new Set()}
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
    setupScrollMetrics(scrollEl, 1060, 420)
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
            selectedAssetIds={selectedId() === null ? new Set() : new Set([selectedId()!])}
            primarySelectedId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onTargetRowHeightChange={setTargetRowHeight}
            onRegisterDensityStepper={(fn) => {
              stepper = fn
            }}
            onSelectAsset={(id) => setSelectedId(id)}
          />
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 1060, 420)
    flush()

    stepper!(1)
    flush()
    expect(scrollEl.scrollTop).toBe(0)
    stepper!(-1)
    flush()
    expect(scrollEl.scrollTop).toBe(0)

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
              selectedAssetIds={new Set()}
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
      setupScrollMetrics(scrollEl, 900, 420)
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

      expect(tile2Anim1!.cancel).toHaveBeenCalledTimes(1)
      const tile2Anim2 = animRecords.slice(firstBatchCount).find((r) => r.el === tile2)
      expect(tile2Anim2).toBeDefined()
      expect(String(tile2Anim2!.keyframes[0].transform)).toContain('translate3d(250px, 60px, 0)')
      midFlightOverride.clear()

      const secondBatch = animRecords.slice(firstBatchCount)
      scrollEl.scrollTop = 90
      fireEvent.scroll(scrollEl)
      flush()
      for (const rec of secondBatch) {
        expect(rec.cancel).toHaveBeenCalled()
      }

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

  it('supports registered viewSwapHooks prepare and cancel around asset updates', () => {
    vi.useFakeTimers()

    const [assets, setAssets] = createSignal([makeAsset(1)])
    let hooks: ViewSwapHooks | null = null

    const view = render(() => (
      <div style={{ width: '900px', height: '420px' }}>
        <PhotoGrid
          assets={assets()}
          targetRowHeight={220}
          selectedAssetIds={new Set()}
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

    hooks!.prepare()
    hooks!.cancel()
    setAssets([makeAsset(2)])
    flush()
    expect(view.getByLabelText('IMG_2.JPG').getAttribute('data-enter')).toBe('false')

    hooks!.prepare()
    setAssets([makeAsset(3)])
    flush()
    expect(view.getByLabelText('IMG_3.JPG').getAttribute('data-enter')).toBe('true')
  })

  it('anchors visible tile on filter change, clamps cleanly when no visible tile survives, and restores exact scroll position when cleared (including after 0-result unmount)', () => {
    vi.useFakeTimers()

    const initialAssets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1, 3000, 2000))
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>(initialAssets)
    const [mounted, setMounted] = createSignal(true)
    let bridge: GridBridgeHooks | null = null
    let pendingMountRestore: GridScrollBookmark | null = null

    const view = render(() => (
      <div style={{ width: '1120px', height: '420px' }}>
        <div style={{ width: '1060px', height: '420px' }}>
          {mounted() && (
            <PhotoGrid
              assets={assets()}
              targetRowHeight={220}
              selectedAssetIds={new Set()}
              showBadges={false}
              thumbEpoch={0}
              sidebarOpenOnDesktop={true}
              viewKey="lib-1:all"
              onRegisterGridBridgeHooks={(hooks) => {
                bridge = hooks
              }}
              consumePendingMountScrollRestore={() => {
                const next = pendingMountRestore
                pendingMountRestore = null
                return next
              }}
              onSelectAsset={vi.fn()}
            />
          )}
        </div>
      </div>
    ))

    const rootEl = view.container.firstElementChild as HTMLDivElement
    const gridOuter = rootEl.firstElementChild as HTMLDivElement
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(scrollEl, 1060, 420)
    flush()

    scrollEl.scrollTop = 2400
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()

    const bookmark = bridge!.captureScrollBookmark()
    expect(bookmark.scrollTop).toBe(2400)
    expect(bookmark.anchorUuid).toBeTruthy()

    // 1. Filter down to a subset containing the bookmarked anchor tile -> keeps anchor tile at same viewport offset.
    const anchorLabel = `IMG_${bookmark.anchorUuid!.replace('asset-', '')}.JPG`
    const anchorEl = view.getByLabelText(anchorLabel) as HTMLButtonElement
    const beforeOffset = parseTileXY(anchorEl).top - 2400

    bridge!.prepareFilterTransition({ mode: 'anchor', prevScrollTop: 0, visibleAnchors: [] })
    const anchorIdx = initialAssets.findIndex((a) => a.uuid === bookmark.anchorUuid)
    const survivingSubset = initialAssets.slice(Math.max(0, anchorIdx - 24), Math.min(120, anchorIdx + 24))
    setAssets(survivingSubset)
    flush()

    const afterAnchorEl = view.getByLabelText(anchorLabel)
    const afterOffset = parseTileXY(afterAnchorEl).top - scrollEl.scrollTop
    expect(Math.abs(afterOffset - beforeOffset)).toBeLessThanOrEqual(1)

    // 2. Filter down to items with NO previously visible tiles -> stays near prevScrollTop without jumping to 0 when tall enough.
    scrollEl.scrollTop = 900
    fireEvent.scroll(scrollEl)
    flush()
    vi.advanceTimersByTime(100)
    flush()
    bridge!.prepareFilterTransition({ mode: 'anchor', prevScrollTop: 0, visibleAnchors: [] })
    setAssets(initialAssets.slice(60, 96))
    flush()
    expect(scrollEl.scrollTop).toBe(900)

    // 3. Simulate 0-result unmount, then restoring full catalog via consumePendingMountScrollRestore -> lands back at bookmark!
    setMounted(false)
    flush()
    pendingMountRestore = bookmark
    setAssets(initialAssets)
    setMounted(true)
    flush()

    const remountedScrollEl = gridOuter.firstElementChild as HTMLDivElement
    setupScrollMetrics(remountedScrollEl, 1060, 420)
    expect(Math.abs(remountedScrollEl.scrollTop - 2400)).toBeLessThanOrEqual(60)
  })
})
