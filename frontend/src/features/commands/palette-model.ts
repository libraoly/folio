import type {
  PaletteAccessoryLabel,
  PaletteContextSummary,
  PaletteFocusMode,
  ParsedPaletteQuery,
  RankablePaletteItem,
} from '@/lib/command-ranking'
import type { CommandCategory, CommandTone } from '@/lib/command-registry'
import { getMessages, type AppLocale } from '@/lib/i18n'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO, CollectionDTO, LibraryStore, RootDTO, TagDTO, WorkspaceStore } from '@/stores'
import type { FolioHotkeyId } from './app-hotkeys'
import type { FolioCommandRegistry } from './folio-commands'

export const CATEGORY_LABELS: Record<CommandCategory, string> = {
  view: 'View',
  selection: 'Selection',
  filter: 'Filter',
  triage: 'Triage',
  tags: 'Tags',
  collection: 'Collection',
  export: 'Export',
  missing: 'Missing',
  folder: 'Folder',
  tag: 'Tag',
  library: 'Library',
}

export interface PaletteContext extends PaletteContextSummary {
  targetIds: readonly number[]
  primaryAsset: AssetDTO | null
  activeCollection: CollectionDTO | null
  commonRating: number | null
  commonPickStatus: 'none' | 'pick' | 'reject' | null
}

export type PaletteEntityMeta =
  | {
      kind: 'collection'
      id: number
      key: string
      title: string
      subtitle: string
      collection: CollectionDTO
    }
  | {
      kind: 'folder'
      id: number
      key: string
      title: string
      subtitle: string
      root: RootDTO
    }
  | {
      kind: 'tag'
      id: number
      key: string
      title: string
      subtitle: string
      tag: TagDTO
    }

export interface SecondaryPaletteAction {
  label: string
  transfersFocus?: boolean
  run: () => void
}

export type PaletteIconKind =
  | { kind: 'nav-all' }
  | { kind: 'nav-missing' }
  | { kind: 'nav-collection' }
  | { kind: 'nav-folder'; offline: boolean }
  | { kind: 'nav-tag' }
  | { kind: 'library' }
  | { kind: 'command'; id: string }
  | { kind: 'fallback-collection' }
  | { kind: 'fallback-tag' }
  | { kind: 'rate-clear' }

export interface PaletteRootCandidate extends RankablePaletteItem {
  countLabel?: string
  countTone?: 'muted' | 'warn'
  tooltip?: string
  badgeText?: string
  badgeTone?: 'neutral' | 'warn' | 'accent'
  badgeIcon?: 'target'
  hotkeyId?: FolioHotkeyId
  shortcutHint?: string
  transfersFocus?: boolean
  pinnable: boolean
  iconKind: PaletteIconKind
  run: () => void
  secondaryAction?: SecondaryPaletteAction
  entityMeta?: PaletteEntityMeta
}

export function formatPhotoCount(count: number, locale: AppLocale = 'en'): string {
  return getMessages(locale).common.photoCount(count)
}

function parentDirectory(absPath: string): string {
  const trimmed = absPath.replace(/[\\/]+$/, '')
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return lastSlash > 0 ? trimmed.slice(0, lastSlash) : ''
}

export interface RatingSubViewItem {
  key: string
  rating: number
  title: string
  shortcut: string
  active: boolean
  keywords: readonly string[]
}

export interface EntityActionItem {
  key: string
  title: string
  subtitle?: string
  shortcut?: string
  tone?: CommandTone
  active?: boolean
  transfersFocus?: boolean
  skipUsageRecord?: boolean
  iconKind: PaletteIconKind
  run: () => void
}

export type PaletteView =
  | { kind: 'root' }
  | {
      kind: 'rate'
      targetIds: readonly number[]
      targetLabel: string
      currentRating: number | null
      savedRootQuery: string
    }
  | {
      kind: 'entity-actions'
      entity: PaletteEntityMeta
      savedRootQuery: string
    }

