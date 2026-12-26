import { getMessages, type AppLocale } from './i18n'

export interface ParsedErrorNotice {
  title: string
  description?: string
  persistent: boolean
}

const VALIDATION_ERROR_TITLES = new Set([
  'Folder already linked',
  'Cannot add parent folder',
  'Folder already covered',
  'Folder overlaps an existing folder',
  'Selected path is not a folder',
  'Selected path is not a valid photo',
  'Unsupported image format',
  'File outside linked folders',
  'Folder outside linked folders',
  'Photo already indexed',
  'Photo is already online',
  'Tag already exists',
  'Invalid tag name',
  'Library name required',
  'Invalid EXIF value',
  '文件夹已关联',
  '无法添加父文件夹',
  '文件夹已在索引范围内',
  '文件夹与已有目录重叠',
  '所选路径不是文件夹',
  '所选路径不是有效照片',
  '不支持的图片格式',
  '文件不在已关联目录内',
  '文件夹不在已关联目录内',
  '照片已在图库中',
  '照片当前在线',
  '标签已存在',
  '标签名称无效',
  '请输入照片库名称',
  'EXIF 参数无效',
])

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message.trim()
  }
  return String(err).trim()
}

export function parseErrorNotice(
  err: unknown,
  options?: { persistent?: boolean; locale?: AppLocale },
): ParsedErrorNotice {
  const m = getMessages(options?.locale ?? 'en')
  const raw = errorMessage(err)
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const title = lines[0] || m.notices.fallbackErrorTitle
  const description = lines.length > 1 ? lines.slice(1).join(' ') : undefined
  const persistent = options?.persistent ?? !VALIDATION_ERROR_TITLES.has(title)
  return { title, description, persistent }
}
