import { clampTargetRowHeight, DEFAULT_TARGET_ROW_HEIGHT } from './density'
import type { FrameTemplate } from './export-template'

const VIEW_PREFS_STORAGE_KEY = 'folio:view:v1'

export type CollectionViewMode = 'grid' | 'gallery'

const VALID_FRAME_TEMPLATES = new Set<FrameTemplate>(['none', 'classic', 'gallery', 'darkroom', 'instant'])

export interface ViewPrefs {
  targetRowHeight: number
  showBadges: boolean
  sidebarCollapsed: boolean
  hapticsEnabled: boolean
  soundEffectsEnabled: boolean
  collectionViewMode: CollectionViewMode
  galleryFrameTemplate: FrameTemplate
}

export function defaultViewPrefs(): ViewPrefs {
  return {
    targetRowHeight: DEFAULT_TARGET_ROW_HEIGHT,
    showBadges: false,
    sidebarCollapsed: false,
    hapticsEnabled: true,
    soundEffectsEnabled: false,
    collectionViewMode: 'grid',
    galleryFrameTemplate: 'classic',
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
    const collectionViewMode: CollectionViewMode = parsed.collectionViewMode === 'gallery' ? 'gallery' : 'grid'
    const galleryFrameTemplate: FrameTemplate =
      typeof parsed.galleryFrameTemplate === 'string' &&
      VALID_FRAME_TEMPLATES.has(parsed.galleryFrameTemplate as FrameTemplate)
        ? (parsed.galleryFrameTemplate as FrameTemplate)
        : fallback.galleryFrameTemplate
    return {
      targetRowHeight,
      showBadges: typeof parsed.showBadges === 'boolean' ? parsed.showBadges : fallback.showBadges,
      sidebarCollapsed:
        typeof parsed.sidebarCollapsed === 'boolean' ? parsed.sidebarCollapsed : fallback.sidebarCollapsed,
      hapticsEnabled: typeof parsed.hapticsEnabled === 'boolean' ? parsed.hapticsEnabled : fallback.hapticsEnabled,
      soundEffectsEnabled:
        typeof parsed.soundEffectsEnabled === 'boolean' ? parsed.soundEffectsEnabled : fallback.soundEffectsEnabled,
      collectionViewMode,
      galleryFrameTemplate,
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
      hapticsEnabled: patch.hapticsEnabled !== undefined ? patch.hapticsEnabled : cur.hapticsEnabled,
      soundEffectsEnabled:
        patch.soundEffectsEnabled !== undefined ? patch.soundEffectsEnabled : cur.soundEffectsEnabled,
      collectionViewMode: patch.collectionViewMode !== undefined ? patch.collectionViewMode : cur.collectionViewMode,
      galleryFrameTemplate:
        patch.galleryFrameTemplate !== undefined ? patch.galleryFrameTemplate : cur.galleryFrameTemplate,
    }
    target.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}