export function resolvePaletteContext(library: LibraryStore, workspace: WorkspaceStore): PaletteContext {
  const lightboxOpen = workspace.lightboxOpen()
  const lightboxAssetId = workspace.lightboxAssetId()
  const selectedIds = Array.from(workspace.selectedAssetIds())
  const activeCollection = library.activeCollection()
  const hasActiveFilters = library.hasActiveFilters()
  const hasRoots = library.hasRoots()

  let mode: PaletteFocusMode = 'browse'
  let targetIds: number[] = []
  if (lightboxOpen && lightboxAssetId !== null) {
    mode = 'lightbox'
    targetIds = [lightboxAssetId]
  } else if (selectedIds.length > 0) {
    mode = 'photo-selection'
    targetIds = selectedIds
  } else if (activeCollection !== null) {
    mode = 'collection-view'
  } else if (!hasRoots) {
    mode = 'empty-library'
  } else if (hasActiveFilters) {
    mode = 'filtered-browse'
  }

  const assets = library.assets()
  const targetSet = new Set(targetIds)
  const targetAssets = targetIds.length > 0 ? assets.filter((a) => targetSet.has(a.id)) : []
  const primaryId = lightboxOpen && lightboxAssetId !== null ? lightboxAssetId : workspace.primarySelectedAssetId()
  const primaryAsset =
    primaryId !== null
      ? (targetAssets.find((a) => a.id === primaryId) ??
        assets.find((a) => a.id === primaryId) ??
        targetAssets[0] ??
        null)
      : null

  let hasMissingInTarget = false
  let commonRating: number | null = null
  let commonPickStatus: 'none' | 'pick' | 'reject' | null = null

  if (targetAssets.length > 0) {
    hasMissingInTarget = targetAssets.some((a) => a.status === 'missing')
    const firstRating = targetAssets[0].rating
    if (targetAssets.every((a) => a.rating === firstRating)) {
      commonRating = firstRating
    }
    const firstPick = targetAssets[0].pickStatus
    if (
      (firstPick === 'none' || firstPick === 'pick' || firstPick === 'reject') &&
      targetAssets.every((a) => a.pickStatus === firstPick)
    ) {
      commonPickStatus = firstPick
    }
  }

  return {
    mode,
    targetIds,
    targetCount: targetIds.length,
    primaryAsset,
    primaryAssetFilename: primaryAsset?.filename ?? null,
    hasMissingInTarget,
    activeCollection,
    activeCollectionTitle: activeCollection?.title ?? null,
    hasActiveFilters,
    hasRoots,
    commonRating,
    commonPickStatus,
  }
}

export function formatPhotoTargetLabel(context: PaletteContext, locale: AppLocale = 'en'): string {
  if (context.targetIds.length === 1 && context.primaryAssetFilename) {
    return middleTruncate(context.primaryAssetFilename, 26)
  }
  return getMessages(locale).common.photoCount(context.targetIds.length)
}

export async function toggleTagOnTargets(
  library: LibraryStore,
  tag: TagDTO,
  targetIds: readonly number[],
): Promise<void> {
  if (targetIds.length === 0) {
    return
  }
  const rows = await library.getSelectionTags(targetIds)
  const existing = rows.find((r) => r.tagId === tag.id)
  if (existing && existing.count >= targetIds.length) {
    await library.batchUpdateAssetTags(targetIds, [], [tag.id])
    return
  }
  await library.batchUpdateAssetTags(targetIds, [tag.name], [])
}

export function buildValidLibraryKeys(library: LibraryStore): Set<string> {
  const keys = new Set<string>()
  for (const col of library.collections()) {
    keys.add(`nav:col:${col.id}`)
  }
  for (const root of library.activeRoots()) {
    keys.add(`nav:root:${root.id}`)
  }
  for (const tag of library.tags()) {
    keys.add(`nav:tag:${tag.id}`)
  }
  return keys
}

