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
])

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message.trim()
  }
  return String(err).trim()
}

export function parseErrorNotice(err: unknown, options?: { persistent?: boolean }): ParsedErrorNotice {
  const raw = errorMessage(err)
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  const title = lines[0] || 'Could not complete action'
  const description = lines.length > 1 ? lines.slice(1).join(' ') : undefined
  const persistent = options?.persistent ?? !VALIDATION_ERROR_TITLES.has(title)
  return { title, description, persistent }
}
