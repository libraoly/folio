import type { CommandExecutionSource } from './command-registry'

export const GLOBAL_USAGE_STORAGE_KEY = 'folio:cmdUsage:v1:global'
export const LIBRARY_USAGE_STORAGE_PREFIX = 'folio:cmdUsage:v1:lib:'
export const USAGE_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000
export const MAX_USAGE_ITEMS = 200
export const MAX_QUERY_AFFINITY = 64
export const MAX_PINNED_KEYS = 5

export const EXECUTION_SOURCE_WEIGHTS: Record<CommandExecutionSource, number> = {
  palette: 1.0,
  menu: 0.25,
  batchbar: 0.25,
  sidebar: 0.2,
  shortcut: 0,
}

export interface UsageRecord {
  score: number
  photoScore?: number
  count: number
  lastUsedAt: number
}

export interface QueryAffinityRecord {
  query: string
  key: string
  score: number
  lastUsedAt: number
}

export interface UsageStorePayload {
  version: 1
  items: Record<string, UsageRecord>
  queries: QueryAffinityRecord[]
  pinnedKeys?: string[]
}

export interface CommandUsageSnapshot {
  items: Record<string, UsageRecord>
  queries: QueryAffinityRecord[]
  pinnedKeys: string[]
}

export interface RecordPaletteUsageOptions {
  source: CommandExecutionSource
  query?: string
  isPhotoContext?: boolean
  validLibraryKeys?: ReadonlySet<string>
  now?: number
  storage?: Storage
}

export interface ReadCommandUsageOptions {
  validLibraryKeys?: ReadonlySet<string>
  storage?: Storage
}

export interface TogglePinnedOptions {
  validLibraryKeys?: ReadonlySet<string>
  storage?: Storage
}

export interface TogglePinnedResult {
  status: 'pinned' | 'unpinned' | 'limit'
  pinnedKeys: string[]
}

const PREFIX_CHARS = new Set(['>', '@', '#', '/'])

export function isLibraryScopedUsageKey(key: string): boolean {
  return key.startsWith('nav:col:') || key.startsWith('nav:root:') || key.startsWith('nav:tag:')
}

export function normalizeUsageQuery(raw: string): string {
  const trimmedStart = raw.trimStart()
  const withoutPrefix =
    trimmedStart.length > 0 && PREFIX_CHARS.has(trimmedStart[0]) ? trimmedStart.slice(1) : trimmedStart
  return withoutPrefix.trim().toLowerCase()
}

export function computeDecayedScore(score: number, lastUsedAt: number, now: number): number {
  if (!Number.isFinite(score) || score <= 0) {
    return 0
  }
  const elapsed = Math.max(0, now - lastUsedAt)
  if (elapsed === 0) {
    return score
  }
  return score * Math.pow(0.5, elapsed / USAGE_HALF_LIFE_MS)
}

