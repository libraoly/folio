import { createCommandRegistry, type CommandRegistry } from '@/lib/command-registry'
import { resetCommandUsage } from '@/lib/command-usage'
import type { AssetDTO, CollectionDTO, LibraryStore, RootDTO, TagDTO, WorkspaceStore } from '@/stores'

export interface FolioCommandDialogs {
  requestRemoveRoot?: (root: RootDTO) => void
  requestCreateTag?: () => void
  requestRenameTag?: (tag: TagDTO) => void
  requestDeleteTag?: (tag: TagDTO) => void
  requestCreateCollection?: (options?: { initialAssetIds?: readonly number[]; setAsTarget?: boolean }) => void
  requestEditCollection?: (collection: CollectionDTO) => void
  requestDeleteCollection?: (collection: CollectionDTO) => void
}

export interface FolioCommandContext {
  workspace: WorkspaceStore
  library: LibraryStore
  dialogs: FolioCommandDialogs
}

export type FolioCommandRegistry = CommandRegistry<FolioCommandContext>

export function resolveActiveLibraryUuid(library: LibraryStore): string {
  return library.activeLibraryUUID?.() ?? library.appState().activeLibrary?.uuid ?? ''
}

export function resolveCommandTargetIds(ctx: FolioCommandContext): number[] {
  const lbId = ctx.workspace.lightboxAssetId()
  if (lbId !== null) {
    return [lbId]
  }
  return Array.from(ctx.workspace.selectedAssetIds())
}

export function commandTargetCount(ctx: FolioCommandContext): number {
  return ctx.workspace.lightboxAssetId() !== null ? 1 : ctx.workspace.selectedAssetIds().size
}

export function hasCommandTargets(ctx: FolioCommandContext): boolean {
  return commandTargetCount(ctx) > 0
}

function hasMissingTarget(ctx: FolioCommandContext): boolean {
  if (!hasCommandTargets(ctx)) {
    return false
  }
  const lbId = ctx.workspace.lightboxAssetId()
  if (lbId !== null) {
    return ctx.library.assets().some((a) => a.id === lbId && a.status === 'missing')
  }
  const selected = ctx.workspace.selectedAssetIds()
  return ctx.library.assets().some((a) => selected.has(a.id) && a.status === 'missing')
}

export function resolveTargetAssets(ctx: FolioCommandContext): AssetDTO[] {
  const ids = resolveCommandTargetIds(ctx)
  if (ids.length === 0) {
    return []
  }
  const targetSet = new Set(ids)
  return ctx.library.assets().filter((a) => targetSet.has(a.id))
}

export function resolveMissingTargetIds(ctx: FolioCommandContext): number[] {
  return resolveTargetAssets(ctx)
    .filter((a) => a.status === 'missing')
    .map((a) => a.id)
}

