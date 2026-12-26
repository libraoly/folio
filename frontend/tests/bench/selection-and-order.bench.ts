import { describe, test } from 'vite-plus/test'
import { moveAssetsToIndex } from '@/lib/collection-order'
import { createEmptySelection, reconcileSelection, selectRangeTo, selectSingle } from '@/lib/selection'

const ordered5k = Array.from({ length: 5000 }, (_, i) => i + 1)
const baseSelection = selectSingle(100)
const multiSelection = selectRangeTo(baseSelection, 2500, ordered5k)
const movingSet = new Set([10, 11, 12, 13, 14])

describe('selection & collection-order', () => {
  test('selectRangeTo across 5k items', async ({ bench }) => {
    const fn = selectRangeTo
    await bench('selectRangeTo(100 -> 2500)', () => {
      fn(baseSelection, 2500, ordered5k)
    }).run()
  })

  test('reconcileSelection across 5k items', async ({ bench }) => {
    const fn = reconcileSelection
    await bench('reconcileSelection(2401 selected / 5k ordered)', () => {
      fn(multiSelection, ordered5k)
    }).run()
  })

  test('moveAssetsToIndex across 5k items', async ({ bench }) => {
    const fn = moveAssetsToIndex
    await bench('moveAssetsToIndex(5 items -> 2500)', () => {
      fn(ordered5k, movingSet, 2500)
    }).run()
  })

  test('createEmptySelection baseline', async ({ bench }) => {
    const fn = createEmptySelection
    await bench('createEmptySelection', () => {
      fn()
    }).run()
  })
})