function getStorage(explicit?: Storage): Storage | undefined {
  if (explicit) {
    return explicit
  }
  if (typeof window === 'undefined') {
    return undefined
  }
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function createEmptyPayload(): UsageStorePayload {
  return {
    version: 1,
    items: {},
    queries: [],
    pinnedKeys: [],
  }
}

function parsePayload(raw: string | null): UsageStorePayload {
  if (!raw) {
    return createEmptyPayload()
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyPayload()
    }
    const obj = parsed as Record<string, unknown>
    if (obj.version !== 1) {
      return createEmptyPayload()
    }

    const items: Record<string, UsageRecord> = {}
    if (obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)) {
      for (const [k, val] of Object.entries(obj.items as Record<string, unknown>)) {
        if (!val || typeof val !== 'object') {
          continue
        }
        const rec = val as Record<string, unknown>
        const score = typeof rec.score === 'number' && Number.isFinite(rec.score) ? rec.score : 0
        const photoScore =
          typeof rec.photoScore === 'number' && Number.isFinite(rec.photoScore) ? rec.photoScore : undefined
        const count = typeof rec.count === 'number' && Number.isFinite(rec.count) ? rec.count : 0
        const lastUsedAt = typeof rec.lastUsedAt === 'number' && Number.isFinite(rec.lastUsedAt) ? rec.lastUsedAt : 0
        if (score >= 0 && lastUsedAt >= 0) {
          items[k] = photoScore !== undefined ? { score, photoScore, count, lastUsedAt } : { score, count, lastUsedAt }
        }
      }
    }

    const queries: QueryAffinityRecord[] = []
    if (Array.isArray(obj.queries)) {
      for (const entry of obj.queries) {
        if (!entry || typeof entry !== 'object') {
          continue
        }
        const rec = entry as Record<string, unknown>
        if (
          typeof rec.query === 'string' &&
          typeof rec.key === 'string' &&
          typeof rec.score === 'number' &&
          Number.isFinite(rec.score) &&
          typeof rec.lastUsedAt === 'number' &&
          Number.isFinite(rec.lastUsedAt)
        ) {
          queries.push({
            query: rec.query,
            key: rec.key,
            score: rec.score,
            lastUsedAt: rec.lastUsedAt,
          })
        }
      }
    }

    const pinnedKeys: string[] = []
    if (Array.isArray(obj.pinnedKeys)) {
      const seen = new Set<string>()
      for (const k of obj.pinnedKeys) {
        if (typeof k === 'string' && k && !seen.has(k)) {
          seen.add(k)
          pinnedKeys.push(k)
        }
      }
    }

    return { version: 1, items, queries, pinnedKeys }
  } catch {
    return createEmptyPayload()
  }
}

function readBucket(storage: Storage | undefined, storageKey: string): UsageStorePayload {
  if (!storage) {
    return createEmptyPayload()
  }
  try {
    return parsePayload(storage.getItem(storageKey))
  } catch {
    return createEmptyPayload()
  }
}

function writeBucket(storage: Storage | undefined, storageKey: string, payload: UsageStorePayload): void {
  if (!storage) {
    return
  }
  try {
    const cleanPinned = payload.pinnedKeys && payload.pinnedKeys.length > 0 ? payload.pinnedKeys : undefined
    const serializable: UsageStorePayload = {
      version: 1,
      items: payload.items,
      queries: payload.queries,
      ...(cleanPinned ? { pinnedKeys: cleanPinned } : {}),
    }
    storage.setItem(storageKey, JSON.stringify(serializable))
  } catch {
    // Ignore storage quota or sandbox errors cleanly.
  }
}

function pruneOrphanLibraryPayload(
  payload: UsageStorePayload,
  validLibraryKeys: ReadonlySet<string>,
): UsageStorePayload {
  const items: Record<string, UsageRecord> = {}
  for (const [k, rec] of Object.entries(payload.items)) {
    if (!isLibraryScopedUsageKey(k) || validLibraryKeys.has(k)) {
      items[k] = rec
    }
  }
  const queries = payload.queries.filter((q) => !isLibraryScopedUsageKey(q.key) || validLibraryKeys.has(q.key))
  const pinnedKeys = (payload.pinnedKeys ?? []).filter((k) => !isLibraryScopedUsageKey(k) || validLibraryKeys.has(k))
  return { version: 1, items, queries, pinnedKeys }
}

function prunePayloadLRU(payload: UsageStorePayload): UsageStorePayload {
  const pinnedSet = new Set(payload.pinnedKeys ?? [])
  const entries = Object.entries(payload.items)
  let nextItems = payload.items
  if (entries.length > MAX_USAGE_ITEMS) {
    const pinnedEntries = entries.filter(([k]) => pinnedSet.has(k))
    const regularEntries = entries
      .filter(([k]) => !pinnedSet.has(k))
      .sort((a, b) => b[1].lastUsedAt - a[1].lastUsedAt)
      .slice(0, Math.max(0, MAX_USAGE_ITEMS - pinnedEntries.length))
    nextItems = Object.fromEntries([...pinnedEntries, ...regularEntries])
  }

  let nextQueries = payload.queries
  if (nextQueries.length > MAX_QUERY_AFFINITY) {
    nextQueries = [...nextQueries].sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, MAX_QUERY_AFFINITY)
  }

  return {
    version: 1,
    items: nextItems,
    queries: nextQueries,
    pinnedKeys: payload.pinnedKeys,
  }
}

