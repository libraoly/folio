import { thumbHashToAverageRGBA, thumbHashToDataURL } from 'thumbhash'

const MAX_CACHE_ENTRIES = 1024
const decodedCache = new Map<string, string>()
const avgColorCache = new Map<string, string>()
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

function setBounded(cache: Map<string, string>, key: string, value: string): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) {
      cache.delete(oldest)
    }
  }
  cache.set(key, value)
}

export function clearThumbHashCache(): void {
  decodedCache.clear()
  avgColorCache.clear()
}

export function decodeThumbHashAverageColor(base64: string): string | null {
  if (!base64) {
    return null
  }
  const hit = avgColorCache.get(base64)
  if (hit !== undefined) {
    avgColorCache.delete(base64)
    avgColorCache.set(base64, hit)
    return hit
  }

  const bytes = decodeBase64Bytes(base64)
  if (!bytes || bytes.length < 5) {
    return null
  }

  try {
    const { r, g, b } = thumbHashToAverageRGBA(bytes)
    const color = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`
    setBounded(avgColorCache, base64, color)
    return color
  } catch (err) {
    console.warn('failed to extract thumbhash average color', err)
    return null
  }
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
    setBounded(decodedCache, base64, url)
    return url
  } catch (err) {
    console.warn('failed to decode thumbhash', err)
    return null
  }
}
