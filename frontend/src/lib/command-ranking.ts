import type { CommandPalettePriority, CommandTargetScope, CommandTone } from './command-registry'
import { scoreCommandItem, type MatchRange } from './command-search'
import {
  computeDecayedScore,
  computeQueryAffinityBoost,
  type CommandUsageSnapshot,
  type UsageRecord,
} from './command-usage'
import { getMessages, type AppLocale, type Messages } from './i18n'
import { middleTruncate } from './text'

export type PaletteFocusMode =
  | 'lightbox'
  | 'photo-selection'
  | 'collection-view'
  | 'filtered-browse'
  | 'empty-library'
  | 'browse'

export interface PaletteContextSummary {
  mode: PaletteFocusMode
  targetCount: number
  primaryAssetFilename: string | null
  hasMissingInTarget: boolean
  activeCollectionTitle: string | null
  hasActiveFilters: boolean
  hasRoots: boolean
}

export type PalettePrefixScope = 'all' | 'command' | 'collection' | 'tag' | 'folder'

export interface ParsedPaletteQuery {
  scope: PalettePrefixScope
  prefixChar: '>' | '@' | '#' | '/' | null
  term: string
  normalizedTerm: string
}

export interface QuickRatingMatch {
  rating: number
  previewSuffix: string
}

export type PaletteAccessoryLabel = string

export type PaletteSectionKind =
  | 'pinned'
  | 'context'
  | 'frequent'
  | 'navigation'
  | 'commands'
  | 'libraries'
  | 'scoped'
  | 'results'

export interface RankablePaletteItem {
  key: string
  baseGroup: 'navigation' | 'command' | 'library'
  navSubtype?: 'catalog' | 'collection' | 'folder' | 'tag'
  accessoryLabel: PaletteAccessoryLabel
  commandId?: string
  targetScope?: CommandTargetScope
  palettePriority?: CommandPalettePriority
  tone?: CommandTone
  title: string
  subtitle?: string
  keywords?: readonly string[]
  categoryLabel: string
  active?: boolean
  stateDemoted?: boolean
  orderIndex: number
}

export interface RankedPaletteItem<T extends RankablePaletteItem = RankablePaletteItem> {
  item: T
  sectionKind: PaletteSectionKind
  section: string
  titleRanges: MatchRange[]
  score: number
  pinned: boolean
  quickRating?: QuickRatingMatch
}

export interface RankedPaletteResult<T extends RankablePaletteItem = RankablePaletteItem> {
  items: RankedPaletteItem<T>[]
  showSectionHeaders: boolean
  parsedQuery: ParsedPaletteQuery
  quickRating: QuickRatingMatch | null
  truncatedNavigationCount: number
}

export interface RankPaletteInput<T extends RankablePaletteItem> {
  candidates: readonly T[]
  context: PaletteContextSummary
  usage: CommandUsageSnapshot
  pinnedKeys: readonly string[]
  rawQuery: string
  now: number
  locale?: AppLocale
}

export const EMPTY_NAV_GROUP_CAP = 8
export const FREQUENTLY_USED_MIN_SCORE = 0.2

const PREFIX_MAP: Record<string, { scope: PalettePrefixScope; prefixChar: '>' | '@' | '#' | '/' }> = {
  '>': { scope: 'command', prefixChar: '>' },
  '@': { scope: 'collection', prefixChar: '@' },
  '#': { scope: 'tag', prefixChar: '#' },
  '/': { scope: 'folder', prefixChar: '/' },
}

const QUICK_RATING_RE = /^(?:rate|rating|stars?|评分|星级)\s*([0-5])$/i

export function parsePaletteQuery(raw: string): ParsedPaletteQuery {
  const trimmedStart = raw.trimStart()
  if (trimmedStart.length > 0) {
    const match = PREFIX_MAP[trimmedStart[0]]
    if (match) {
      const term = trimmedStart.slice(1).trim()
      return {
        scope: match.scope,
        prefixChar: match.prefixChar,
        term,
        normalizedTerm: term.toLowerCase(),
      }
    }
  }
  const term = raw.trim()
  return {
    scope: 'all',
    prefixChar: null,
    term,
    normalizedTerm: term.toLowerCase(),
  }
}

