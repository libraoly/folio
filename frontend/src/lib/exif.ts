import { getMessages, type AppLocale } from './i18n'

export type ExifFieldKey =
  | 'make'
  | 'model'
  | 'lens_model'
  | 'focal_length_mm'
  | 'focal_length_35mm'
  | 'aperture'
  | 'shutter_speed'
  | 'iso'
  | 'exposure_bias'
  | 'captured_at'

export type ExifFieldKind = 'string' | 'float' | 'int' | 'datetime'

export interface ExifFieldDescriptor {
  key: ExifFieldKey
  label: string
  kind: ExifFieldKind
  unit?: string
  placeholder: string
}

export interface ExifValuesLike {
  make?: string | null
  model?: string | null
  lensModel?: string | null
  focalLengthMm?: number | null
  focalLength35mm?: number | null
  aperture?: number | null
  shutterSpeed?: string | null
  iso?: number | null
  exposureBias?: number | null
  capturedAt?: number | null
}

export interface ExifOverridePatchPayload {
  field: ExifFieldKey
  restore: boolean
  hidden: boolean
  stringValue?: string | null
  floatValue?: number | null
  intValue?: number | null
  capturedAtMs?: number | null
}

export type ResolvedExifState = 'hidden' | 'override' | 'exif' | 'empty'

export interface ResolvedExifField {
  key: ExifFieldKey
  label: string
  state: ResolvedExifState
  display: string
  effectiveDisplay: string
  exifDisplay: string
  rawInputValue: string
  hasOverride: boolean
  isHidden: boolean
}

const DESCRIPTOR_BY_KEY: Record<ExifFieldKey, ExifFieldDescriptor> = {
  make: { key: 'make', label: 'Make', kind: 'string', placeholder: 'e.g. Fujifilm' },
  model: { key: 'model', label: 'Camera', kind: 'string', placeholder: 'e.g. X-T5' },
  lens_model: { key: 'lens_model', label: 'Lens', kind: 'string', placeholder: 'e.g. XF23mmF1.4 R LM WR' },
  focal_length_mm: { key: 'focal_length_mm', label: 'Focal Length', kind: 'float', unit: 'mm', placeholder: 'e.g. 23' },
  focal_length_35mm: { key: 'focal_length_35mm', label: '35mm Equiv', kind: 'int', unit: 'mm', placeholder: 'e.g. 35' },
  aperture: { key: 'aperture', label: 'Aperture', kind: 'float', placeholder: 'e.g. 2.8' },
  shutter_speed: { key: 'shutter_speed', label: 'Shutter', kind: 'string', placeholder: 'e.g. 1/250' },
  iso: { key: 'iso', label: 'ISO', kind: 'int', placeholder: 'e.g. 400' },
  exposure_bias: { key: 'exposure_bias', label: 'Exposure Bias', kind: 'float', unit: 'EV', placeholder: 'e.g. -0.3' },
  captured_at: { key: 'captured_at', label: 'Captured', kind: 'datetime', placeholder: 'YYYY-MM-DD HH:MM:SS' },
}

export function getExifFieldDescriptors(locale: AppLocale = 'en'): readonly ExifFieldDescriptor[] {
  const fields = getMessages(locale).exifFields
  return [
    { key: 'make', label: fields.make.label, kind: 'string', placeholder: fields.make.placeholder },
    { key: 'model', label: fields.model.label, kind: 'string', placeholder: fields.model.placeholder },
    { key: 'lens_model', label: fields.lens_model.label, kind: 'string', placeholder: fields.lens_model.placeholder },
    {
      key: 'focal_length_mm',
      label: fields.focal_length_mm.label,
      kind: 'float',
      unit: 'mm',
      placeholder: fields.focal_length_mm.placeholder,
    },
    {
      key: 'focal_length_35mm',
      label: fields.focal_length_35mm.label,
      kind: 'int',
      unit: 'mm',
      placeholder: fields.focal_length_35mm.placeholder,
    },
    { key: 'aperture', label: fields.aperture.label, kind: 'float', placeholder: fields.aperture.placeholder },
    {
      key: 'shutter_speed',
      label: fields.shutter_speed.label,
      kind: 'string',
      placeholder: fields.shutter_speed.placeholder,
    },
    { key: 'iso', label: fields.iso.label, kind: 'int', placeholder: fields.iso.placeholder },
    {
      key: 'exposure_bias',
      label: fields.exposure_bias.label,
      kind: 'float',
      unit: 'EV',
      placeholder: fields.exposure_bias.placeholder,
    },
    {
      key: 'captured_at',
      label: fields.captured_at.label,
      kind: 'datetime',
      placeholder: fields.captured_at.placeholder,
    },
  ]
}

export const EXIF_FIELD_DESCRIPTORS: readonly ExifFieldDescriptor[] = Object.values(DESCRIPTOR_BY_KEY)

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function trimFixed(v: number, decimals: number): string {
  return String(Number(v.toFixed(decimals)))
}

