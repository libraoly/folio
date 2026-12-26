import { describe, test } from 'vite-plus/test'
import { rankPaletteItems, type PaletteContextSummary, type RankablePaletteItem } from '@/lib/command-ranking'
import { scoreCommandItem } from '@/lib/command-search'
import type { CommandUsageSnapshot } from '@/lib/command-usage'

const candidates: RankablePaletteItem[] = Array.from({ length: 240 }, (_, i) => {
  const isNav = i >= 60
  return {
    key: isNav ? `nav:${i}` : `cmd:${i}`,
    baseGroup: isNav ? 'navigation' : 'command',
    navSubtype: isNav ? (i % 3 === 0 ? 'collection' : i % 3 === 1 ? 'tag' : 'folder') : undefined,
    accessoryLabel: isNav ? 'Collection' : 'Command',
    commandId: isNav ? undefined : `cmd.action_${i}`,
    targetScope: i % 2 === 0 ? 'photo' : 'global',
    palettePriority: i < 12 ? 'primary' : 'normal',
    title: isNav ? `京都秋色 Collection ${i} / Kyoto` : `Set Rating & Pick Action ${i}`,
    subtitle: isNav ? `${(i % 40) + 1} photos` : 'Global or selection action',
    keywords: ['kyoto', '京都', 'export', 'rating', `item-${i}`],
    categoryLabel: isNav ? 'Navigation' : 'Actions',
    orderIndex: i,
  }
})

const context: PaletteContextSummary = {
  mode: 'photo-selection',
  targetCount: 3,
  primaryAssetFilename: 'IMG_0001.PNG',
  hasMissingInTarget: false,
  activeCollectionTitle: null,
  hasActiveFilters: false,
  hasRoots: true,
}

const usage: CommandUsageSnapshot = {
  items: {},
  queries: [],
  pinnedKeys: [],
}

describe('command-search & ranking', () => {
  test('scoreCommandItem', async ({ bench }) => {
    const scoreItem = scoreCommandItem
    const sample = {
      title: '京都秋色 Collection / Kyoto Autumn',
      subtitle: '42 photos',
      keywords: ['kyoto', '京都', 'autumn'],
      categoryLabel: 'Collections',
    }
    await bench('CJK + Latin candidate score', () => {
      scoreItem('京都 kyo', sample)
    }).run()
  })

  test('rankPaletteItems across 240 candidates', async ({ bench }) => {
    const rankItems = rankPaletteItems
    await bench.compare(
      bench('empty query context ranking', () => {
        rankItems({
          candidates,
          context,
          usage,
          pinnedKeys: ['cmd:0'],
          rawQuery: '',
          now: 1_700_000_000_000,
        })
      }),
      bench('CJK prefix query ranking (@京都)', () => {
        rankItems({
          candidates,
          context,
          usage,
          pinnedKeys: ['cmd:0'],
          rawQuery: '@京都',
          now: 1_700_000_000_000,
        })
      }),
    )
  })
})
