import { createCommandRegistry, type CommandRegistry } from '@/lib/commandRegistry'
import type { LibraryStore, RootDTO, TagDTO, WorkspaceStore } from '@/stores'

export interface FolioCommandDialogs {
  requestRemoveRoot?: (root: RootDTO) => void
  requestCreateTag?: () => void
  requestRenameTag?: (tag: TagDTO) => void
  requestDeleteTag?: (tag: TagDTO) => void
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
    shortcut: { display: 'Enter', scope: 'browse' },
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
    run: (ctx) => {
      ctx.dialogs.requestCreateTag?.()
    },
  })

  registry.register<TagDTO>({
    id: 'tag.rename',
    title: 'Rename Tag…',
    category: 'tag',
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
    enabled: (ctx) => ctx.library.wailsConnected() && !ctx.library.busy() && !ctx.library.addingRoot(),
    run: (ctx) => ctx.library.addRoot(),
  })

  registry.register({
    id: 'library.rescanAll',
    title: 'Rescan All Folders',
    category: 'library',
    enabled: (ctx) => ctx.library.wailsConnected() && ctx.library.hasRoots() && !ctx.library.isScanning(),
    run: (ctx) => ctx.library.rescan([]),
  })

  return registry
}
