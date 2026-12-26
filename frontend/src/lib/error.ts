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
  'Tag no longer exists',
  'Invalid collection title',
  'Collection description too long',
  'Collection no longer exists',
  'Invalid collection cover',
  'Library name required',
  'Invalid EXIF value',
  'Photo no longer exists',
  'Photo file not found',
  'Folder is currently unavailable',
  'Unsupported export format',
  'Invalid export quality',
  'Invalid export scale',
  'Invalid filename template',
  'Invalid export folder',
  'Cannot write to export folder',
  'No online photos to export',
  'Invalid watermark settings',
  'Invalid watermark logo',
  'Invalid EXIF frame settings',
  'Invalid appearance',
  'Invalid language',
  'Invalid library name',
  'Invalid cache limit',
  'Invalid watermark identity',
  'Invalid export preset',
  'Export preset no longer exists',
  'Cannot remove active library',
  'Library not in list',
  'Library unavailable',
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
  '标签已不存在',
  '精选集名称无效',
  '精选集说明过长',
  '精选集已不存在',
  '精选集封面无效',
  '请输入照片库名称',
  'EXIF 参数无效',
  '照片已不存在',
  '找不到原图文件',
  '文件夹当前不可访问',
  '不支持的导出格式',
  '导出画质无效',
  '导出缩放比例无效',
  '文件名模板无效',
  '导出目录无效',
  '无法写入导出目录',
  '没有可导出的在线照片',
  '水印设置无效',
  '水印徽标无效',
  '参数画框设置无效',
  '外观主题无效',
  '界面语言无效',
  '照片库名称无效',
  '缓存上限无效',
  '默认水印配置无效',
  '导出预设无效',
  '导出预设已不存在',
  '无法移除当前照片库',
  '照片库不在列表中',
  '照片库暂不可用',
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
