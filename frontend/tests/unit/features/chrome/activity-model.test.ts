import { describe, expect, it } from 'vite-plus/test'
import { deriveActivityModel, formatTaskCount } from '@/features/chrome/activity-model'

describe('deriveActivityModel', () => {
  const baseInput = {
    scanVisible: false,
    scanProgress: { active: false, scanned: 0, total: 0 },
    prewarm: { active: false, manual: false, completed: 0, total: 0 },
    thumbhashProgress: { active: false, completed: 0, total: 0 },
    isCompact: false,
  }

  it('returns idle when no task is active', () => {
    const model = deriveActivityModel(baseInput)
    expect(model.hasActive).toBe(false)
    expect(model.hasForeground).toBe(false)
    expect(model.hasBackground).toBe(false)
    expect(model.triggerMode).toBe('idle')
    expect(model.primaryForeground).toBeNull()
  })

  it('treats automatic prewarm and thumbhash backfill as quiet ambient ring tasks', () => {
    const model = deriveActivityModel({
      ...baseInput,
      prewarm: { active: true, manual: false, completed: 50, total: 200 },
      thumbhashProgress: { active: true, completed: 1240, total: 4800 },
    })

    expect(model.hasForeground).toBe(false)
    expect(model.hasBackground).toBe(true)
    expect(model.triggerMode).toBe('ring')
    expect(model.ringTone).toBe('muted')
    expect(model.ringIndeterminate).toBe(false)
    expect(model.ringRatio).toBeCloseTo((50 + 1240) / (200 + 4800), 4)
    expect(model.background.map((t) => t.label)).toEqual(['Caching recent thumbnails', 'Optimizing previews'])
    expect(model.background.map((t) => t.cancellable)).toEqual([true, false])
  })

  it('promotes manual prewarm, scan, and export to foreground pill on desktop and ring on compact viewports', () => {
    const desktop = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, scanned: 12, total: 50 },
      prewarm: { active: true, manual: true, completed: 3, total: 10 },
      thumbhashProgress: { active: true, completed: 10, total: 100 },
    })

    expect(desktop.triggerMode).toBe('pill')
    expect(desktop.primaryForeground?.id).toBe('scan')
    expect(desktop.extraForegroundCount).toBe(1) // excludes ambient thumbhash
    expect(desktop.ringTone).toBe('neutral')
    expect(desktop.ringRatio).toBeCloseTo(12 / 50)

    const withExport = deriveActivityModel({
      ...baseInput,
      exportTask: { active: true, completed: 4, total: 24 },
      scanVisible: true,
      scanProgress: { active: true, scanned: 12, total: 50 },
    })
    expect(withExport.primaryForeground?.id).toBe('export')
    expect(withExport.primaryForeground?.tone).toBe('accent')
    expect(withExport.ringTone).toBe('accent')
    expect(withExport.extraForegroundCount).toBe(1)

    const compact = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, scanned: 12, total: 50 },
      isCompact: true,
    })
    expect(compact.triggerMode).toBe('ring')
    expect(compact.ringTone).toBe('neutral')
  })

  it('marks indeterminate scan and formats counts with thousands separators', () => {
    const model = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, scanned: 0, total: 0 },
    })
    expect(model.primaryForeground?.indeterminate).toBe(true)
    expect(model.ringIndeterminate).toBe(true)
    expect(formatTaskCount(1240, 4800)).toBe('1,240 / 4,800')
  })

  it('uses single scanning root label in popover task row and falls back to generic label for multiple roots', () => {
    const singleRoot = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, scanned: 500, total: 1937 },
      scanningRootLabels: ['2026.10 新都桥'],
    })
    expect(singleRoot.primaryForeground?.label).toBe('Scanning 2026.10 新都桥')
    expect(singleRoot.primaryForeground?.shortLabel).toBe('Scanning')

    const multiRoot = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, scanned: 500, total: 1937 },
      scanningRootLabels: ['Wallpaper', '2026.10 新都桥'],
    })
    expect(multiRoot.primaryForeground?.label).toBe('Scanning photos')
    expect(multiRoot.primaryForeground?.shortLabel).toBe('Scanning')
  })

  it('localizes activity task labels for zh-CN', () => {
    const res = deriveActivityModel({
      ...baseInput,
      scanVisible: true,
      scanProgress: { active: true, total: 20, scanned: 5 },
      scanningRootLabels: ['京都秋色'],
      thumbhashProgress: { active: true, completed: 3, total: 10 },
      locale: 'zh-CN',
    })
    expect(res.primaryForeground?.label).toBe('正在扫描「京都秋色」')
    expect(res.primaryForeground?.shortLabel).toBe('扫描中')
    expect(res.background[0]?.label).toBe('正在优化预览占位图')
  })
})
