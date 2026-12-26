import { getMessages, type AppLocale } from './i18n'

export type PickStatusValue = 'pick' | 'none' | 'reject'
export type AssetStatusFilter = '' | 'online' | 'missing'

export type BaseScope =
  | { kind: 'all' }
  | { kind: 'root'; rootId: number }
  | { kind: 'tag'; tagId: number }
  | { kind: 'collection'; collectionId: number }

export interface AssetFilterState {
  query: string
  rootId: number
  collectionId: number
  status: AssetStatusFilter
  formats: string[]
  minRating: number
  pickStatuses: PickStatusValue[]
  tagIds: number[]
  captureYear: number
}

export interface GridScrollBookmark {
  scrollTop: number
  anchorUuid: string | null
  anchorOffsetY: number
}

export interface GridVisibleAnchor {
  uuid: string
  viewportOffsetY: number
}

export interface GridFilterTransitionRequest {
  mode: 'anchor' | 'restore'
  prevScrollTop: number
  visibleAnchors: GridVisibleAnchor[]
  restoreBookmark?: GridScrollBookmark | null
}

const VALID_PICK_STATUSES = new Set<PickStatusValue>(['pick', 'none', 'reject'])

export function createFilterForScope(scope: BaseScope): AssetFilterState {
  switch (scope.kind) {
    case 'root':
      return {
        query: '',
        rootId: scope.rootId > 0 ? scope.rootId : 0,
        collectionId: 0,
        status: '',
        formats: [],
        minRating: 0,
        pickStatuses: [],
        tagIds: [],
        captureYear: 0,
      }
    case 'tag':
      return {
        query: '',
        rootId: 0,
        collectionId: 0,
        status: '',
        formats: [],
        minRating: 0,
        pickStatuses: [],
        tagIds: scope.tagId > 0 ? [scope.tagId] : [],
        captureYear: 0,
      }
    case 'collection':
      return {
        query: '',
        rootId: 0,
        collectionId: scope.collectionId > 0 ? scope.collectionId : 0,
        status: '',
        formats: [],
        minRating: 0,
        pickStatuses: [],
        tagIds: [],
        captureYear: 0,
      }
    case 'all':
    default:
      return {
        query: '',
        rootId: 0,
        collectionId: 0,
        status: '',
        formats: [],
        minRating: 0,
        pickStatuses: [],
        tagIds: [],
        captureYear: 0,
      }
  }
}

export function normalizeFilterState(state: AssetFilterState): AssetFilterState {
  const query = state.query.trim()
  const rootId = Number.isInteger(state.rootId) && state.rootId > 0 ? state.rootId : 0
  const collectionId = Number.isInteger(state.collectionId) && state.collectionId > 0 ? state.collectionId : 0
  const rawStatus = state.status.trim().toLowerCase()
  const status: AssetStatusFilter = rawStatus === 'online' || rawStatus === 'missing' ? rawStatus : ''

  const formatsSeen = new Set<string>()
  const formats: string[] = []
  for (const f of state.formats) {
    const norm = f.trim().toLowerCase()
    if (!norm || formatsSeen.has(norm)) {
      continue
    }
    formatsSeen.add(norm)
    formats.push(norm)
  }
  formats.sort()

  const minRating =
    Number.isFinite(state.minRating) && state.minRating > 0 ? Math.min(5, Math.max(0, Math.trunc(state.minRating))) : 0

  const pickSeen = new Set<PickStatusValue>()
  const pickStatuses: PickStatusValue[] = []
  for (const p of state.pickStatuses) {
    if (!VALID_PICK_STATUSES.has(p) || pickSeen.has(p)) {
      continue
    }
    pickSeen.add(p)
    pickStatuses.push(p)
  }
  pickStatuses.sort()

  const tagSeen = new Set<number>()
  const tagIds: number[] = []
  for (const id of state.tagIds) {
    if (!Number.isInteger(id) || id <= 0 || tagSeen.has(id)) {
      continue
    }
    tagSeen.add(id)
    tagIds.push(id)
  }
  tagIds.sort((a, b) => a - b)

  const captureYear = Number.isInteger(state.captureYear) && state.captureYear > 0 ? state.captureYear : 0

  return {
    query,
    rootId,
    collectionId,
    status,
    formats,
    minRating,
    pickStatuses,
    tagIds,
    captureYear,
  }
}

export function areFiltersEqual(a: AssetFilterState, b: AssetFilterState): boolean {
  const na = normalizeFilterState(a)
  const nb = normalizeFilterState(b)
  if (
    na.query !== nb.query ||
    na.rootId !== nb.rootId ||
    na.collectionId !== nb.collectionId ||
    na.status !== nb.status ||
    na.minRating !== nb.minRating ||
    na.captureYear !== nb.captureYear
  ) {
    return false
  }
  if (na.formats.length !== nb.formats.length || na.pickStatuses.length !== nb.pickStatuses.length) {
    return false
  }
  if (na.tagIds.length !== nb.tagIds.length) {
    return false
  }
  for (let i = 0; i < na.formats.length; i += 1) {
    if (na.formats[i] !== nb.formats[i]) {
      return false
    }
  }
  for (let i = 0; i < na.pickStatuses.length; i += 1) {
    if (na.pickStatuses[i] !== nb.pickStatuses[i]) {
      return false
    }
  }
  for (let i = 0; i < na.tagIds.length; i += 1) {
    if (na.tagIds[i] !== nb.tagIds[i]) {
      return false
    }
  }
  return true
}

