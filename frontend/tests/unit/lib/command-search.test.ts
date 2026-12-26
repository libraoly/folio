import { describe, expect, it } from 'vite-plus/test'
import { matchCommandText, scoreCommandItem, splitHighlightSegments } from '@/lib/command-search'

describe('commandSearch', () => {
  it('scores exact, prefix, word-boundary, CJK substring, and fuzzy matches', () => {
    const exact = matchCommandText('Pick', 'Pick')
    const prefix = matchCommandText('Pick', 'Pick Selected')
    const middle = matchCommandText('Selected', 'Pick Selected')
    if (!exact || !prefix || !middle) {
      throw new Error('Expected command text matches')
    }
    expect(exact.score).toBeGreaterThan(prefix.score)
    expect(prefix.score).toBeGreaterThan(middle.score)

    const cjk = matchCommandText('京都', '京都冬日街拍精选')
    expect(cjk).not.toBeNull()
    expect(cjk?.ranges).toEqual([{ start: 0, end: 2 }])

    const fuzzy = matchCommandText('tglinsp', 'Toggle Inspector')
    expect(fuzzy).not.toBeNull()
    expect(fuzzy?.ranges.length).toBeGreaterThan(0)
  })

  it('supports multi-token matching across title, keywords, and subtitle', () => {
    const hit = scoreCommandItem('col 京都', {
      title: '京都街拍',
      categoryLabel: 'Collection',
      keywords: ['collection', 'curate'],
    })
    expect(hit).not.toBeNull()
    expect(hit?.titleRanges).toEqual([{ start: 0, end: 2 }])

    const miss = scoreCommandItem('京都 xyz999', {
      title: '京都街拍',
      keywords: ['collection'],
    })
    expect(miss).toBeNull()

    expect(splitHighlightSegments('Toggle Inspector', [{ start: 7, end: 16 }])).toEqual([
      { text: 'Toggle ', hit: false },
      { text: 'Inspector', hit: true },
    ])
  })
})