export function createFolioCommandRegistry(getContext: () => FolioCommandContext): FolioCommandRegistry {
  const registry = createCommandRegistry<FolioCommandContext>(getContext)

  registry.register({
    id: 'command.palette',
    title: 'Command Palette',
    category: 'view',
    keywords: ['command', 'palette', 'search', 'jump'],
    palette: false,
    targetScope: 'global',
    hotkeyId: 'command.palette',
    scope: 'global',
    run: (ctx) => ctx.workspace.toggleCommandPalette(),
  })

  registry.register({
    id: 'help.shortcuts',
    title: 'Keyboard Shortcuts…',
    category: 'view',
    keywords: ['help', 'shortcuts', 'hotkeys', 'keymap', 'cheatsheet', '快捷键'],
    targetScope: 'global',
    transfersFocus: true,
    hotkeyId: 'help.shortcuts',
    scope: 'global',
    run: (ctx) => ctx.workspace.toggleShortcutsHelp(),
  })

  registry.register({
    id: 'settings.open',
    title: 'Settings…',
    category: 'view',
    keywords: [
      'settings',
      'preferences',
      'config',
      'appearance',
      'theme',
      'cache',
      'storage',
      'library',
      'export',
      'watermark',
      'presets',
      'about',
      '设置',
      '偏好',
    ],
    targetScope: 'global',
    transfersFocus: true,
    hotkeyId: 'settings.open',
    scope: 'global',
    run: (ctx) => ctx.workspace.openSettings(),
  })

  registry.register({
    id: 'edit.undo',
    title: (ctx) => {
      const notice = ctx.library.batchNotice()
      return notice?.title ? `Undo: ${notice.title}` : 'Undo Batch Action'
    },
    category: 'triage',
    keywords: ['undo', 'revert', '撤销'],
    targetScope: 'global',
    hotkeyId: 'edit.undo',
    scope: 'global',
    enabled: (ctx) => ctx.library.canUndoBatchNotice(),
    run: (ctx) => {
      ctx.library.undoBatchNotice()
    },
  })

  registry.register({
    id: 'view.toggleSidebar',
    title: 'Toggle Sidebar',
    category: 'view',
    keywords: ['sidebar', 'navigation', 'folders'],
    targetScope: 'global',
    hotkeyId: 'view.toggleSidebar',
    scope: 'browse',
    run: (ctx) => ctx.workspace.toggleSidebar(),
  })

  registry.register({
    id: 'view.densityDecrease',
    title: 'Smaller Grid Thumbnails',
    category: 'view',
    keywords: ['zoom', 'density', 'smaller'],
    targetScope: 'global',
    palettePriority: 'low',
    hotkeyId: 'view.densityDecrease',
    scope: 'browse',
    run: (ctx) => ctx.workspace.stepDensity(-1),
  })

  registry.register({
    id: 'view.densityIncrease',
    title: 'Larger Grid Thumbnails',
    category: 'view',
    keywords: ['zoom', 'density', 'larger'],
    targetScope: 'global',
    palettePriority: 'low',
    hotkeyId: 'view.densityIncrease',
    scope: 'browse',
    run: (ctx) => ctx.workspace.stepDensity(1),
  })

  registry.register({
    id: 'view.toggleBadges',
    title: 'Toggle Format Badges',
    category: 'view',
    keywords: ['badges', 'raw', 'png', 'jpg'],
    targetScope: 'global',
    hotkeyId: 'view.toggleBadges',
    scope: 'browse',
    active: (ctx) => ctx.workspace.showBadges(),
    run: (ctx) => ctx.workspace.toggleBadges(),
  })

  registry.register({
    id: 'view.toggleInspector',
    title: 'Toggle Inspector',
    category: 'view',
    keywords: ['inspector', 'exif', 'metadata'],
    targetScope: 'global',
    hotkeyId: 'view.toggleInspector',
    scope: 'photo',
    enabled: (ctx) => ctx.workspace.lightboxOpen() || ctx.library.assets().length > 0,
    active: (ctx) =>
      ctx.workspace.lightboxOpen() ? ctx.workspace.lightboxInspectorOpen() : ctx.workspace.browseInspectorOpen(),
    run: (ctx) => {
      if (ctx.workspace.lightboxOpen()) {
        ctx.workspace.toggleLightboxInspector()
      } else {
        ctx.workspace.toggleBrowseInspector()
      }
    },
  })

  registry.register({
    id: 'view.toggleTheme',
    title: (ctx) => (ctx.workspace.mode() === 'dark' ? 'Switch to Paper Light' : 'Switch to Darkroom'),
    category: 'view',
    keywords: ['theme', 'dark', 'light', 'appearance'],
    targetScope: 'global',
    run: (ctx) => ctx.workspace.toggleMode(),
  })

  registry.register({
    id: 'palette.resetRanking',
    title: 'Reset Command Ranking',
    category: 'view',
    keywords: ['reset', 'ranking', 'history', 'usage', 'frecency', 'clear', 'palette'],
    targetScope: 'global',
    palettePriority: 'low',
    run: (ctx) => {
      resetCommandUsage(resolveActiveLibraryUuid(ctx.library))
    },
  })

  registry.register({
    id: 'filter.focusSearch',
    title: 'Search Photos',
    category: 'filter',
    keywords: ['search', 'find', 'query', 'cjk'],
    targetScope: 'filter',
    transfersFocus: true,
    hotkeyId: 'filter.focusSearch',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    run: (ctx) => ctx.workspace.focusSearchInput(),
  })

  registry.register({
    id: 'filter.toggleBar',
    title: 'Toggle Filter Bar',
    category: 'filter',
    keywords: ['filter', 'facets', 'format', 'rating', 'year'],
    targetScope: 'filter',
    hotkeyId: 'filter.toggleBar',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    active: (ctx) => ctx.workspace.filterBarOpen(),
    run: (ctx) => ctx.workspace.toggleFilterBar(),
  })

  registry.register({
    id: 'filter.clearAll',
    title: 'Clear Search & Filters',
    category: 'filter',
    keywords: ['clear', 'reset', 'filter', 'search'],
    targetScope: 'filter',
    palettePriority: 'primary',
    hotkeyId: 'filter.clearAll',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasActiveFilters(),
    run: (ctx) => ctx.library.clearFilters(),
  })

  registry.register({
    id: 'selection.selectAll',
    title: 'Select All Photos',
    category: 'selection',
    keywords: ['select', 'all'],
    targetScope: 'global',
    hotkeyId: 'selection.selectAll',
    scope: 'browse',
    enabled: (ctx) => ctx.library.assets().length > 0,
    run: (ctx) => {
      ctx.workspace.selectAllAssets(ctx.library.assets().map((a) => a.id))
    },
  })

  registry.register({
    id: 'selection.clear',
    title: 'Clear Selection',
    category: 'selection',
    keywords: ['deselect', 'clear'],
    targetScope: 'global',
    palettePriority: 'low',
    hotkeyId: 'selection.clear',
    scope: 'browse',
    enabled: (ctx) =>
      Boolean(ctx.workspace.isCompact?.() && ctx.workspace.drawerOpen?.()) ||
      Boolean(ctx.workspace.isCompactInspector?.() && ctx.workspace.browseInspectorOpen?.()) ||
      ctx.workspace.hasSelection(),
    run: (ctx) => {
      if (ctx.workspace.isCompact?.() && ctx.workspace.drawerOpen?.()) {
        ctx.workspace.closeDrawer?.()
        return
      }
      if (ctx.workspace.isCompactInspector?.() && ctx.workspace.browseInspectorOpen?.()) {
        ctx.workspace.closeBrowseInspector?.()
        return
      }
      ctx.workspace.clearSelection()
    },
  })

  registry.register({
    id: 'asset.openLightbox',
    title: 'Open in Lightbox',
    category: 'view',
    keywords: ['preview', 'inspect', 'zoom', 'lightbox'],
    targetScope: 'photo',
    palettePriority: 'primary',
    hotkeyId: 'asset.openLightbox',
    scope: 'browse',
    when: (ctx) => !ctx.workspace.lightboxOpen() && resolveCommandTargetIds(ctx).length > 0,
    enabled: (ctx) => ctx.workspace.primarySelectedAssetId() !== null,
    run: (ctx) => {
      const targetId = ctx.workspace.primarySelectedAssetId()
      if (targetId !== null) {
        ctx.workspace.openLightbox(targetId)
      }
    },
  })

  registry.register({
    id: 'triage.pick',
    title: 'Pick',
    category: 'triage',
    keywords: ['flag', 'pick', 'keep'],
    targetScope: 'photo',
    palettePriority: 'primary',
    hotkeyId: 'triage.pick',
    scope: 'photo',
    enabled: (ctx) => hasCommandTargets(ctx),
    active: (ctx) => {
      const targets = resolveTargetAssets(ctx)
      return targets.length > 0 && targets.every((a) => a.pickStatus === 'pick')
    },
    run: (ctx) => {
      const ids = resolveCommandTargetIds(ctx)
      if (ids.length > 0) {
        ctx.library.applyPickStatus(ids, 'pick')
      }
    },
  })

  registry.register({
    id: 'triage.reject',
    title: 'Reject',
    category: 'triage',
    keywords: ['flag', 'reject'],
    targetScope: 'photo',
    hotkeyId: 'triage.reject',
    scope: 'photo',
    enabled: (ctx) => hasCommandTargets(ctx),
    active: (ctx) => {
      const targets = resolveTargetAssets(ctx)
      return targets.length > 0 && targets.every((a) => a.pickStatus === 'reject')
    },
    run: (ctx) => {
      const ids = resolveCommandTargetIds(ctx)
      if (ids.length > 0) {
        ctx.library.applyPickStatus(ids, 'reject')
      }
    },
  })

  registry.register({
    id: 'triage.unflag',
    title: 'Unflag',
    category: 'triage',
    keywords: ['flag', 'clear', 'unflag'],
    targetScope: 'photo',
    hotkeyId: 'triage.unflag',
    scope: 'photo',
    enabled: (ctx) => hasCommandTargets(ctx),
    run: (ctx) => {
      const ids = resolveCommandTargetIds(ctx)
      if (ids.length > 0) {
        ctx.library.applyPickStatus(ids, 'none')
      }
    },
  })

  for (let rating = 0; rating <= 5; rating += 1) {
    registry.register({
      id: `triage.rate.${rating}`,
      title: rating === 0 ? 'Clear Rating' : rating === 1 ? 'Rate 1 Star' : `Rate ${rating} Stars`,
      category: 'triage',
      keywords: ['rate', 'star', String(rating)],
      palette: false,
      targetScope: 'photo',
      hotkeyId: `triage.rate.${rating}`,
      scope: 'photo',
      enabled: (ctx) => hasCommandTargets(ctx),
      run: (ctx) => {
        const ids = resolveCommandTargetIds(ctx)
        if (ids.length > 0) {
          ctx.library.applyRating(ids, rating)
        }
      },
    })
  }

  registry.register({
    id: 'triage.setRating',
    title: (ctx) => {
      const count = commandTargetCount(ctx)
      return count > 1 ? `Set Rating (${count})…` : 'Set Rating…'
    },
    category: 'triage',
    keywords: ['rate', 'rating', 'star', 'stars', 'clear', '0', '1', '2', '3', '4', '5', '评分', '星级'],
    targetScope: 'photo',
    palettePriority: 'primary',
    shortcutHint: '0–5',
    scope: 'photo',
    enabled: (ctx) => hasCommandTargets(ctx),
    run: () => {},
  })

  registry.register({
    id: 'tags.editSelection',
    title: (ctx) => {
      const count = commandTargetCount(ctx)
      return count > 1 ? `Edit Tags (${count})…` : 'Edit Tags…'
    },
    category: 'tags',
    keywords: ['tag', 'label', 'keyword'],
    targetScope: 'photo',
    palettePriority: 'primary',
    transfersFocus: true,
    hotkeyId: 'tags.editSelection',
    scope: 'photo',
    enabled: (ctx) => hasCommandTargets(ctx),
    run: (ctx) => {
      if (hasCommandTargets(ctx)) {
        ctx.workspace.setTagEditorOpen(true)
      }
    },
  })

  registry.register({
    id: 'collection.create',
    title: (ctx) => {
      const count = commandTargetCount(ctx)
      return count > 0 ? `New Collection from Selection (${count})…` : 'New Collection…'
    },
    category: 'collection',
    keywords: ['collection', 'curate', 'album', 'new', 'create'],
    targetScope: 'collection',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected(),
    run: (ctx) => {
      const ids = resolveCommandTargetIds(ctx)
      ctx.dialogs.requestCreateCollection?.(ids.length > 0 ? { initialAssetIds: ids } : undefined)
    },
  })

  registry.register({
    id: 'collection.quickAdd',
    title: (ctx) => {
      const target = ctx.library.targetCollection()
      return target ? `Add to “${target.title}”` : 'Quick Add to Collection…'
    },
    category: 'collection',
    keywords: ['collection', 'quick', 'add', 'target'],
    targetScope: 'photo',
    palettePriority: 'primary',
    transfersFocus: (ctx) => ctx.library.targetCollectionId() === 0,
    hotkeyId: 'collection.quickAdd',
    scope: 'photo',
    enabled: (ctx) => ctx.library.wailsConnected() && hasCommandTargets(ctx),
    run: (ctx) => {
      const ids = resolveCommandTargetIds(ctx)
      if (ids.length === 0) {
        return
      }
      const targetId = ctx.library.targetCollectionId()
      if (targetId > 0) {
        void ctx.library.addAssetsToCollection(targetId, ids)
        return
      }
      if (ctx.library.collections().length === 0) {
        ctx.dialogs.requestCreateCollection?.({ initialAssetIds: ids, setAsTarget: true })
        return
      }
      ctx.workspace.openCollectionPicker({ forQuickAdd: true })
    },
  })

  registry.register({
    id: 'collection.addToPicker',
    title: (ctx) => {
      const count = commandTargetCount(ctx)
      return count > 1 ? `Add ${count} Photos to Collection…` : 'Add to Collection…'
    },
    category: 'collection',
    keywords: ['collection', 'add', 'group', 'curate'],
    targetScope: 'photo',
    palettePriority: 'primary',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected() && hasCommandTargets(ctx),
    run: (ctx) => {
      if (hasCommandTargets(ctx)) {
        ctx.workspace.openCollectionPicker({ forQuickAdd: false })
      }
    },
  })

  registry.register({
    id: 'collection.setCover',
    title: 'Set as Collection Cover',
    category: 'collection',
    keywords: ['collection', 'cover', 'thumbnail'],
    targetScope: 'photo',
    palettePriority: 'primary',
    when: (ctx) =>
      ctx.library.baseScope().kind === 'collection' && !ctx.workspace.lightboxOpen() && commandTargetCount(ctx) === 1,
    enabled: (ctx) =>
      Boolean(ctx.library.wailsConnected() && ctx.library.activeCollection() && commandTargetCount(ctx) === 1),
    active: (ctx) => {
      const col = ctx.library.activeCollection()
      const ids = resolveCommandTargetIds(ctx)
      return Boolean(col && ids.length === 1 && col.coverAssetId === ids[0])
    },
    run: (ctx) => {
      const col = ctx.library.activeCollection()
      const ids = resolveCommandTargetIds(ctx)
      if (col && ids.length === 1) {
        void ctx.library.setCollectionCover(col.id, ids[0])
      }
    },
  })

  registry.register({
    id: 'collection.removeSelected',
    title: (ctx) => {
      const count = commandTargetCount(ctx)
      return count > 1 ? `Remove ${count} Photos from Collection` : 'Remove from Collection'
    },
    category: 'collection',
    keywords: ['collection', 'remove', 'unlink'],
    tone: 'danger',
    targetScope: 'photo',
    hotkeyId: 'collection.removeSelected',
    scope: 'browse',
    when: (ctx) =>
      ctx.library.baseScope().kind === 'collection' && !ctx.workspace.lightboxOpen() && hasCommandTargets(ctx),
    enabled: (ctx) => ctx.library.wailsConnected() && hasCommandTargets(ctx),
    run: (ctx) => {
      const cid = ctx.library.selectedCollectionId()
      const ids = resolveCommandTargetIds(ctx)
      if (cid > 0 && ids.length > 0) {
        void ctx.library.removeAssetsFromCollection(cid, ids)
      }
    },
  })

  registry.register({
    id: 'collection.editActive',
    title: 'Edit Current Collection…',
    category: 'collection',
    keywords: ['collection', 'rename', 'description', 'edit'],
    targetScope: 'collection',
    transfersFocus: true,
    when: (ctx) => ctx.library.activeCollection() !== null,
    enabled: (ctx) => ctx.library.activeCollection() !== null,
    run: (ctx) => {
      const col = ctx.library.activeCollection()
      if (col) {
        ctx.dialogs.requestEditCollection?.(col)
      }
    },
  })

  registry.register({
    id: 'collection.toggleActiveTarget',
    title: (ctx) => {
      const col = ctx.library.activeCollection()
      if (!col) {
        return 'Set Quick-Add Target (B)'
      }
      return ctx.library.targetCollectionId() === col.id
        ? `Clear Quick-Add Target “${col.title}”`
        : `Set “${col.title}” as Quick-Add Target (B)`
    },
    category: 'collection',
    keywords: ['collection', 'target', 'quick-add', 'b'],
    targetScope: 'collection',
    when: (ctx) => ctx.library.activeCollection() !== null,
    enabled: (ctx) => ctx.library.activeCollection() !== null,
    run: (ctx) => {
      const col = ctx.library.activeCollection()
      if (col) {
        ctx.library.setTargetCollection(ctx.library.targetCollectionId() === col.id ? 0 : col.id)
      }
    },
  })

  registry.register({
    id: 'collection.resetActiveCover',
    title: 'Reset Collection Cover to First Photo',
    category: 'collection',
    keywords: ['collection', 'cover', 'reset', 'auto'],
    targetScope: 'collection',
    when: (ctx) => Boolean(ctx.library.activeCollection()?.coverAssetId),
    enabled: (ctx) => Boolean(ctx.library.wailsConnected() && ctx.library.activeCollection()?.coverAssetId),
    run: (ctx) => {
      const col = ctx.library.activeCollection()
      if (col) {
        void ctx.library.setCollectionCover(col.id, null)
      }
    },
  })

  registry.register({
    id: 'collection.deleteActive',
    title: 'Delete Current Collection…',
    category: 'collection',
    keywords: ['collection', 'delete', 'remove'],
    tone: 'danger',
    targetScope: 'collection',
    transfersFocus: true,
    when: (ctx) => ctx.library.activeCollection() !== null,
    enabled: (ctx) => ctx.library.activeCollection() !== null,
    run: (ctx) => {
      const col = ctx.library.activeCollection()
      if (col) {
        ctx.dialogs.requestDeleteCollection?.(col)
      }
    },
  })

  registry.register<CollectionDTO>({
    id: 'collection.toggleTarget',
    title: (ctx, col) =>
      col && ctx.library.targetCollectionId() === col.id ? 'Clear Quick-Add Target (B)' : 'Set as Quick-Add Target (B)',
    category: 'collection',
    palette: false,
    targetScope: 'collection',
    enabled: (_ctx, col) => Boolean(col),
    run: (ctx, col) => {
      if (col) {
        ctx.library.setTargetCollection(ctx.library.targetCollectionId() === col.id ? 0 : col.id)
      }
    },
  })

  registry.register<CollectionDTO>({
    id: 'collection.edit',
    title: 'Edit Collection…',
    category: 'collection',
    palette: false,
    targetScope: 'collection',
    transfersFocus: true,
    enabled: (_ctx, col) => Boolean(col),
    run: (ctx, col) => {
      if (col) {
        ctx.dialogs.requestEditCollection?.(col)
      }
    },
  })

  registry.register<CollectionDTO>({
    id: 'collection.resetCover',
    title: 'Use First Photo as Cover',
    category: 'collection',
    palette: false,
    targetScope: 'collection',
    enabled: (ctx, col) => Boolean(ctx.library.wailsConnected() && col && col.coverAssetId),
    run: (ctx, col) => {
      if (col) {
        void ctx.library.setCollectionCover(col.id, null)
      }
    },
  })

  registry.register<CollectionDTO>({
    id: 'collection.delete',
    title: 'Delete Collection…',
    category: 'collection',
    tone: 'danger',
    palette: false,
    targetScope: 'collection',
    transfersFocus: true,
    enabled: (_ctx, col) => Boolean(col),
    run: (ctx, col) => {
      if (col) {
        ctx.dialogs.requestDeleteCollection?.(col)
      }
    },
  })

  registry.register<CollectionDTO>({
    id: 'collection.export',
    title: 'Export Collection…',
    category: 'export',
    keywords: ['export', 'collection', 'jpeg', 'png', 'heic', 'webp'],
    palette: false,
    targetScope: 'collection',
    transfersFocus: true,
    enabled: (ctx, col) => Boolean(ctx.library.wailsConnected() && col && col.itemCount > 0),
    run: (ctx, col) => {
      if (col) {
        ctx.workspace.openExportDialog({
          kind: 'collection',
          collectionId: col.id,
          selectedAssetIds: [],
        })
      }
    },
  })

  registry.register({
    id: 'export.open',
    title: (ctx) => {
      const lbId = ctx.workspace.lightboxAssetId()
      if (lbId !== null) {
        return 'Export Photo…'
      }
      const selectedCount = ctx.workspace.selectedAssetIds().size
      if (selectedCount > 0) {
        return selectedCount === 1 ? 'Export Photo…' : `Export ${selectedCount} Photos…`
      }
      const activeCol = ctx.library.activeCollection()
      if (activeCol) {
        return `Export “${activeCol.title}”…`
      }
      return 'Export Photos…'
    },
    category: 'export',
    keywords: ['export', 'save', 'jpeg', 'png', 'heic', 'webp', 'share', '导出'],
    targetScope: 'photo',
    palettePriority: 'primary',
    transfersFocus: true,
    hotkeyId: 'export.open',
    scope: 'photo',
    when: (ctx) =>
      ctx.workspace.lightboxOpen()
        ? ctx.workspace.lightboxAssetId() !== null
        : ctx.library.assets().length > 0 || ctx.library.activeCollection() !== null,
    enabled: (ctx) => {
      if (!ctx.library.wailsConnected()) {
        return false
      }
      const lbId = ctx.workspace.lightboxAssetId()
      if (ctx.workspace.lightboxOpen()) {
        return lbId !== null && ctx.library.assets().some((a) => a.id === lbId && a.status === 'online')
      }
      const selected = ctx.workspace.selectedAssetIds()
      if (selected.size > 0) {
        return ctx.library.assets().some((a) => selected.has(a.id) && a.status === 'online')
      }
      const activeCol = ctx.library.activeCollection()
      if (activeCol) {
        return activeCol.itemCount > 0 && ctx.library.assets().some((a) => a.status === 'online')
      }
      return ctx.library.assets().some((a) => a.status === 'online')
    },
    run: (ctx) => {
      const lbId = ctx.workspace.lightboxAssetId()
      if (lbId !== null) {
        ctx.workspace.openExportDialog({ kind: 'selection', assetIds: [lbId] })
        return
      }
      const selectedIds = Array.from(ctx.workspace.selectedAssetIds())
      const activeCol = ctx.library.activeCollection()
      if (activeCol) {
        ctx.workspace.openExportDialog({
          kind: 'collection',
          collectionId: activeCol.id,
          selectedAssetIds: selectedIds,
        })
        return
      }
      if (selectedIds.length > 0) {
        ctx.workspace.openExportDialog({ kind: 'selection', assetIds: selectedIds })
        return
      }
      ctx.workspace.openExportDialog({
        kind: 'view',
        assetIds: ctx.library.assets().map((a) => a.id),
      })
    },
  })

  registry.register({
    id: 'export.cancel',
    title: 'Cancel Active Export',
    category: 'export',
    keywords: ['export', 'cancel', 'stop', 'abort', '取消导出'],
    tone: 'danger',
    targetScope: 'global',
    when: (ctx) => ctx.library.exportProgress().active,
    enabled: (ctx) => ctx.library.exportProgress().active,
    run: (ctx) => {
      ctx.library.cancelExport()
    },
  })

  registry.register({
    id: 'missing.relocate',
    title: (ctx) => {
      const missing = resolveMissingTargetIds(ctx)
      return missing.length > 1 ? `Relocate ${missing.length} Missing…` : 'Relocate Missing Photo…'
    },
    category: 'missing',
    keywords: ['relocate', 'missing', 'rebind'],
    targetScope: 'photo',
    palettePriority: 'primary',
    when: (ctx) => hasMissingTarget(ctx),
    enabled: (ctx) => hasMissingTarget(ctx) && ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => {
      const missing = resolveMissingTargetIds(ctx)
      if (missing.length > 0) {
        void ctx.library.relocateMissingAssets(missing)
      }
    },
  })

  registry.register({
    id: 'missing.purge',
    title: (ctx) => {
      const missing = resolveMissingTargetIds(ctx)
      return missing.length > 1 ? `Remove ${missing.length} Missing from Library…` : 'Remove Missing from Library…'
    },
    category: 'missing',
    keywords: ['purge', 'remove', 'missing', 'delete'],
    tone: 'danger',
    targetScope: 'photo',
    transfersFocus: true,
    when: (ctx) => hasMissingTarget(ctx),
    enabled: (ctx) => hasMissingTarget(ctx) && ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => {
      const missing = resolveMissingTargetIds(ctx)
      if (missing.length > 0) {
        ctx.workspace.setPurgeMissingIds(missing)
      }
    },
  })

  registry.register<RootDTO>({
    id: 'folder.rescan',
    title: 'Rescan Folder',
    category: 'folder',
    palette: false,
    targetScope: 'global',
    enabled: (_ctx, root) => Boolean(root && !root.scanning),
    run: (ctx, root) => {
      if (root) {
        ctx.library.rescan([root.id])
      }
    },
  })

  registry.register<RootDTO>({
    id: 'folder.prewarm',
    title: 'Pre-generate Thumbnails',
    category: 'folder',
    palette: false,
    targetScope: 'global',
    enabled: (_ctx, root) => Boolean(root && root.status !== 'offline' && !root.scanning && !root.prewarming),
    run: (ctx, root) => {
      if (root) {
        ctx.library.prewarmRoot(root.id)
      }
    },
  })

  registry.register<RootDTO>({
    id: 'folder.relocate',
    title: 'Relocate Folder…',
    category: 'folder',
    palette: false,
    targetScope: 'global',
    enabled: (_ctx, root) => Boolean(root),
    run: (ctx, root) => {
      if (root) {
        ctx.library.relocateRoot(root.id)
      }
    },
  })

  registry.register<RootDTO>({
    id: 'folder.remove',
    title: 'Remove Folder…',
    category: 'folder',
    tone: 'danger',
    palette: false,
    targetScope: 'global',
    transfersFocus: true,
    enabled: (_ctx, root) => Boolean(root),
    run: (ctx, root) => {
      if (root) {
        ctx.dialogs.requestRemoveRoot?.(root)
      }
    },
  })

  registry.register({
    id: 'tag.create',
    title: 'New Tag…',
    category: 'tag',
    keywords: ['tag', 'new', 'create'],
    targetScope: 'global',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected(),
    run: (ctx) => {
      ctx.dialogs.requestCreateTag?.()
    },
  })

  registry.register<TagDTO>({
    id: 'tag.rename',
    title: 'Rename Tag…',
    category: 'tag',
    palette: false,
    targetScope: 'global',
    transfersFocus: true,
    enabled: (_ctx, tag) => Boolean(tag),
    run: (ctx, tag) => {
      if (tag) {
        ctx.dialogs.requestRenameTag?.(tag)
      }
    },
  })

  registry.register<TagDTO>({
    id: 'tag.delete',
    title: 'Delete Tag…',
    category: 'tag',
    tone: 'danger',
    palette: false,
    targetScope: 'global',
    transfersFocus: true,
    enabled: (_ctx, tag) => Boolean(tag),
    run: (ctx, tag) => {
      if (tag) {
        ctx.dialogs.requestDeleteTag?.(tag)
      }
    },
  })

  registry.register({
    id: 'library.addFolder',
    title: 'Add Photo Folder…',
    category: 'library',
    keywords: ['folder', 'root', 'import', 'add'],
    targetScope: 'global',
    palettePriority: 'primary',
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy() && !ctx.library.addingRoot(),
    run: (ctx) => ctx.library.addRoot(),
  })

  registry.register({
    id: 'library.rescanAll',
    title: 'Rescan All Folders',
    category: 'library',
    keywords: ['rescan', 'refresh', 'index'],
    targetScope: 'global',
    enabled: (ctx) => ctx.library.wailsConnected() && ctx.library.hasRoots() && !ctx.library.isScanning(),
    run: (ctx) => ctx.library.rescan([]),
  })

  registry.register({
    id: 'library.newLibrary',
    title: 'New Library…',
    category: 'library',
    keywords: ['library', 'catalog', 'create'],
    targetScope: 'global',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.workspace.setCreateLibOpen(true),
  })

  registry.register({
    id: 'library.openLibrary',
    title: 'Open Existing Library…',
    category: 'library',
    keywords: ['library', 'catalog', 'open', 'switch'],
    targetScope: 'global',
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.library.openLibraryDialog(),
  })

  registry.register({
    id: 'library.purgeCache',
    title: 'Clear Local Thumbnail Cache…',
    category: 'library',
    keywords: ['cache', 'thumbs', 'clear', 'purge'],
    tone: 'danger',
    targetScope: 'global',
    palettePriority: 'low',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.workspace.setPurgeCacheConfirmOpen(true),
  })

  return registry
}
