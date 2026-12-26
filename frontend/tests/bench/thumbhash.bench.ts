import { rgbaToThumbHash } from 'thumbhash'
import { describe, test } from 'vite-plus/test'
import { clearThumbHashCache, decodeThumbHashAverageColor, decodeThumbHashDataURL } from '@/lib/thumbhash'

function makeBase64ThumbHash(seed: number): string {
  const w = 32
  const h = 24
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i += 1) {
    rgba[i * 4] = (seed + i) & 0xff
    rgba[i * 4 + 1] = (seed * 2 + i) & 0xff
    rgba[i * 4 + 2] = (seed * 3 + i) & 0xff
    rgba[i * 4 + 3] = 255
  }
  const hash = rgbaToThumbHash(w, h, rgba)
  let bin = ''
  for (let i = 0; i < hash.length; i += 1) {
    bin += String.fromCharCode(hash[i])
  }
  return btoa(bin)
}

const sampleHash = makeBase64ThumbHash(42)

describe('thumbhash', () => {
  test('decodeThumbHashDataURL warm cache vs cold decode', async ({ bench }) => {
    const decode = decodeThumbHashDataURL
    const clear = clearThumbHashCache
    decode(sampleHash)
    await bench('warm LRU hit', () => {
      decode(sampleHash)
    }).run()

    await bench('cold decode (cache cleared)', () => {
      clear()
      decode(sampleHash)
    }).run()
  })

  test('decodeThumbHashAverageColor warm cache vs cold decode', async ({ bench }) => {
    const decodeAvg = decodeThumbHashAverageColor
    const clear = clearThumbHashCache
    decodeAvg(sampleHash)
    await bench('averageColor warm LRU hit', () => {
      decodeAvg(sampleHash)
    }).run()

    await bench('averageColor cold decode (cache cleared)', () => {
      clear()
      decodeAvg(sampleHash)
    }).run()
  })
})