export function parseQuickRatingQuery(term: string, locale: AppLocale = 'en'): QuickRatingMatch | null {
  const matched = QUICK_RATING_RE.exec(term.trim())
  if (!matched) {
    return null
  }
  const rating = Number(matched[1])
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) {
    return null
  }
  const previewSuffix = getMessages(locale).palette.quickRatingSuffix(rating)
  return { rating, previewSuffix }
}

function isPhotoMode(mode: PaletteFocusMode): boolean {
  return mode === 'lightbox' || mode === 'photo-selection'
}

function matchesPrefixScope(item: RankablePaletteItem, scope: PalettePrefixScope): boolean {
  if (scope === 'all') {
    return true
  }
  if (scope === 'command') {
    return item.baseGroup === 'command'
  }
  return item.baseGroup === 'navigation' && item.navSubtype === scope
}

function getDecayedUsage(
  record: UsageRecord | undefined,
  item: RankablePaletteItem,
  mode: PaletteFocusMode,
  now: number,
): { global: number; effective: number } {
  if (!record) {
    return { global: 0, effective: 0 }
  }
  const global = computeDecayedScore(record.score, record.lastUsedAt, now)
  if (isPhotoMode(mode) && item.targetScope === 'photo' && record.photoScore !== undefined) {
    const photo = computeDecayedScore(record.photoScore, record.lastUsedAt, now)
    return { global, effective: 0.7 * photo + 0.3 * global }
  }
  return { global, effective: global }
}

function getContextMatchEmptyBoost(item: RankablePaletteItem, context: PaletteContextSummary): number {
  if (isPhotoMode(context.mode)) {
    if (item.commandId === 'missing.relocate' && context.hasMissingInTarget) {
      return 60
    }
    if (item.targetScope === 'photo' || item.commandId === 'view.toggleInspector') {
      return 40
    }
    return 0
  }
  if (context.mode === 'collection-view') {
    return item.targetScope === 'collection' ? 40 : 0
  }
  if (context.mode === 'filtered-browse') {
    return item.targetScope === 'filter' ? 40 : 0
  }
  if (context.mode === 'empty-library') {
    if (item.commandId === 'library.addFolder') {
      return 60
    }
    if (item.commandId === 'library.openLibrary') {
      return 48
    }
    if (item.commandId === 'library.newLibrary') {
      return 40
    }
    return 0
  }
  return 0
}

function getPriorityEmptyWeight(priority: CommandPalettePriority | undefined): number {
  if (priority === 'primary') {
    return 24
  }
  if (priority === 'low') {
    return -16
  }
  return 8
}

function getPrioritySearchOffset(priority: CommandPalettePriority | undefined): number {
  if (priority === 'primary') {
    return 10
  }
  if (priority === 'low') {
    return -8
  }
  return 0
}

function getDemotionPenalty(item: RankablePaletteItem): number {
  if (item.stateDemoted) {
    return 28
  }
  if (item.baseGroup === 'navigation' && item.active) {
    return 18
  }
  return 0
}

function computeEmptyScore(
  item: RankablePaletteItem,
  context: PaletteContextSummary,
  usage: CommandUsageSnapshot,
  now: number,
): { emptyScore: number; decayedGlobal: number; frecencyBoost: number } {
  const { global, effective } = getDecayedUsage(usage.items[item.key], item, context.mode, now)
  const frecencyBoost = Math.min(36, Math.log1p(effective) * 12)
  const contextMatch = getContextMatchEmptyBoost(item, context)
  const priorityWeight = getPriorityEmptyWeight(item.palettePriority)
  const demotionPenalty = getDemotionPenalty(item)
  return {
    emptyScore: contextMatch + priorityWeight + frecencyBoost - demotionPenalty,
    decayedGlobal: global,
    frecencyBoost,
  }
}

function sortEmptySectionEntries<T extends RankablePaletteItem>(
  entries: Array<{ item: T; score: number }>,
): Array<{ item: T; score: number }> {
  return entries.sort((a, b) => {
    const aDanger = a.item.tone === 'danger' ? 1 : 0
    const bDanger = b.item.tone === 'danger' ? 1 : 0
    if (aDanger !== bDanger) {
      return aDanger - bDanger
    }
    if (b.score !== a.score) {
      return b.score - a.score
    }
    return a.item.orderIndex - b.item.orderIndex
  })
}

