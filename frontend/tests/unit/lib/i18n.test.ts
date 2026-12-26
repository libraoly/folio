import { describe, expect, it } from 'vite-plus/test'
import {
  enMessages,
  formatBuiltinWatermarkFontLabel,
  formatLocaleNumber,
  getMessages,
  localizeStorageWarning,
  normalizeLanguagePreference,
  resolveLocale,
  zhCnMessages,
} from '@/lib/i18n'

function collectLeafShapes(node: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof node === 'object' && node !== null) {
    for (const [key, val] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key
      if (typeof val === 'object' && val !== null) {
        for (const [childPath, childType] of collectLeafShapes(val, path)) {
          out.set(childPath, childType)
        }
      } else {
        out.set(path, typeof val)
      }
    }
  }
  return out
}

describe('i18n helpers and catalogs', () => {
  it('normalizes language preferences and resolves effective locale', () => {
    expect(normalizeLanguagePreference('')).toBeNull()
    expect(normalizeLanguagePreference('system')).toBe('system')
    expect(normalizeLanguagePreference('zh-cn')).toBe('zh-CN')
    expect(normalizeLanguagePreference('EN')).toBe('en')
    expect(normalizeLanguagePreference('fr-FR')).toBeNull()

    expect(resolveLocale('en', 'zh-Hans-CN')).toBe('en')
    expect(resolveLocale('zh-CN', 'en-US')).toBe('zh-CN')
    expect(resolveLocale('system', 'zh-Hans')).toBe('zh-CN')
    expect(resolveLocale('system', 'en-GB')).toBe('en')
  })

  it('keeps identical key structures across en and zh-CN catalogs', () => {
    const enShapes = collectLeafShapes(enMessages)
    const zhShapes = collectLeafShapes(zhCnMessages)
    expect(Array.from(zhShapes.entries())).toEqual(Array.from(enShapes.entries()))
    expect(getMessages('en')).toBe(enMessages)
    expect(getMessages('zh-CN')).toBe(zhCnMessages)
  })

  it('localizes built-in watermark font labels and storage warnings', () => {
    expect(
      formatBuiltinWatermarkFontLabel(
        { id: 'sans', family: 'Default Sans', label: 'Default Sans', builtin: true },
        'zh-CN',
      ),
    ).toBe('默认无衬线')
    expect(
      formatBuiltinWatermarkFontLabel(
        { id: 'mono', family: 'Default Mono', label: 'Default Mono', builtin: true },
        'zh-CN',
      ),
    ).toBe('默认等宽')
    expect(
      formatBuiltinWatermarkFontLabel(
        { id: 'italic', family: 'Default Italic', label: 'Default Italic', builtin: true },
        'zh-CN',
      ),
    ).toBe('默认斜体')
    expect(
      formatBuiltinWatermarkFontLabel(
        { id: 'sys:pingfang', family: 'PingFang SC', label: 'PingFang SC', builtin: false },
        'zh-CN',
      ),
    ).toBe('PingFang SC')

    const msg = 'path /Volumes/NAS/folio resides on non-local filesystem (smbfs); SQLite WAL reliability may degrade'
    expect(localizeStorageWarning(msg, 'en')).toBe(msg)
    expect(localizeStorageWarning(msg, 'zh-CN')).toContain('非本地文件系统（smbfs）')

    const cloudMsg =
      'path /Users/test/Library/CloudStorage/lib resides inside cloud-synced storage (iCloud Drive); SQLite WAL databases should remain on local disk'
    expect(localizeStorageWarning(cloudMsg, 'zh-CN')).toContain('云同步目录（iCloud Drive）')

    expect(formatLocaleNumber(123456, 'en')).toBe('123,456')
    expect(formatLocaleNumber(123456, 'zh-CN')).toBe('123,456')
  })
})
