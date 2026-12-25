export type ExportFormatId = 'jpeg' | 'png' | 'heic' | 'webp'
export type ExportCollisionPolicy = 'suffix' | 'skip' | 'overwrite'
export type ExportResizeMode = 'original' | 'maxEdge'

export interface ExportTokenOption {
  token: string
  label: string
  description: string
}

export const EXPORT_TEMPLATE_TOKENS: readonly ExportTokenOption[] = [
  { token: '{name}', label: '{name}', description: 'Original filename without extension' },
  { token: '{seq}', label: '{seq}', description: 'Batch sequence number (001, 002…)' },
  { token: '{date}', label: '{date}', description: 'Capture date (YYYYMMDD)' },
  { token: '{collection}', label: '{collection}', description: 'Collection title when exporting a collection' },
  { token: '{title}', label: '{title}', description: 'Photo title metadata' },
  { token: '{format}', label: '{format}', description: 'Output extension (jpg, png, heic, webp)' },
]

const VALID_TOKENS = new Set([
  'name',
  'seq',
  'seq2',
  'seq3',
  'seq4',
  'date',
  'year',
  'month',
  'day',
  'title',
  'collection',
  'format',
])

const WINDOWS_RESERVED = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
])

const MAX_TEMPLATE_RUNES = 200
const MAX_STEM_RUNES = 200
const EMPTY_MARKER = '\u0000'
const EXPORT_PREFS_PREFIX = 'folio.export.prefs.v1:'

export interface ExportPreferences {
  format: ExportFormatId
  qualityByFormat: Record<ExportFormatId, number>
  resizeMode: ExportResizeMode
  maxEdge: number
  filenameTemplate: string
  collectionFilenameTemplate: string
  collisionPolicy: ExportCollisionPolicy
  destinationDir: string
}

export function defaultQualityForFormat(format: ExportFormatId): number {
  switch (format) {
    case 'jpeg':
      return 90
    case 'heic':
    case 'webp':
      return 85
    case 'png':
      return 0
  }
}

export function formatExportExtension(format: ExportFormatId): string {
  switch (format) {
    case 'png':
      return '.png'
    case 'heic':
      return '.heic'
    case 'webp':
      return '.webp'
    default:
      return '.jpg'
  }
}

export function formatExportFormatLabel(format: string): string {
  switch (format.toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return 'JPEG'
    case 'png':
      return 'PNG'
    case 'heic':
      return 'HEIC'
    case 'webp':
      return 'WebP'
    default:
      return format.toUpperCase()
  }
}

export function formatExportFormatDescription(format: ExportFormatId): string {
  switch (format) {
    case 'jpeg':
      return 'Universal 8-bit sRGB JPEG. Transparent areas flatten onto white.'
    case 'png':
      return 'Lossless 8-bit sRGB PNG with full transparency support.'
    case 'heic':
      return 'Compact Apple HEIC in sRGB with transparency support.'
    case 'webp':
      return 'Compact cross-platform WebP in sRGB with transparency support.'
  }
}

export function validateExportTemplate(template: string): string | null {
  const trimmed = template.trim()
  if (!trimmed) {
    return null
  }
  if (Array.from(trimmed).length > MAX_TEMPLATE_RUNES) {
    return `Template must be at most ${MAX_TEMPLATE_RUNES} characters.`
  }
  for (let i = 0; i < trimmed.length;) {
    const ch = trimmed[i]
    if (ch === '{') {
      const end = trimmed.indexOf('}', i + 1)
      if (end < 0) {
        return "Template has an unclosed '{'."
      }
      const rawToken = trimmed.slice(i + 1, end)
      if (rawToken.includes('{')) {
        return "Template cannot contain nested '{'."
      }
      const normalized = rawToken.trim().toLowerCase()
      if (!VALID_TOKENS.has(normalized)) {
        return `Unknown token {${rawToken}}.`
      }
      i = end + 1
    } else if (ch === '}') {
      return "Template has an unmatched '}'."
    } else {
      i += 1
    }
  }
  return null
}

function padSeq(seq: number, width: number): string {
  return String(Math.max(1, seq)).padStart(width, '0')
}

function trimExtension(filename: string): string {
  const base = filename.split(/[\\/]/).pop()?.trim() ?? ''
  if (!base || base === '.' || base === '..') {
    return ''
  }
  const dot = base.lastIndexOf('.')
  if (dot <= 0) {
    return base
  }
  return base.slice(0, dot)
}

