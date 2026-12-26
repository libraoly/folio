import { describe, expect, it } from 'vite-plus/test'
import { middleTruncate, stringDisplayWidth } from '@/lib/text'

describe('middleTruncate', () => {
  it('preserves filenames, extensions, and CJK strings cleanly', () => {
    expect(middleTruncate('short.png', 20)).toBe('short.png')
    const truncated = middleTruncate('L1040892_Darkroom_Print_Final.PNG', 18)
    expect(Array.from(truncated).length).toBe(18)
    expect(truncated).toContain('…')
    expect(truncated.endsWith('.PNG')).toBe(true)

    const cjk = middleTruncate('京都秋叶摄影归档原始素材文件夹', 10)
    expect(stringDisplayWidth(cjk)).toBeLessThanOrEqual(10)
    expect(cjk).toContain('…')
    expect(cjk.startsWith('京都')).toBe(true)
    expect(cjk.endsWith('文件夹') || cjk.endsWith('件夹')).toBe(true)
  })

  it('preserves multi-codepoint emoji grapheme clusters without splitting surrogate pairs', () => {
    const familyEmoji = '👨\u200d👩\u200d👧\u200d👦'
    const name = `${familyEmoji}_Trip_Archive_${familyEmoji}.HEIC`
    expect(stringDisplayWidth(familyEmoji)).toBe(2)

    const out = middleTruncate(name, 16)
    expect(out).toContain('…')
    expect(out.startsWith(familyEmoji)).toBe(true)
    expect(out.endsWith('.HEIC')).toBe(true)
    let hasLoneSurrogate = false
    for (let i = 0; i < out.length; i += 1) {
      const code = out.charCodeAt(i)
      if (code >= 0xd800 && code <= 0xdbff) {
        const next = out.charCodeAt(i + 1)
        if (!(next >= 0xdc00 && next <= 0xdfff)) {
          hasLoneSurrogate = true
          break
        }
        i += 1
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        hasLoneSurrogate = true
        break
      }
    }
    expect(hasLoneSurrogate).toBe(false)
  })
})