export function buildRootCandidates(params: {
  library: LibraryStore
  workspace: WorkspaceStore
  commands: FolioCommandRegistry
  context: PaletteContext
  locale?: AppLocale
}): PaletteRootCandidate[] {
  const { library, workspace, commands, context } = params
  const locale: AppLocale = params.locale ?? workspace.locale?.() ?? 'en'
  const m = getMessages(locale)
  const items: PaletteRootCandidate[] = []
  let orderIndex = 0
  const isLightbox = workspace.lightboxOpen()
  const wailsConnected = library.wailsConnected()
  const targetIds = context.targetIds

  const navigateAndReveal = (fn: () => void) => {
    if (isLightbox) {
      workspace.closeLightbox()
    }
    fn()
    workspace.closeDrawer()
  }

  // Navigation: All Photos & Missing
  items.push({
    key: 'nav:all',
    baseGroup: 'navigation',
    navSubtype: 'catalog',
    accessoryLabel: m.palette.accessories.library,
    categoryLabel: m.sidebar.catalog,
    title: m.views.allPhotos,
    countLabel: formatPhotoCount(library.totalOnline(), locale),
    keywords: ['all', 'photos', 'catalog', 'library', 'home', '全部照片', '图库'],
    active:
      library.selectedRootId() === 0 &&
      library.selectedTagId() === 0 &&
      library.selectedCollectionId() === 0 &&
      library.filter().status !== 'missing',
    pinnable: true,
    iconKind: { kind: 'nav-all' },
    run: () => navigateAndReveal(() => library.selectRoot(0)),
    orderIndex: orderIndex++,
  })

  if (library.totalMissing() > 0) {
    items.push({
      key: 'nav:missing',
      baseGroup: 'navigation',
      navSubtype: 'catalog',
      accessoryLabel: m.palette.accessories.library,
      categoryLabel: m.sidebar.catalog,
      title: m.views.missingPhotos,
      countLabel: formatPhotoCount(library.totalMissing(), locale),
      countTone: 'warn',
      keywords: ['missing', 'offline', 'relocate', '缺失照片', '离线'],
      active:
        library.selectedRootId() === 0 &&
        library.selectedTagId() === 0 &&
        library.selectedCollectionId() === 0 &&
        library.filter().status === 'missing',
      pinnable: true,
      iconKind: { kind: 'nav-missing' },
      run: () =>
        navigateAndReveal(() => {
          library.selectMissing()
          workspace.setFilterBarOpen(true)
        }),
      orderIndex: orderIndex++,
    })
  }

  // Collections
  const targetColId = library.targetCollectionId()
  for (const col of library.collections()) {
    const isTarget = col.id === targetColId
    const countLabel = formatPhotoCount(col.itemCount, locale)
    const key = `nav:col:${col.id}`
    const secondaryAction: SecondaryPaletteAction | undefined =
      targetIds.length > 0 && wailsConnected
        ? {
            label: m.palette.secondary.addPhoto(targetIds.length),
            run: () => {
              void library.addAssetsToCollection(col.id, targetIds)
            },
          }
        : undefined
    items.push({
      key,
      baseGroup: 'navigation',
      navSubtype: 'collection',
      accessoryLabel: m.palette.accessories.collection,
      categoryLabel: m.palette.categories.collection,
      title: col.title,
      countLabel,
      keywords: ['collection', 'curate', '精选集', col.description].filter(Boolean),
      badgeText: isTarget ? m.palette.badges.quickAdd : undefined,
      badgeTone: isTarget ? 'accent' : undefined,
      badgeIcon: isTarget ? 'target' : undefined,
      active: library.selectedCollectionId() === col.id,
      pinnable: true,
      iconKind: { kind: 'nav-collection' },
      run: () => navigateAndReveal(() => library.selectCollection(col.id)),
      secondaryAction,
      entityMeta: {
        kind: 'collection',
        id: col.id,
        key,
        title: col.title,
        subtitle: countLabel,
        collection: col,
      },
      orderIndex: orderIndex++,
    })
  }

  // Folders
  const activeRoots = library.activeRoots()
  const rootTitleCounts = new Map<string, number>()
  for (const root of activeRoots) {
    const title = root.label || middleTruncate(root.absPath, 28)
    rootTitleCounts.set(title, (rootTitleCounts.get(title) ?? 0) + 1)
  }

  for (const root of activeRoots) {
    const title = root.label || middleTruncate(root.absPath, 28)
    const countLabel = formatPhotoCount(root.onlineCount, locale)
    const parent = root.label && (rootTitleCounts.get(title) ?? 0) > 1 ? parentDirectory(root.absPath) : ''
    const disambiguateSubtitle = parent ? middleTruncate(parent, 28) : undefined
    const key = `nav:root:${root.id}`
    const canRescan = commands.isEnabled('folder.rescan', root)
    items.push({
      key,
      baseGroup: 'navigation',
      navSubtype: 'folder',
      accessoryLabel: m.palette.accessories.folder,
      categoryLabel: m.palette.categories.folder,
      title,
      countLabel,
      subtitle: disambiguateSubtitle,
      tooltip: root.absPath,
      keywords: ['folder', 'root', '文件夹', root.absPath],
      badgeText: root.status === 'offline' ? m.palette.badges.offline : undefined,
      badgeTone: root.status === 'offline' ? 'neutral' : undefined,
      active: library.selectedRootId() === root.id,
      pinnable: true,
      iconKind: { kind: 'nav-folder', offline: root.status === 'offline' },
      run: () => navigateAndReveal(() => library.selectRoot(root.id)),
      secondaryAction: canRescan
        ? {
            label: m.palette.secondary.rescan,
            run: () => {
              commands.execute('folder.rescan', root, 'palette')
            },
          }
        : undefined,
      entityMeta: {
        kind: 'folder',
        id: root.id,
        key,
        title,
        subtitle: middleTruncate(root.absPath, 42),
        root,
      },
      orderIndex: orderIndex++,
    })
  }

  // Tags
  for (const tag of library.tags()) {
    const countLabel = formatPhotoCount(tag.assetCount, locale)
    const key = `nav:tag:${tag.id}`
    const secondaryAction: SecondaryPaletteAction | undefined =
      targetIds.length > 0 && wailsConnected
        ? {
            label: m.palette.secondary.toggleTag(targetIds.length),
            run: () => {
              void toggleTagOnTargets(library, tag, targetIds)
            },
          }
        : undefined
    items.push({
      key,
      baseGroup: 'navigation',
      navSubtype: 'tag',
      accessoryLabel: m.palette.accessories.tag,
      categoryLabel: m.palette.categories.tag,
      title: tag.name,
      countLabel,
      keywords: ['tag', 'label', '标签'],
      active: library.selectedTagId() === tag.id,
      pinnable: true,
      iconKind: { kind: 'nav-tag' },
      run: () => navigateAndReveal(() => library.selectTag(tag.id)),
      secondaryAction,
      entityMeta: {
        kind: 'tag',
        id: tag.id,
        key,
        title: tag.name,
        subtitle: countLabel,
        tag,
      },
      orderIndex: orderIndex++,
    })
  }

  // Registry Commands
  for (const cmd of commands.list()) {
    if (cmd.palette === false) {
      continue
    }
    if (isLightbox && cmd.scope === 'browse') {
      continue
    }
    if (!commands.isVisible(cmd.id) || !commands.isEnabled(cmd.id)) {
      continue
    }
    const title = commands.getTitle(cmd.id)
    const active = commands.isActive(cmd.id)
    const stateDemoted =
      (cmd.id === 'triage.pick' && context.commonPickStatus === 'pick') ||
      (cmd.id === 'triage.reject' && context.commonPickStatus === 'reject') ||
      (cmd.id === 'triage.unflag' && context.commonPickStatus === 'none') ||
      (cmd.id === 'collection.setCover' && active)

    const accessoryLabel: PaletteAccessoryLabel =
      cmd.targetScope === 'photo' ? m.palette.accessories.photo : m.palette.accessories.command
    items.push({
      key: `cmd:${cmd.id}`,
      baseGroup: 'command',
      accessoryLabel,
      commandId: cmd.id,
      targetScope: cmd.targetScope,
      palettePriority: cmd.palettePriority,
      tone: cmd.tone,
      categoryLabel: m.palette.categories[cmd.category],
      title,
      keywords: cmd.keywords,
      active,
      stateDemoted,
      transfersFocus: commands.transfersFocus(cmd.id),
      pinnable: cmd.tone !== 'danger' && cmd.id !== 'palette.resetRanking',
      badgeText: undefined,
      badgeTone: undefined,
      iconKind: { kind: 'command', id: cmd.id },
      run: () => {
        commands.execute(cmd.id)
      },
      orderIndex: orderIndex++,
    })
  }

  // Inactive Libraries
  for (const lib of library.registeredLibraries()) {
    if (lib.active) {
      continue
    }
    items.push({
      key: `lib:${lib.uuid}`,
      baseGroup: 'library',
      accessoryLabel: m.palette.accessories.library,
      categoryLabel: m.palette.categories.library,
      title: m.palette.switchLibrary(lib.name),
      subtitle: middleTruncate(lib.dir, 36),
      keywords: ['library', 'switch', 'catalog', '照片库', '切换', lib.name],
      pinnable: true,
      iconKind: { kind: 'library' },
      run: () => library.switchLibrary(lib.dir),
      orderIndex: orderIndex++,
    })
  }

  return items
}