export function formatAperture(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) {
    return '—'
  }
  return `f/${trimFixed(v, 2)}`
}

export function formatFocalLength(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) {
    return '—'
  }
  return `${trimFixed(v, 1)} mm`
}

export function formatExposureBias(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) {
    return '—'
  }
  if (Math.abs(v) < 0.005) {
    return '0 EV'
  }
  const rounded = Number(v.toFixed(2))
  const sign = rounded > 0 ? '+' : ''
  return `${sign}${rounded} EV`
}

export function formatIso(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) {
    return '—'
  }
  return `ISO ${Math.round(v)}`
}

export function formatShutterSpeedDisplay(v: string | null | undefined): string {
  if (v === null || v === undefined) {
    return '—'
  }
  const trimmed = v.trim()
  return trimmed || '—'
}

export function formatCapturedAt(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '—'
  }
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) {
    return '—'
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function toDateTimeLocalValue(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return ''
  }
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) {
    return ''
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function parseDateTimeLocalValue(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed)
  if (!match) {
    return null
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null
  }
  const d = new Date(year, month - 1, day, hour, minute, second, 0)
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute ||
    d.getSeconds() !== second
  ) {
    return null
  }
  return d.getTime()
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KB`
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function formatMegapixels(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '—'
  }
  const mp = (width * height) / 1_000_000
  return `${mp >= 10 ? mp.toFixed(1) : mp.toFixed(2)} MP`
}

export function formatGPS(lat: number | null | undefined, lon: number | null | undefined, alt?: number | null): string {
  if (lat === null || lat === undefined || lon === null || lon === undefined) {
    return ''
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return ''
  }
  const latRef = lat >= 0 ? 'N' : 'S'
  const lonRef = lon >= 0 ? 'E' : 'W'
  const base = `${Math.abs(lat).toFixed(4)}° ${latRef}, ${Math.abs(lon).toFixed(4)}° ${lonRef}`
  if (alt !== null && alt !== undefined && Number.isFinite(alt)) {
    return `${base} · ${Math.round(alt)} m`
  }
  return base
}

type RawFieldValue = string | number | null

function readFieldValue(values: ExifValuesLike | null | undefined, key: ExifFieldKey): RawFieldValue {
  if (!values) {
    return null
  }
  switch (key) {
    case 'make':
      return values.make ?? null
    case 'model':
      return values.model ?? null
    case 'lens_model':
      return values.lensModel ?? null
    case 'focal_length_mm':
      return values.focalLengthMm ?? null
    case 'focal_length_35mm':
      return values.focalLength35mm ?? null
    case 'aperture':
      return values.aperture ?? null
    case 'shutter_speed':
      return values.shutterSpeed ?? null
    case 'iso':
      return values.iso ?? null
    case 'exposure_bias':
      return values.exposureBias ?? null
    case 'captured_at':
      return values.capturedAt ?? null
  }
}

function hasFieldValue(val: RawFieldValue): boolean {
  if (val === null || val === undefined) {
    return false
  }
  if (typeof val === 'string') {
    return val.trim().length > 0
  }
  return Number.isFinite(val)
}

function formatFieldValue(key: ExifFieldKey, val: RawFieldValue): string {
  if (!hasFieldValue(val)) {
    return '—'
  }
  switch (key) {
    case 'make':
    case 'model':
    case 'lens_model':
      return String(val).trim()
    case 'shutter_speed':
      return formatShutterSpeedDisplay(String(val))
    case 'focal_length_mm':
    case 'focal_length_35mm':
      return formatFocalLength(Number(val))
    case 'aperture':
      return formatAperture(Number(val))
    case 'iso':
      return formatIso(Number(val))
    case 'exposure_bias':
      return formatExposureBias(Number(val))
    case 'captured_at':
      return formatCapturedAt(Number(val))
  }
}

function formatInputValue(key: ExifFieldKey, val: RawFieldValue): string {
  if (!hasFieldValue(val)) {
    return ''
  }
  if (key === 'captured_at') {
    return toDateTimeLocalValue(Number(val))
  }
  return String(val)
}

export function resolveExifField(
  fieldKey: ExifFieldKey,
  exif: ExifValuesLike | null | undefined,
  overrides: ExifValuesLike | null | undefined,
  clearedFields: readonly string[] | null | undefined,
  locale: AppLocale = 'en',
): ResolvedExifField {
  const m = getMessages(locale)
  const label = m.exifFields[fieldKey].label
  const clearedSet = new Set(clearedFields ?? [])
  const isHidden = clearedSet.has(fieldKey)
  const ovVal = readFieldValue(overrides, fieldKey)
  const exVal = readFieldValue(exif, fieldKey)
  const hasOverride = hasFieldValue(ovVal)
  const hasExif = hasFieldValue(exVal)
  const exifDisplay = hasExif ? formatFieldValue(fieldKey, exVal) : '—'

  if (isHidden) {
    const underlyingDisplay = hasOverride ? formatFieldValue(fieldKey, ovVal) : exifDisplay
    return {
      key: fieldKey,
      label,
      state: 'hidden',
      display: underlyingDisplay,
      effectiveDisplay: m.exifFields.hiddenDisplay,
      exifDisplay,
      rawInputValue: formatInputValue(fieldKey, hasOverride ? ovVal : exVal),
      hasOverride,
      isHidden: true,
    }
  }

  if (hasOverride) {
    const formatted = formatFieldValue(fieldKey, ovVal)
    return {
      key: fieldKey,
      label,
      state: 'override',
      display: formatted,
      effectiveDisplay: formatted,
      exifDisplay,
      rawInputValue: formatInputValue(fieldKey, ovVal),
      hasOverride: true,
      isHidden: false,
    }
  }

  if (hasExif) {
    return {
      key: fieldKey,
      label,
      state: 'exif',
      display: exifDisplay,
      effectiveDisplay: exifDisplay,
      exifDisplay,
      rawInputValue: formatInputValue(fieldKey, exVal),
      hasOverride: false,
      isHidden: false,
    }
  }

  return {
    key: fieldKey,
    label,
    state: 'empty',
    display: '—',
    effectiveDisplay: '—',
    exifDisplay: '—',
    rawInputValue: '',
    hasOverride: false,
    isHidden: false,
  }
}

export function formatExifSummaryLine(
  exif: ExifValuesLike | null | undefined,
  overrides: ExifValuesLike | null | undefined,
  clearedFields: readonly string[] | null | undefined,
  locale: AppLocale = 'en',
): string {
  const getEff = (k: ExifFieldKey): string | null => {
    const r = resolveExifField(k, exif, overrides, clearedFields, locale)
    if (r.state === 'hidden' || r.state === 'empty' || r.effectiveDisplay === '—') {
      return null
    }
    return r.effectiveDisplay
  }

  const make = getEff('make')
  const model = getEff('model')
  let camera = ''
  if (make && model) {
    camera = model.toLowerCase().includes(make.toLowerCase()) ? model : `${make} ${model}`
  } else {
    camera = model || make || ''
  }

  const parts: string[] = []
  if (camera) parts.push(camera)
  const lens = getEff('lens_model')
  if (lens) parts.push(lens)
  const focal = getEff('focal_length_mm') ?? getEff('focal_length_35mm')
  if (focal) parts.push(focal)
  const aperture = getEff('aperture')
  if (aperture) parts.push(aperture)
  const shutter = getEff('shutter_speed')
  if (shutter) parts.push(shutter)
  const iso = getEff('iso')
  if (iso) parts.push(iso)
  return parts.join(' · ')
}

export type BuildExifOverrideResult = { ok: true; patch: ExifOverridePatchPayload } | { ok: false; error: string }

export function buildExifOverridePatch(
  fieldKey: ExifFieldKey,
  rawInput: string,
  hidden: boolean,
  locale: AppLocale = 'en',
): BuildExifOverrideResult {
  const fields = getMessages(locale).exifFields
  const trimmed = rawInput.trim()
  if (hidden && trimmed === '') {
    return {
      ok: true,
      patch: {
        field: fieldKey,
        restore: false,
        hidden: true,
      },
    }
  }

  switch (fieldKey) {
    case 'make':
    case 'model':
    case 'lens_model':
    case 'shutter_speed':
      return {
        ok: true,
        patch: {
          field: fieldKey,
          restore: false,
          hidden,
          stringValue: trimmed === '' ? null : trimmed,
        },
      }
    case 'focal_length_mm': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: null } }
      }
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n <= 0 || n > 10000) {
        return { ok: false, error: fields.errFocalLength }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: n } }
    }
    case 'focal_length_35mm': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, intValue: null } }
      }
      const n = Number(trimmed)
      if (!Number.isInteger(n) || n <= 0 || n > 10000) {
        return { ok: false, error: fields.errFocalLength35 }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, intValue: n } }
    }
    case 'aperture': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: null } }
      }
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n <= 0 || n > 256) {
        return { ok: false, error: fields.errAperture }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: n } }
    }
    case 'iso': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, intValue: null } }
      }
      const n = Number(trimmed)
      if (!Number.isInteger(n) || n <= 0 || n > 10000000) {
        return { ok: false, error: fields.errIso }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, intValue: n } }
    }
    case 'exposure_bias': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: null } }
      }
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n < -20 || n > 20) {
        return { ok: false, error: fields.errExposureBias }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, floatValue: n } }
    }
    case 'captured_at': {
      if (trimmed === '') {
        return { ok: true, patch: { field: fieldKey, restore: false, hidden, capturedAtMs: null } }
      }
      const ms = parseDateTimeLocalValue(trimmed)
      if (ms === null) {
        return { ok: false, error: fields.errCapturedAt }
      }
      return { ok: true, patch: { field: fieldKey, restore: false, hidden, capturedAtMs: ms } }
    }
  }
}
