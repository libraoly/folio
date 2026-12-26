import { render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { describe, expect, it, vi } from 'vite-plus/test'
import { PhotoGrid } from '@/features/grid/photo-grid'
import {
  installPhotoGridTestCleanup,
  makeAsset,
  parseTileXY,
  setupScrollMetrics,
} from '@tests/setup/photo-grid-helpers'

installPhotoGridTestCleanup()

function dispatchPointer(
  target: EventTarget,
  type: string,
  opts: { clientX: number; clientY: number; pointerId?: number; button?: number },
) {
  const ev = new PointerEvent(type, {
    clientX: opts.clientX,
    clientY: opts.clientY,
    pointerId: opts.pointerId ?? 1,
    button: opts.button ?? 0,
    isPrimary: true,
    bubbles: true,
    cancelable: true,
  })
  target.dispatchEvent(ev)
  return ev
}

describe('PhotoGrid drag-and-drop reordering', () => {
  it('commits reordered asset IDs on drag drop, cancels cleanly on Esc, and ignores drag when disabled', () => {
    const a1 = makeAsset(1, 1200, 800)
    const a2 = makeAsset(2, 1200, 800)
    const a3 = makeAsset(3, 1200, 800)
    const [assets, setAssets] = createSignal([a1, a2, a3])
    const [selectedIds, setSelectedIds] = createSignal<ReadonlySet<number>>(new Set([1]))
    const [canReorder, setCanReorder] = createSignal(true)
    const reorders: number[][] = []
    const draggingStates: boolean[] = []

    const { container } = render(() => (
      <PhotoGrid
        assets={assets()}
        targetRowHeight={220}
        selectedAssetIds={selectedIds()}
        primarySelectedId={1}
        showBadges={false}
        thumbEpoch={0}
        sidebarOpenOnDesktop={false}
        viewKey="lib:c:10"
        canReorder={canReorder()}
        onReorderAssets={(ids) => {
          reorders.push(ids)
          const byId = new Map(assets().map((a) => [a.id, a]))
          setAssets(
            ids.flatMap((id) => {
              const found = byId.get(id)
              return found ? [found] : []
            }),
          )
        }}
        onDraggingChange={(d) => draggingStates.push(d)}
        onSelectAsset={(id) => setSelectedIds(id ? new Set([id]) : new Set())}
      />
    ))

    const scrollEl = container.querySelector("[data-grid-surface='true']")?.parentElement as HTMLDivElement
    expect(scrollEl).toBeTruthy()
    setupScrollMetrics(scrollEl, 900, 720)
    scrollEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 900, bottom: 720, width: 900, height: 720, x: 0, y: 0, toJSON: () => {} }) as DOMRect

    // Trigger ResizeObserver equivalent by dispatching resize on scrollEl.
    const tile1 = container.querySelector("[data-asset-id='1']") as HTMLButtonElement
    const tile3 = container.querySelector("[data-asset-id='3']") as HTMLButtonElement
    const p1 = parseTileXY(tile1)
    const p3 = parseTileXY(tile3)
    const w3 = Number.parseFloat(tile3.style.width)

    tile1.getBoundingClientRect = () =>
      ({ left: p1.left, top: p1.top, right: p1.left + 200, bottom: p1.top + 160, width: 200, height: 160 }) as DOMRect

    // 1. Movement under 6px does not activate drag.
    dispatchPointer(tile1, 'pointerdown', { clientX: p1.left + 20, clientY: p1.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p1.left + 22, clientY: p1.top + 21 })
    dispatchPointer(window, 'pointerup', { clientX: p1.left + 22, clientY: p1.top + 21 })
    flush()
    expect(reorders).toHaveLength(0)
    expect(draggingStates).toHaveLength(0)

    // 2. Drag tile 1 past tile 3's midpoint and release -> commits [2, 3, 1].
    dispatchPointer(tile1, 'pointerdown', { clientX: p1.left + 20, clientY: p1.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p1.left + 40, clientY: p1.top + 20 })
    flush()
    expect(document.querySelector("[data-drag-ghost='true']")).toBeTruthy()
    expect(draggingStates).toEqual([true])

    dispatchPointer(window, 'pointermove', { clientX: p3.left + w3 * 0.85, clientY: p3.top + 20 })
    flush()
    dispatchPointer(window, 'pointerup', { clientX: p3.left + w3 * 0.85, clientY: p3.top + 20 })
    flush()

    expect(reorders).toEqual([[2, 3, 1]])
    expect(assets().map((a) => a.id)).toEqual([2, 3, 1])
    expect(document.querySelector("[data-drag-ghost='true']")).toBeNull()
    expect(draggingStates).toEqual([true, false])

    // 3. Drag tile 2 past tile 1 then press Escape -> restores [2, 3, 1] with zero commit and keeps selection.
    const tile2After = container.querySelector("[data-asset-id='2']") as HTMLButtonElement
    const p2After = parseTileXY(tile2After)
    tile2After.getBoundingClientRect = () =>
      ({
        left: p2After.left,
        top: p2After.top,
        right: p2After.left + 200,
        bottom: p2After.top + 160,
        width: 200,
        height: 160,
      }) as DOMRect

    const tile1After = container.querySelector("[data-asset-id='1']") as HTMLButtonElement
    const p1After = parseTileXY(tile1After)
    const w1After = Number.parseFloat(tile1After.style.width)

    setSelectedIds(new Set([2]))
    flush()
    dispatchPointer(tile2After, 'pointerdown', { clientX: p2After.left + 20, clientY: p2After.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p2After.left + 40, clientY: p2After.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p1After.left + w1After * 0.85, clientY: p1After.top + 20 })
    flush()

    const escEv = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
    window.dispatchEvent(escEv)
    flush()

    expect(reorders).toHaveLength(1)
    expect(assets().map((a) => a.id)).toEqual([2, 3, 1])
    expect(selectedIds().has(2)).toBe(true)
    expect(document.querySelector("[data-drag-ghost='true']")).toBeNull()

    // 4. Drag disabled when canReorder=false.
    setCanReorder(false)
    flush()
    dispatchPointer(tile2After, 'pointerdown', { clientX: p2After.left + 20, clientY: p2After.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p1After.left + w1After * 0.85, clientY: p1After.top + 20 })
    flush()
    expect(document.querySelector("[data-drag-ghost='true']")).toBeNull()
    vi.restoreAllMocks()
  })

  it('moves a multi-selected block together with count badge on the drag ghost', () => {
    const a1 = makeAsset(1, 1200, 800)
    const a2 = makeAsset(2, 1200, 800)
    const a3 = makeAsset(3, 1200, 800)
    const [assets, setAssets] = createSignal([a1, a2, a3])
    const reorders: number[][] = []

    const { container } = render(() => (
      <PhotoGrid
        assets={assets()}
        targetRowHeight={220}
        selectedAssetIds={new Set([1, 3])}
        primarySelectedId={1}
        showBadges={false}
        thumbEpoch={0}
        sidebarOpenOnDesktop={false}
        viewKey="lib:c:11"
        canReorder
        onReorderAssets={(ids) => {
          reorders.push(ids)
          const byId = new Map(assets().map((a) => [a.id, a]))
          setAssets(
            ids.flatMap((id) => {
              const found = byId.get(id)
              return found ? [found] : []
            }),
          )
        }}
        onSelectAsset={() => {}}
      />
    ))

    const scrollEl = container.querySelector("[data-grid-surface='true']")?.parentElement as HTMLDivElement
    setupScrollMetrics(scrollEl, 900, 720)
    scrollEl.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 900, bottom: 720, width: 900, height: 720, x: 0, y: 0, toJSON: () => {} }) as DOMRect

    const tile1 = container.querySelector("[data-asset-id='1']") as HTMLButtonElement
    const p1 = parseTileXY(tile1)

    tile1.getBoundingClientRect = () =>
      ({ left: p1.left, top: p1.top, right: p1.left + 200, bottom: p1.top + 160, width: 200, height: 160 }) as DOMRect

    dispatchPointer(tile1, 'pointerdown', { clientX: p1.left + 20, clientY: p1.top + 20 })
    dispatchPointer(window, 'pointermove', { clientX: p1.left + 40, clientY: p1.top + 20 })
    flush()

    const ghost = document.querySelector("[data-drag-ghost='true']") as HTMLElement
    expect(ghost).toBeTruthy()
    expect(ghost.textContent).toContain('2')

    // After lift, [1, 3] compacts to [1, 3, 2]; read tile 2's updated slot and drag past its midpoint -> [2, 1, 3].
    const tile2After = container.querySelector("[data-asset-id='2']") as HTMLButtonElement
    const p2After = parseTileXY(tile2After)
    const w2After = Number.parseFloat(tile2After.style.width)
    dispatchPointer(window, 'pointermove', { clientX: p2After.left + w2After * 0.85, clientY: p2After.top + 20 })
    flush()
    dispatchPointer(window, 'pointerup', { clientX: p2After.left + w2After * 0.85, clientY: p2After.top + 20 })
    flush()

    expect(reorders).toEqual([[2, 1, 3]])
    expect(assets().map((a) => a.id)).toEqual([2, 1, 3])
  })
})
