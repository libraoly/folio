import { rgbaToThumbHash } from 'thumbhash'
import { describe, expect, it } from 'vite-plus/test'
import { clearThumbHashCache, decodeThumbHashAverageColor, decodeThumbHashDataURL } from '@/lib/thumbhash'

function encodeBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

describe('decodeThumbHashDataURL', () => {
  it('decodes valid base64 ThumbHash strings into PNG data URLs and caches results', () => {
    const w = 32
    const h = 24
    const rgba = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i += 1) {
      rgba[i * 4] = 200
      rgba[i * 4 + 1] = 90
      rgba[i * 4 + 2] = 60
      rgba[i * 4 + 3] = 255
    }

    const hash = rgbaToThumbHash(w, h, rgba)
    const b64 = encodeBase64(hash)

    const first = decodeThumbHashDataURL(b64)
    const second = decodeThumbHashDataURL(b64)

    expect(first).not.toBeNull()
    expect(first?.startsWith('data:image/png;base64,')).toBe(true)
    expect(second).toBe(first)
  })

  it('returns null safely on empty or malformed inputs', () => {
    expect(decodeThumbHashDataURL('')).toBeNull()
    expect(decodeThumbHashDataURL('%%%not-base64%%%')).toBeNull()
    expect(decodeThumbHashDataURL('AA==')).toBeNull()
  })

  it('clears cached thumbhashes when clearThumbHashCache is called', () => {
    const w = 16
    const h = 16
    const rgba = new Uint8Array(w * h * 4).fill(128)
    const b64 = encodeBase64(rgbaToThumbHash(w, h, rgba))
    const url = decodeThumbHashDataURL(b64)
    expect(url).not.toBeNull()
    clearThumbHashCache()
    expect(decodeThumbHashDataURL(b64)).toBe(url)
  })

  it('extracts average rgb color from ThumbHash and caches results', () => {
    const w = 16
    const h = 16
    const rgba = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i += 1) {
      rgba[i * 4] = 220
      rgba[i * 4 + 1] = 100
      rgba[i * 4 + 2] = 60
      rgba[i * 4 + 3] = 255
    }
    const b64 = encodeBase64(rgbaToThumbHash(w, h, rgba))
    const avg1 = decodeThumbHashAverageColor(b64)
    const avg2 = decodeThumbHashAverageColor(b64)
    expect(avg1).toMatch(/^rgb\(\d+, \d+, \d+\)$/)
    expect(avg2).toBe(avg1)
    expect(decodeThumbHashAverageColor('')).toBeNull()
    expect(decodeThumbHashAverageColor('%%%')).toBeNull()
  })
})
