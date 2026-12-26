import { createCommandRegistry, type CommandRegistry } from '@/lib/command-registry'
import { resetCommandUsage } from '@/lib/command-usage'
import { getMessages } from '@/lib/i18n'
import { detectIsMacDesktop } from '@/platform/runtime'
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

function msg(ctx: FolioCommandContext) {
  return getMessages(ctx.workspace.locale?.() ?? 'en').commands
}

export function createFolioCommandRegistry(getContext: () => FolioCommandContext): FolioCommandRegistry {
  const registry = createCommandRegistry<FolioCommandContext>(getContext)

  registry.register({
    id: 'command.palette',
    title: (ctx) => msg(ctx).palette,
    category: 'view',
    keywords: ['command', 'palette', 'search', 'jump', '命令面板', '搜索'],
    palette: false,
    targetScope: 'global',
    hotkeyId: 'command.palette',
    scope: 'global',
    run: (ctx) => ctx.workspace.toggleCommandPalette(),
  })

  registry.register({
    id: 'help.shortcuts',
    title: (ctx) => msg(ctx).shortcuts,
    category: 'view',
    keywords: ['help', 'shortcuts', 'hotkeys', 'keymap', 'cheatsheet', '帮助', '快捷键'],
    targetScope: 'global',
    transfersFocus: true,
    hotkeyId: 'help.shortcuts',
    scope: 'global',
    run: (ctx) => ctx.workspace.toggleShortcutsHelp(),
  })

  registry.register({
    id: 'settings.open',
    title: (ctx) => msg(ctx).settings,
    category: 'view',
    keywords: [
      'settings',
      'preferences',
      'config',
      'appearance',
      'theme',
      'language',
      'cache',
      'storage',
      'library',
      'export',
      'watermark',
      'presets',
      'about',
      '设置',
      '偏好',
      '语言',
      '外观',
      '缓存',
      '水印',
    ],
    targetScope: 'global',
    transfersFocus: true,
    hotkeyId: 'settings.open',
    scope: 'global',
    run: (ctx) => ctx.workspace.openSettings(),
  })

  registry.register({
    id: 'edit.undo',
    title: (ctx) => msg(ctx).undoTitle(ctx.library.batchNotice()?.title),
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
    title: (ctx) => msg(ctx).toggleSidebar,
    category: 'view',
    keywords: ['sidebar', 'navigation', 'folders', 'toggle sidebar', '侧边栏', '导航'],
    targetScope: 'global',
    hotkeyId: 'view.toggleSidebar',
    scope: 'browse',
    run: (ctx) => ctx.workspace.toggleSidebar(),
  })

  registry.register({
    id: 'view.densityDecrease',
    title: (ctx) => msg(ctx).densityDecrease,
    category: 'view',
    keywords: ['zoom', 'density', 'smaller', '缩略图', '缩小', '密度'],
    targetScope: 'global',
    palettePriority: 'low',
    hotkeyId: 'view.densityDecrease',
    scope: 'browse',
    run: (ctx) => ctx.workspace.stepDensity(-1),
  })

  registry.register({
    id: 'view.densityIncrease',
    title: (ctx) => msg(ctx).densityIncrease,
    category: 'view',
    keywords: ['zoom', 'density', 'larger', '缩略图', '放大', '密度'],
    targetScope: 'global',
    palettePriority: 'low',
    hotkeyId: 'view.densityIncrease',
    scope: 'browse',
    run: (ctx) => ctx.workspace.stepDensity(1),
  })

  registry.register({
    id: 'view.toggleBadges',
    title: (ctx) => msg(ctx).toggleBadges,
    category: 'view',
    keywords: ['badges', 'raw', 'png', 'jpg', '角标', '格式'],
    targetScope: 'global',
    hotkeyId: 'view.toggleBadges',
    scope: 'browse',
    active: (ctx) => ctx.workspace.showBadges(),
    run: (ctx) => ctx.workspace.toggleBadges(),
  })

  registry.register({
    id: 'view.toggleInspector',
    title: (ctx) => msg(ctx).toggleInspector,
    category: 'view',
    keywords: ['inspector', 'exif', 'metadata', '信息面板', '元数据'],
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
    title: (ctx) => (ctx.workspace.mode() === 'dark' ? msg(ctx).switchToLight : msg(ctx).switchToDark),
    category: 'view',
    keywords: ['theme', 'dark', 'light', 'appearance', 'darkroom', 'paper', '主题', '暗房', '相纸', '深色', '浅色'],
    targetScope: 'global',
    run: (ctx) => ctx.workspace.toggleMode(),
  })

  registry.register({
    id: 'palette.resetRanking',
    title: (ctx) => msg(ctx).resetRanking,
    category: 'view',
    keywords: ['reset', 'ranking', 'history', 'usage', 'frecency', 'clear', 'palette', '重置', '排序记忆'],
    targetScope: 'global',
    palettePriority: 'low',
    run: (ctx) => {
      resetCommandUsage(resolveActiveLibraryUuid(ctx.library))
    },
  })

  registry.register({
    id: 'filter.focusSearch',
    title: (ctx) => msg(ctx).focusSearch,
    category: 'filter',
    keywords: ['search', 'find', 'query', 'cjk', '搜索', '查找'],
    targetScope: 'filter',
    transfersFocus: true,
    hotkeyId: 'filter.focusSearch',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    run: (ctx) => ctx.workspace.focusSearchInput(),
  })

  registry.register({
    id: 'filter.toggleBar',
    title: (ctx) => msg(ctx).toggleFilterBar,
    category: 'filter',
    keywords: ['filter', 'facets', 'format', 'rating', 'year', '筛选栏', '筛选'],
    targetScope: 'filter',
    hotkeyId: 'filter.toggleBar',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    active: (ctx) => ctx.workspace.filterBarOpen(),
    run: (ctx) => ctx.workspace.toggleFilterBar(),
  })

  registry.register({
    id: 'filter.clearAll',
    title: (ctx) => msg(ctx).clearFilters,
    category: 'filter',
    keywords: ['clear', 'reset', 'filter', 'search', '清除', '筛选'],
    targetScope: 'filter',
    palettePriority: 'primary',
    hotkeyId: 'filter.clearAll',
    scope: 'browse',
    enabled: (ctx) => ctx.library.hasActiveFilters(),
    run: (ctx) => ctx.library.clearFilters(),
  })

  registry.register({
    id: 'selection.selectAll',
    title: (ctx) => msg(ctx).selectAll,
    category: 'selection',
    keywords: ['select', 'all', '全选'],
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
    title: (ctx) => msg(ctx).clearSelection,
    category: 'selection',
    keywords: ['deselect', 'clear', '取消选择'],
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
    title: (ctx) => msg(ctx).openLightbox,
    category: 'view',
    keywords: ['preview', 'inspect', 'zoom', 'lightbox', '灯箱', '预览'],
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
    id: 'view.compare',
    title: (ctx) => msg(ctx).compare,
    category: 'view',
    keywords: ['compare', 'side by side', 'curtain', 'diff', '对比', '并排', '卷帘'],
    targetScope: 'photo',
    palettePriority: 'primary',
    hotkeyId: 'view.compare',
    scope: 'browse',
    when: (ctx) => {
      if (ctx.workspace.lightboxOpen() || ctx.workspace.compareOpen?.()) {
        return false
      }
      const onlineCount = resolveTargetAssets(ctx).filter((a) => a.status === 'online').length
      return onlineCount >= 2 && onlineCount <= 4
    },
    enabled: (ctx) => {
      const onlineCount = resolveTargetAssets(ctx).filter((a) => a.status === 'online').length
      return onlineCount >= 2 && onlineCount <= 4
    },
    run: (ctx) => {
      const ids = resolveTargetAssets(ctx)
        .filter((a) => a.status === 'online')
        .map((a) => a.id)
      if (ids.length >= 2 && ids.length <= 4) {
        ctx.workspace.openCompare(ids)
      }
    },
  })

  registry.register({
    id: 'asset.revealInFinder',
    title: (ctx) => msg(ctx).revealInFinder(ctx.workspace.isMac?.() ?? detectIsMacDesktop()),
    category: 'view',
    keywords: ['reveal', 'finder', 'explorer', 'folder', 'show', 'path', '访达', '文件夹', '定位'],
    targetScope: 'photo',
    hotkeyId: 'asset.revealInFinder',
    scope: 'photo',
    when: (ctx) => resolveCommandTargetIds(ctx).length === 1,
    enabled: (ctx) => {
      if (!ctx.library.wailsConnected() || !ctx.library.revealAssetInFileManager) {
        return false
      }
      const targets = resolveTargetAssets(ctx)
      return targets.length === 1 && targets[0].status === 'online'
    },
    run: (ctx) => {
      const targetId = resolveCommandTargetIds(ctx)[0]
      if (targetId !== undefined) {
        void ctx.library.revealAssetInFileManager?.(targetId)
      }
    },
  })

  registry.register({
    id: 'asset.copyPath',
    title: (ctx) => msg(ctx).copyPath,
    category: 'view',
    keywords: ['copy', 'path', 'file', 'clipboard', '复制', '路径'],
    targetScope: 'photo',
    hotkeyId: 'asset.copyPath',
    scope: 'photo',
    when: (ctx) => resolveCommandTargetIds(ctx).length === 1,
    enabled: (ctx) =>
      ctx.library.wailsConnected() && Boolean(ctx.library.copyAssetPath) && resolveCommandTargetIds(ctx).length === 1,
    run: (ctx) => {
      const targetId = resolveCommandTargetIds(ctx)[0]
      if (targetId !== undefined) {
        void ctx.library.copyAssetPath?.(targetId)
      }
    },
  })

  registry.register({
    id: 'triage.pick',
    title: (ctx) => msg(ctx).pick,
    category: 'triage',
    keywords: ['flag', 'pick', 'keep', '留用', '选片'],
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
    title: (ctx) => msg(ctx).reject,
    category: 'triage',
    keywords: ['flag', 'reject', '排除'],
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
    title: (ctx) => msg(ctx).unflag,
    category: 'triage',
    keywords: ['flag', 'clear', 'unflag', '取消标记'],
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
      title: (ctx) => msg(ctx).rateStar(rating),
      category: 'triage',
      keywords: ['rate', 'star', String(rating), '评分', '星级'],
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
    title: (ctx) => msg(ctx).setRating(commandTargetCount(ctx)),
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
    title: (ctx) => msg(ctx).editTags(commandTargetCount(ctx)),
    category: 'tags',
    keywords: ['tag', 'label', 'keyword', 'edit tags', '标签', '编辑标签'],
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
    title: (ctx) => msg(ctx).createCollection(commandTargetCount(ctx)),
    category: 'collection',
    keywords: ['collection', 'curate', 'album', 'new', 'create', '精选集', '新建'],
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
    title: (ctx) => msg(ctx).quickAddCollection(ctx.library.targetCollection()?.title),
    category: 'collection',
    keywords: ['collection', 'quick', 'add', 'target', '快加', '精选集'],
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
    title: (ctx) => msg(ctx).addToCollection(commandTargetCount(ctx)),
    category: 'collection',
    keywords: ['collection', 'add', 'group', 'curate', '精选集', '加入'],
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
    title: (ctx) => msg(ctx).setCover,
    category: 'collection',
    keywords: ['collection', 'cover', 'thumbnail', '封面', '精选集'],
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
    title: (ctx) => msg(ctx).removeFromCollection(commandTargetCount(ctx)),
    category: 'collection',
    keywords: ['collection', 'remove', 'unlink', '移出', '精选集'],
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
    title: (ctx) => msg(ctx).editActiveCollection,
    category: 'collection',
    keywords: ['collection', 'rename', 'description', 'edit', '编辑', '精选集'],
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
      return msg(ctx).toggleActiveTarget(col?.title, col ? ctx.library.targetCollectionId() === col.id : false)
    },
    category: 'collection',
    keywords: ['collection', 'target', 'quick-add', 'b', '快加目标', '精选集'],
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
    title: (ctx) => msg(ctx).resetActiveCover,
    category: 'collection',
    keywords: ['collection', 'cover', 'reset', 'auto', '封面', '重置'],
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
    title: (ctx) => msg(ctx).deleteActiveCollection,
    category: 'collection',
    keywords: ['collection', 'delete', 'remove', '删除', '精选集'],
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
    title: (ctx, col) => msg(ctx).toggleTarget(Boolean(col && ctx.library.targetCollectionId() === col.id)),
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
    title: (ctx) => msg(ctx).editCollection,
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
    title: (ctx) => msg(ctx).resetCollectionCover,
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
    title: (ctx) => msg(ctx).deleteCollection,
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
    title: (ctx) => msg(ctx).exportCollection,
    category: 'export',
    keywords: ['export', 'collection', 'jpeg', 'png', 'heic', 'webp', '导出', '精选集'],
    palette: false,
    targetScope: 'collection',
    transfersFocus: true,
    enabled: (ctx, col) => Boolean(ctx.library.wailsConnected() && col && col.itemCount > 0),
    run: (ctx, col) => {
      if (col) {
        const isGallery = ctx.workspace.collectionViewMode?.() === 'gallery'
        ctx.workspace.openExportDialog({
          kind: 'collection',
          collectionId: col.id,
          selectedAssetIds: [],
          initialFrameTemplate: isGallery ? ctx.workspace.galleryFrameTemplate?.() : undefined,
        })
      }
    },
  })

  registry.register({
    id: 'export.open',
    title: (ctx) => {
      const cm = msg(ctx)
      const lbId = ctx.workspace.lightboxAssetId()
      if (lbId !== null) {
        return cm.exportOpenPhoto
      }
      const selectedCount = ctx.workspace.selectedAssetIds().size
      if (selectedCount > 0) {
        return selectedCount === 1 ? cm.exportOpenPhoto : cm.exportOpenPhotos(selectedCount)
      }
      const activeCol = ctx.library.activeCollection()
      if (activeCol) {
        return cm.exportOpenCollection(activeCol.title)
      }
      return cm.exportOpenDefault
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
    title: (ctx) => msg(ctx).exportCancel,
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
    title: (ctx) => msg(ctx).relocateMissing(resolveMissingTargetIds(ctx).length),
    category: 'missing',
    keywords: ['relocate', 'missing', 'rebind', '重新定位', '缺失'],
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
    title: (ctx) => msg(ctx).purgeMissing(resolveMissingTargetIds(ctx).length),
    category: 'missing',
    keywords: ['purge', 'remove', 'missing', 'delete', '移除', '缺失'],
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
    title: (ctx) => msg(ctx).rescanFolder,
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
    title: (ctx) => msg(ctx).prewarmFolder,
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
    title: (ctx) => msg(ctx).relocateFolder,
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
    title: (ctx) => msg(ctx).removeFolder,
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
    title: (ctx) => msg(ctx).createTag,
    category: 'tag',
    keywords: ['tag', 'new', 'create', '新建', '标签'],
    targetScope: 'global',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected(),
    run: (ctx) => {
      ctx.dialogs.requestCreateTag?.()
    },
  })

  registry.register<TagDTO>({
    id: 'tag.rename',
    title: (ctx) => msg(ctx).renameTag,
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
    title: (ctx) => msg(ctx).deleteTag,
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
    title: (ctx) => msg(ctx).addFolder,
    category: 'library',
    keywords: ['folder', 'root', 'import', 'add', '添加', '文件夹'],
    targetScope: 'global',
    palettePriority: 'primary',
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy() && !ctx.library.addingRoot(),
    run: (ctx) => ctx.library.addRoot(),
  })

  registry.register({
    id: 'library.rescanAll',
    title: (ctx) => msg(ctx).rescanAll,
    category: 'library',
    keywords: ['rescan', 'refresh', 'index', '重新扫描'],
    targetScope: 'global',
    enabled: (ctx) => ctx.library.wailsConnected() && ctx.library.hasRoots() && !ctx.library.isScanning(),
    run: (ctx) => ctx.library.rescan([]),
  })

  registry.register({
    id: 'library.newLibrary',
    title: (ctx) => msg(ctx).newLibrary,
    category: 'library',
    keywords: ['library', 'catalog', 'create', '新建', '照片库'],
    targetScope: 'global',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.workspace.setCreateLibOpen(true),
  })

  registry.register({
    id: 'library.openLibrary',
    title: (ctx) => msg(ctx).openLibrary,
    category: 'library',
    keywords: ['library', 'catalog', 'open', 'switch', '打开', '切换', '照片库'],
    targetScope: 'global',
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.library.openLibraryDialog(),
  })

  registry.register({
    id: 'library.purgeCache',
    title: (ctx) => msg(ctx).purgeCache,
    category: 'library',
    keywords: ['cache', 'thumbs', 'clear', 'purge', '清空', '缓存'],
    tone: 'danger',
    targetScope: 'global',
    palettePriority: 'low',
    transfersFocus: true,
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.workspace.setPurgeCacheConfirmOpen(true),
  })

  return registry
}
