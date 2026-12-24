import { createCommandRegistry, type CommandRegistry } from '@/lib/commandRegistry'
import type { CollectionDTO, LibraryStore, RootDTO, TagDTO, WorkspaceStore } from '@/stores'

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

export function resolveCommandTargetIds(ctx: FolioCommandContext): number[] {
  const lbId = ctx.workspace.lightboxAssetId()
  if (lbId !== null) {
    return [lbId]
  }
  return Array.from(ctx.workspace.selectedAssetIds())
}

export function resolveMissingTargetIds(ctx: FolioCommandContext): number[] {
  const targets = new Set(resolveCommandTargetIds(ctx))
  if (targets.size === 0) {
    return []
  }
  return ctx.library
    .assets()
    .filter((a) => targets.has(a.id) && a.status === 'missing')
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
    shortcut: {
      binding: '$mod+KeyK',
      display: '⌘K',
      allowInEditable: true,
      scope: 'browse-and-lightbox',
    },
    run: (ctx) => ctx.workspace.toggleCommandPalette(),
  })

  registry.register({
    id: 'view.toggleSidebar',
    title: 'Toggle Sidebar',
    category: 'view',
    keywords: ['sidebar', 'navigation', 'folders'],
    shortcut: { binding: '$mod+Backslash', display: '⌘\\', scope: 'browse' },
    run: (ctx) => ctx.workspace.toggleSidebar(),
  })

  registry.register({
    id: 'view.densityDecrease',
    title: 'Smaller Grid Thumbnails',
    category: 'view',
    keywords: ['zoom', 'density', 'smaller'],
    shortcut: { binding: 'BracketLeft', display: '[', allowRepeat: true, scope: 'browse' },
    run: (ctx) => ctx.workspace.stepDensity(-1),
  })

  registry.register({
    id: 'view.densityIncrease',
    title: 'Larger Grid Thumbnails',
    category: 'view',
    keywords: ['zoom', 'density', 'larger'],
    shortcut: { binding: 'BracketRight', display: ']', allowRepeat: true, scope: 'browse' },
    run: (ctx) => ctx.workspace.stepDensity(1),
  })

  registry.register({
    id: 'view.toggleBadges',
    title: 'Toggle Format Badges',
    category: 'view',
    keywords: ['badges', 'raw', 'png', 'jpg'],
    shortcut: { binding: 'KeyJ', display: 'J', scope: 'browse' },
    active: (ctx) => ctx.workspace.showBadges(),
    run: (ctx) => ctx.workspace.toggleBadges(),
  })

  registry.register({
    id: 'view.toggleInspector',
    title: 'Toggle Inspector',
    category: 'view',
    keywords: ['inspector', 'exif', 'metadata'],
    shortcut: { binding: 'KeyI', display: 'I', scope: 'browse-and-lightbox' },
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
    run: (ctx) => ctx.workspace.toggleMode(),
  })

  registry.register({
    id: 'filter.focusSearch',
    title: 'Search Photos',
    category: 'filter',
    keywords: ['search', 'find', 'query', 'cjk'],
    shortcut: {
      binding: '$mod+KeyF',
      extraBindings: ['Slash'],
      display: '⌘F',
      allowInEditable: true,
      scope: 'browse',
    },
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    run: (ctx) => ctx.workspace.focusSearchInput(),
  })

  registry.register({
    id: 'filter.toggleBar',
    title: 'Toggle Filter Bar',
    category: 'filter',
    keywords: ['filter', 'facets', 'format', 'rating', 'year'],
    shortcut: { binding: 'KeyF', display: 'F', scope: 'browse' },
    enabled: (ctx) => ctx.library.hasRoots() || ctx.library.assets().length > 0,
    active: (ctx) => ctx.workspace.filterBarOpen(),
    run: (ctx) => ctx.workspace.toggleFilterBar(),
  })

  registry.register({
    id: 'filter.clearAll',
    title: 'Clear Search & Filters',
    category: 'filter',
    keywords: ['clear', 'reset', 'filter', 'search'],
    shortcut: { binding: '$mod+Shift+Backspace', display: '⇧⌘⌫', scope: 'browse' },
    enabled: (ctx) => ctx.library.hasActiveFilters(),
    run: (ctx) => ctx.library.clearFilters(),
  })

  registry.register({
    id: 'selection.selectAll',
    title: 'Select All Photos',
    category: 'selection',
    keywords: ['select', 'all'],
    shortcut: { binding: '$mod+KeyA', display: '⌘A', scope: 'browse' },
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
    shortcut: { display: 'Esc', scope: 'browse' },
    enabled: (ctx) => ctx.workspace.hasSelection(),
    run: (ctx) => ctx.workspace.clearSelection(),
  })

  registry.register({
    id: 'asset.openLightbox',
    title: 'Open in Lightbox',
    category: 'view',
    keywords: ['preview', 'inspect', 'zoom', 'lightbox'],
    shortcut: { display: 'Space', scope: 'browse' },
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
    shortcut: { binding: 'KeyP', display: 'P', scope: 'browse-and-lightbox' },
    enabled: (ctx) => resolveCommandTargetIds(ctx).length > 0,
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
    shortcut: { binding: 'KeyX', display: 'X', scope: 'browse-and-lightbox' },
    enabled: (ctx) => resolveCommandTargetIds(ctx).length > 0,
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
    shortcut: { binding: 'KeyU', display: 'U', scope: 'browse-and-lightbox' },
    enabled: (ctx) => resolveCommandTargetIds(ctx).length > 0,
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
      shortcut: { binding: `Digit${rating}`, display: String(rating), scope: 'browse-and-lightbox' },
      enabled: (ctx) => resolveCommandTargetIds(ctx).length > 0,
      run: (ctx) => {
        const ids = resolveCommandTargetIds(ctx)
        if (ids.length > 0) {
          ctx.library.applyRating(ids, rating)
        }
      },
    })
  }

  registry.register({
    id: 'tags.editSelection',
    title: (ctx) => {
      const count = resolveCommandTargetIds(ctx).length
      return count > 1 ? `Edit Tags (${count})…` : 'Edit Tags…'
    },
    category: 'tags',
    keywords: ['tag', 'label', 'keyword'],
    shortcut: { binding: 'KeyT', display: 'T', scope: 'browse-and-lightbox' },
    enabled: (ctx) => resolveCommandTargetIds(ctx).length > 0,
    run: (ctx) => {
      if (resolveCommandTargetIds(ctx).length > 0) {
        ctx.workspace.setTagEditorOpen(true)
      }
    },
  })

  registry.register({
    id: 'collection.create',
    title: (ctx) => {
      const count = resolveCommandTargetIds(ctx).length
      return count > 0 ? `New Collection from Selection (${count})…` : 'New Collection…'
    },
    category: 'collection',
    keywords: ['collection', 'curate', 'album', 'new', 'create'],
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
    shortcut: { binding: 'KeyB', display: 'B', scope: 'browse-and-lightbox' },
    enabled: (ctx) => ctx.library.wailsConnected() && resolveCommandTargetIds(ctx).length > 0,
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
      const count = resolveCommandTargetIds(ctx).length
      return count > 1 ? `Add ${count} Photos to Collection…` : 'Add to Collection…'
    },
    category: 'collection',
    keywords: ['collection', 'add', 'group', 'curate'],
    enabled: (ctx) => ctx.library.wailsConnected() && resolveCommandTargetIds(ctx).length > 0,
    run: (ctx) => {
      if (resolveCommandTargetIds(ctx).length > 0) {
        ctx.workspace.openCollectionPicker({ forQuickAdd: false })
      }
    },
  })

  registry.register({
    id: 'collection.setCover',
    title: 'Set as Collection Cover',
    category: 'collection',
    keywords: ['collection', 'cover', 'thumbnail'],
    when: (ctx) =>
      ctx.library.baseScope().kind === 'collection' &&
      !ctx.workspace.lightboxOpen() &&
      resolveCommandTargetIds(ctx).length === 1,
    enabled: (ctx) => {
      const col = ctx.library.activeCollection()
      const ids = resolveCommandTargetIds(ctx)
      return Boolean(ctx.library.wailsConnected() && col && ids.length === 1)
    },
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
      const count = resolveCommandTargetIds(ctx).length
      return count > 1 ? `Remove ${count} Photos from Collection` : 'Remove from Collection'
    },
    category: 'collection',
    keywords: ['collection', 'remove', 'unlink'],
    tone: 'danger',
    shortcut: {
      binding: 'Backspace',
      extraBindings: ['Delete'],
      display: '⌫',
      scope: 'browse',
    },
    when: (ctx) =>
      ctx.library.baseScope().kind === 'collection' &&
      !ctx.workspace.lightboxOpen() &&
      resolveCommandTargetIds(ctx).length > 0,
    enabled: (ctx) => ctx.library.wailsConnected() && resolveCommandTargetIds(ctx).length > 0,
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
    enabled: (_ctx, col) => Boolean(col),
    run: (ctx, col) => {
      if (col) {
        ctx.dialogs.requestDeleteCollection?.(col)
      }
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
    when: (ctx) => resolveMissingTargetIds(ctx).length > 0,
    enabled: (ctx) => resolveMissingTargetIds(ctx).length > 0 && ctx.library.wailsConnected() && !ctx.library.busy(),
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
    when: (ctx) => resolveMissingTargetIds(ctx).length > 0,
    enabled: (ctx) => resolveMissingTargetIds(ctx).length > 0 && ctx.library.wailsConnected() && !ctx.library.busy(),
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
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy() && !ctx.library.addingRoot(),
    run: (ctx) => ctx.library.addRoot(),
  })

  registry.register({
    id: 'library.rescanAll',
    title: 'Rescan All Folders',
    category: 'library',
    keywords: ['rescan', 'refresh', 'index'],
    enabled: (ctx) => ctx.library.wailsConnected() && ctx.library.hasRoots() && !ctx.library.isScanning(),
    run: (ctx) => ctx.library.rescan([]),
  })

  registry.register({
    id: 'library.newLibrary',
    title: 'New Library…',
    category: 'library',
    keywords: ['library', 'catalog', 'create'],
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.workspace.setCreateLibOpen(true),
  })

  registry.register({
    id: 'library.openLibrary',
    title: 'Open Existing Library…',
    category: 'library',
    keywords: ['library', 'catalog', 'open', 'switch'],
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.library.openLibraryDialog(),
  })

  registry.register({
    id: 'library.purgeCache',
    title: 'Clear Local Thumbnail Cache',
    category: 'library',
    keywords: ['cache', 'thumbs', 'clear', 'purge'],
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy(),
    run: (ctx) => ctx.library.purgeCache(),
  })

  return registry
}