function getContextSectionConfig(
  context: PaletteContextSummary,
  m: Messages,
): { title: string; matches: (item: RankablePaletteItem) => boolean } | null {
  if (context.mode === 'lightbox') {
    const title = m.palette.sections.photoSingle(
      context.primaryAssetFilename ? middleTruncate(context.primaryAssetFilename, 32) : null,
    )
    return {
      title,
      matches: (item) =>
        item.baseGroup === 'command' &&
        item.palettePriority !== 'low' &&
        (item.targetScope === 'photo' || item.commandId === 'view.toggleInspector'),
    }
  }
  if (context.mode === 'photo-selection') {
    const title = m.palette.sections.selectedPhotos(
      context.targetCount,
      context.primaryAssetFilename ? middleTruncate(context.primaryAssetFilename, 28) : null,
    )
    return {
      title,
      matches: (item) =>
        item.baseGroup === 'command' &&
        item.palettePriority !== 'low' &&
        (item.targetScope === 'photo' || item.commandId === 'view.toggleInspector'),
    }
  }
  if (context.mode === 'collection-view') {
    const title = m.palette.sections.collectionSingle(
      context.activeCollectionTitle ? middleTruncate(context.activeCollectionTitle, 32) : null,
    )
    return {
      title,
      matches: (item) =>
        item.baseGroup === 'command' && item.palettePriority !== 'low' && item.targetScope === 'collection',
    }
  }
  if (context.mode === 'empty-library') {
    return {
      title: m.palette.sections.getStarted,
      matches: (item) =>
        item.commandId === 'library.addFolder' ||
        item.commandId === 'library.openLibrary' ||
        item.commandId === 'library.newLibrary',
    }
  }
  return null
}

function getSearchContextBoost(item: RankablePaletteItem, context: PaletteContextSummary): number {
  if (isPhotoMode(context.mode)) {
    if (item.commandId === 'missing.relocate' && context.hasMissingInTarget) {
      return 28
    }
    if (item.targetScope === 'photo' || item.commandId === 'view.toggleInspector') {
      return 20
    }
    return 0
  }
  if (context.mode === 'collection-view') {
    return item.targetScope === 'collection' ? 20 : 0
  }
  if (context.mode === 'filtered-browse') {
    return item.targetScope === 'filter' ? 20 : 0
  }
  if (context.mode === 'empty-library') {
    if (
      item.commandId === 'library.addFolder' ||
      item.commandId === 'library.openLibrary' ||
      item.commandId === 'library.newLibrary'
    ) {
      return 20
    }
  }
  return 0
}

