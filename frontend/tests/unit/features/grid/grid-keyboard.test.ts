import { describe, expect, it, vi } from 'vite-plus/test'
import { createGridKeyboardActions } from '@/features/grid/grid-keyboard'
import { computeJustifiedLayout } from '@/features/grid/justified-layout'
import type { AssetDTO } from '@/platform/bindings'

function makeAssets(count: number): AssetDTO[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = idx + 1
    return {
      id,
      uuid: `uuid-${id}`,
      rev: 1,
      rootId: 1,
      relPath: `IMG_${id}.JPG`,
      filename: `IMG_${id}.JPG`,
      status: 'online',
      format: 'jpeg',
      width: 1200,
      height: 800,
      thumbhash: '',
      rating: 0,
      pickStatus: 'none',
      capturedAt: 1700000000000 + id,
      thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
      previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
    }
  })
}

describe('createGridKeyboardActions jump navigation', () => {
  it('supports home, end, pageUp, and pageDown with and without selection extension', () => {
    const assets = makeAssets(30)
    const layout = computeJustifiedLayout(assets, {
      containerWidth: 900,
      targetRowHeight: 200,
      gap: 6,
      padding: 12,
    })

    let primaryId: number | null = assets[10].id
    const onSelectSingle = vi.fn((id: number | null) => {
      primaryId = id
    })
    const onExtendRange = vi.fn((id: number) => {
      primaryId = id
    })
    const ensureRowVisible = vi.fn()
    const focusTile = vi.fn()

    const actions = createGridKeyboardActions({
      isLightboxOpen: () => false,
      getPrimarySelectedId: () => primaryId,
      getAssets: () => assets,
      getLayout: () => layout,
      getViewportBounds: () => ({ top: 0, bottom: 500 }),
      onSelectSingle,
      onExtendRange,
      ensureRowVisible,
      focusTile,
    })

    actions.move('home', false)
    expect(primaryId).toBe(1)
    expect(onSelectSingle).toHaveBeenLastCalledWith(1)

    actions.move('end', true)
    expect(primaryId).toBe(30)
    expect(onExtendRange).toHaveBeenLastCalledWith(30)

    actions.move('pageUp', false)
    const afterPageUp = primaryId ?? -1
    expect(afterPageUp).toBeGreaterThan(0)
    expect(afterPageUp).toBeLessThan(30)

    actions.move('pageDown', true)
    expect(primaryId ?? -1).toBeGreaterThan(afterPageUp)
  })
})
