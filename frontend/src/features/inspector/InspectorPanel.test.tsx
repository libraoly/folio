import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { AssetDTO, AssetDetailDTO, ExifOverridePatchDTO } from '@/platform/bindings'
import { InspectorPanel } from './InspectorPanel'

function makeAsset(id: number): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `folder/IMG_${id}.JPG`,
    filename: `IMG_${id}.JPG`,
    status: 'online',
    format: 'jpeg',
    width: 6000,
    height: 4000,
    thumbhash: '',
    rating: 3,
    pickStatus: 'pick',
    capturedAt: 1700000000000,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

function makeDetail(id: number, overrides: Partial<AssetDetailDTO> = {}): AssetDetailDTO {
  return {
    asset: makeAsset(id),
    title: `Title ${id}`,
    caption: `Caption ${id}`,
    alt: `Alt ${id}`,
    sizeBytes: 5_242_880,
    mtimeMs: 1700000500000,
    orientation: 1,
    rootLabel: 'Studio',
    rootStatus: 'online',
    exif: {
      make: 'Fujifilm',
      model: 'X-T5',
      lensModel: 'XF23mmF1.4',
      focalLengthMm: 23,
      focalLength35mm: 35,
      aperture: 2,
      shutterSpeed: '1/250',
      iso: 400,
      exposureBias: -0.3,
      capturedAt: 1700000000000,
    },
    exifMeta: {
      colorSpace: 'sRGB',
      cameraSerial: 'CAM123',
      lensSerial: 'LENS999',
    },
    overrides: {},
    clearedFields: [],
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('InspectorPanel', () => {
  it('debounces detail loads by 50ms and renders triage controls and separated File Modified label', () => {
    vi.useFakeTimers()
    const [asset, setAsset] = createSignal<AssetDTO | null>(makeAsset(1))
    const onLoadDetail = vi.fn()
    const onSetRating = vi.fn()
    const onSetPickStatus = vi.fn()

    const view = render(() => (
      <InspectorPanel
        open={true}
        compact={false}
        mode="browse"
        asset={asset()}
        detail={asset()?.id === 1 ? makeDetail(1) : makeDetail(2)}
        detailLoading={false}
        onLoadDetail={onLoadDetail}
        onClose={vi.fn()}
        onSetRating={onSetRating}
        onSetPickStatus={onSetPickStatus}
        onUpdateTextMetadata={vi.fn(async () => true)}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()

    // Rapid asset switch cancels the previous 50ms load request.
    setAsset(makeAsset(2))
    flush()
    expect(onLoadDetail).not.toHaveBeenCalled()

    vi.advanceTimersByTime(50)
    expect(onLoadDetail).toHaveBeenCalledTimes(1)
    expect(onLoadDetail).toHaveBeenCalledWith(2)

    expect(view.getByText('File Modified')).toBeTruthy()
    expect(view.getByText('Captured')).toBeTruthy()

    fireEvent.click(view.getByRole('radio', { name: '5 stars' }))
    expect(onSetRating).toHaveBeenCalledWith(2, 5)

    fireEvent.click(view.getByRole('button', { name: 'Reject' }))
    expect(onSetPickStatus).toHaveBeenCalledWith(2, 'reject')
  })

  it('isolates draft text inputs and flushes pending edits to the previous asset when switching selection', () => {
    const [asset, setAsset] = createSignal(makeAsset(1))
    const [detail, setDetail] = createSignal(makeDetail(1))
    const onUpdateTextMetadata = vi.fn(async () => true)

    const view = render(() => (
      <InspectorPanel
        open={true}
        compact={false}
        mode="browse"
        asset={asset()}
        detail={detail()}
        detailLoading={false}
        onLoadDetail={vi.fn()}
        onClose={vi.fn()}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onUpdateTextMetadata={onUpdateTextMetadata}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()

    const titleInput = view.getByLabelText('Title') as HTMLInputElement
    fireEvent.focus(titleInput)
    fireEvent.input(titleInput, { target: { value: 'Sunset Over Water' } })
    flush()
    expect(onUpdateTextMetadata).not.toHaveBeenCalled()

    // Switch active asset while draft is still dirty.
    setDetail(makeDetail(2))
    setAsset(makeAsset(2))
    flush()

    expect(onUpdateTextMetadata).toHaveBeenCalledWith(1, { title: 'Sunset Over Water' })
    expect((view.getByLabelText('Title') as HTMLInputElement).value).toBe('Title 2')
  })

  it('supports inline EXIF editing, Hide in frame Switch, validation errors, and Restore', async () => {
    const onUpdateExifOverride = vi.fn(async (_id: number, _patch: ExifOverridePatchDTO) => true)
    const detail = makeDetail(1, {
      overrides: { aperture: 1.4 },
      clearedFields: ['iso'],
    })

    const view = render(() => (
      <InspectorPanel
        open={true}
        compact={false}
        mode="lightbox"
        asset={detail.asset}
        detail={detail}
        detailLoading={false}
        onLoadDetail={vi.fn()}
        onClose={vi.fn()}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onUpdateTextMetadata={vi.fn(async () => true)}
        onUpdateExifOverride={onUpdateExifOverride}
      />
    ))
    flush()

    expect(view.getByText('f/1.4')).toBeTruthy()
    expect(view.getByText('Hidden')).toBeTruthy()

    // Open Focal Length editor and validate invalid numeric entry.
    fireEvent.click(view.getByRole('button', { name: /Focal Length/ }))
    flush()

    const input = view.getByLabelText('Edit Focal Length') as HTMLInputElement
    fireEvent.input(input, { target: { value: '-5' } })
    flush()
    fireEvent.click(view.getByRole('button', { name: 'Save' }))
    flush()

    expect(view.getByRole('alert').textContent).toContain('0 and 10000')
    expect(onUpdateExifOverride).not.toHaveBeenCalled()

    // Fix value, toggle Hide in frame, and Save.
    fireEvent.input(input, { target: { value: '35' } })
    flush()
    fireEvent.click(view.getByRole('switch', { name: /Hide Focal Length in frame/ }))
    flush()
    fireEvent.click(view.getByRole('button', { name: 'Save' }))
    await Promise.resolve()
    flush()

    expect(onUpdateExifOverride).toHaveBeenCalledWith(1, {
      field: 'focal_length_mm',
      restore: false,
      hidden: true,
      stringValue: null,
      floatValue: 35,
      intValue: null,
      capturedAtMs: null,
    })

    // Open overridden Aperture row and click Restore.
    fireEvent.click(view.getByRole('button', { name: /Aperture/ }))
    flush()
    fireEvent.click(view.getByRole('button', { name: 'Restore' }))
    await Promise.resolve()
    flush()

    expect(onUpdateExifOverride).toHaveBeenLastCalledWith(1, {
      field: 'aperture',
      restore: true,
      hidden: false,
    })
  })

  it('flushes dirty text draft on panel close and shows empty state when deselected while open', () => {
    vi.useFakeTimers()
    const [open, setOpen] = createSignal(true)
    const [asset, setAsset] = createSignal<AssetDTO | null>(makeAsset(1))
    const detail1 = makeDetail(1)
    const onLoadDetail = vi.fn()
    const onUpdateTextMetadata = vi.fn(async () => true)

    const view = render(() => (
      <InspectorPanel
        open={open()}
        compact={false}
        mode="browse"
        asset={asset()}
        detail={asset()?.id === 1 ? detail1 : null}
        detailLoading={false}
        onLoadDetail={onLoadDetail}
        onClose={() => setOpen(false)}
        onSetRating={vi.fn()}
        onSetPickStatus={vi.fn()}
        onUpdateTextMetadata={onUpdateTextMetadata}
        onUpdateExifOverride={vi.fn(async () => true)}
      />
    ))
    flush()
    vi.advanceTimersByTime(50)
    expect(onLoadDetail).toHaveBeenCalledTimes(1)

    const titleInput = view.getByLabelText('Title') as HTMLInputElement
    fireEvent.focus(titleInput)
    fireEvent.input(titleInput, { target: { value: 'Draft Before Close' } })
    flush()

    // Clicking close X collapses panel while preserving selection & commits dirty draft.
    fireEvent.click(view.getByRole('button', { name: 'Close inspector' }))
    flush()

    expect(view.container.querySelector("[aria-label='Inspector']")?.getAttribute('data-open')).toBe('false')
    expect(onUpdateTextMetadata).toHaveBeenCalledWith(1, { title: 'Draft Before Close' })

    // Re-open -> triggers detail fetch; then deselect while open -> shows empty state without fetching detail.
    setOpen(true)
    flush()
    vi.advanceTimersByTime(50)
    expect(onLoadDetail).toHaveBeenCalledTimes(2)

    setAsset(null)
    flush()

    expect(view.container.querySelector("[aria-label='Inspector']")?.getAttribute('data-open')).toBe('true')
    expect(view.getByText('Select a photo to inspect or edit metadata.')).toBeTruthy()
    vi.advanceTimersByTime(100)
    expect(onLoadDetail).toHaveBeenCalledTimes(2)
  })
})