function combinePinnedKeys(
  globalPins: readonly string[] | undefined,
  libPins: readonly string[] | undefined,
): string[] {
  const merged: string[] = []
  const seen = new Set<string>()
  for (const k of libPins ?? []) {
    if (!seen.has(k)) {
      seen.add(k)
      merged.push(k)
    }
  }
  for (const k of globalPins ?? []) {
    if (!seen.has(k)) {
      seen.add(k)
      merged.push(k)
    }
  }
  return merged.slice(0, MAX_PINNED_KEYS)
}

export function readCommandUsageSnapshot(
  libraryUuid: string,
  options: ReadCommandUsageOptions = {},
): CommandUsageSnapshot {
  const storage = getStorage(options.storage)
  const globalPayload = readBucket(storage, GLOBAL_USAGE_STORAGE_KEY)
  let libPayload = libraryUuid
    ? readBucket(storage, `${LIBRARY_USAGE_STORAGE_PREFIX}${libraryUuid}`)
    : createEmptyPayload()

  if (options.validLibraryKeys) {
    libPayload = pruneOrphanLibraryPayload(libPayload, options.validLibraryKeys)
  }

  return {
    items: { ...globalPayload.items, ...libPayload.items },
    queries: [...globalPayload.queries, ...libPayload.queries],
    pinnedKeys: combinePinnedKeys(globalPayload.pinnedKeys, libPayload.pinnedKeys),
  }
}

export function recordPaletteUsage(libraryUuid: string, key: string, options: RecordPaletteUsageOptions): void {
  const delta = EXECUTION_SOURCE_WEIGHTS[options.source]
  if (delta <= 0) {
    return
  }

  const libScoped = isLibraryScopedUsageKey(key)
  if (libScoped && !libraryUuid) {
    return
  }

  const storage = getStorage(options.storage)
  if (!storage) {
    return
  }

  const now = options.now ?? Date.now()
  const storageKey = libScoped ? `${LIBRARY_USAGE_STORAGE_PREFIX}${libraryUuid}` : GLOBAL_USAGE_STORAGE_KEY
  let payload = readBucket(storage, storageKey)
  if (libScoped && options.validLibraryKeys) {
    payload = pruneOrphanLibraryPayload(payload, options.validLibraryKeys)
  }

  const prev = payload.items[key]
  const decayedGlobal = prev ? computeDecayedScore(prev.score, prev.lastUsedAt, now) : 0
  const decayedPhoto =
    prev && prev.photoScore !== undefined ? computeDecayedScore(prev.photoScore, prev.lastUsedAt, now) : 0

  const trackPhoto =
    Boolean(options.isPhotoContext) &&
    (options.source === 'palette' || options.source === 'menu' || options.source === 'batchbar')
  const nextPhotoScore = trackPhoto ? decayedPhoto + delta : prev?.photoScore !== undefined ? decayedPhoto : undefined

  payload.items[key] = {
    score: decayedGlobal + delta,
    ...(nextPhotoScore !== undefined ? { photoScore: nextPhotoScore } : {}),
    count: (prev?.count ?? 0) + 1,
    lastUsedAt: now,
  }

  if (options.source === 'palette') {
    const normalizedQuery = normalizeUsageQuery(options.query ?? '')
    if (normalizedQuery.length >= 1) {
      const idx = payload.queries.findIndex((r) => r.query === normalizedQuery && r.key === key)
      if (idx >= 0) {
        const existing = payload.queries[idx]
        payload.queries[idx] = {
          query: normalizedQuery,
          key,
          score: computeDecayedScore(existing.score, existing.lastUsedAt, now) + 1.0,
          lastUsedAt: now,
        }
      } else {
        payload.queries.push({
          query: normalizedQuery,
          key,
          score: 1.0,
          lastUsedAt: now,
        })
      }
    }
  }

  writeBucket(storage, storageKey, prunePayloadLRU(payload))
}

