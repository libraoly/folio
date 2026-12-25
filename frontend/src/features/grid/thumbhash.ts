import { thumbHashToDataURL } from 'thumbhash'

const MAX_CACHE_ENTRIES = 1024
const decodedCache = new Map<string, string>()
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

function decodeBase64Bytes(base64: string): Uint8Array | null {
  if (base64.length === 0 || base64.length % 4 !== 0 || !BASE64_PATTERN.test(base64)) {
    return null
  }
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

export function clearThumbHashCache(): void {
  decodedCache.clear()
}

export function decodeThumbHashDataURL(base64: string): string | null {
  if (!base64) {
    return null
  }
  const hit = decodedCache.get(base64)
  if (hit !== undefined) {
    decodedCache.delete(base64)
    decodedCache.set(base64, hit)
    return hit
  }

  const bytes = decodeBase64Bytes(base64)
  if (!bytes || bytes.length < 5) {
    return null
  }

  try {
    const url = thumbHashToDataURL(bytes)
    if (decodedCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = decodedCache.keys().next().value
      if (oldest !== undefined) {
        decodedCache.delete(oldest)
      }
    }
    decodedCache.set(base64, url)
    return url
  } catch (err) {
    console.warn('failed to decode thumbhash', err)
    return null
  }
}
