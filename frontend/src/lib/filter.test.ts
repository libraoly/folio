import { describe, expect, it } from 'vite-plus/test'
import {
  areFiltersEqual,
  baseScopeKey,
  countActiveFacets,
  createFilterForScope,
  formatFormatLabel,
  formatPickStatusLabel,
  isFilterActive,
  normalizeFilterState,
  sanitizeFilterAgainstCatalog,
  toAssetFilterDTO,
  toggleFormat,
  togglePickStatus,
  toggleTagId,
} from './filter'

describe('filter state helpers', () => {
  it('creates scope filters and detects active filter state', () => {
    const all = createFilterForScope({ kind: 'all' })
    expect(all).toEqual({
      query: '',
      rootId: 0,
      formats: [],
      minRating: 0,
      pickStatuses: [],
      tagIds: [],
      captureYear: 0,
    })
    expect(isFilterActive(all, { kind: 'all' })).toBe(false)
    expect(countActiveFacets(all, { kind: 'all' })).toBe(0)

    const rootFilter = createFilterForScope({ kind: 'root', rootId: 3 })
    expect(rootFilter.rootId).toBe(3)
    expect(isFilterActive(rootFilter, { kind: 'root', rootId: 3 })).toBe(false)
    expect(countActiveFacets(rootFilter, { kind: 'root', rootId: 3 })).toBe(0)

    const tagFilter = createFilterForScope({ kind: 'tag', tagId: 9 })
    expect(tagFilter.tagIds).toEqual([9])
    expect(isFilterActive(tagFilter, { kind: 'tag', tagId: 9 })).toBe(false)
    expect(countActiveFacets(tagFilter, { kind: 'tag', tagId: 9 })).toBe(0)

    const narrowed = { ...tagFilter, query: '京都', formats: ['png'], minRating: 4 }
    expect(isFilterActive(narrowed, { kind: 'tag', tagId: 9 })).toBe(true)
    expect(countActiveFacets(narrowed, { kind: 'tag', tagId: 9 })).toBe(2)

    const broadened = { ...tagFilter, tagIds: [] }
    expect(isFilterActive(broadened, { kind: 'tag', tagId: 9 })).toBe(true)
    expect(countActiveFacets(broadened, { kind: 'tag', tagId: 9 })).toBe(1)
    expect(countActiveFacets({ ...tagFilter, tagIds: [9, 12] }, { kind: 'tag', tagId: 9 })).toBe(1)
    expect(countActiveFacets({ ...rootFilter, rootId: 0 }, { kind: 'root', rootId: 3 })).toBe(1)
  })

  it('normalizes, deduplicates, toggles, and compares filters deterministically', () => {
    const a = normalizeFilterState({
      query: '  京都  ',
      rootId: -2,
      formats: ['PNG', 'raw', 'png', ' '],
      minRating: 9,
      pickStatuses: ['reject', 'pick', 'reject'],
      tagIds: [10, 2, 10, 0],
      captureYear: 2025,
    })
    const b = {
      query: '京都',
      rootId: 0,
      formats: ['raw', 'png'],
      minRating: 5,
      pickStatuses: ['pick', 'reject'] as Array<'pick' | 'none' | 'reject'>,
      tagIds: [2, 10],
      captureYear: 2025,
    }
    expect(a).toEqual({
      query: '京都',
      rootId: 0,
      formats: ['png', 'raw'],
      minRating: 5,
      pickStatuses: ['pick', 'reject'],
      tagIds: [2, 10],
      captureYear: 2025,
    })
    expect(areFiltersEqual(a, b)).toBe(true)
    expect(toAssetFilterDTO(a)).toEqual(a)

    expect(toggleFormat(['png'], 'RAW')).toEqual(['png', 'raw'])
    expect(toggleFormat(['png', 'raw'], 'png')).toEqual(['raw'])
    expect(togglePickStatus(['pick'], 'reject')).toEqual(['pick', 'reject'])
    expect(togglePickStatus(['pick', 'reject'], 'pick')).toEqual(['reject'])
    expect(toggleTagId([5], 2)).toEqual([2, 5])
    expect(toggleTagId([2, 5], 5)).toEqual([2])
  })

  it('sanitizes removed roots/tags and formats facet labels cleanly', () => {
    const cleaned = sanitizeFilterAgainstCatalog(
      {
        query: 'street',
        rootId: 4,
        formats: ['jpeg'],
        minRating: 3,
        pickStatuses: ['pick'],
        tagIds: [1, 2, 3],
        captureYear: 2024,
      },
      new Set([1, 2]),
      new Set([2]),
    )
    expect(cleaned.rootId).toBe(0)
    expect(cleaned.tagIds).toEqual([2])
    expect(cleaned.query).toBe('street')

    expect(formatFormatLabel('jpeg')).toBe('JPG')
    expect(formatFormatLabel('heic')).toBe('HEIC')
    expect(formatFormatLabel('raw')).toBe('RAW')
    expect(formatPickStatusLabel('pick')).toBe('Picked')
    expect(formatPickStatusLabel('none')).toBe('Unflagged')
    expect(formatPickStatusLabel('reject')).toBe('Rejected')
    expect(baseScopeKey({ kind: 'all' })).toBe('all')
    expect(baseScopeKey({ kind: 'root', rootId: 7 })).toBe('r:7')
    expect(baseScopeKey({ kind: 'tag', tagId: 11 })).toBe('t:11')
  })
})
