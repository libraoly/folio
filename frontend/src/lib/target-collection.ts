const STORAGE_PREFIX = 'folio:targetCollection:'

export function readTargetCollectionId(libraryUuid: string): number {
  if (!libraryUuid || typeof window === 'undefined' || !window.localStorage) {
    return 0
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${libraryUuid}`)
    if (!raw) {
      return 0
    }
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 0
  } catch {
    return 0
  }
}

export function writeTargetCollectionId(libraryUuid: string, collectionId: number): void {
  if (!libraryUuid || typeof window === 'undefined' || !window.localStorage) {
    return
  }
  try {
    const key = `${STORAGE_PREFIX}${libraryUuid}`
    if (Number.isInteger(collectionId) && collectionId > 0) {
      window.localStorage.setItem(key, String(collectionId))
    } else {
      window.localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage quota or sandbox errors cleanly.
  }
}
