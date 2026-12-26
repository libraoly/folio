import { describe, expect, it } from 'vite-plus/test'
import { areOrdersEqual, moveAssetsToIndex, nudgeAssetsInOrder } from '@/lib/collection-order'

describe('collectionOrder helpers', () => {
  it('moves a single asset or multi-selection block cleanly and clamps bounds', () => {
    expect(moveAssetsToIndex([1, 2, 3, 4], new Set([2]), 0)).toEqual([2, 1, 3, 4])
    expect(moveAssetsToIndex([1, 2, 3, 4], new Set([2]), 2)).toEqual([1, 3, 2, 4])
    expect(moveAssetsToIndex([1, 2, 3, 4], new Set([2]), 99)).toEqual([1, 3, 4, 2])
    expect(moveAssetsToIndex([1, 2, 3, 4], new Set([1, 3]), 1)).toEqual([2, 1, 3, 4])
    expect(moveAssetsToIndex([1, 2, 3, 4], new Set([1, 3]), 2)).toEqual([2, 4, 1, 3])
  })

  it('nudges single and multi-selected items with Alt+Arrow steps', () => {
    expect(nudgeAssetsInOrder([1, 2, 3], new Set([2]), -1)).toEqual([2, 1, 3])
    expect(nudgeAssetsInOrder([1, 2, 3], new Set([1]), -1)).toEqual([1, 2, 3])
    expect(nudgeAssetsInOrder([1, 2, 3], new Set([2]), 1)).toEqual([1, 3, 2])
    expect(nudgeAssetsInOrder([1, 2, 3, 4], new Set([1, 3]), 1)).toEqual([1, 3, 2, 4])
    expect(nudgeAssetsInOrder([1, 3, 2, 4], new Set([1, 3]), 1)).toEqual([2, 1, 3, 4])
    expect(areOrdersEqual([1, 2, 3], [1, 2, 3])).toBe(true)
    expect(areOrdersEqual([1, 2, 3], [1, 3, 2])).toBe(false)
  })
})
