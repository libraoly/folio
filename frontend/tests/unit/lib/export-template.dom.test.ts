import { describe, expect, it } from 'vite-plus/test'
import {
  areAllAssetsJpeg,
  buildExportPreviewUrl,
  computeCompositeExportDimensions,
  computeExportDimensions,
  defaultExportPreferences,
  defaultFrameOptions,
  defaultWatermarkOptions,
  isCompositeActive,
  readExportPreferences,
  renderExportFilename,
  validateExportTemplate,
  writeExportPreferences,
} from '@/lib/export-template'

describe('exportTemplate', () => {
  it('validates template braces and token names', () => {
    expect(validateExportTemplate('')).toBeNull()
    expect(validateExportTemplate('{seq}_{collection}_{name}')).toBeNull()
    expect(validateExportTemplate('{unclosed')).toMatch(/unclosed/)
    expect(validateExportTemplate('bad}')).toMatch(/unmatched/)
    expect(validateExportTemplate('{nested{name}}')).toMatch(/nested/)
    expect(validateExportTemplate('{camera}')).toMatch(/Unknown token/)
  })

  it('renders filenames, collapses empty optional tokens, and sanitizes CJK and illegal chars', () => {
    const dt = new Date(2026, 9, 15, 10, 0, 0).getTime()
    expect(
      renderExportFilename('{seq}_{date}_{collection}_{title}_{name}', {
        filename: 'L1040892.DNG',
        title: '秋日:川西/新都桥',
        capturedAtMs: dt,
        collectionTitle: '川西秋色',
        index: 4,
        total: 120,
        format: 'webp',
      }),
    ).toBe('004_20261015_川西秋色_秋日_川西_新都桥_L1040892.webp')

    expect(
      renderExportFilename('{collection}_{title}_{seq}_{name}_{date}', {
        filename: 'IMG__001.PNG',
        index: 2,
        total: 5,
        format: 'jpeg',
      }),
    ).toBe('002_IMG__001.jpg')

    expect(
      renderExportFilename('{name}', {
        filename: 'CON.jpg',
        index: 1,
        total: 1,
        format: 'png',
      }),
    ).toBe('_CON.png')
  })

  it('computes percentage-scaled export dimensions without upscaling', () => {
    expect(computeExportDimensions(4000, 3000, 100)).toEqual({
      width: 4000,
      height: 3000,
      downscaled: false,
    })
    expect(computeExportDimensions(4000, 3000, 50)).toEqual({
      width: 2000,
      height: 1500,
      downscaled: true,
    })
    expect(computeExportDimensions(1200, 800, 200)).toEqual({
      width: 1200,
      height: 800,
      downscaled: false,
    })
  })

  it('detects when all export targets are JPEG', () => {
    expect(areAllAssetsJpeg([])).toBe(false)
    expect(areAllAssetsJpeg([{ format: 'jpeg' }, { format: 'JPEG' }])).toBe(true)
    expect(areAllAssetsJpeg([{ format: 'jpeg' }, { format: 'raw' }])).toBe(false)
    expect(areAllAssetsJpeg([{ format: 'png' }])).toBe(false)
  })

  it('computes composite frame dimensions, preview URLs, and v2 preference round-trips', () => {
    const frame = {
      ...defaultFrameOptions(),
      template: 'classic' as const,
      tone: 'warm' as const,
    }
    expect(computeCompositeExportDimensions(1200, 800, 100, frame)).toEqual({
      width: 1200,
      height: 900,
      downscaled: false,
    })

    const gallery = {
      ...defaultFrameOptions(),
      template: 'gallery' as const,
    }
    expect(computeCompositeExportDimensions(2000, 1000, 100, gallery)).toEqual({
      width: 2110,
      height: 1200,
      downscaled: false,
    })

    const wm = {
      ...defaultWatermarkOptions(),
      mode: 'text' as const,
      text: '© Folio 京都',
      font: 'sys:deadbeef01020304',
      anchor: 'bottom-left' as const,
    }
    expect(isCompositeActive(defaultWatermarkOptions(), defaultFrameOptions(), false)).toBe(false)
    expect(isCompositeActive(wm, defaultFrameOptions(), false)).toBe(true)

    const unframedUrl = buildExportPreviewUrl({
      libraryUuid: 'lib-1',
      assetUuid: 'asset-1',
      rev: 2,
      scalePercent: 50,
      watermark: wm,
      frame: defaultFrameOptions(),
      exifFingerprint: 'fp-1',
    })
    expect(unframedUrl).toContain('/export-preview/lib-1/asset-1/2?')
    expect(unframedUrl).toContain('scale=50')
    expect(unframedUrl).toContain('wmMode=text')
    expect(unframedUrl).toContain('wmFont=sys%3Adeadbeef01020304')
    expect(unframedUrl).toContain('wmAnchor=bottom-left')
    expect(unframedUrl).toContain('wmColor=white')
    expect(unframedUrl).toContain('wmShadow=1')
    expect(unframedUrl).toContain('wmMargin=4')
    expect(unframedUrl).toContain('frame=none')

    const framedUrl = buildExportPreviewUrl({
      libraryUuid: 'lib-1',
      assetUuid: 'asset-1',
      rev: 2,
      scalePercent: 50,
      watermark: wm,
      frame,
      exifFingerprint: 'fp-1',
    })
    expect(framedUrl).toContain('/export-preview/lib-1/asset-1/2?')
    expect(framedUrl).toContain('scale=50')
    expect(framedUrl).toContain('wmMode=text')
    expect(framedUrl).toContain('wmFont=sys%3Adeadbeef01020304')
    expect(framedUrl).toContain('wmSize=3.5')
    expect(framedUrl).toContain('wmOpacity=75')
    expect(framedUrl).toContain('frame=classic')
    expect(framedUrl).toContain('frameTone=warm')
    expect(framedUrl).not.toContain('wmAnchor=')
    expect(framedUrl).not.toContain('wmMargin=')
    expect(framedUrl).not.toContain('wmColor=')
    expect(framedUrl).not.toContain('wmShadow=')

    expect(defaultExportPreferences(['jpeg', 'png', 'webp']).collisionPolicy).toBe('ask')

    window.localStorage.clear()
    writeExportPreferences('lib-test', {
      format: 'jpeg',
      qualityByFormat: { jpeg: 92, png: 0, heic: 85, webp: 85 },
      scalePercent: 60,
      filenameTemplate: '{seq}_{name}',
      collectionFilenameTemplate: '{seq}_{name}',
      collisionPolicy: 'ask',
      destinationDir: '/tmp/out',
      watermark: { ...wm, marginPercent: 0 },
      frame,
    })
    const loaded = readExportPreferences('lib-test', ['jpeg', 'png', 'webp'])
    expect(loaded.scalePercent).toBe(60)
    expect(loaded.collisionPolicy).toBe('ask')
    expect(loaded.watermark.text).toBe('© Folio 京都')
    expect(loaded.watermark.font).toBe('sys:deadbeef01020304')
    expect(loaded.watermark.marginPercent).toBe(0)
    expect(loaded.frame.template).toBe('classic')
    expect(loaded.frame.tone).toBe('warm')
  })
})
