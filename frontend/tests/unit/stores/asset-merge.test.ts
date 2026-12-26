import { describe, expect, it } from 'vite-plus/test'
import type { AssetDTO } from '@/platform/bindings'
import { mergeScanBatchAssets, patchAssetInList, patchAssetThumbhashes } from '@/stores/asset-merge'

function makeAsset(id: number, rootId: number, capturedAt: number, status = 'online'): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId,
    relPath: `img_${id}.jpg`,
    filename: `img_${id}.jpg`,
    status,
    format: 'jpeg',
    width: 100,
    height: 100,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

describe('mergeScanBatchAssets', () => {
  it('merges incoming assets in capturedAt DESC, id DESC order and deduplicates updates', () => {
    const existing = [makeAsset(1, 1, 100), makeAsset(2, 1, 300)]
    const incoming = [makeAsset(3, 1, 200), makeAsset(1, 1, 400)]

    const merged = mergeScanBatchAssets(existing, incoming, [], 0)
    expect(merged.map((a) => a.id)).toEqual([1, 2, 3])
    expect(merged[0].capturedAt).toBe(400)
  })

  it('marks missingIds as missing and drops assets relinked out of selectedRootId', () => {
    const existing = [makeAsset(1, 1, 300), makeAsset(2, 1, 200)]
    const relinkedOut = makeAsset(2, 2, 200)

    const merged = mergeScanBatchAssets(existing, [relinkedOut], [1], 1)
    expect(merged).toHaveLength(1)
    expect(merged[0].id).toBe(1)
    expect(merged[0].status).toBe('missing')
  })

  it('returns original reference when batch makes no effective changes', () => {
    const existing = [makeAsset(1, 1, 100)]
    const merged = mergeScanBatchAssets(existing, [], [], 0)
    expect(merged).toBe(existing)
  })

  it('updates existing assets without leaking unmatched new files in restricted views', () => {
    const existing = [makeAsset(1, 1, 300), makeAsset(2, 1, 200)]
    const updatedExisting = { ...makeAsset(1, 1, 300), rev: 2 }
    const unrelatedNew = makeAsset(3, 1, 400)

    const merged = mergeScanBatchAssets(existing, [updatedExisting, unrelatedNew], [2], 0, true)
    expect(merged).toHaveLength(2)
    expect(merged.find((a) => a.id === 1)?.rev).toBe(2)
    expect(merged.find((a) => a.id === 2)?.status).toBe('missing')
    expect(merged.find((a) => a.id === 3)).toBeUndefined()
  })

  it('preserves manual order in collection views even when capturedAt changes', () => {
    const existing = [makeAsset(1, 1, 100), makeAsset(2, 1, 300)]
    const updated = { ...makeAsset(1, 1, 900), rev: 2 }
    const merged = mergeScanBatchAssets(existing, [updated], [], 0, true, true)
    expect(merged.map((a) => a.id)).toEqual([1, 2])
    expect(merged[0].rev).toBe(2)
  })
})

describe('patchAssetThumbhashes', () => {
  it('returns original reference on empty updates, empty hashes, unknown IDs, or identical hashes', () => {
    const first = { ...makeAsset(1, 1, 100), thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }
    const current = [first]

    expect(patchAssetThumbhashes(current, [])).toBe(current)
    expect(patchAssetThumbhashes([], [{ id: 1, thumbhash: 'abc=' }])).toEqual([])
    expect(patchAssetThumbhashes(current, [{ id: 1, thumbhash: '' }])).toBe(current)
    expect(patchAssetThumbhashes(current, [{ id: 99, thumbhash: 'abc=' }])).toBe(current)
    expect(patchAssetThumbhashes(current, [{ id: 1, thumbhash: '1QcSHQRnh493V4dIh4eHh1h4eA==' }])).toBe(current)
  })

  it('patches empty and upgraded thumbhashes in place while keeping untouched item references', () => {
    const a1 = makeAsset(1, 1, 300)
    const a2 = { ...makeAsset(2, 1, 200), thumbhash: 'oldHash==' }
    const a3 = makeAsset(3, 1, 100)
    const current = [a1, a2, a3]

    const patched = patchAssetThumbhashes(current, [
      { id: 1, thumbhash: 'idleHash==' },
      { id: 2, thumbhash: 'gridHash==' },
      { id: 404, thumbhash: 'ignored==' },
    ])

    expect(patched).not.toBe(current)
    expect(patched.map((a) => a.id)).toEqual([1, 2, 3])
    expect(patched[0].thumbhash).toBe('idleHash==')
    expect(patched[1].thumbhash).toBe('gridHash==')
    expect(patched[2]).toBe(a3)
  })
})

describe('patchAssetInList', () => {
  it('returns the same reference when the asset id is absent', () => {
    const current = [makeAsset(1, 1, 300), makeAsset(2, 1, 200)]
    const result = patchAssetInList(current, makeAsset(99, 1, 100))
    expect(result).toBe(current)
  })

  it('replaces an asset in place without re-sorting when capturedAt is unchanged', () => {
    const a1 = makeAsset(1, 1, 300)
    const a2 = makeAsset(2, 1, 200)
    const current = [a1, a2]
    const updated = { ...a2, rating: 4, pickStatus: 'pick' }
    const result = patchAssetInList(current, updated)
    expect(result).not.toBe(current)
    expect(result.map((a) => a.id)).toEqual([1, 2])
    expect(result[1]).toBe(updated)
    expect(result[0]).toBe(a1)
  })

  it('re-sorts by capture time descending with unknown dates last when capturedAt changes unless preserveOrder is true', () => {
    const a1 = makeAsset(1, 1, 300)
    const a2 = makeAsset(2, 1, 200)
    const a3 = makeAsset(3, 1, 0)
    const current = [a1, a2, a3]
    const updated = { ...a3, capturedAt: 500 }
    const result = patchAssetInList(current, updated)
    expect(result.map((a) => a.id)).toEqual([3, 1, 2])

    const preserved = patchAssetInList(current, updated, true)
    expect(preserved.map((a) => a.id)).toEqual([1, 2, 3])
  })
})
