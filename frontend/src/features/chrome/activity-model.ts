import { formatLocaleNumber, getMessages, type AppLocale } from '@/lib/i18n'
import type { PrewarmProgressDTO, ScanProgressDTO, ThumbhashProgressDTO } from '@/platform/bindings'

export type ActivityTaskId = 'export' | 'scan' | 'prewarm' | 'thumbhash'
export type ActivityTier = 'foreground' | 'background'
export type ActivityTone = 'neutral' | 'muted' | 'accent'
export type ActivityTriggerMode = 'idle' | 'ring' | 'pill'

export interface ExportTaskInput {
  active: boolean
  completed: number
  total: number
  label?: string
}

export interface ActivityTask {
  id: ActivityTaskId
  tier: ActivityTier
  tone: ActivityTone
  label: string
  shortLabel: string
  completed: number
  total: number
  indeterminate: boolean
  cancellable: boolean
}

export interface ActivityModelInput {
  scanVisible: boolean
  scanProgress: ScanProgressDTO
  scanningRootLabels?: readonly string[]
  prewarm: PrewarmProgressDTO
  thumbhashProgress: ThumbhashProgressDTO
  isCompact: boolean
  exportTask?: ExportTaskInput | null
  locale?: AppLocale
}

export interface ActivityModel {
  foreground: ActivityTask[]
  background: ActivityTask[]
  hasForeground: boolean
  hasBackground: boolean
  hasActive: boolean
  primaryForeground: ActivityTask | null
  extraForegroundCount: number
  triggerMode: ActivityTriggerMode
  ringTone: ActivityTone
  ringRatio: number
  ringIndeterminate: boolean
}

export function formatTaskCount(completed: number, total: number, locale: AppLocale = 'en'): string {
  return `${formatLocaleNumber(completed, locale)} / ${formatLocaleNumber(total, locale)}`
}

function clampRatio(completed: number, total: number): number {
  if (total <= 0) {
    return 0
  }
  return Math.min(1, Math.max(0, completed / total))
}

export function deriveActivityModel(input: ActivityModelInput): ActivityModel {
  const m = getMessages(input.locale ?? 'en').activity
  const foreground: ActivityTask[] = []
  const background: ActivityTask[] = []

  if (input.exportTask?.active) {
    foreground.push({
      id: 'export',
      tier: 'foreground',
      tone: 'accent',
      label: input.exportTask.label || m.exportingPhotos,
      shortLabel: m.exportingShort,
      completed: input.exportTask.completed,
      total: input.exportTask.total,
      indeterminate: input.exportTask.total <= 0,
      cancellable: true,
    })
  }

  if (input.scanVisible) {
    const scanLabel =
      input.scanningRootLabels?.length === 1 ? m.scanningRoot(input.scanningRootLabels[0]) : m.scanningPhotos
    foreground.push({
      id: 'scan',
      tier: 'foreground',
      tone: 'neutral',
      label: scanLabel,
      shortLabel: m.scanningShort,
      completed: input.scanProgress.scanned,
      total: input.scanProgress.total,
      indeterminate: input.scanProgress.total <= 0,
      cancellable: false,
    })
  }

  if (input.prewarm.active) {
    if (input.prewarm.manual) {
      foreground.push({
        id: 'prewarm',
        tier: 'foreground',
        tone: 'neutral',
        label: m.generatingThumbs,
        shortLabel: m.thumbsShort,
        completed: input.prewarm.completed,
        total: input.prewarm.total,
        indeterminate: input.prewarm.total <= 0,
        cancellable: true,
      })
    } else {
      background.push({
        id: 'prewarm',
        tier: 'background',
        tone: 'muted',
        label: m.cachingRecentThumbs,
        shortLabel: m.thumbsShort,
        completed: input.prewarm.completed,
        total: input.prewarm.total,
        indeterminate: input.prewarm.total <= 0,
        cancellable: true,
      })
    }
  }

  if (input.thumbhashProgress.active) {
    background.push({
      id: 'thumbhash',
      tier: 'background',
      tone: 'muted',
      label: m.optimizingPreviews,
      shortLabel: m.previewsShort,
      completed: input.thumbhashProgress.completed,
      total: input.thumbhashProgress.total,
      indeterminate: input.thumbhashProgress.total <= 0,
      cancellable: false,
    })
  }

  const hasForeground = foreground.length > 0
  const hasBackground = background.length > 0
  const hasActive = hasForeground || hasBackground
  const primaryForeground = foreground[0] ?? null
  const extraForegroundCount = Math.max(0, foreground.length - 1)

  const triggerMode: ActivityTriggerMode = !hasActive ? 'idle' : hasForeground && !input.isCompact ? 'pill' : 'ring'

  let ringTone: ActivityTone = 'muted'
  let ringIndeterminate = false
  let ringRatio = 0

  if (primaryForeground) {
    ringTone = primaryForeground.tone
    ringIndeterminate = primaryForeground.indeterminate
    ringRatio = clampRatio(primaryForeground.completed, primaryForeground.total)
  } else if (background.length > 0) {
    let totalCompleted = 0
    let totalWork = 0
    for (const task of background) {
      if (!task.indeterminate) {
        totalCompleted += Math.min(task.total, Math.max(0, task.completed))
        totalWork += task.total
      }
    }
    if (totalWork > 0) {
      ringIndeterminate = false
      ringRatio = clampRatio(totalCompleted, totalWork)
    } else {
      ringIndeterminate = true
      ringRatio = 0
    }
  }

  return {
    foreground,
    background,
    hasForeground,
    hasBackground,
    hasActive,
    primaryForeground,
    extraForegroundCount,
    triggerMode,
    ringTone,
    ringRatio,
    ringIndeterminate,
  }
}