export function buildRatingSubViewItems(currentRating: number | null, locale: AppLocale = 'en'): RatingSubViewItem[] {
  const cm = getMessages(locale).commands
  const items: RatingSubViewItem[] = []
  for (let rating = 0; rating <= 5; rating += 1) {
    items.push({
      key: `rate:${rating}`,
      rating,
      title: cm.rateStar(rating),
      shortcut: String(rating),
      active: currentRating === rating,
      keywords:
        rating === 0
          ? ['0', 'clear', 'none', 'reset', '清除']
          : [String(rating), 'star', 'stars', 'rate', `${rating}星`],
    })
  }
  return items
}

export function buildEntityActionItems(params: {
  entity: PaletteEntityMeta
  context: PaletteContext
  library: LibraryStore
  workspace: WorkspaceStore
  commands: FolioCommandRegistry
  locale?: AppLocale
}): EntityActionItem[] {
  const { entity, context, library, workspace, commands } = params
  const locale: AppLocale = params.locale ?? workspace.locale?.() ?? 'en'
  const ea = getMessages(locale).palette.entityActions
  const items: EntityActionItem[] = []
  const targetIds = context.targetIds
  const wailsConnected = library.wailsConnected()
  const navigateAndReveal = (fn: () => void) => {
    if (workspace.lightboxOpen()) {
      workspace.closeLightbox()
    }
    fn()
    workspace.closeDrawer()
  }

  if (entity.kind === 'collection') {
    const col = entity.collection
    items.push({
      key: `entity:col:open:${col.id}`,
      title: ea.openCollection,
      subtitle: entity.subtitle,
      shortcut: '↵',
      active: library.selectedCollectionId() === col.id,
      iconKind: { kind: 'nav-collection' },
      run: () => navigateAndReveal(() => library.selectCollection(col.id)),
    })

    if (targetIds.length > 0 && wailsConnected) {
      items.push({
        key: `entity:col:add:${col.id}`,
        title: ea.addSelectedToCollection(targetIds.length),
        shortcut: '⌘↵',
        iconKind: { kind: 'command', id: 'collection.quickAdd' },
        run: () => {
          void library.addAssetsToCollection(col.id, targetIds)
        },
      })
    }

    const colCmdIds = [
      'collection.export',
      'collection.toggleTarget',
      'collection.edit',
      'collection.resetCover',
      'collection.delete',
    ] as const
    for (const cmdId of colCmdIds) {
      if (!commands.isVisible(cmdId, col) || !commands.isEnabled(cmdId, col)) {
        continue
      }
      const def = commands.get(cmdId)
      items.push({
        key: `entity:${cmdId}:${col.id}`,
        title: commands.getTitle(cmdId, col),
        tone: def?.tone,
        transfersFocus: commands.transfersFocus(cmdId, col),
        skipUsageRecord: def?.tone === 'danger',
        iconKind: { kind: 'command', id: cmdId },
        run: () => {
          commands.execute(cmdId, col)
        },
      })
    }
    return items
  }

  if (entity.kind === 'folder') {
    const root = entity.root
    items.push({
      key: `entity:root:open:${root.id}`,
      title: ea.openFolder,
      subtitle: entity.subtitle,
      shortcut: '↵',
      active: library.selectedRootId() === root.id,
      iconKind: { kind: 'nav-folder', offline: root.status === 'offline' },
      run: () => navigateAndReveal(() => library.selectRoot(root.id)),
    })

    const rootCmdIds = ['folder.rescan', 'folder.prewarm', 'folder.relocate', 'folder.remove'] as const
    for (const cmdId of rootCmdIds) {
      if (!commands.isVisible(cmdId, root) || !commands.isEnabled(cmdId, root)) {
        continue
      }
      const def = commands.get(cmdId)
      items.push({
        key: `entity:${cmdId}:${root.id}`,
        title: commands.getTitle(cmdId, root),
        shortcut: cmdId === 'folder.rescan' ? '⌘↵' : undefined,
        tone: def?.tone,
        transfersFocus: commands.transfersFocus(cmdId, root),
        skipUsageRecord: def?.tone === 'danger',
        iconKind: { kind: 'command', id: cmdId },
        run: () => {
          commands.execute(cmdId, root)
        },
      })
    }
    return items
  }

  const tag = entity.tag
  items.push({
    key: `entity:tag:open:${tag.id}`,
    title: ea.filterByTag,
    subtitle: entity.subtitle,
    shortcut: '↵',
    active: library.selectedTagId() === tag.id,
    iconKind: { kind: 'nav-tag' },
    run: () => navigateAndReveal(() => library.selectTag(tag.id)),
  })

  if (targetIds.length > 0 && wailsConnected) {
    items.push({
      key: `entity:tag:toggle:${tag.id}`,
      title: ea.toggleTagOnSelected(targetIds.length),
      shortcut: '⌘↵',
      iconKind: { kind: 'command', id: 'tags.editSelection' },
      run: () => {
        void toggleTagOnTargets(library, tag, targetIds)
      },
    })
  }

  const tagCmdIds = ['tag.rename', 'tag.delete'] as const
  for (const cmdId of tagCmdIds) {
    if (!commands.isVisible(cmdId, tag) || !commands.isEnabled(cmdId, tag)) {
      continue
    }
    const def = commands.get(cmdId)
    items.push({
      key: `entity:${cmdId}:${tag.id}`,
      title: commands.getTitle(cmdId, tag),
      tone: def?.tone,
      transfersFocus: commands.transfersFocus(cmdId, tag),
      skipUsageRecord: def?.tone === 'danger',
      iconKind: { kind: 'command', id: cmdId },
      run: () => {
        commands.execute(cmdId, tag)
      },
    })
  }
  return items
}