function isTokenSeparator(ch: string): boolean {
  return ch === '_' || ch === '-' || ch === ' '
}

function collapseEmptyTokenSeparators(raw: string): string {
  if (!raw.includes(EMPTY_MARKER)) {
    return raw
  }
  let out = ''
  for (let i = 0; i < raw.length;) {
    if (raw[i] !== EMPTY_MARKER) {
      out += raw[i]
      i += 1
      continue
    }
    while (i < raw.length && raw[i] === EMPTY_MARKER) {
      i += 1
    }
    const last = out.length > 0 ? out[out.length - 1] : ''
    if (last && isTokenSeparator(last)) {
      if (i < raw.length && isTokenSeparator(raw[i])) {
        if (out.length === 1) {
          out = ''
        }
        i += 1
      } else {
        out = out.slice(0, -1)
      }
      continue
    }
    if (out.length === 0 && i < raw.length && isTokenSeparator(raw[i])) {
      i += 1
    }
  }
  return out
}

function sanitizeStem(raw: string): string {
  let out = ''
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) {
      continue
    }
    if ('/\\:*?"<>|'.includes(ch)) {
      out += '_'
      continue
    }
    out += ch
  }
  let cleaned = out.replace(/^[ ._\-\t]+|[ ._\-\t]+$/g, '')
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return ''
  }
  if (WINDOWS_RESERVED.has(cleaned.toUpperCase())) {
    cleaned = `_${cleaned}`
  }
  const runes = Array.from(cleaned)
  if (runes.length > MAX_STEM_RUNES) {
    cleaned = runes
      .slice(0, MAX_STEM_RUNES)
      .join('')
      .replace(/[ ._-]+$/g, '')
  }
  return cleaned
}

export interface ExportFilenameInput {
  filename: string
  title?: string
  capturedAtMs?: number
  collectionTitle?: string
  index: number
  total: number
  format: ExportFormatId
}

export function renderExportFilename(template: string, input: ExportFilenameInput): string {
  if (validateExportTemplate(template) !== null) {
    return `${trimExtension(input.filename) || 'photo'}${formatExportExtension(input.format)}`
  }
  const effective = template.trim() || '{name}'
  const total = Math.max(1, input.total)
  const seqWidth = Math.max(3, String(total).length)
  const seq = Math.max(1, input.index)
  const origStem = trimExtension(input.filename)
  const dateObj = input.capturedAtMs && input.capturedAtMs > 0 ? new Date(input.capturedAtMs) : null
  const ext = formatExportExtension(input.format)

  let raw = ''
  for (let i = 0; i < effective.length;) {
    if (effective[i] !== '{') {
      raw += effective[i]
      i += 1
      continue
    }
    const end = effective.indexOf('}', i + 1)
    const token = effective
      .slice(i + 1, end)
      .trim()
      .toLowerCase()
    i = end + 1

    let val = ''
    switch (token) {
      case 'name':
        val = origStem
        break
      case 'seq':
        val = padSeq(seq, seqWidth)
        break
      case 'seq2':
        val = padSeq(seq, 2)
        break
      case 'seq3':
        val = padSeq(seq, 3)
        break
      case 'seq4':
        val = padSeq(seq, 4)
        break
      case 'date':
        if (dateObj) {
          val = `${dateObj.getFullYear()}${String(dateObj.getMonth() + 1).padStart(2, '0')}${String(dateObj.getDate()).padStart(2, '0')}`
        }
        break
      case 'year':
        if (dateObj) {
          val = String(dateObj.getFullYear())
        }
        break
      case 'month':
        if (dateObj) {
          val = String(dateObj.getMonth() + 1).padStart(2, '0')
        }
        break
      case 'day':
        if (dateObj) {
          val = String(dateObj.getDate()).padStart(2, '0')
        }
        break
      case 'title':
        val = (input.title ?? '').trim()
        break
      case 'collection':
        val = (input.collectionTitle ?? '').trim()
        break
      case 'format':
        val = ext.slice(1)
        break
    }

    raw += val === '' ? EMPTY_MARKER : val
  }

  const stem = sanitizeStem(collapseEmptyTokenSeparators(raw)) || `photo_${padSeq(seq, seqWidth)}`
  return `${stem}${ext}`
}

export interface ExportDimensionsResult {
  width: number
  height: number
  downscaled: boolean
  noUpscaleLimited: boolean
}