export function isFilterActive(state: AssetFilterState, scope: BaseScope): boolean {
  return !areFiltersEqual(state, createFilterForScope(scope))
}

export function countActiveFacets(state: AssetFilterState, scope: BaseScope): number {
  const norm = normalizeFilterState(state)
  const base = createFilterForScope(scope)
  let count = 0
  if (norm.rootId !== base.rootId) {
    count += 1
  }
  if (norm.collectionId !== base.collectionId) {
    count += 1
  }
  if (norm.status !== base.status) {
    count += 1
  }
  if (norm.formats.length > 0) {
    count += 1
  }
  if (norm.minRating > 0) {
    count += 1
  }
  if (norm.pickStatuses.length > 0) {
    count += 1
  }
  if (norm.tagIds.length !== base.tagIds.length || norm.tagIds.some((id, idx) => base.tagIds[idx] !== id)) {
    count += 1
  }
  if (norm.captureYear > 0) {
    count += 1
  }
  return count
}

export function toggleFormat(formats: readonly string[], target: string): string[] {
  const norm = target.trim().toLowerCase()
  if (!norm) {
    return [...formats]
  }
  if (formats.includes(norm)) {
    return formats.filter((f) => f !== norm)
  }
  return [...formats, norm].sort()
}

export function togglePickStatus(statuses: readonly PickStatusValue[], target: PickStatusValue): PickStatusValue[] {
  if (!VALID_PICK_STATUSES.has(target)) {
    return [...statuses]
  }
  if (statuses.includes(target)) {
    return statuses.filter((s) => s !== target)
  }
  return [...statuses, target].sort()
}

export function toggleTagId(tagIds: readonly number[], targetId: number): number[] {
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return [...tagIds]
  }
  if (tagIds.includes(targetId)) {
    return tagIds.filter((id) => id !== targetId)
  }
  return [...tagIds, targetId].sort((a, b) => a - b)
}

export function formatFormatLabel(format: string): string {
  switch (format.trim().toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return 'JPG'
    case 'png':
      return 'PNG'
    case 'heic':
      return 'HEIC'
    case 'webp':
      return 'WebP'
    case 'tiff':
    case 'tif':
      return 'TIFF'
    case 'raw':
      return 'RAW'
    default:
      return format.trim().toUpperCase()
  }
}

export function formatPickStatusLabel(status: PickStatusValue, locale: AppLocale = 'en'): string {
  const f = getMessages(locale).filter
  switch (status) {
    case 'pick':
      return f.pickPicked
    case 'none':
      return f.pickUnflagged
    case 'reject':
      return f.pickRejected
  }
}

export function formatAssetStatusLabel(status: AssetStatusFilter, locale: AppLocale = 'en'): string {
  const f = getMessages(locale).filter
  switch (status) {
    case 'missing':
      return f.missing
    case 'online':
      return f.online
    default:
      return f.allFiles
  }
}

export function toAssetFilterDTO(state: AssetFilterState) {
  const norm = normalizeFilterState(state)
  return {
    query: norm.query,
    rootId: norm.rootId,
    collectionId: norm.collectionId,
    status: norm.status,
    formats: norm.formats,
    minRating: norm.minRating,
    pickStatuses: norm.pickStatuses,
    tagIds: norm.tagIds,
    captureYear: norm.captureYear,
  }
}

export function baseScopeKey(scope: BaseScope): string {
  switch (scope.kind) {
    case 'root':
      return `r:${scope.rootId}`
    case 'tag':
      return `t:${scope.tagId}`
    case 'collection':
      return `c:${scope.collectionId}`
    case 'all':
      return 'all'
  }
}

export function sanitizeFilterAgainstCatalog(
  state: AssetFilterState,
  validRootIds: ReadonlySet<number>,
  validTagIds: ReadonlySet<number>,
  validCollectionIds?: ReadonlySet<number>,
): AssetFilterState {
  const norm = normalizeFilterState(state)
  const nextRootId = norm.rootId > 0 && validRootIds.has(norm.rootId) ? norm.rootId : 0
  const nextCollectionId =
    norm.collectionId > 0 && (!validCollectionIds || validCollectionIds.has(norm.collectionId)) ? norm.collectionId : 0
  const nextTagIds = norm.tagIds.filter((id) => validTagIds.has(id))
  if (
    nextRootId === norm.rootId &&
    nextCollectionId === norm.collectionId &&
    nextTagIds.length === norm.tagIds.length
  ) {
    return norm
  }
  return {
    ...norm,
    rootId: nextRootId,
    collectionId: nextCollectionId,
    tagIds: nextTagIds,
  }
}
