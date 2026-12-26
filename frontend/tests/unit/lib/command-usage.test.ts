import { describe, expect, it } from 'vite-plus/test'
import {
  computeDecayedScore,
  computeQueryAffinityBoost,
  GLOBAL_USAGE_STORAGE_KEY,
  LIBRARY_USAGE_STORAGE_PREFIX,
  MAX_PINNED_KEYS,
  MAX_QUERY_AFFINITY,
  MAX_USAGE_ITEMS,
  normalizeUsageQuery,
  readCommandUsageSnapshot,
  recordPaletteUsage,
  resetCommandUsage,
  togglePinnedCommandKey,
  USAGE_HALF_LIFE_MS,
} from '@/lib/command-usage'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

describe('commandUsage', () => {
  it('isolates global and per-library buckets and applies source weights', () => {
    const storage = createMemoryStorage()
    const now = 1_700_000_000_000

    recordPaletteUsage('lib-a', 'cmd:triage.pick', { source: 'palette', isPhotoContext: true, now, storage })
    recordPaletteUsage('lib-a', 'nav:col:10', { source: 'sidebar', now, storage })
    recordPaletteUsage('lib-a', 'cmd:triage.pick', { source: 'shortcut', isPhotoContext: true, now, storage })
    recordPaletteUsage('lib-a', 'cmd:triage.reject', { source: 'batchbar', isPhotoContext: true, now, storage })

    const snapA = readCommandUsageSnapshot('lib-a', { storage })
    const snapB = readCommandUsageSnapshot('lib-b', { storage })

    expect(snapA.items['cmd:triage.pick']).toEqual({ score: 1, photoScore: 1, count: 1, lastUsedAt: now })
    expect(snapA.items['cmd:triage.reject']).toEqual({ score: 0.25, photoScore: 0.25, count: 1, lastUsedAt: now })
    expect(snapA.items['nav:col:10']).toEqual({ score: 0.2, count: 1, lastUsedAt: now })

    // Global commands carry across libraries, library entities do not.
    expect(snapB.items['cmd:triage.pick']).toBeDefined()
    expect(snapB.items['nav:col:10']).toBeUndefined()
  })

  it('decays score and photoScore over the 14-day half-life', () => {
    const storage = createMemoryStorage()
    const t0 = 1_700_000_000_000
    const t1 = t0 + USAGE_HALF_LIFE_MS

    expect(computeDecayedScore(4, t1, t0)).toBe(4)
    expect(computeDecayedScore(4, t0, t1)).toBeCloseTo(2, 6)

    recordPaletteUsage('lib-a', 'cmd:triage.setRating', {
      source: 'palette',
      isPhotoContext: true,
      now: t0,
      storage,
    })
    recordPaletteUsage('lib-a', 'cmd:triage.setRating', {
      source: 'menu',
      isPhotoContext: false,
      now: t1,
      storage,
    })

    const snap = readCommandUsageSnapshot('lib-a', { storage })
    expect(snap.items['cmd:triage.setRating'].score).toBeCloseTo(0.5 + 0.25, 6)
    expect(snap.items['cmd:triage.setRating'].photoScore).toBeCloseTo(0.5, 6)
  })

  it('learns query affinity with exact, prefix, and superstring boosts capped at 55', () => {
    const storage = createMemoryStorage()
    const now = 1_700_000_000_000

    expect(normalizeUsageQuery('> Pick')).toBe('pick')
    expect(normalizeUsageQuery('  @Kyoto  ')).toBe('kyoto')

    for (let i = 0; i < 12; i += 1) {
      recordPaletteUsage('lib-a', 'cmd:collection.create', {
        source: 'palette',
        query: '>col',
        now: now + i,
        storage,
      })
    }

    const snap = readCommandUsageSnapshot('lib-a', { storage })
    const exact = computeQueryAffinityBoost(snap, 'col', 'cmd:collection.create', now + 12)
    const prefix = computeQueryAffinityBoost(snap, 'c', 'cmd:collection.create', now + 12)
    const superset = computeQueryAffinityBoost(snap, 'collect', 'cmd:collection.create', now + 12)

    expect(exact).toBeLessThanOrEqual(55)
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(0)
    expect(superset).toBeGreaterThan(0)
  })

  it('prunes orphan library keys, enforces LRU bounds, supports pinning up to 5, and resets cleanly', () => {
    const storage = createMemoryStorage()
    const now = 1_700_000_000_000

    // Pin 5 items (mixed global and library) and reject a 6th.
    expect(togglePinnedCommandKey('lib-a', 'cmd:triage.pick', { storage }).status).toBe('pinned')
    expect(togglePinnedCommandKey('lib-a', 'nav:col:1', { storage }).status).toBe('pinned')
    expect(togglePinnedCommandKey('lib-a', 'nav:root:2', { storage }).status).toBe('pinned')
    expect(togglePinnedCommandKey('lib-a', 'nav:tag:3', { storage }).status).toBe('pinned')
    expect(togglePinnedCommandKey('lib-a', 'cmd:view.toggleInspector', { storage }).status).toBe('pinned')
    const limitRes = togglePinnedCommandKey('lib-a', 'cmd:view.toggleBadges', { storage })
    expect(limitRes.status).toBe('limit')
    expect(limitRes.pinnedKeys).toHaveLength(MAX_PINNED_KEYS)

    // Unpin one and verify count drops.
    const unpinRes = togglePinnedCommandKey('lib-a', 'cmd:view.toggleInspector', { storage })
    expect(unpinRes.status).toBe('unpinned')
    expect(unpinRes.pinnedKeys).toHaveLength(4)

    // Populate > MAX_USAGE_ITEMS and > MAX_QUERY_AFFINITY; pinned keys survive pruning.
    recordPaletteUsage('lib-a', 'cmd:triage.pick', { source: 'palette', query: 'p', now, storage })
    for (let i = 0; i < MAX_USAGE_ITEMS + 20; i += 1) {
      recordPaletteUsage('lib-a', `cmd:synthetic.${i}`, {
        source: 'palette',
        query: `q${i}`,
        now: now + i + 1,
        storage,
      })
    }

    const snap = readCommandUsageSnapshot('lib-a', {
      validLibraryKeys: new Set(['nav:col:1', 'nav:tag:3']),
      storage,
    })
    expect(Object.keys(snap.items).filter((k) => k.startsWith('cmd:')).length).toBeLessThanOrEqual(MAX_USAGE_ITEMS)
    expect(snap.items['cmd:triage.pick']).toBeDefined()
    expect(snap.queries.length).toBeLessThanOrEqual(MAX_QUERY_AFFINITY)
    expect(snap.pinnedKeys).not.toContain('nav:root:2')

    // Corrupted JSON falls back cleanly without throwing.
    storage.setItem(GLOBAL_USAGE_STORAGE_KEY, '{not-json')
    expect(readCommandUsageSnapshot('lib-a', { storage }).items['cmd:triage.pick']).toBeUndefined()

    resetCommandUsage('lib-a', storage)
    expect(storage.getItem(GLOBAL_USAGE_STORAGE_KEY)).toBeNull()
    expect(storage.getItem(`${LIBRARY_USAGE_STORAGE_PREFIX}lib-a`)).toBeNull()
  })
})