export function computeQueryAffinityBoost(
  snapshot: CommandUsageSnapshot,
  normalizedQuery: string,
  key: string,
  now: number,
): number {
  const q = normalizeUsageQuery(normalizedQuery)
  if (!q) {
    return 0
  }

  let maxRaw = 0
  for (const record of snapshot.queries) {
    if (record.key !== key) {
      continue
    }
    const decayed = computeDecayedScore(record.score, record.lastUsedAt, now)
    if (decayed <= 0) {
      continue
    }
    let raw = 0
    if (record.query === q) {
      raw = decayed
    } else if (record.query.startsWith(q) && q.length >= 1) {
      raw = decayed * 0.55
    } else if (q.startsWith(record.query) && record.query.length >= 2) {
      raw = decayed * 0.45
    }
    if (raw > maxRaw) {
      maxRaw = raw
    }
  }

  if (maxRaw <= 0) {
    return 0
  }
  return Math.min(55, Math.log1p(maxRaw) * 26)
}

export function togglePinnedCommandKey(
  libraryUuid: string,
  key: string,
  options: TogglePinnedOptions = {},
): TogglePinnedResult {
  const storage = getStorage(options.storage)
  const libScoped = isLibraryScopedUsageKey(key)

  const globalPayload = readBucket(storage, GLOBAL_USAGE_STORAGE_KEY)
  let libPayload = libraryUuid
    ? readBucket(storage, `${LIBRARY_USAGE_STORAGE_PREFIX}${libraryUuid}`)
    : createEmptyPayload()
  if (options.validLibraryKeys) {
    libPayload = pruneOrphanLibraryPayload(libPayload, options.validLibraryKeys)
  }

  const targetPayload = libScoped ? libPayload : globalPayload
  const targetStorageKey = libScoped ? `${LIBRARY_USAGE_STORAGE_PREFIX}${libraryUuid}` : GLOBAL_USAGE_STORAGE_KEY
  const currentPins = targetPayload.pinnedKeys ?? []

  if (currentPins.includes(key)) {
    targetPayload.pinnedKeys = currentPins.filter((k) => k !== key)
    writeBucket(storage, targetStorageKey, targetPayload)
    return {
      status: 'unpinned',
      pinnedKeys: combinePinnedKeys(globalPayload.pinnedKeys, libPayload.pinnedKeys),
    }
  }

  const combinedBefore = combinePinnedKeys(globalPayload.pinnedKeys, libPayload.pinnedKeys)
  if (combinedBefore.length >= MAX_PINNED_KEYS) {
    return {
      status: 'limit',
      pinnedKeys: combinedBefore,
    }
  }

  if (libScoped && !libraryUuid) {
    return {
      status: 'limit',
      pinnedKeys: combinedBefore,
    }
  }

  targetPayload.pinnedKeys = [...currentPins, key]
  writeBucket(storage, targetStorageKey, targetPayload)
  return {
    status: 'pinned',
    pinnedKeys: combinePinnedKeys(globalPayload.pinnedKeys, libPayload.pinnedKeys),
  }
}

export function resetCommandUsage(libraryUuid: string, storage?: Storage): void {
  const resolved = getStorage(storage)
  if (!resolved) {
    return
  }
  try {
    resolved.removeItem(GLOBAL_USAGE_STORAGE_KEY)
    if (libraryUuid) {
      resolved.removeItem(`${LIBRARY_USAGE_STORAGE_PREFIX}${libraryUuid}`)
    }
  } catch {
    // Ignore storage removal errors cleanly.
  }
}
