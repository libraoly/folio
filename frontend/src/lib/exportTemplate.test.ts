import { describe, expect, it } from 'vite-plus/test'
import { computeExportDimensions, renderExportFilename, validateExportTemplate } from './exportTemplate'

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
})
