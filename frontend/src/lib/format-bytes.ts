import { getMessages, type AppLocale } from './i18n'

export interface ThumbCapOption {
  value: string
  bytes: number
  label: string
}

const MIB = 1024 * 1024
const GIB = 1024 * MIB

export const THUMB_CAP_OPTIONS: readonly ThumbCapOption[] = [
  { value: String(512 * MIB), bytes: 512 * MIB, label: '512 MB' },
  { value: String(1 * GIB), bytes: 1 * GIB, label: '1 GB' },
  { value: String(2 * GIB), bytes: 2 * GIB, label: '2 GB' },
  { value: String(4 * GIB), bytes: 4 * GIB, label: '4 GB' },
  { value: String(8 * GIB), bytes: 8 * GIB, label: '8 GB' },
  { value: String(16 * GIB), bytes: 16 * GIB, label: '16 GB' },
  { value: '-1', bytes: -1, label: 'Unlimited' },
]

export function getThumbCapOptions(locale: AppLocale = 'en'): readonly ThumbCapOption[] {
  const unlimitedLabel = getMessages(locale).common.unlimited
  return THUMB_CAP_OPTIONS.map((opt) => (opt.bytes < 0 ? { ...opt, label: unlimitedLabel } : opt))
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B'
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx += 1
  }
  if (idx === 0) {
    return `${Math.round(val)} B`
  }
  const fixed = val >= 100 ? val.toFixed(0) : val.toFixed(1)
  return `${fixed.replace(/\.0$/, '')} ${units[idx]}`
}