export function buildZeroResultFallbacks(params: {
  parsedQuery: ParsedPaletteQuery
  context: PaletteContext
  library: LibraryStore
  locale?: AppLocale
}): PaletteRootCandidate[] {
  const { parsedQuery, context, library } = params
  if (!parsedQuery.term || context.targetIds.length === 0 || !library.wailsConnected()) {
    return []
  }

  const cleanName = parsedQuery.term.replace(/\s+/g, ' ').trim()
  if (!cleanName) {
    return []
  }

  const m = getMessages(params.locale ?? 'en')
  const fb = m.palette.fallbackCreate
  const targetIds = context.targetIds
  const countLabel = fb.targetPhotos(targetIds.length)
  const fallbacks: PaletteRootCandidate[] = []

  if ((parsedQuery.scope === 'all' || parsedQuery.scope === 'collection') && cleanName.length <= 120) {
    fallbacks.push({
      key: 'fallback:create-collection',
      baseGroup: 'command',
      accessoryLabel: m.palette.accessories.collection,
      categoryLabel: m.palette.categories.collection,
      title: fb.createCollection(cleanName, countLabel),
      pinnable: false,
      iconKind: { kind: 'fallback-collection' },
      run: () => {
        void library.createCollection(cleanName, '', { initialAssetIds: targetIds })
      },
      orderIndex: 0,
    })
  }

  if ((parsedQuery.scope === 'all' || parsedQuery.scope === 'tag') && cleanName.length <= 64) {
    fallbacks.push({
      key: 'fallback:create-tag',
      baseGroup: 'command',
      accessoryLabel: m.palette.accessories.tag,
      categoryLabel: m.palette.categories.tag,
      title: fb.createTag(cleanName, countLabel),
      pinnable: false,
      iconKind: { kind: 'fallback-tag' },
      run: () => {
        void library.batchUpdateAssetTags(targetIds, [cleanName], [])
      },
      orderIndex: 1,
    })
  }

  return fallbacks
}
