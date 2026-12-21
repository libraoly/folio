import { tinykeys } from 'tinykeys'
import type { WorkspaceStore } from '@/stores'

export interface GlobalShortcutActions {
  setAssetRating?: (assetID: number, rating: number) => void
  setAssetPickStatus?: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') => void
  canToggleBrowseInspector?: () => boolean
}

interface ShortcutGuardOptions {
  blockInModal?: boolean
  blockInNonLightboxModal?: boolean
  blockInLightbox?: boolean
  ignoreRepeat?: boolean
  shouldHandle?: () => boolean
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

function isModalOrMenuOpen(excludeLightbox: boolean): boolean {
  const selector = excludeLightbox
    ? "[role='dialog']:not([data-lightbox='true']), [role='alertdialog'], [role='menu']"
    : "[role='dialog'], [role='alertdialog'], [role='menu']"
  return Boolean(document.querySelector(selector))
}

function guard(
  workspace: WorkspaceStore,
  handler: (e: KeyboardEvent) => void,
  options?: ShortcutGuardOptions,
): (e: KeyboardEvent) => void {
  return (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) {
      return
    }
    if (options?.ignoreRepeat && e.repeat) {
      return
    }
    if (options?.blockInLightbox && workspace.lightboxOpen()) {
      return
    }
    if (isEditableTarget(e.target)) {
      return
    }
    if (options?.blockInModal && isModalOrMenuOpen(false)) {
      return
    }
    if (options?.blockInNonLightboxModal && isModalOrMenuOpen(true)) {
      return
    }
    if (options?.shouldHandle && !options.shouldHandle()) {
      return
    }
    e.preventDefault()
    handler(e)
  }
}

export function attachGlobalShortcuts(workspace: WorkspaceStore, actions: GlobalShortcutActions = {}): () => void {
  const resolveTargetId = (): number | null => workspace.lightboxAssetId() ?? workspace.selectedAssetId()

  const applyPick = (pickStatus: 'none' | 'pick' | 'reject') =>
    guard(
      workspace,
      () => {
        const targetId = resolveTargetId()
        if (targetId !== null) {
          actions.setAssetPickStatus?.(targetId, pickStatus)
        }
      },
      { ignoreRepeat: true, blockInNonLightboxModal: true, shouldHandle: () => resolveTargetId() !== null },
    )

  const applyRating = (rating: number) =>
    guard(
      workspace,
      () => {
        const targetId = resolveTargetId()
        if (targetId !== null) {
          actions.setAssetRating?.(targetId, rating)
        }
      },
      { ignoreRepeat: true, blockInNonLightboxModal: true, shouldHandle: () => resolveTargetId() !== null },
    )

  return tinykeys(
    window,
    {
      '$mod+Backslash': guard(workspace, () => workspace.toggleSidebar(), {
        ignoreRepeat: true,
        blockInLightbox: true,
      }),
      BracketLeft: guard(workspace, () => workspace.stepDensity(-1), {
        blockInModal: true,
        blockInLightbox: true,
      }),
      BracketRight: guard(workspace, () => workspace.stepDensity(1), {
        blockInModal: true,
        blockInLightbox: true,
      }),
      KeyJ: guard(workspace, () => workspace.toggleBadges(), {
        blockInModal: true,
        ignoreRepeat: true,
        blockInLightbox: true,
      }),
      KeyI: guard(
        workspace,
        () => {
          if (workspace.lightboxOpen()) {
            workspace.toggleLightboxInspector()
          } else {
            workspace.toggleBrowseInspector()
          }
        },
        {
          ignoreRepeat: true,
          blockInNonLightboxModal: true,
          shouldHandle: () =>
            workspace.lightboxOpen() || (actions.canToggleBrowseInspector ? actions.canToggleBrowseInspector() : true),
        },
      ),
      KeyP: applyPick('pick'),
      KeyX: applyPick('reject'),
      KeyU: applyPick('none'),
      Digit0: applyRating(0),
      Digit1: applyRating(1),
      Digit2: applyRating(2),
      Digit3: applyRating(3),
      Digit4: applyRating(4),
      Digit5: applyRating(5),
    },
    { ignore: () => false },
  )
}
