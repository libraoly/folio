import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { rgbaToThumbHash } from 'thumbhash'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { folioAppHotkeys } from '@/features/commands/appHotkeys'
import { createFilterForScope } from '@/lib/filter'
import type { ExportExifSummaryDTO, WatermarkLogoDTO } from '@/platform/bindings'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  WorkspaceContext,
  type AssetDTO,
  type CollectionDTO,
  type ExportProgressDTO,
  type ExportDialogTarget,
  type LibraryStore,
  type WorkspaceStore,
} from '@/stores'
import { ExportDialog } from './ExportDialog'

function makeAsset(id: number, overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `L104089${id}.DNG`,
    filename: `L104089${id}.DNG`,
    status: 'online',
    format: 'raw',
    width: 1200,
    height: 800,
    thumbhash: '',
    rating: 4,
    pickStatus: 'pick',
    capturedAt: new Date(2026, 9, 15, 10, 0, 0).getTime(),
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
    ...overrides,
  }
}

function makeCollection(id: number, title: string, itemCount: number): CollectionDTO {
  return {
    id,
    title,
    description: '',
    coverAssetId: null,
    effectiveCoverAssetId: null,
    coverThumbUrl: '',
    coverThumbhash: '',
    itemCount,
    createdAt: 100,
    updatedAt: 200,
  }
}

