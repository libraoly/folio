import { tinykeys } from "tinykeys";
import type { WorkspaceStore } from "@/stores";

interface ShortcutGuardOptions {
  blockInModal?: boolean;
  ignoreRepeat?: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

function isModalOrMenuOpen(): boolean {
  return Boolean(document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']"));
}

function guard(
  handler: (e: KeyboardEvent) => void,
  options?: ShortcutGuardOptions,
): (e: KeyboardEvent) => void {
  return (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) {
      return;
    }
    if (options?.ignoreRepeat && e.repeat) {
      return;
    }
    if (isEditableTarget(e.target)) {
      return;
    }
    if (options?.blockInModal && isModalOrMenuOpen()) {
      return;
    }
    e.preventDefault();
    handler(e);
  };
}

export function attachGlobalShortcuts(workspace: WorkspaceStore): () => void {
  return tinykeys(
    window,
    {
      "$mod+Backslash": guard(() => workspace.toggleSidebar(), { ignoreRepeat: true }),
      BracketLeft: guard(() => workspace.stepDensity(-1), { blockInModal: true }),
      BracketRight: guard(() => workspace.stepDensity(1), { blockInModal: true }),
      KeyJ: guard(() => workspace.toggleBadges(), { blockInModal: true, ignoreRepeat: true }),
    },
    { ignore: () => false },
  );
}
