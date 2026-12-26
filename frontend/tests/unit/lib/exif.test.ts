import { describe, expect, it } from 'vite-plus/test'
import {
  buildExifOverridePatch,
  EXIF_FIELD_DESCRIPTORS,
  formatAperture,
  formatCapturedAt,
  formatExifSummaryLine,
  formatExposureBias,
  formatFileSize,
  formatFocalLength,
  formatGPS,
  formatIso,
  formatMegapixels,
  getExifFieldDescriptors,
  parseDateTimeLocalValue,
  resolveExifField,
  toDateTimeLocalValue,
} from '@/lib/exif'

describe('EXIF resolution, formatting, and validation', () => {
  it('follows cleared_fields -> overrides -> exif -> empty precedence across all 10 fields', () => {
    expect(EXIF_FIELD_DESCRIPTORS).toHaveLength(10)

    const exif = {
      make: 'Fujifilm',
      model: 'X-T5',
      lensModel: 'XF23mmF1.4',
      focalLengthMm: 23,
      focalLength35mm: 35,
      aperture: 2.8,
      shutterSpeed: '1/250',
      iso: 400,
      exposureBias: -0.33,
      capturedAt: new Date(2026, 10, 8, 14, 30, 5).getTime(),
    }
    const overrides = {
      lensModel: 'XF35mmF1.4',
      iso: 800,
    }

    const rLens = resolveExifField('lens_model', exif, overrides, [])
    expect(rLens.state).toBe('override')
    expect(rLens.display).toBe('XF35mmF1.4')
    expect(rLens.exifDisplay).toBe('XF23mmF1.4')

    const rHidden = resolveExifField('lens_model', exif, overrides, ['lens_model'])
    expect(rHidden.state).toBe('hidden')
    expect(rHidden.effectiveDisplay).toBe('Hidden')
    expect(rHidden.display).toBe('XF35mmF1.4')

    const rExif = resolveExifField('aperture', exif, overrides, [])
    expect(rExif.state).toBe('exif')
    expect(rExif.display).toBe('f/2.8')

    const rEmpty = resolveExifField('captured_at', {}, {}, [])
    expect(rEmpty.state).toBe('empty')
    expect(rEmpty.display).toBe('—')
    expect(rEmpty.rawInputValue).toBe('')
  })

  it('never produces NaN or undefined for missing timestamps and round-trips local datetime', () => {
    expect(formatCapturedAt(null)).toBe('—')
    expect(formatCapturedAt(undefined)).toBe('—')
    expect(formatCapturedAt(Number.NaN)).toBe('—')
    expect(toDateTimeLocalValue(null)).toBe('')

    const ts = new Date(2026, 4, 15, 9, 5, 30).getTime()
    expect(formatCapturedAt(ts)).toBe('2026-05-15 09:05:30')
    const localStr = toDateTimeLocalValue(ts)
    expect(localStr).toBe('2026-05-15T09:05:30')
    expect(parseDateTimeLocalValue(localStr)).toBe(ts)
    expect(parseDateTimeLocalValue('2026-02-30T10:00:00')).toBeNull()
  })

  it('formats metrics and validates override patches cleanly', () => {
    expect(formatAperture(2.0)).toBe('f/2')
    expect(formatAperture(2.8)).toBe('f/2.8')
    expect(formatFocalLength(50)).toBe('50 mm')
    expect(formatExposureBias(0)).toBe('0 EV')
    expect(formatExposureBias(0.67)).toBe('+0.67 EV')
    expect(formatIso(160)).toBe('ISO 160')
    expect(formatFileSize(1536)).toBe('1.5 KB')
    expect(formatMegapixels(6000, 4000)).toBe('24.0 MP')
    expect(formatGPS(35.0116, -135.7681, 42)).toBe('35.0116° N, 135.7681° W · 42 m')

    const badAperture = buildExifOverridePatch('aperture', '-1', false)
    expect(badAperture.ok).toBe(false)

    const badIso = buildExifOverridePatch('iso', '100.5', false)
    expect(badIso.ok).toBe(false)

    const okIso = buildExifOverridePatch('iso', '640', false)
    expect(okIso).toEqual({
      ok: true,
      patch: { field: 'iso', restore: false, hidden: false, intValue: 640 },
    })

    const hiddenOnly = buildExifOverridePatch('lens_model', '', true)
    expect(hiddenOnly).toEqual({
      ok: true,
      patch: { field: 'lens_model', restore: false, hidden: true },
    })
  })

  it('provides localized descriptors, hidden display, and validation errors in zh-CN', () => {
    const descs = getExifFieldDescriptors('zh-CN')
    expect(descs.find((d) => d.key === 'focal_length_mm')?.label).toBe('焦距')

    const hiddenResolved = resolveExifField(
      'aperture',
      { aperture: 2.8 } as Parameters<typeof resolveExifField>[1],
      {} as Parameters<typeof resolveExifField>[2],
      ['aperture'],
      'zh-CN',
    )
    expect(hiddenResolved.effectiveDisplay).toBe('已隐藏')

    const bad = buildExifOverridePatch('iso', '-5', false, 'zh-CN')
    expect(bad).toEqual({
      ok: false,
      error: '请输入有效的正整数 ISO',
    })
  })

  it('formats a single-line EXIF summary honoring overrides and cleared fields without undefined or NaN', () => {
    const exif = {
      make: 'FUJIFILM',
      model: 'X-T5',
      lensModel: 'XF23mm',
      focalLengthMm: 23,
      aperture: 2,
      shutterSpeed: '1/250',
      iso: 400,
    }
    expect(formatExifSummaryLine(exif, {}, [])).toBe('FUJIFILM X-T5 · XF23mm · 23 mm · f/2 · 1/250 · ISO 400')
    expect(formatExifSummaryLine(exif, { aperture: 1.4 }, ['lens_model'])).toBe(
      'FUJIFILM X-T5 · 23 mm · f/1.4 · 1/250 · ISO 400',
    )
    expect(formatExifSummaryLine({}, {}, [])).toBe('')
  })
})
