import { describe, expect, it } from 'vite-plus/test'
import {
  EMPTY_NAV_GROUP_CAP,
  parsePaletteQuery,
  parseQuickRatingQuery,
  rankPaletteItems,
  type PaletteContextSummary,
  type RankablePaletteItem,
} from '@/lib/command-ranking'
import type { CommandUsageSnapshot } from '@/lib/command-usage'

const EMPTY_USAGE: CommandUsageSnapshot = { items: {}, queries: [], pinnedKeys: [] }

function makeItem(
  overrides: Partial<RankablePaletteItem> & Pick<RankablePaletteItem, 'key' | 'title'>,
): RankablePaletteItem {
  return {
    baseGroup: 'command',
    accessoryLabel: 'Command',
    categoryLabel: 'View',
    orderIndex: 0,
    ...overrides,
  }
}

function makeContext(overrides: Partial<PaletteContextSummary> = {}): PaletteContextSummary {
  return {
    mode: 'browse',
    targetCount: 0,
    primaryAssetFilename: null,
    hasMissingInTarget: false,
    activeCollectionTitle: null,
    hasActiveFilters: false,
    hasRoots: true,
    ...overrides,
  }
}

describe('commandRanking', () => {
  it('parses prefix scopes and inline quick rating expressions', () => {
    expect(parsePaletteQuery('  > pick')).toEqual({
      scope: 'command',
      prefixChar: '>',
      term: 'pick',
      normalizedTerm: 'pick',
    })
    expect(parsePaletteQuery('@京都')).toEqual({
      scope: 'collection',
      prefixChar: '@',
      term: '京都',
      normalizedTerm: '京都',
    })
    expect(parsePaletteQuery('#street')).toEqual({
      scope: 'tag',
      prefixChar: '#',
      term: 'street',
      normalizedTerm: 'street',
    })
    expect(parsePaletteQuery('/Finals')).toEqual({
      scope: 'folder',
      prefixChar: '/',
      term: 'Finals',
      normalizedTerm: 'finals',
    })

    expect(parseQuickRatingQuery('rate 4')).toEqual({ rating: 4, previewSuffix: '4 Stars' })
    expect(parseQuickRatingQuery('star 0')).toEqual({ rating: 0, previewSuffix: 'Clear Rating' })
    expect(parseQuickRatingQuery('评分 1')).toEqual({ rating: 1, previewSuffix: '1 Star' })
    expect(parseQuickRatingQuery('rate 9')).toBeNull()
  })

  it('orders photo-selection context first, puts missing.relocate on top, demotes active state, and anchors danger last', () => {
    const candidates: RankablePaletteItem[] = [
      makeItem({
        key: 'nav:col:1',
        baseGroup: 'navigation',
        navSubtype: 'collection',
        accessoryLabel: 'Collection',
        title: 'Kyoto',
        categoryLabel: 'Collection',
        orderIndex: 1,
      }),
      makeItem({
        key: 'cmd:collection.removeSelected',
        commandId: 'collection.removeSelected',
        targetScope: 'photo',
        tone: 'danger',
        accessoryLabel: 'Photo',
        title: 'Remove from Collection',
        orderIndex: 2,
      }),
      makeItem({
        key: 'cmd:triage.pick',
        commandId: 'triage.pick',
        targetScope: 'photo',
        palettePriority: 'primary',
        accessoryLabel: 'Photo',
        title: 'Pick',
        stateDemoted: true,
        orderIndex: 3,
      }),
      makeItem({
        key: 'cmd:triage.setRating',
        commandId: 'triage.setRating',
        targetScope: 'photo',
        palettePriority: 'primary',
        accessoryLabel: 'Photo',
        title: 'Set Rating…',
        orderIndex: 4,
      }),
      makeItem({
        key: 'cmd:missing.relocate',
        commandId: 'missing.relocate',
        targetScope: 'photo',
        palettePriority: 'primary',
        accessoryLabel: 'Photo',
        title: 'Relocate Missing Photo…',
        orderIndex: 5,
      }),
      makeItem({
        key: 'cmd:view.densityIncrease',
        commandId: 'view.densityIncrease',
        palettePriority: 'low',
        title: 'Larger Grid Thumbnails',
        orderIndex: 6,
      }),
    ]

    const res = rankPaletteItems({
      candidates,
      context: makeContext({
        mode: 'photo-selection',
        targetCount: 1,
        primaryAssetFilename: 'L1040892.PNG',
        hasMissingInTarget: true,
      }),
      usage: EMPTY_USAGE,
      pinnedKeys: [],
      rawQuery: '',
      now: 1_700_000_000_000,
    })

    const photoSection = res.items.filter((r) => r.section === 'Selected Photo · L1040892.PNG')
    expect(photoSection.map((r) => r.item.key)).toEqual([
      'cmd:missing.relocate',
      'cmd:triage.setRating',
      'cmd:triage.pick',
      'cmd:collection.removeSelected',
    ])
    // Strictly deduplicated across sections.
    expect(new Set(res.items.map((r) => r.item.key)).size).toBe(res.items.length)
  })

  it('handles empty-library, collection-view, filtered-browse, and pinned priority', () => {
    const candidates: RankablePaletteItem[] = [
      makeItem({
        key: 'cmd:library.newLibrary',
        commandId: 'library.newLibrary',
        title: 'New Library…',
        orderIndex: 1,
      }),
      makeItem({
        key: 'cmd:library.openLibrary',
        commandId: 'library.openLibrary',
        title: 'Open Existing Library…',
        orderIndex: 2,
      }),
      makeItem({
        key: 'cmd:library.addFolder',
        commandId: 'library.addFolder',
        palettePriority: 'primary',
        title: 'Add Photo Folder…',
        orderIndex: 3,
      }),
      makeItem({
        key: 'cmd:filter.clearAll',
        commandId: 'filter.clearAll',
        targetScope: 'filter',
        palettePriority: 'primary',
        title: 'Clear Search & Filters',
        orderIndex: 4,
      }),
      makeItem({
        key: 'cmd:selection.selectAll',
        commandId: 'selection.selectAll',
        title: 'Select All Photos',
        orderIndex: 5,
      }),
      makeItem({
        key: 'cmd:filter.toggleBar',
        commandId: 'filter.toggleBar',
        targetScope: 'filter',
        title: 'Toggle Filter Bar',
        orderIndex: 6,
      }),
      makeItem({
        key: 'cmd:collection.deleteActive',
        commandId: 'collection.deleteActive',
        targetScope: 'collection',
        tone: 'danger',
        title: 'Delete Current Collection…',
        orderIndex: 7,
      }),
      makeItem({
        key: 'cmd:collection.editActive',
        commandId: 'collection.editActive',
        targetScope: 'collection',
        title: 'Edit Current Collection…',
        orderIndex: 8,
      }),
      makeItem({
        key: 'nav:col:9',
        baseGroup: 'navigation',
        navSubtype: 'collection',
        accessoryLabel: 'Collection',
        title: 'Print Finals',
        categoryLabel: 'Collection',
        orderIndex: 9,
      }),
    ]

    const emptyRes = rankPaletteItems({
      candidates,
      context: makeContext({ mode: 'empty-library', hasRoots: false }),
      usage: EMPTY_USAGE,
      pinnedKeys: [],
      rawQuery: '',
      now: 1_700_000_000_000,
    })
    expect(emptyRes.items.filter((r) => r.section === 'Get Started').map((r) => r.item.commandId)).toEqual([
      'library.addFolder',
      'library.openLibrary',
      'library.newLibrary',
    ])
    expect(emptyRes.items.some((r) => r.section === 'Navigation' || r.section === 'Frequently Used')).toBe(false)

    const filterRes = rankPaletteItems({
      candidates,
      context: makeContext({ mode: 'filtered-browse', hasActiveFilters: true }),
      usage: EMPTY_USAGE,
      pinnedKeys: ['nav:col:9'],
      rawQuery: '',
      now: 1_700_000_000_000,
    })
    expect(filterRes.items[0].section).toBe('Pinned')
    expect(filterRes.items[0].item.key).toBe('nav:col:9')
    expect(filterRes.items.filter((r) => r.section === 'Frequently Used').map((r) => r.item.commandId)).toEqual([
      'filter.clearAll',
      'selection.selectAll',
      'filter.toggleBar',
    ])
  })

  it('truncates empty-search Navigation per subtype at 8 items while @/#// prefix shows all', () => {
    const candidates: RankablePaletteItem[] = [
      makeItem({
        key: 'nav:all',
        baseGroup: 'navigation',
        navSubtype: 'catalog',
        accessoryLabel: 'Library',
        title: 'All Photos',
        categoryLabel: 'Catalog',
        orderIndex: 0,
      }),
    ]
    for (let i = 1; i <= 11; i += 1) {
      candidates.push(
        makeItem({
          key: `nav:col:${i}`,
          baseGroup: 'navigation',
          navSubtype: 'collection',
          accessoryLabel: 'Collection',
          title: `Collection ${i}`,
          categoryLabel: 'Collection',
          orderIndex: i,
        }),
      )
    }

    const now = 1_700_000_000_000
    // Keep score < 0.2 so nav:col:11 stays in Navigation rather than being promoted to Frequently Used.
    const usage: CommandUsageSnapshot = {
      items: { 'nav:col:11': { score: 0.15, count: 1, lastUsedAt: now } },
      queries: [],
      pinnedKeys: [],
    }

    const emptyRes = rankPaletteItems({
      candidates,
      context: makeContext(),
      usage,
      pinnedKeys: [],
      rawQuery: '',
      now,
    })
    const navCols = emptyRes.items.filter((r) => r.section === 'Navigation' && r.item.navSubtype === 'collection')
    expect(navCols).toHaveLength(EMPTY_NAV_GROUP_CAP)
    expect(navCols[0].item.key).toBe('nav:col:11')
    expect(emptyRes.truncatedNavigationCount).toBe(3)

    const scopedRes = rankPaletteItems({
      candidates,
      context: makeContext(),
      usage,
      pinnedKeys: [],
      rawQuery: '@',
      now,
    })
    expect(scopedRes.items).toHaveLength(11)
    expect(scopedRes.truncatedNavigationCount).toBe(0)
  })

  it('applies Query Affinity tie-breaking and shields danger commands on single-char queries', () => {
    const now = 1_700_000_000_000
    const candidates: RankablePaletteItem[] = [
      makeItem({
        key: 'cmd:selection.clear',
        commandId: 'selection.clear',
        title: 'Clear Selection',
        palettePriority: 'low',
        orderIndex: 1,
      }),
      makeItem({
        key: 'cmd:collection.create',
        commandId: 'collection.create',
        title: 'Create Collection',
        orderIndex: 2,
      }),
      makeItem({
        key: 'cmd:collection.deleteActive',
        commandId: 'collection.deleteActive',
        tone: 'danger',
        title: 'Delete Collection',
        orderIndex: 3,
      }),
    ]

    const usage: CommandUsageSnapshot = {
      items: {
        'cmd:collection.deleteActive': { score: 20, count: 20, lastUsedAt: now },
      },
      queries: [
        { query: 'c', key: 'cmd:selection.clear', score: 6, lastUsedAt: now },
        { query: 'd', key: 'cmd:collection.deleteActive', score: 15, lastUsedAt: now },
      ],
      pinnedKeys: [],
    }

    const cRes = rankPaletteItems({
      candidates,
      context: makeContext(),
      usage,
      pinnedKeys: [],
      rawQuery: 'c',
      now,
    })
    expect(cRes.showSectionHeaders).toBe(false)
    expect(cRes.items[0].item.key).toBe('cmd:selection.clear')

    // With a non-danger prefix match on 'd', danger item does not get query/frecency boost on 1-char input.
    const extraCandidates = [
      ...candidates,
      makeItem({
        key: 'cmd:view.densityDecrease',
        commandId: 'view.densityDecrease',
        title: 'Decrease Density',
        orderIndex: 0,
      }),
    ]
    const dRes = rankPaletteItems({
      candidates: extraCandidates,
      context: makeContext(),
      usage,
      pinnedKeys: [],
      rawQuery: 'd',
      now,
    })
    expect(dRes.items[0].item.key).toBe('cmd:view.densityDecrease')
  })

  it('localizes section headers, keeps sectionKind stable, and formats quick-rating for zh-CN', () => {
    const now = 1_700_000_000_000
    const candidates: RankablePaletteItem[] = [
      makeItem({
        key: 'cmd:triage.setRating',
        commandId: 'triage.setRating',
        targetScope: 'photo',
        palettePriority: 'primary',
        title: '设置评分…',
        orderIndex: 0,
      }),
      makeItem({
        key: 'nav:all',
        baseGroup: 'navigation',
        navSubtype: 'catalog',
        accessoryLabel: '照片库',
        title: '全部照片',
        categoryLabel: '图库',
        orderIndex: 1,
      }),
    ]

    const emptyZh = rankPaletteItems({
      candidates,
      context: makeContext({ mode: 'photo-selection', targetCount: 2 }),
      usage: EMPTY_USAGE,
      pinnedKeys: [],
      rawQuery: '',
      now,
      locale: 'zh-CN',
    })
    expect(emptyZh.items.some((r) => r.section === '已选 2 张照片' && r.item.key === 'cmd:triage.setRating')).toBe(true)
    const navRow = emptyZh.items.find((r) => r.item.key === 'nav:all')
    expect(navRow?.section).toBe('快速跳转')
    expect(navRow?.sectionKind).toBe('navigation')

    const rated = rankPaletteItems({
      candidates,
      context: makeContext({ mode: 'photo-selection', targetCount: 1 }),
      usage: EMPTY_USAGE,
      pinnedKeys: [],
      rawQuery: '评分 3',
      now,
      locale: 'zh-CN',
    })
    expect(rated.items[0].quickRating).toEqual({ rating: 3, previewSuffix: '3 星' })
  })
})
