import { getMessages, type AppLocale } from './i18n'

export type ExportFormatId = 'jpeg' | 'png' | 'heic' | 'webp'
export type ExportCollisionPolicy = 'ask' | 'suffix' | 'skip' | 'overwrite'
export type ConcreteCollisionPolicy = 'suffix' | 'skip' | 'overwrite'

export type WatermarkMode = 'none' | 'text' | 'logo'
export type WatermarkAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
export type WatermarkFont = string
export type WatermarkColor = 'white' | 'black' | 'warm' | 'silver'

export interface WatermarkOptions {
  mode: WatermarkMode
  text: string
  font: WatermarkFont
  color: WatermarkColor
  shadow: boolean
  logoPath: string
  sizePercent: number
  anchor: WatermarkAnchor
  marginPercent: number
  opacity: number
}

export type FrameTemplate = 'none' | 'classic' | 'gallery' | 'darkroom' | 'instant'
export type FrameTone = 'paper' | 'warm' | 'darkroom'

export interface FrameFields {
  camera: boolean
  lens: boolean
  settings: boolean
  date: boolean
  title: boolean
}

export interface FrameOptions {
  template: FrameTemplate
  tone: FrameTone
  fields: FrameFields
}

export interface ExportTokenOption {
  token: string
  label: string
  description: string
}

