import { clampTargetRowHeight, DEFAULT_TARGET_ROW_HEIGHT } from './density'

const VIEW_PREFS_STORAGE_KEY = 'folio:view:v1'

export interface ViewPrefs {
  targetRowHeight: number
  showBadges: boolean
  sidebarCollapsed: boolean
}

export function defaultViewPrefs(): ViewPrefs {
  return {
    targetRowHeight: DEFAULT_TARGET_ROW_HEIGHT,
    showBadges: false,
    sidebarCollapsed: false,
  }
}

export function readViewPrefs(storage?: Storage): ViewPrefs {
  const fallback = defaultViewPrefs()
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return fallback
  }
  try {
    const raw = target.getItem(VIEW_PREFS_STORAGE_KEY)
    if (!raw) {
      return fallback
    }
    const parsed = JSON.parse(raw) as Partial<ViewPrefs>
    if (!parsed || typeof parsed !== 'object') {
      return fallback
    }
    const targetRowHeight =
      typeof parsed.targetRowHeight === 'number' && Number.isFinite(parsed.targetRowHeight)
        ? clampTargetRowHeight(parsed.targetRowHeight)
        : fallback.targetRowHeight
    return {
      targetRowHeight,
      showBadges: typeof parsed.showBadges === 'boolean' ? parsed.showBadges : fallback.showBadges,
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === 'boolean' ? parsed.sidebarCollapsed : fallback.sidebarCollapsed,
    }
  } catch {
    return fallback
  }
}

export function writeViewPrefs(patch: Partial<ViewPrefs>, storage?: Storage): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return
  }
  try {
    const cur = readViewPrefs(target)
    const next: ViewPrefs = {
      targetRowHeight:
        patch.targetRowHeight !== undefined && Number.isFinite(patch.targetRowHeight)
          ? clampTargetRowHeight(patch.targetRowHeight)
          : cur.targetRowHeight,
      showBadges: patch.showBadges !== undefined ? patch.showBadges : cur.showBadges,
      sidebarCollapsed: patch.sidebarCollapsed !== undefined ? patch.sidebarCollapsed : cur.sidebarCollapsed,
    }
    target.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}
