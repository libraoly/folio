import type { WorkspaceStore } from "@/stores";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

export function isSidebarToggleShortcut(e: KeyboardEvent): boolean {
  if (e.altKey || e.shiftKey) {
    return false;
  }
  if (!e.metaKey && !e.ctrlKey) {
    return false;
  }
  if (e.key !== "\\") {
    return false;
  }
  return !isEditableTarget(e.target);
}

export function isBadgeToggleShortcut(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) {
    return false;
  }
  if (e.key !== "j" && e.key !== "J") {
    return false;
  }
  return !isEditableTarget(e.target);
}

export function getDensityShortcutDelta(e: KeyboardEvent): -20 | 20 | 0 {
  if (e.metaKey || e.ctrlKey || e.altKey) {
    return 0;
  }
  if (isEditableTarget(e.target)) {
    return 0;
  }
  if (e.key === "[") {
    return -20;
  }
  if (e.key === "]") {
    return 20;
  }
  return 0;
}

export function attachGlobalShortcuts(workspace: WorkspaceStore): () => void {
  const handleKeyDown = (e: KeyboardEvent) => {
    if (isSidebarToggleShortcut(e)) {
      e.preventDefault();
      workspace.toggleSidebar();
      return;
    }
    if (isBadgeToggleShortcut(e)) {
      e.preventDefault();
      workspace.toggleBadges();
      return;
    }
    const densityDelta = getDensityShortcutDelta(e);
    if (densityDelta !== 0) {
      if (document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) {
        return;
      }
      e.preventDefault();
      workspace.adjustDensity(densityDelta);
    }
  };

  window.addEventListener("keydown", handleKeyDown);
  return () => window.removeEventListener("keydown", handleKeyDown);
}