export function computeExportDimensions(srcWidth: number, srcHeight: number, maxEdge: number): ExportDimensionsResult {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: 0, height: 0, downscaled: false, noUpscaleLimited: false }
  }
  const longEdge = Math.max(srcWidth, srcHeight)
  if (maxEdge <= 0) {
    return { width: srcWidth, height: srcHeight, downscaled: false, noUpscaleLimited: false }
  }
  if (longEdge <= maxEdge) {
    return { width: srcWidth, height: srcHeight, downscaled: false, noUpscaleLimited: true }
  }
  if (srcWidth >= srcHeight) {
    return {
      width: maxEdge,
      height: Math.max(1, Math.round((srcHeight * maxEdge) / srcWidth)),
      downscaled: true,
      noUpscaleLimited: false,
    }
  }
  return {
    width: Math.max(1, Math.round((srcWidth * maxEdge) / srcHeight)),
    height: maxEdge,
    downscaled: true,
    noUpscaleLimited: false,
  }
}

export function defaultExportPreferences(supportedFormats: readonly string[]): ExportPreferences {
  const firstSupported = (supportedFormats.find(
    (f): f is ExportFormatId => f === 'jpeg' || f === 'png' || f === 'heic' || f === 'webp',
  ) ?? 'jpeg') as ExportFormatId
  return {
    format: firstSupported,
    qualityByFormat: {
      jpeg: 90,
      png: 0,
      heic: 85,
      webp: 85,
    },
    resizeMode: 'original',
    maxEdge: 2560,
    filenameTemplate: '',
    collectionFilenameTemplate: '{seq}_{name}',
    collisionPolicy: 'suffix',
    destinationDir: '',
  }
}

export function readExportPreferences(libUUID: string, supportedFormats: readonly string[]): ExportPreferences {
  const fallback = defaultExportPreferences(supportedFormats)
  if (typeof window === 'undefined' || !libUUID) {
    return fallback
  }
  try {
    const raw = window.localStorage.getItem(`${EXPORT_PREFS_PREFIX}${libUUID}`)
    if (!raw) {
      return fallback
    }
    const parsed = JSON.parse(raw) as Partial<ExportPreferences>
    const format = parsed.format && supportedFormats.includes(parsed.format) ? parsed.format : fallback.format
    const qualityByFormat = {
      jpeg: clampQuality(parsed.qualityByFormat?.jpeg, 90),
      png: 0,
      heic: clampQuality(parsed.qualityByFormat?.heic, 85),
      webp: clampQuality(parsed.qualityByFormat?.webp, 85),
    }
    const resizeMode: ExportResizeMode = parsed.resizeMode === 'maxEdge' ? 'maxEdge' : 'original'
    const maxEdge =
      typeof parsed.maxEdge === 'number' &&
      Number.isFinite(parsed.maxEdge) &&
      parsed.maxEdge >= 16 &&
      parsed.maxEdge <= 32768
        ? Math.round(parsed.maxEdge)
        : fallback.maxEdge
    const filenameTemplate =
      typeof parsed.filenameTemplate === 'string' && validateExportTemplate(parsed.filenameTemplate) === null
        ? parsed.filenameTemplate
        : ''
    const collectionFilenameTemplate =
      typeof parsed.collectionFilenameTemplate === 'string' &&
      parsed.collectionFilenameTemplate.trim().length > 0 &&
      validateExportTemplate(parsed.collectionFilenameTemplate) === null
        ? parsed.collectionFilenameTemplate
        : fallback.collectionFilenameTemplate
    const collisionPolicy: ExportCollisionPolicy =
      parsed.collisionPolicy === 'skip' || parsed.collisionPolicy === 'overwrite' ? parsed.collisionPolicy : 'suffix'
    const destinationDir = typeof parsed.destinationDir === 'string' ? parsed.destinationDir : ''
    return {
      format,
      qualityByFormat,
      resizeMode,
      maxEdge,
      filenameTemplate,
      collectionFilenameTemplate,
      collisionPolicy,
      destinationDir,
    }
  } catch {
    return fallback
  }
}

export function writeExportPreferences(libUUID: string, prefs: ExportPreferences): void {
  if (typeof window === 'undefined' || !libUUID) {
    return
  }
  try {
    window.localStorage.setItem(`${EXPORT_PREFS_PREFIX}${libUUID}`, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

function clampQuality(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return fallback
  }
  return Math.min(100, Math.max(1, Math.round(val)))
}