export function getExportTemplateTokens(locale: AppLocale = 'en'): readonly ExportTokenOption[] {
  const tok = getMessages(locale).export.tokens
  return [
    { token: '{name}', label: '{name}', description: tok.name },
    { token: '{seq}', label: '{seq}', description: tok.seq },
    { token: '{date}', label: '{date}', description: tok.date },
    { token: '{collection}', label: '{collection}', description: tok.collection },
    { token: '{title}', label: '{title}', description: tok.title },
    { token: '{format}', label: '{format}', description: tok.format },
  ]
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
const EXPORT_PREFS_PREFIX = 'folio.export.prefs.v2:'

export interface ExportPreferences {
  format: ExportFormatId
  qualityByFormat: Record<ExportFormatId, number>
  scalePercent: number
  filenameTemplate: string
  collectionFilenameTemplate: string
  collisionPolicy: ExportCollisionPolicy
  destinationDir: string
  watermark: WatermarkOptions
  frame: FrameOptions
}

export function defaultWatermarkOptions(): WatermarkOptions {
  return {
    mode: 'none',
    text: '',
    font: 'sans',
    color: 'white',
    shadow: true,
    logoPath: '',
    sizePercent: 3.5,
    anchor: 'bottom-right',
    marginPercent: 4,
    opacity: 75,
  }
}

export function defaultFrameFields(): FrameFields {
  return {
    camera: true,
    lens: true,
    settings: true,
    date: true,
    title: false,
  }
}

export function defaultFrameOptions(): FrameOptions {
  return {
    template: 'none',
    tone: 'paper',
    fields: defaultFrameFields(),
  }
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

export function areAllAssetsJpeg(assets: readonly { format: string }[]): boolean {
  return assets.length > 0 && assets.every((a) => a.format.toLowerCase() === 'jpeg')
}

export function validateExportTemplate(template: string, locale: AppLocale = 'en'): string | null {
  const exp = getMessages(locale).export
  const trimmed = template.trim()
  if (!trimmed) {
    return null
  }
  if (Array.from(trimmed).length > MAX_TEMPLATE_RUNES) {
    return exp.templateErrMaxLen(MAX_TEMPLATE_RUNES)
  }
  for (let i = 0; i < trimmed.length;) {
    const ch = trimmed[i]
    if (ch === '{') {
      const end = trimmed.indexOf('}', i + 1)
      if (end < 0) {
        return exp.templateErrUnclosed
      }
      const rawToken = trimmed.slice(i + 1, end)
      if (rawToken.includes('{')) {
        return exp.templateErrNested
      }
      const normalized = rawToken.trim().toLowerCase()
      if (!VALID_TOKENS.has(normalized)) {
        return exp.templateErrUnknown(rawToken)
      }
      i = end + 1
    } else if (ch === '}') {
      return exp.templateErrUnmatched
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
}

export function computeExportDimensions(
  srcWidth: number,
  srcHeight: number,
  scalePercent: number,
): ExportDimensionsResult {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: 0, height: 0, downscaled: false }
  }
  if (!Number.isFinite(scalePercent) || scalePercent <= 0) {
    return { width: srcWidth, height: srcHeight, downscaled: false }
  }
  const clamped = Math.min(100, Math.max(10, Math.round(scalePercent)))
  if (clamped >= 100) {
    return { width: srcWidth, height: srcHeight, downscaled: false }
  }
  return {
    width: Math.max(1, Math.round((srcWidth * clamped) / 100)),
    height: Math.max(1, Math.round((srcHeight * clamped) / 100)),
    downscaled: true,
  }
}

export function computeCompositeExportDimensions(
  srcWidth: number,
  srcHeight: number,
  scalePercent: number,
  frame: FrameOptions,
): ExportDimensionsResult {
  const base = computeExportDimensions(srcWidth, srcHeight, scalePercent)
  if (base.width <= 0 || base.height <= 0 || frame.template === 'none') {
    return base
  }
  const shortEdge = Math.min(base.width, base.height)
  let top = 0
  let right = 0
  let bottom = 0
  let left = 0
  switch (frame.template) {
    case 'classic':
      bottom = Math.max(12, Math.round(shortEdge * 0.125))
      break
    case 'gallery': {
      const side = Math.max(8, Math.round(shortEdge * 0.055))
      top = side
      right = side
      left = side
      bottom = Math.max(16, Math.round(shortEdge * 0.145))
      break
    }
    case 'darkroom': {
      const side = Math.max(6, Math.round(shortEdge * 0.032))
      top = side
      right = side
      left = side
      bottom = Math.max(14, Math.round(shortEdge * 0.115))
      break
    }
    case 'instant': {
      const side = Math.max(8, Math.round(shortEdge * 0.048))
      top = side
      right = side
      left = side
      bottom = Math.max(20, Math.round(shortEdge * 0.185))
      break
    }
  }
  return {
    width: base.width + left + right,
    height: base.height + top + bottom,
    downscaled: base.downscaled,
  }
}

export function isCompositeActive(watermark: WatermarkOptions, frame: FrameOptions, hasValidLogo: boolean): boolean {
  const wmActive =
    (watermark.mode === 'text' && watermark.text.trim().length > 0) || (watermark.mode === 'logo' && hasValidLogo)
  return wmActive || frame.template !== 'none'
}

export function buildExportPreviewUrl(params: {
  libraryUuid: string
  assetUuid: string
  rev: number
  scalePercent: number
  watermark: WatermarkOptions
  logoId?: string
  frame: FrameOptions
  exifFingerprint?: string
}): string {
  const qs = new URLSearchParams()
  if (params.scalePercent > 0 && params.scalePercent < 100) {
    qs.set('scale', String(Math.round(params.scalePercent)))
  }
  const framed = params.frame.template !== 'none'
  qs.set('wmMode', params.watermark.mode)
  if (params.watermark.mode === 'text') {
    qs.set('wmText', params.watermark.text)
    qs.set('wmFont', params.watermark.font)
    qs.set('wmSize', String(params.watermark.sizePercent))
    qs.set('wmOpacity', String(params.watermark.opacity))
    if (!framed) {
      qs.set('wmColor', params.watermark.color)
      qs.set('wmShadow', params.watermark.shadow ? '1' : '0')
      qs.set('wmAnchor', params.watermark.anchor)
      qs.set('wmMargin', String(params.watermark.marginPercent))
    }
  } else if (params.watermark.mode === 'logo' && params.logoId) {
    qs.set('wmLogoId', params.logoId)
    qs.set('wmSize', String(params.watermark.sizePercent))
    qs.set('wmOpacity', String(params.watermark.opacity))
    if (!framed) {
      qs.set('wmAnchor', params.watermark.anchor)
      qs.set('wmMargin', String(params.watermark.marginPercent))
    }
  }

  qs.set('frame', params.frame.template)
  if (framed) {
    qs.set('frameTone', params.frame.tone)
    const activeFields: string[] = []
    if (params.frame.fields.camera) activeFields.push('camera')
    if (params.frame.fields.lens) activeFields.push('lens')
    if (params.frame.fields.settings) activeFields.push('settings')
    if (params.frame.fields.date) activeFields.push('date')
    if (params.frame.fields.title) activeFields.push('title')
    qs.set('frameFields', activeFields.join(','))
  }
  if (params.exifFingerprint) {
    qs.set('v', params.exifFingerprint)
  }

  return `/export-preview/${encodeURIComponent(params.libraryUuid)}/${encodeURIComponent(params.assetUuid)}/${params.rev}?${qs.toString()}`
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
    scalePercent: 100,
    filenameTemplate: '',
    collectionFilenameTemplate: '{seq}_{name}',
    collisionPolicy: 'ask',
    destinationDir: '',
    watermark: defaultWatermarkOptions(),
    frame: defaultFrameOptions(),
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
    const scalePercent = clampNumber(parsed.scalePercent, 10, 100, fallback.scalePercent)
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
      parsed.collisionPolicy === 'suffix' ||
      parsed.collisionPolicy === 'skip' ||
      parsed.collisionPolicy === 'overwrite' ||
      parsed.collisionPolicy === 'ask'
        ? parsed.collisionPolicy
        : 'ask'
    const destinationDir = typeof parsed.destinationDir === 'string' ? parsed.destinationDir : ''
    const watermark = normalizeWatermarkPreferences(parsed.watermark)
    const frame = normalizeFramePreferences(parsed.frame)
    return {
      format,
      qualityByFormat,
      scalePercent,
      filenameTemplate,
      collectionFilenameTemplate,
      collisionPolicy,
      destinationDir,
      watermark,
      frame,
    }
  } catch {
    return fallback
  }
}

function normalizeWatermarkPreferences(raw: unknown): WatermarkOptions {
  const def = defaultWatermarkOptions()
  if (!raw || typeof raw !== 'object') {
    return def
  }
  const obj = raw as Partial<WatermarkOptions>
  const mode: WatermarkMode = obj.mode === 'text' || obj.mode === 'logo' ? obj.mode : 'none'
  const rawFont = typeof obj.font === 'string' ? obj.font.trim() : ''
  const font: WatermarkFont =
    rawFont === 'mono' || rawFont === 'italic' || rawFont.startsWith('sys:') ? rawFont : 'sans'
  const color: WatermarkColor =
    obj.color === 'black' || obj.color === 'warm' || obj.color === 'silver' ? obj.color : 'white'
  const validAnchors = new Set<WatermarkAnchor>([
    'top-left',
    'top-center',
    'top-right',
    'middle-left',
    'center',
    'middle-right',
    'bottom-left',
    'bottom-center',
    'bottom-right',
  ])
  const anchor: WatermarkAnchor = obj.anchor && validAnchors.has(obj.anchor) ? obj.anchor : def.anchor
  const sizeDefault = mode === 'logo' ? 8 : 3.5
  const sizeMin = mode === 'logo' ? 2 : 1
  const sizeMax = mode === 'logo' ? 40 : 15
  const sizePercent = clampFloat(obj.sizePercent, sizeMin, sizeMax, sizeDefault)
  const marginPercent = clampFloat(obj.marginPercent, 0, 15, def.marginPercent)
  const opacity = clampNumber(obj.opacity, 0, 100, mode === 'logo' ? 80 : 75)
  const text = typeof obj.text === 'string' ? Array.from(obj.text).slice(0, 200).join('') : ''
  const logoPath = typeof obj.logoPath === 'string' ? obj.logoPath : ''
  return {
    mode,
    text,
    font,
    color,
    shadow: typeof obj.shadow === 'boolean' ? obj.shadow : def.shadow,
    logoPath,
    sizePercent,
    anchor,
    marginPercent,
    opacity,
  }
}

function normalizeFramePreferences(raw: unknown): FrameOptions {
  const def = defaultFrameOptions()
  if (!raw || typeof raw !== 'object') {
    return def
  }
  const obj = raw as Partial<FrameOptions>
  const template: FrameTemplate =
    obj.template === 'classic' ||
    obj.template === 'gallery' ||
    obj.template === 'darkroom' ||
    obj.template === 'instant'
      ? obj.template
      : 'none'
  const tone: FrameTone =
    obj.tone === 'warm' || obj.tone === 'darkroom' || obj.tone === 'paper'
      ? obj.tone
      : template === 'darkroom'
        ? 'darkroom'
        : 'paper'
  const rawFields = obj.fields
  const defFields = defaultFrameFields()
  const fields: FrameFields =
    rawFields && typeof rawFields === 'object'
      ? {
          camera: typeof rawFields.camera === 'boolean' ? rawFields.camera : defFields.camera,
          lens: typeof rawFields.lens === 'boolean' ? rawFields.lens : defFields.lens,
          settings: typeof rawFields.settings === 'boolean' ? rawFields.settings : defFields.settings,
          date: typeof rawFields.date === 'boolean' ? rawFields.date : defFields.date,
          title: typeof rawFields.title === 'boolean' ? rawFields.title : defFields.title,
        }
      : defFields
  return {
    template,
    tone,
    fields,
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
  return clampNumber(val, 1, 100, fallback)
}

function clampNumber(val: unknown, minVal: number, maxVal: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return fallback
  }
  return Math.min(maxVal, Math.max(minVal, Math.round(val)))
}

function clampFloat(val: unknown, minVal: number, maxVal: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return fallback
  }
  return Math.min(maxVal, Math.max(minVal, Number(val.toFixed(1))))
}