export function rankPaletteItems<T extends RankablePaletteItem>(input: RankPaletteInput<T>): RankedPaletteResult<T> {
  const { candidates, context, usage, pinnedKeys, rawQuery, now } = input
  const locale: AppLocale = input.locale ?? 'en'
  const m = getMessages(locale)
  const parsedQuery = parsePaletteQuery(rawQuery)
  const pinnedSet = new Set(pinnedKeys)

  if (parsedQuery.term.length > 0) {
    const quickRating =
      parsedQuery.scope === 'all' || parsedQuery.scope === 'command'
        ? parseQuickRatingQuery(parsedQuery.term, locale)
        : null
    const matched: RankedPaletteItem<T>[] = []

    for (const item of candidates) {
      if (!matchesPrefixScope(item, parsedQuery.scope)) {
        continue
      }
      let hit = scoreCommandItem(parsedQuery.term, {
        title: item.title,
        subtitle: item.subtitle,
        keywords: item.keywords,
        categoryLabel: item.categoryLabel,
      })

      let itemQuickRating: QuickRatingMatch | undefined
      if (item.commandId === 'triage.setRating' && quickRating) {
        itemQuickRating = quickRating
        if (!hit) {
          hit = { score: 210, titleRanges: [] }
        } else {
          hit = { score: Math.max(hit.score, 210), titleRanges: hit.titleRanges }
        }
      }

      if (!hit) {
        continue
      }

      const { effective } = getDecayedUsage(usage.items[item.key], item, context.mode, now)
      const isDangerShortQuery = item.tone === 'danger' && parsedQuery.normalizedTerm.length < 2
      const contextBoost = isDangerShortQuery ? 0 : getSearchContextBoost(item, context)
      const rawPriorityOffset = getPrioritySearchOffset(item.palettePriority)
      const priorityOffset = isDangerShortQuery ? Math.min(0, rawPriorityOffset) : rawPriorityOffset
      const frecencyBoost = isDangerShortQuery ? 0 : Math.min(32, Math.log1p(effective) * 10.5)
      const queryBoost = isDangerShortQuery
        ? 0
        : computeQueryAffinityBoost(usage, parsedQuery.normalizedTerm, item.key, now)

      const score = hit.score + contextBoost + priorityOffset + frecencyBoost + queryBoost
      matched.push({
        item,
        sectionKind: 'results',
        section: m.palette.sections.results,
        titleRanges: hit.titleRanges,
        score,
        pinned: pinnedSet.has(item.key),
        quickRating: itemQuickRating,
      })
    }

    matched.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score
      }
      return a.item.orderIndex - b.item.orderIndex
    })

    return {
      items: matched,
      showSectionHeaders: false,
      parsedQuery,
      quickRating,
      truncatedNavigationCount: 0,
    }
  }

  // Scoped empty-term query (e.g. ">", "@", "#", "/") lists all items of that scope without truncation.
  if (parsedQuery.scope !== 'all') {
    const sectionTitle = m.palette.sections.scoped[parsedQuery.scope]
    const entries: Array<{ item: T; score: number }> = []
    for (const item of candidates) {
      if (!matchesPrefixScope(item, parsedQuery.scope)) {
        continue
      }
      const { emptyScore } = computeEmptyScore(item, context, usage, now)
      entries.push({ item, score: emptyScore })
    }
    sortEmptySectionEntries(entries)
    return {
      items: entries.map(({ item, score }) => ({
        item,
        sectionKind: 'scoped',
        section: sectionTitle,
        titleRanges: [],
        score,
        pinned: pinnedSet.has(item.key),
      })),
      showSectionHeaders: true,
      parsedQuery,
      quickRating: null,
      truncatedNavigationCount: 0,
    }
  }

  // Default empty-search mode with strict cross-section deduplication.
  const result: RankedPaletteItem<T>[] = []
  const seen = new Set<string>()
  const byKey = new Map<string, T>()
  for (const item of candidates) {
    byKey.set(item.key, item)
  }

  // 1. Pinned
  for (const key of pinnedKeys) {
    const item = byKey.get(key)
    if (!item || item.tone === 'danger' || seen.has(item.key)) {
      continue
    }
    seen.add(item.key)
    const { emptyScore } = computeEmptyScore(item, context, usage, now)
    result.push({
      item,
      sectionKind: 'pinned',
      section: m.palette.sections.pinned,
      titleRanges: [],
      score: emptyScore,
      pinned: true,
    })
  }

  // 2. Context-aware top section
  const contextSection = getContextSectionConfig(context, m)
  if (contextSection) {
    const entries: Array<{ item: T; score: number }> = []
    for (const item of candidates) {
      if (seen.has(item.key) || !contextSection.matches(item)) {
        continue
      }
      const { emptyScore } = computeEmptyScore(item, context, usage, now)
      entries.push({ item, score: emptyScore })
    }
    sortEmptySectionEntries(entries)
    for (const entry of entries) {
      seen.add(entry.item.key)
      result.push({
        item: entry.item,
        sectionKind: 'context',
        section: contextSection.title,
        titleRanges: [],
        score: entry.score,
        pinned: false,
      })
    }
  }

  // 3. Frequently Used (skipped for empty-library)
  if (context.mode !== 'empty-library') {
    const freqCap = isPhotoMode(context.mode) ? 4 : 5
    const freqRows: Array<{ item: T; score: number }> = []

    if (context.mode === 'filtered-browse') {
      const injectedCmdIds = ['filter.clearAll', 'selection.selectAll', 'filter.toggleBar']
      for (const cmdId of injectedCmdIds) {
        if (freqRows.length >= freqCap) {
          break
        }
        const item = byKey.get(`cmd:${cmdId}`)
        if (!item || seen.has(item.key)) {
          continue
        }
        seen.add(item.key)
        const { emptyScore } = computeEmptyScore(item, context, usage, now)
        freqRows.push({ item, score: emptyScore })
      }
    }

    if (freqRows.length < freqCap) {
      const pool: Array<{ item: T; score: number }> = []
      for (const item of candidates) {
        if (seen.has(item.key) || item.tone === 'danger' || item.palettePriority === 'low') {
          continue
        }
        const { decayedGlobal, frecencyBoost } = computeEmptyScore(item, context, usage, now)
        if (decayedGlobal < FREQUENTLY_USED_MIN_SCORE) {
          continue
        }
        const sortScore = frecencyBoost - getDemotionPenalty(item)
        pool.push({ item, score: sortScore })
      }
      pool.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score
        }
        return a.item.orderIndex - b.item.orderIndex
      })
      for (const entry of pool) {
        if (freqRows.length >= freqCap) {
          break
        }
        seen.add(entry.item.key)
        freqRows.push(entry)
      }
    }

    for (const entry of freqRows) {
      result.push({
        item: entry.item,
        sectionKind: 'frequent',
        section: m.palette.sections.frequentlyUsed,
        titleRanges: [],
        score: entry.score,
        pinned: false,
      })
    }
  }

  // 4. Navigation (skipped for empty-library; cap Collections/Folders/Tags at 8 each by Frecency)
  let truncatedNavigationCount = 0
  if (context.mode !== 'empty-library') {
    const navItems = candidates.filter((item) => !seen.has(item.key) && item.baseGroup === 'navigation')
    const catalogEntries: Array<{ item: T; score: number }> = []
    for (const item of navItems) {
      if (item.navSubtype === 'catalog') {
        seen.add(item.key)
        const { emptyScore } = computeEmptyScore(item, context, usage, now)
        catalogEntries.push({ item, score: emptyScore })
      }
    }
    for (const entry of catalogEntries) {
      result.push({
        item: entry.item,
        sectionKind: 'navigation',
        section: m.palette.sections.navigation,
        titleRanges: [],
        score: entry.score,
        pinned: false,
      })
    }

    const navSubtypes: Array<'collection' | 'folder' | 'tag'> = ['collection', 'folder', 'tag']
    for (const subtype of navSubtypes) {
      const groupEntries: Array<{ item: T; score: number }> = []
      for (const item of navItems) {
        if (seen.has(item.key) || item.navSubtype !== subtype) {
          continue
        }
        const { frecencyBoost } = computeEmptyScore(item, context, usage, now)
        groupEntries.push({
          item,
          score: frecencyBoost - (item.active ? 18 : 0),
        })
      }
      groupEntries.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score
        }
        return a.item.orderIndex - b.item.orderIndex
      })
      if (groupEntries.length > EMPTY_NAV_GROUP_CAP) {
        truncatedNavigationCount += groupEntries.length - EMPTY_NAV_GROUP_CAP
      }
      for (const entry of groupEntries.slice(0, EMPTY_NAV_GROUP_CAP)) {
        seen.add(entry.item.key)
        result.push({
          item: entry.item,
          sectionKind: 'navigation',
          section: m.palette.sections.navigation,
          titleRanges: [],
          score: entry.score,
          pinned: false,
        })
      }
    }
  }

  // 5. Commands
  const commandEntries: Array<{ item: T; score: number }> = []
  for (const item of candidates) {
    if (seen.has(item.key) || item.baseGroup !== 'command') {
      continue
    }
    const { emptyScore } = computeEmptyScore(item, context, usage, now)
    commandEntries.push({ item, score: emptyScore })
  }
  sortEmptySectionEntries(commandEntries)
  for (const entry of commandEntries) {
    seen.add(entry.item.key)
    result.push({
      item: entry.item,
      sectionKind: 'commands',
      section: m.palette.sections.commands,
      titleRanges: [],
      score: entry.score,
      pinned: false,
    })
  }

  // 6. Libraries
  const libraryEntries: Array<{ item: T; score: number }> = []
  for (const item of candidates) {
    if (seen.has(item.key) || item.baseGroup !== 'library') {
      continue
    }
    const { frecencyBoost } = computeEmptyScore(item, context, usage, now)
    libraryEntries.push({ item, score: frecencyBoost })
  }
  libraryEntries.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score
    }
    return a.item.orderIndex - b.item.orderIndex
  })
  for (const entry of libraryEntries) {
    seen.add(entry.item.key)
    result.push({
      item: entry.item,
      sectionKind: 'libraries',
      section: m.palette.sections.libraries,
      titleRanges: [],
      score: entry.score,
      pinned: false,
    })
  }

  return {
    items: result,
    showSectionHeaders: true,
    parsedQuery,
    quickRating: null,
    truncatedNavigationCount,
  }
}