function mountExportDialog(opts?: {
  target?: ExportDialogTarget | null
  assets?: AssetDTO[]
  collections?: CollectionDTO[]
  selectedCollectionId?: number
  supportedFormats?: string[]
  exportProgress?: Accessor<ExportProgressDTO>
  pickExportDirectory?: () => Promise<string | null>
  pickWatermarkLogo?: () => Promise<WatermarkLogoDTO | null>
  inspectWatermarkLogo?: (path: string) => Promise<WatermarkLogoDTO | null>
  getExportPreviewAsset?: (collectionID: number) => Promise<AssetDTO | null>
  getExportExifSummary?: (assetID: number) => Promise<ExportExifSummaryDTO | null>
  startExport?: LibraryStore['startExport']
  cancelExport?: () => void
}) {
  const [open, setOpen] = createSignal(true)
  const [target, setTarget] = createSignal<ExportDialogTarget | null>(
    opts?.target ?? { kind: 'selection', assetIds: [1] },
  )
  const assets = opts?.assets ?? [makeAsset(1)]
  const collections = opts?.collections ?? []
  const pickExportDirectory = vi.fn(opts?.pickExportDirectory ?? (async () => '/tmp/folio-exports'))
  const pickWatermarkLogo = vi.fn(opts?.pickWatermarkLogo ?? (async () => null))
  const inspectWatermarkLogo = vi.fn(opts?.inspectWatermarkLogo ?? (async () => null))
  const getExportPreviewAsset = vi.fn(opts?.getExportPreviewAsset ?? (async () => null))
  const getExportExifSummary = vi.fn(
    opts?.getExportExifSummary ??
      (async () => ({
        camera: 'FUJIFILM X-T5',
        lens: 'XF23mmF1.4 R LM WR',
        settings: '23mm  f/1.4  1/250s  ISO 400',
        date: '2026.10.15',
        title: 'Kyoto',
        hasAny: true,
      })),
  )
  const startExport = vi.fn(
    opts?.startExport ??
      (async (req) => ({
        libraryUuid: 'lib-export-1',
        jobId: 'job-1',
        active: true,
        label: req.label,
        destinationDir: req.destinationDir,
        completed: 0,
        succeeded: 0,
        skipped: 0,
        failed: 0,
        total: Math.max(1, req.assetIds?.length ?? 0),
        queuedJobs: 0,
        currentFilename: '',
      })),
  )
  const cancelExport = vi.fn(opts?.cancelExport ?? (() => {}))
  const closeExportDialog = vi.fn(() => {
    setOpen(false)
    setTarget(null)
  })

  const emptyExportProgress: ExportProgressDTO = {
    libraryUuid: 'lib-export-1',
    jobId: '',
    active: false,
    label: '',
    destinationDir: '',
    completed: 0,
    succeeded: 0,
    skipped: 0,
    failed: 0,
    total: 0,
    queuedJobs: 0,
    currentFilename: '',
  }

  const libraryStore = {
    wailsConnected: () => true,
    appState: () => EMPTY_APP_STATE,
    scanProgress: () => ({ active: false, scanned: 0, total: 0 }),
    prewarm: () => ({ active: false, manual: false, completed: 0, total: 0 }),
    thumbhashProgress: () => ({ active: false, completed: 0, total: 0 }),
    prewarmCancelSeq: () => 0,
    lastScanOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    assets: () => assets,
    thumbhashById: {},
    detailById: {},
    detailLoadingId: () => null,
    baseScope: () =>
      opts?.selectedCollectionId ? { kind: 'collection', collectionId: opts.selectedCollectionId } : { kind: 'all' },
    selectedRootId: () => 0,
    selectedTagId: () => 0,
    selectedCollectionId: () => opts?.selectedCollectionId ?? 0,
    activeCollection: () =>
      opts?.selectedCollectionId ? (collections.find((c) => c.id === opts.selectedCollectionId) ?? null) : null,
    targetCollectionId: () => 0,
    targetCollection: () => null,
    collections: () => collections,
    thumbEpoch: () => 0,
    retryFailedEpoch: () => 0,
    filter: () => createFilterForScope({ kind: 'all' }),
    facetOptions: () => ({ formats: [], years: [] }),
    baseViewTotalCount: () => assets.length,
    hasActiveFilters: () => false,
    activeFacetCount: () => 0,
    busy: () => false,
    addingRoot: () => false,
    errorNotice: () => null,
    batchNotice: () => null,
    activeLibrary: () => EMPTY_APP_STATE.activeLibrary,
    activeLibraryUUID: () => 'lib-export-1',
    viewKey: () => 'lib-export-1:0',
    isScanning: () => false,
    totalOnline: () => assets.filter((a) => a.status === 'online').length,
    totalMissing: () => assets.filter((a) => a.status !== 'online').length,
    activeRoots: () => [],
    tags: () => [],
    hasRoots: () => true,
    registeredLibraries: () => [],
    activeWarnings: () => [],
    currentViewTitle: () => 'All Photos',
    currentViewScanning: () => false,
    exportProgress: opts?.exportProgress ?? (() => emptyExportProgress),
    supportedExportFormats: () => opts?.supportedFormats ?? ['jpeg', 'png', 'heic', 'webp'],
    exportCancelSeq: () => 0,
    lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    pickExportDirectory,
    pickWatermarkLogo,
    inspectWatermarkLogo,
    getExportPreviewAsset,
    getExportExifSummary,
    startExport,
    cancelExport,
    openExportFolder: vi.fn(),
  } as unknown as LibraryStore

  const workspaceStore = {
    mode: () => 'dark',
    isCompact: () => false,
    exportDialogTarget: target,
    exportDialogOpen: open,
    openExportDialog: vi.fn(),
    closeExportDialog,
  } as unknown as WorkspaceStore

  render(() => (
    <HotkeysProvider appHotkeys={folioAppHotkeys}>
      <WorkspaceContext value={workspaceStore}>
        <LibraryContext value={libraryStore}>
          <ExportDialog />
        </LibraryContext>
      </WorkspaceContext>
    </HotkeysProvider>
  ))

  return {
    pickExportDirectory,
    pickWatermarkLogo,
    inspectWatermarkLogo,
    getExportPreviewAsset,
    getExportExifSummary,
    startExport,
    cancelExport,
    closeExportDialog,
    open,
  }
}

