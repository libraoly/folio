import { describe, expect, it } from 'vite-plus/test'
import type { LayoutRow } from '@/features/grid/justified-layout'
import { collectPredecodeUrls } from '@/features/grid/use-grid-predecode'

describe('collectPredecodeUrls', () => {
  const rows: LayoutRow[] = [0, 1, 2, 3, 4, 5].map((index) => ({
    index,
    top: index * 100,
    height: 90,
    items: [{ itemIndex: index, id: index + 1, left: 0, width: 120, height: 90 }],
  }))
  const assets = rows.map((_, i) => ({
    thumbUrl: i === 4 ? '' : `/thumbs/${i + 1}.jpg`,
  }))

  it('orders ahead rows nearest-to-viewport first when scrolling down', () => {
    const urls = collectPredecodeUrls(rows, assets, { start: 2, end: 3 }, { start: 0, end: 6 }, 1, 2)
    expect(urls).toEqual(['/thumbs/4.jpg?v=2', '/thumbs/6.jpg?v=2', '/thumbs/2.jpg?v=2', '/thumbs/1.jpg?v=2'])
  })

  it('orders above rows nearest-to-viewport first when scrolling up', () => {
    const urls = collectPredecodeUrls(rows, assets, { start: 2, end: 3 }, { start: 0, end: 6 }, -1, 0)
    expect(urls).toEqual(['/thumbs/2.jpg', '/thumbs/1.jpg', '/thumbs/4.jpg', '/thumbs/6.jpg'])
  })
})
