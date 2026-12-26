import { describe, test } from 'vite-plus/test'
import { computeJustifiedLayout, getVisibleRowRange, type LayoutInputItem } from '@/features/grid/justified-layout'

function makeLayoutItems(count: number): LayoutInputItem[] {
  return Array.from({ length: count }, (_, i) => {
    const portrait = i % 4 === 0
    return {
      id: i + 1,
      width: portrait ? 2400 : 3600,
      height: portrait ? 3600 : 2400,
    }
  })
}

const items1k = makeLayoutItems(1000)
const items10k = makeLayoutItems(10000)
const precomputed10k = computeJustifiedLayout(items10k, {
  containerWidth: 1280,
  targetRowHeight: 200,
})

describe('justified-layout', () => {
  test('computeJustifiedLayout 1k items', async ({ bench }) => {
    const layout = computeJustifiedLayout
    await bench('1,000 items @ 1280px', () => {
      layout(items1k, { containerWidth: 1280, targetRowHeight: 200 })
    }).run()
  })

  test('computeJustifiedLayout 10k items', async ({ bench }) => {
    const layout = computeJustifiedLayout
    await bench('10,000 items @ 1280px', () => {
      layout(items10k, { containerWidth: 1280, targetRowHeight: 200 })
    }).run()
  })

  test('getVisibleRowRange binary search', async ({ bench }) => {
    const visibleRange = getVisibleRowRange
    const midScroll = Math.floor(precomputed10k.totalHeight / 2)
    await bench('10,000-item rows @ mid scroll', () => {
      visibleRange(precomputed10k.rows, midScroll, 820, 600, 600)
    }).run()
  })
})