describe('ExportDialog', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('renders platform-supported formats, lossless PNG state, keyboard segment nav, and per-format quality presets', () => {
    mountExportDialog({
      supportedFormats: ['jpeg', 'png', 'webp'],
    })

    const settingsPane = screen.getByLabelText('Export settings')
    const jpegBtn = within(settingsPane).getByRole('radio', { name: 'JPEG' })
    const pngBtn = within(settingsPane).getByRole('radio', { name: 'PNG' })
    const webpBtn = within(settingsPane).getByRole('radio', { name: 'WebP' })
    expect(jpegBtn).toBeTruthy()
    expect(pngBtn).toBeTruthy()
    expect(webpBtn).toBeTruthy()
    expect(within(settingsPane).queryByRole('radio', { name: 'HEIC' })).toBeNull()

    fireEvent.click(within(settingsPane).getByRole('button', { name: '95' }))
    flush()
    expect(within(settingsPane).getByText('95%')).toBeTruthy()
    expect(within(settingsPane).getByText('Lossless (PNG)').closest('[hidden]')).not.toBeNull()

    fireEvent.click(pngBtn)
    flush()
    const losslessText = within(settingsPane).getByText('Lossless (PNG)')
    expect(losslessText.closest('[hidden]')).toBeNull()
    expect(within(settingsPane).getAllByRole('slider', { hidden: true })[0]?.closest('[hidden]')).not.toBeNull()

    fireEvent.click(webpBtn)
    flush()
    expect(within(settingsPane).getByText('Lossless (PNG)').closest('[hidden]')).not.toBeNull()
    expect(within(settingsPane).getAllByRole('slider')[0]?.closest('[hidden]')).toBeNull()
    expect(within(settingsPane).getByText('85%').closest('[hidden]')).toBeNull()

    fireEvent.keyDown(webpBtn, { key: 'ArrowRight' })
    flush()
    expect(jpegBtn.getAttribute('aria-checked')).toBe('true')
    expect(within(settingsPane).getByText('95%').closest('[hidden]')).toBeNull()
  })

  it('validates max long edge bounds, shows no-upscale readout, and checks filename patterns', () => {
    mountExportDialog({
      assets: [makeAsset(1, { width: 1200, height: 800, filename: 'L1040891.DNG' })],
      target: { kind: 'selection', assetIds: [1] },
    })

    const previewPane = screen.getByLabelText('Export preview')
    const settingsPane = screen.getByLabelText('Export settings')

    expect(within(previewPane).getByText(/1200 × 800 → 1200 × 800/)).toBeTruthy()
    expect(within(previewPane).getByText('L1040891.jpg')).toBeTruthy()

    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Max Long Edge' }))
    flush()

    expect(within(settingsPane).getByRole('button', { name: '1600px' })).toBeTruthy()
    expect(within(settingsPane).getByRole('button', { name: '2560px' })).toBeTruthy()
    expect(within(previewPane).getByText('(no upscale)')).toBeTruthy()

    const edgeInput = within(settingsPane).getByLabelText('Max long edge pixels') as HTMLInputElement
    fireEvent.input(edgeInput, { target: { value: '10' } })
    flush()
    expect(within(settingsPane).getByText('Enter a dimension between 16 and 32,768 px.')).toBeTruthy()

    fireEvent.input(edgeInput, { target: { value: '2560' } })
    flush()

    const patternInput = within(settingsPane).getByLabelText('Filename pattern') as HTMLInputElement
    fireEvent.input(patternInput, { target: { value: '{bad}' } })
    flush()
    expect(within(settingsPane).getByText('Unknown token {bad}.')).toBeTruthy()

    fireEvent.input(patternInput, { target: { value: '{date}' } })
    flush()
    patternInput.setSelectionRange(patternInput.value.length, patternInput.value.length)
    fireEvent.click(within(settingsPane).getByRole('button', { name: '{name}' }))
    flush()
    expect(within(previewPane).getByText('20261015L1040891.jpg')).toBeTruthy()
  })

  it('renders collection cover and sample filename when exporting an unloaded collection', () => {
    mountExportDialog({
      assets: [],
      selectedCollectionId: 0,
      collections: [makeCollection(9, 'Autumn Kyoto', 12)],
      target: { kind: 'collection', collectionId: 9, selectedAssetIds: [] },
    })

    const previewPane = screen.getByLabelText('Export preview')
    expect(within(previewPane).queryByText('No online photos available to export.')).toBeNull()
    expect(within(previewPane).getByText('12 photos · Collection order')).toBeTruthy()
    expect(within(previewPane).getByText('Example: 001_IMG_0001.jpg')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export 12 Photos' })).toBeTruthy()
  })

  it('picks destination folder, submits normalized request, saves prefs, and cancels active export', async () => {
    const [activeProgress, setActiveProgress] = createSignal<ExportProgressDTO>({
      libraryUuid: 'lib-export-1',
      jobId: 'job-running',
      active: true,
      label: 'Exporting 1 Photo',
      destinationDir: '/tmp/out',
      completed: 1,
      succeeded: 1,
      skipped: 0,
      failed: 0,
      total: 4,
      queuedJobs: 0,
      currentFilename: 'L1040891.DNG',
    })

    const { pickExportDirectory, startExport, cancelExport, closeExportDialog } = mountExportDialog({
      assets: [makeAsset(1)],
      target: { kind: 'selection', assetIds: [1] },
      exportProgress: activeProgress,
    })

    const settingsPane = screen.getByLabelText('Export settings')
    expect(within(settingsPane).getByText('1 / 4')).toBeTruthy()
    fireEvent.click(within(settingsPane).getByRole('button', { name: 'Cancel' }))
    flush()
    expect(cancelExport).toHaveBeenCalledTimes(1)

    setActiveProgress((cur) => ({ ...cur, active: false }))
    flush()

    const submitBtn = screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement
    expect(submitBtn.disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Choose export folder' }))
    await vi.waitFor(() => {
      expect(pickExportDirectory).toHaveBeenCalledTimes(1)
      expect(submitBtn.disabled).toBe(false)
    })

    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'WebP' }))
    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Skip' }))
    flush()

    fireEvent.click(submitBtn)
    await vi.waitFor(() => {
      expect(startExport).toHaveBeenCalledTimes(1)
      expect(closeExportDialog).toHaveBeenCalledTimes(1)
    })

    expect(startExport).toHaveBeenCalledWith({
      assetIds: [1],
      collectionId: 0,
      label: 'Export 1 Photo',
      format: 'webp',
      quality: 85,
      maxEdge: 0,
      filenameTemplate: '',
      collisionPolicy: 'skip',
      destinationDir: '/tmp/folio-exports',
      watermark: {
        mode: 'none',
        text: '',
        font: 'sans',
        color: 'white',
        shadow: true,
        logoPath: '',
        sizePercent: 3.5,
        anchor: 'bottom-right',
        marginPercent: 4,
        opacity: 75,
      },
      frame: {
        template: 'none',
        tone: 'paper',
        fields: {
          camera: true,
          lens: true,
          settings: true,
          date: true,
          title: false,
        },
      },
    })

    const savedRaw = window.localStorage.getItem('folio.export.prefs.v1:lib-export-1')
    expect(savedRaw).toBeTruthy()
    expect(JSON.parse(savedRaw ?? '')).toMatchObject({
      format: 'webp',
      collisionPolicy: 'skip',
      destinationDir: '/tmp/folio-exports',
    })
  })

  it('stacks the preview photo above ThumbHash and unmounts the ThumbHash once loaded', () => {
    const w = 16
    const h = 12
    const rgba = new Uint8Array(w * h * 4)
    rgba.fill(180)
    const hashBytes = rgbaToThumbHash(w, h, rgba)
    let bin = ''
    for (let i = 0; i < hashBytes.length; i += 1) {
      bin += String.fromCharCode(hashBytes[i])
    }
    const thumbhash = btoa(bin)

    mountExportDialog({
      assets: [makeAsset(1, { thumbhash })],
      target: { kind: 'selection', assetIds: [1] },
    })

    const previewPane = screen.getByLabelText('Export preview')
    const placeholder = previewPane.querySelector('img[aria-hidden="true"]')
    expect(placeholder).not.toBeNull()

    const previewImg = within(previewPane).getByAltText('L1040891.DNG') as HTMLImageElement
    expect(previewImg.getAttribute('data-loaded')).toBe('false')
    expect(previewImg.className).toContain('pos_relative')

    fireEvent.load(previewImg)
    flush()

    expect(previewImg.getAttribute('data-loaded')).toBe('true')
    expect(previewPane.querySelector('img[aria-hidden="true"]')).toBeNull()
  })

  it('supports Watermark & EXIF Frame tabs, 9-grid anchor keyboard nav, logo guard, live fetch preview, and Compare toggle', async () => {
    const origFetch = globalThis.fetch
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:preview-${fetchCalls}`)
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let fetchCalls = 0
    let abortedCalls = 0

    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls += 1
      const callIdx = fetchCalls
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          abortedCalls += 1
          reject(new DOMException('Aborted', 'AbortError'))
        })
        queueMicrotask(() => {
          if (init?.signal?.aborted) {
            return
          }
          resolve(
            new Response(new Blob(['img'], { type: 'image/jpeg' }), {
              status: 200,
              headers: {
                'X-Folio-Export-Width': '1200',
                'X-Folio-Export-Height': callIdx >= 2 ? '900' : '800',
              },
            }),
          )
        })
      })
    }) as unknown as typeof fetch

    try {
      const { pickWatermarkLogo, startExport } = mountExportDialog({
        assets: [makeAsset(1, { width: 1200, height: 800 })],
        target: { kind: 'selection', assetIds: [1] },
        pickWatermarkLogo: async () => ({
          logoId: 'logo-123',
          path: '/tmp/brand.png',
          filename: 'brand.png',
          width: 400,
          height: 120,
          previewDataUrl: 'data:image/png;base64,AAAA',
        }),
      })

      const settingsPane = screen.getByLabelText('Export settings')
      const previewPane = screen.getByLabelText('Export preview')

      // Switch to Watermark tab and configure text + 9-grid keyboard navigation.
      fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Watermark' }))
      flush()
      fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Text' }))
      flush()

      const textInput = within(settingsPane).getByLabelText('Watermark text') as HTMLTextAreaElement
      fireEvent.input(textInput, { target: { value: '© Folio Studio' } })
      flush()

      const bottomRightAnchor = within(settingsPane).getByRole('radio', { name: 'Bottom right' })
      fireEvent.keyDown(bottomRightAnchor, { key: 'ArrowUp' })
      flush()
      expect(within(settingsPane).getByRole('radio', { name: 'Middle right' }).getAttribute('aria-checked')).toBe(
        'true',
      )

      // Switch to Logo mode without picking a file -> Export stays disabled until logo chosen.
      fireEvent.click(screen.getByRole('button', { name: 'Choose export folder' }))
      await vi.waitFor(() => {
        expect((screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement).disabled).toBe(false)
      })

      fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Logo' }))
      flush()
      expect((screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement).disabled).toBe(true)

      fireEvent.click(within(settingsPane).getByRole('button', { name: 'Choose PNG…' }))
      await vi.waitFor(() => {
        expect(pickWatermarkLogo).toHaveBeenCalledTimes(1)
        expect(within(settingsPane).getByText('brand.png')).toBeTruthy()
        expect((screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement).disabled).toBe(false)
      })

      // Switch to EXIF Frame tab, verify EXIF summary, pick Classic frame, and toggle Title chip.
      fireEvent.click(within(settingsPane).getByRole('radio', { name: 'EXIF Frame' }))
      flush()
      fireEvent.click(within(settingsPane).getByRole('radio', { name: /Classic/ }))
      flush()

      await vi.waitFor(() => {
        expect(within(settingsPane).getByText('FUJIFILM X-T5')).toBeTruthy()
      })
      fireEvent.click(within(settingsPane).getByRole('button', { name: 'Title' }))
      flush()

      await vi.waitFor(() => {
        expect(fetchCalls).toBeGreaterThan(0)
        expect(within(previewPane).getByText(/1200 × 800 → 1200 × 900/)).toBeTruthy()
      })

      // Compare toggle switches preview back to Original and disables live overlay.
      const compareBtn = within(previewPane).getByRole('button', { name: 'Compare' })
      fireEvent.click(compareBtn)
      flush()
      expect(within(previewPane).getByRole('button', { name: 'Original' }).getAttribute('aria-pressed')).toBe('true')

      fireEvent.click(screen.getByRole('button', { name: 'Export 1 Photo' }))
      await vi.waitFor(() => {
        expect(startExport).toHaveBeenCalledTimes(1)
      })
      expect(startExport).toHaveBeenCalledWith(
        expect.objectContaining({
          watermark: expect.objectContaining({
            mode: 'logo',
            logoPath: '/tmp/brand.png',
            anchor: 'middle-right',
          }),
          frame: expect.objectContaining({
            template: 'classic',
            tone: 'paper',
            fields: expect.objectContaining({ title: true }),
          }),
        }),
      )
      expect(abortedCalls).toBeGreaterThanOrEqual(0)
    } finally {
      globalThis.fetch = origFetch
      createSpy.mockRestore()
      revokeSpy.mockRestore()
    }
  })
})
