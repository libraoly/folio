import { describe, expect, it } from 'vite-plus/test'
import {
  buildExportPreviewUrl,
  computeCompositeExportDimensions,
  computeExportDimensions,
  defaultFrameOptions,
  defaultWatermarkOptions,
  isCompositeActive,
  readExportPreferences,
  renderExportFilename,
  validateExportTemplate,
  writeExportPreferences,
} from './exportTemplate'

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

  it('computes resized export dimensions without upscaling', () => {
    expect(computeExportDimensions(4000, 3000, 0)).toEqual({
      width: 4000,
      height: 3000,
      downscaled: false,
      noUpscaleLimited: false,
    })
    expect(computeExportDimensions(4000, 3000, 2560)).toEqual({
      width: 2560,
      height: 1920,
      downscaled: true,
      noUpscaleLimited: false,
    })
    expect(computeExportDimensions(1200, 800, 2560)).toEqual({
      width: 1200,
      height: 800,
      downscaled: false,
      noUpscaleLimited: true,
    })
  })

  it('computes composite frame dimensions, preview URLs, and preference round-trips', () => {
    const frame = {
      ...defaultFrameOptions(),
      template: 'classic' as const,
      tone: 'warm' as const,
    }
    expect(computeCompositeExportDimensions(1200, 800, 0, frame)).toEqual({
      width: 1200,
      height: 900,
      downscaled: false,
      noUpscaleLimited: false,
    })

    const gallery = {
      ...defaultFrameOptions(),
      template: 'gallery' as const,
    }
    expect(computeCompositeExportDimensions(2000, 1000, 0, gallery)).toEqual({
      width: 2110,
      height: 1200,
      downscaled: false,
      noUpscaleLimited: false,
    })

    const wm = {
      ...defaultWatermarkOptions(),
      mode: 'text' as const,
      text: '© Folio 京都',
      anchor: 'bottom-left' as const,
    }
    expect(isCompositeActive(defaultWatermarkOptions(), defaultFrameOptions(), false)).toBe(false)
    expect(isCompositeActive(wm, defaultFrameOptions(), false)).toBe(true)

    const url = buildExportPreviewUrl({
      libraryUuid: 'lib-1',
      assetUuid: 'asset-1',
      rev: 2,
      maxEdge: 1600,
      watermark: wm,
      frame,
      exifFingerprint: 'fp-1',
    })
    expect(url).toContain('/export-preview/lib-1/asset-1/2?')
    expect(url).toContain('wmMode=text')
    expect(url).toContain('wmAnchor=bottom-left')
    expect(url).toContain('frame=classic')
    expect(url).toContain('frameTone=warm')

    window.localStorage.clear()
    writeExportPreferences('lib-test', {
      format: 'jpeg',
      qualityByFormat: { jpeg: 92, png: 0, heic: 85, webp: 85 },
      resizeMode: 'maxEdge',
      maxEdge: 2048,
      filenameTemplate: '{seq}_{name}',
      collectionFilenameTemplate: '{seq}_{name}',
      collisionPolicy: 'suffix',
      destinationDir: '/tmp/out',
      watermark: { ...wm, marginPercent: 0 },
      frame,
    })
    const loaded = readExportPreferences('lib-test', ['jpeg', 'png', 'webp'])
    expect(loaded.watermark.text).toBe('© Folio 京都')
    expect(loaded.watermark.marginPercent).toBe(0)
    expect(loaded.frame.template).toBe('classic')
    expect(loaded.frame.tone).toBe('warm')
  })
})
