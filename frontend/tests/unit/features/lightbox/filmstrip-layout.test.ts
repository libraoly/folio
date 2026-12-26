import { describe, expect, it } from 'vite-plus/test'
import type { AssetDTO } from '@/platform/bindings'
import {
  computeFilmstripItemWidth,
  computeFilmstripLayout,
  computeFilmstripScrollTarget,
  FILMSTRIP_GAP,
  FILMSTRIP_PADDING_X,
  findVisibleFilmstripRange,
  MAX_FILMSTRIP_ITEM_WIDTH,
  MIN_FILMSTRIP_ITEM_WIDTH,
} from '@/features/lightbox/filmstrip-layout'

function makeAsset(id: number, width: number, height: number): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `IMG_${id}.JPG`,
    filename: `IMG_${id}.JPG`,
    status: 'online',
    format: 'jpeg',
    width,
    height,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: id * 1000,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

describe('filmstripLayout', () => {
  it('clamps extreme aspect ratios cleanly and builds index lookup', () => {
    expect(computeFilmstripItemWidth(100, 1000)).toBe(MIN_FILMSTRIP_ITEM_WIDTH)
    expect(computeFilmstripItemWidth(1000, 100)).toBe(MAX_FILMSTRIP_ITEM_WIDTH)
    expect(computeFilmstripItemWidth(0, 0)).toBe(72)

    const layout = computeFilmstripLayout([makeAsset(10, 4000, 4000), makeAsset(20, 6000, 4000)])
    expect(layout.items).toHaveLength(2)
    expect(layout.items[0].left).toBe(FILMSTRIP_PADDING_X)
    expect(layout.items[0].width).toBe(48)
    expect(layout.items[1].left).toBe(FILMSTRIP_PADDING_X + 48 + FILMSTRIP_GAP)
    expect(layout.items[1].width).toBe(72)
    expect(layout.totalWidth).toBe(FILMSTRIP_PADDING_X * 2 + 48 + FILMSTRIP_GAP + 72)
    expect(layout.indexById.get(20)).toBe(1)
  })

  it('finds visible virtualized ranges with binary search and computes bounded center targets', () => {
    const assets = Array.from({ length: 100 }, (_, i) => makeAsset(i + 1, 3000, 2000))
    const layout = computeFilmstripLayout(assets)

    const emptyRange = findVisibleFilmstripRange([], 0, 500)
    expect(emptyRange).toEqual({ start: 0, end: -1 })

    const startRange = findVisibleFilmstripRange(layout.items, 0, 400, 100)
    expect(startRange.start).toBe(0)
    expect(startRange.end).toBeLessThan(12)

    const midRange = findVisibleFilmstripRange(layout.items, 2000, 400, 0)
    expect(midRange.start).toBeGreaterThan(15)
    expect(midRange.end).toBeGreaterThan(midRange.start)

    expect(computeFilmstripScrollTarget(layout.items[0], 400, layout.totalWidth)).toBe(0)
    expect(computeFilmstripScrollTarget(layout.items[99], 400, layout.totalWidth)).toBe(layout.totalWidth - 400)
    const centerMid = computeFilmstripScrollTarget(layout.items[50], 400, layout.totalWidth)
    expect(centerMid).toBe(Math.round(layout.items[50].centerX - 200))
  })
})
