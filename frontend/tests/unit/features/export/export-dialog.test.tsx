import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { createSignal, flush, type Accessor } from 'solid-js'
import { rgbaToThumbHash } from 'thumbhash'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { folioAppHotkeys } from '@/features/commands/app-hotkeys'
import { writeExportPreferences } from '@/lib/export-template'
import { createFilterForScope } from '@/lib/filter'
import type {
  ExportCollectionPreviewDTO,
  ExportConflictCheckResultDTO,
  ExportExifSummaryDTO,
  ExportPresetDTO,
  SystemFontDTO,
  WatermarkIdentityDTO,
  WatermarkLogoDTO,
} from '@/platform/bindings'
import {
  EMPTY_APP_STATE,
  LibraryContext,
  SettingsContext,
  WorkspaceContext,
  type AssetDTO,
  type CollectionDTO,
  type ExportDialogTarget,
  type ExportProgressDTO,
  type LibraryStore,
  type SettingsStore,
  type WorkspaceStore,
} from '@/stores'
import { ExportDialog } from '@/features/export/export-dialog'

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

const DEFAULT_TEST_FONTS: SystemFontDTO[] = [
  { id: 'sans', family: 'Default Sans', style: 'Medium', label: 'Default Sans', cssFamily: '', builtin: true },
  { id: 'mono', family: 'Default Mono', style: 'Regular', label: 'Default Mono', cssFamily: '', builtin: true },
  { id: 'italic', family: 'Default Italic', style: 'Italic', label: 'Default Italic', cssFamily: '', builtin: true },
  {
    id: 'sys:aabbccdd11223344',
    family: 'Helvetica Neue',
    style: 'Regular',
    label: 'Helvetica Neue',
    cssFamily: 'Helvetica Neue',
    builtin: false,
  },
]

function mountExportDialog(opts?: {
  target?: ExportDialogTarget | null
  assets?: AssetDTO[]
  collections?: CollectionDTO[]
  selectedCollectionId?: number
  supportedFormats?: string[]
  defaultExportDir?: string
  systemFonts?: SystemFontDTO[]
  exportProgress?: Accessor<ExportProgressDTO>
  pickExportDirectory?: () => Promise<string | null>
  pickWatermarkLogo?: () => Promise<WatermarkLogoDTO | null>
  inspectWatermarkLogo?: (path: string) => Promise<WatermarkLogoDTO | null>
  getExportCollectionPreview?: (collectionID: number) => Promise<ExportCollectionPreviewDTO | null>
  checkExportConflicts?: LibraryStore['checkExportConflicts']
  getExportExifSummary?: (assetID: number) => Promise<ExportExifSummaryDTO | null>
  startExport?: LibraryStore['startExport']
  cancelExport?: () => void
  watermarkIdentity?: WatermarkIdentityDTO
  exportPresets?: ExportPresetDTO[]
  saveExportPreset?: (preset: ExportPresetDTO) => Promise<ExportPresetDTO | null>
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
  const getExportCollectionPreview = vi.fn(opts?.getExportCollectionPreview ?? (async () => null))
  const checkExportConflicts = vi.fn(
    opts?.checkExportConflicts ??
      (async (): Promise<ExportConflictCheckResultDTO> => ({ conflictCount: 0, sampleNames: [] })),
  )
  const listSystemFonts = vi.fn(async () => opts?.systemFonts ?? DEFAULT_TEST_FONTS)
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
    defaultExportDir: () => opts?.defaultExportDir ?? '/Users/test/Downloads',
    exportCancelSeq: () => 0,
    lastExportOutcome: () => ({ seq: 0, libraryUuid: '', ok: true }),
    pickExportDirectory,
    pickWatermarkLogo,
    inspectWatermarkLogo,
    getExportCollectionPreview,
    checkExportConflicts,
    listSystemFonts,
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

  const settingsStore =
    opts?.watermarkIdentity || opts?.exportPresets || opts?.saveExportPreset
      ? ({
          watermarkIdentity: () => opts.watermarkIdentity ?? { text: '', font: 'sans', logoPath: '' },
          exportPresets: () => opts.exportPresets ?? [],
          saveExportPreset:
            opts.saveExportPreset ??
            vi.fn(async (preset: ExportPresetDTO) => ({ ...preset, id: preset.id || 'preset-saved' })),
        } as unknown as SettingsStore)
      : null

  render(() => (
    <HotkeysProvider appHotkeys={folioAppHotkeys}>
      <WorkspaceContext value={workspaceStore}>
        <LibraryContext value={libraryStore}>
          <SettingsContext value={settingsStore}>
            <ExportDialog />
          </SettingsContext>
        </LibraryContext>
      </WorkspaceContext>
    </HotkeysProvider>
  ))

  return {
    pickExportDirectory,
    pickWatermarkLogo,
    inspectWatermarkLogo,
    getExportCollectionPreview,
    checkExportConflicts,
    listSystemFonts,
    getExportExifSummary,
    startExport,
    cancelExport,
    closeExportDialog,
    open,
  }
}

function openPopup(trigger: HTMLElement) {
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' })
  fireEvent.pointerUp(trigger, { button: 0, pointerType: 'mouse' })
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(trigger)
  }
  flush()
}

function pickOption(el: HTMLElement) {
  fireEvent.pointerDown(el, { button: 0, pointerType: 'mouse' })
  fireEvent.pointerUp(el, { button: 0, pointerType: 'mouse' })
  fireEvent.click(el)
  flush()
}

async function selectDropdownOption(trigger: HTMLElement, optionLabel: string) {
  openPopup(trigger)
  const listbox = await screen.findByRole('listbox')
  const option = within(listbox).getByRole('option', { name: optionLabel })
  pickOption(option)
}

describe('ExportDialog', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  it('uses compact Select for Format, hides PNG on JPEG-only sources, and shows single-row Slider+NumberInput for Quality and Dimensions', async () => {
    // 1. Non-JPEG selection shows PNG and switches Quality to Lossless.
    mountExportDialog({
      supportedFormats: ['jpeg', 'png', 'webp'],
      assets: [makeAsset(1, { format: 'raw', width: 1200, height: 800, filename: 'L1040891.DNG' })],
    })

    const settingsPane = screen.getByLabelText('Export settings')
    const previewPane = screen.getByLabelText('Export preview')
    const formatTrigger = within(settingsPane).getByRole('button', { name: /Export format/i })

    openPopup(formatTrigger)
    const fmtListbox = await screen.findByRole('listbox')
    expect(within(fmtListbox).getByRole('option', { name: 'JPEG' })).toBeTruthy()
    expect(within(fmtListbox).getByRole('option', { name: 'PNG' })).toBeTruthy()
    expect(within(fmtListbox).getByRole('option', { name: 'WebP' })).toBeTruthy()
    expect(within(fmtListbox).queryByRole('option', { name: 'HEIC' })).toBeNull()

    pickOption(within(fmtListbox).getByRole('option', { name: 'PNG' }))
    expect(within(settingsPane).getByText('Lossless')).toBeTruthy()

    await selectDropdownOption(formatTrigger, 'WebP')
    const qualityInput = within(settingsPane).getByLabelText('Export quality value') as HTMLInputElement
    expect(qualityInput.value).toBe('85')
    fireEvent.input(qualityInput, { target: { value: '92' } })
    flush()
    expect(qualityInput.value).toBe('92')

    const scaleInput = within(settingsPane).getByLabelText('Export dimensions scale value') as HTMLInputElement
    expect(scaleInput.value).toBe('100')
    fireEvent.input(scaleInput, { target: { value: '50' } })
    flush()
    expect(within(previewPane).getByText(/1200 × 800 → 600 × 400/)).toBeTruthy()

    cleanup()

    // 2. Pure-JPEG selection hides PNG and falls back from saved PNG preference to JPEG.
    writeExportPreferences('lib-export-1', {
      format: 'png',
      qualityByFormat: { jpeg: 90, png: 0, heic: 85, webp: 85 },
      scalePercent: 100,
      filenameTemplate: '',
      collectionFilenameTemplate: '{seq}_{name}',
      collisionPolicy: 'ask',
      destinationDir: '/Users/test/Downloads',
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
        fields: { camera: true, lens: true, settings: true, date: true, title: false },
      },
    })

    mountExportDialog({
      supportedFormats: ['jpeg', 'png', 'webp'],
      assets: [
        makeAsset(1, { format: 'jpeg', filename: 'A.JPG' }),
        makeAsset(2, { format: 'jpeg', filename: 'B.JPG' }),
      ],
      target: { kind: 'selection', assetIds: [1, 2] },
    })

    const jpegSettings = screen.getByLabelText('Export settings')
    const jpegFormatTrigger = within(jpegSettings).getByRole('button', { name: /Export format/i })
    expect(jpegFormatTrigger.textContent).toContain('JPEG')

    openPopup(jpegFormatTrigger)
    const jpegListbox = await screen.findByRole('listbox')
    expect(within(jpegListbox).queryByRole('option', { name: 'PNG' })).toBeNull()
    expect(within(jpegListbox).getByRole('option', { name: 'JPEG' })).toBeTruthy()

    cleanup()

    // 3. Mixed RAW + JPEG selection keeps PNG available.
    mountExportDialog({
      supportedFormats: ['jpeg', 'png', 'webp'],
      assets: [makeAsset(1, { format: 'jpeg', filename: 'A.JPG' }), makeAsset(2, { format: 'raw', filename: 'B.DNG' })],
      target: { kind: 'selection', assetIds: [1, 2] },
    })

    const mixedTrigger = within(screen.getByLabelText('Export settings')).getByRole('button', {
      name: /Export format/i,
    })
    openPopup(mixedTrigger)
    const mixedListbox = await screen.findByRole('listbox')
    expect(within(mixedListbox).getByRole('option', { name: 'PNG' })).toBeTruthy()
  })

  it('inserts filename tokens from the + menu and validates template errors', async () => {
    mountExportDialog({
      assets: [makeAsset(1, { width: 1200, height: 800, filename: 'L1040891.DNG' })],
      target: { kind: 'selection', assetIds: [1] },
    })

    const previewPane = screen.getByLabelText('Export preview')
    const settingsPane = screen.getByLabelText('Export settings')

    const patternInput = within(settingsPane).getByLabelText('Filename pattern') as HTMLInputElement
    fireEvent.input(patternInput, { target: { value: '{bad}' } })
    flush()
    expect(within(settingsPane).getByText('Unknown token {bad}.')).toBeTruthy()

    fireEvent.input(patternInput, { target: { value: '{date}_' } })
    flush()
    patternInput.setSelectionRange(patternInput.value.length, patternInput.value.length)

    openPopup(within(settingsPane).getByRole('button', { name: 'Insert filename token' }))
    const nameMenuItem = await screen.findByRole('menuitem', { name: /\{name\}/ })
    pickOption(nameMenuItem)

    expect(within(previewPane).getByText('20261015_L1040891.jpg')).toBeTruthy()
  })

  it('renders collection cover and hides PNG for unloaded JPEG-only collections', async () => {
    mountExportDialog({
      assets: [],
      selectedCollectionId: 0,
      collections: [makeCollection(9, 'Autumn Kyoto', 12)],
      target: { kind: 'collection', collectionId: 9, selectedAssetIds: [] },
      getExportCollectionPreview: async () => ({
        asset: null,
        allJpeg: true,
      }),
    })

    const previewPane = screen.getByLabelText('Export preview')
    expect(within(previewPane).queryByText('No online photos available to export.')).toBeNull()
    expect(within(previewPane).getByText('12 photos · Collection order')).toBeTruthy()
    expect(within(previewPane).getByText('Example: 001_IMG_0001.jpg')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export 12 Photos' })).toBeTruthy()

    const settingsPane = screen.getByLabelText('Export settings')
    const formatTrigger = within(settingsPane).getByRole('button', { name: /Export format/i })
    await vi.waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull()
      openPopup(formatTrigger)
      const lb = screen.getByRole('listbox')
      expect(within(lb).queryByRole('option', { name: 'PNG' })).toBeNull()
    })
  })

  it('defaults destination to Downloads, picks directory by clicking path area, and prompts once when Ask detects conflicts', async () => {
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

    const { pickExportDirectory, checkExportConflicts, startExport, cancelExport, closeExportDialog } =
      mountExportDialog({
        assets: [makeAsset(1)],
        target: { kind: 'selection', assetIds: [1] },
        defaultExportDir: '/Users/test/Downloads',
        exportProgress: activeProgress,
        checkExportConflicts: async () => ({
          conflictCount: 2,
          sampleNames: ['L1040891.jpg', 'L1040892.jpg'],
        }),
      })

    const settingsPane = screen.getByLabelText('Export settings')
    expect(within(settingsPane).getByText('1 / 4')).toBeTruthy()
    fireEvent.click(within(settingsPane).getByRole('button', { name: 'Cancel' }))
    flush()
    expect(cancelExport).toHaveBeenCalledTimes(1)

    setActiveProgress((cur) => ({ ...cur, active: false }))
    flush()

    // No separate "Choose…" button; clicking the destination readout button opens picker.
    expect(screen.queryByRole('button', { name: 'Choose…' })).toBeNull()
    const destBtn = screen.getByRole('button', { name: 'Choose export folder' })
    expect(destBtn.textContent).toContain('/Users/test/Downloads')

    fireEvent.click(destBtn)
    await vi.waitFor(() => {
      expect(pickExportDirectory).toHaveBeenCalledTimes(1)
      expect(destBtn.textContent).toContain('/tmp/folio-exports')
    })

    // Existing Files defaults to Ask; submitting triggers preflight check and conflict dialog.
    const policyTrigger = within(settingsPane).getByRole('button', { name: /Existing files policy/i })
    expect(policyTrigger.textContent).toContain('Ask')

    const submitBtn = screen.getByRole('button', { name: 'Export 1 Photo' })
    fireEvent.click(submitBtn)

    await vi.waitFor(() => {
      expect(checkExportConflicts).toHaveBeenCalledTimes(1)
      const alert = screen.getByRole('alertdialog')
      expect(within(alert).getByText('2 files already exist')).toBeTruthy()
      expect(within(alert).getByText('L1040891.jpg')).toBeTruthy()
    })
    expect(startExport).not.toHaveBeenCalled()

    // Choosing Overwrite executes export with collisionPolicy='overwrite' while keeping saved pref='ask'.
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }))
    await vi.waitFor(() => {
      expect(startExport).toHaveBeenCalledTimes(1)
      expect(closeExportDialog).toHaveBeenCalledTimes(1)
    })

    expect(startExport).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'jpeg',
        quality: 90,
        scalePercent: 100,
        collisionPolicy: 'overwrite',
        destinationDir: '/tmp/folio-exports',
      }),
    )

    const savedRaw = window.localStorage.getItem('folio.export.prefs.v2:lib-export-1')
    expect(savedRaw).toBeTruthy()
    expect(JSON.parse(savedRaw ?? '')).toMatchObject({
      collisionPolicy: 'ask',
      destinationDir: '/tmp/folio-exports',
      scalePercent: 100,
    })
  })

  it('skips conflict dialog when Ask finds zero conflicts', async () => {
    const { checkExportConflicts, startExport, closeExportDialog } = mountExportDialog({
      assets: [makeAsset(1)],
      target: { kind: 'selection', assetIds: [1] },
      checkExportConflicts: async () => ({ conflictCount: 0, sampleNames: [] }),
    })

    fireEvent.click(screen.getByRole('button', { name: 'Export 1 Photo' }))
    await vi.waitFor(() => {
      expect(checkExportConflicts).toHaveBeenCalledTimes(1)
      expect(startExport).toHaveBeenCalledTimes(1)
      expect(closeExportDialog).toHaveBeenCalledTimes(1)
    })
    expect(startExport).toHaveBeenCalledWith(
      expect.objectContaining({
        collisionPolicy: 'suffix',
      }),
    )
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

  it('merges Frame & Watermark tab, hides on-photo watermark controls when framed, and updates live Compare preview', async () => {
    const origFetch = globalThis.fetch
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:preview-${fetchCalls}`)
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    let fetchCalls = 0
    let lastRequestedUrl = ''

    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls += 1
      lastRequestedUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const callIdx = fetchCalls
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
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
        checkExportConflicts: async () => ({ conflictCount: 0, sampleNames: [] }),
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

      // Only 2 tabs exist: Output and Frame & Watermark.
      const tabsGroup = within(settingsPane).getByRole('radiogroup', { name: 'Export settings sections' })
      expect(within(tabsGroup).getAllByRole('radio')).toHaveLength(2)
      expect(within(tabsGroup).getByRole('radio', { name: 'Output' })).toBeTruthy()
      expect(within(tabsGroup).getByRole('radio', { name: 'Frame & Watermark' })).toBeTruthy()
      expect(within(tabsGroup).queryByRole('radio', { name: 'Watermark' })).toBeNull()
      expect(within(tabsGroup).queryByRole('radio', { name: 'EXIF Frame' })).toBeNull()

      fireEvent.click(within(tabsGroup).getByRole('radio', { name: 'Frame & Watermark' }))
      flush()
      expect(within(settingsPane).queryByText('No watermark applied.')).toBeNull()

      // With Frame = Off, all on-photo watermark controls (Color, Shadow, Position, Margin) are visible.
      const modeTrigger = within(settingsPane).getByRole('button', { name: /Watermark mode/i })
      await selectDropdownOption(modeTrigger, 'Text')

      const textInput = within(settingsPane).getByLabelText('Watermark text') as HTMLTextAreaElement
      fireEvent.input(textInput, { target: { value: '© Folio Studio' } })
      flush()

      expect(within(settingsPane).getByRole('radiogroup', { name: 'Watermark color' })).toBeTruthy()
      expect(within(settingsPane).getByRole('switch', { name: 'Shadow' })).toBeTruthy()
      expect(within(settingsPane).getByRole('radiogroup', { name: 'Watermark position' })).toBeTruthy()
      expect(within(settingsPane).getByLabelText('Watermark margin value')).toBeTruthy()

      // Choose system font via searchable Combobox.
      const fontTrigger = within(settingsPane).getByRole('button', { name: /Watermark font options/i })
      openPopup(fontTrigger)
      const fontListbox = await screen.findByRole('listbox')
      pickOption(within(fontListbox).getByRole('option', { name: 'Helvetica Neue' }))

      await vi.waitFor(() => {
        expect(lastRequestedUrl).toContain('wmFont=sys%3Aaabbccdd11223344')
        expect(lastRequestedUrl).toContain('wmAnchor=bottom-right')
        expect(lastRequestedUrl).toContain('wmMargin=4')
      })

      // 9-grid anchor keyboard navigation.
      const bottomRightAnchor = within(settingsPane).getByRole('radio', { name: 'Bottom right' })
      fireEvent.keyDown(bottomRightAnchor, { key: 'ArrowUp' })
      flush()
      expect(within(settingsPane).getByRole('radio', { name: 'Middle right' }).getAttribute('aria-checked')).toBe(
        'true',
      )

      // Switch to Logo mode without picking a file -> Export stays disabled until logo chosen.
      await selectDropdownOption(modeTrigger, 'Logo')
      expect((screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement).disabled).toBe(true)

      fireEvent.click(within(settingsPane).getByRole('button', { name: 'Choose PNG logo' }))
      await vi.waitFor(() => {
        expect(pickWatermarkLogo).toHaveBeenCalledTimes(1)
        expect(within(settingsPane).getByText('brand.png')).toBeTruthy()
        expect((screen.getByRole('button', { name: 'Export 1 Photo' }) as HTMLButtonElement).disabled).toBe(false)
      })

      // Select Classic frame & Warm tone on the same unified tab.
      fireEvent.click(within(settingsPane).getByRole('radio', { name: /Classic/ }))
      flush()

      expect(within(settingsPane).queryByText('Preview Photo EXIF')).toBeNull()
      // On-photo watermark controls disappear once framed; Size and Opacity stay visible.
      expect(within(settingsPane).queryByRole('radiogroup', { name: 'Watermark color' })).toBeNull()
      expect(within(settingsPane).queryByRole('switch', { name: 'Shadow' })).toBeNull()
      expect(within(settingsPane).queryByRole('radiogroup', { name: 'Watermark position' })).toBeNull()
      expect(within(settingsPane).queryByLabelText('Watermark margin value')).toBeNull()
      expect(within(settingsPane).getByLabelText('Watermark size value')).toBeTruthy()
      expect(within(settingsPane).getByLabelText('Watermark opacity value')).toBeTruthy()

      const toneTrigger = within(settingsPane).getByRole('button', { name: /Frame tone/i })
      await selectDropdownOption(toneTrigger, 'Warm')
      fireEvent.click(within(settingsPane).getByRole('button', { name: 'Title' }))
      flush()

      await vi.waitFor(() => {
        expect(lastRequestedUrl).toContain('frame=classic')
        expect(lastRequestedUrl).toContain('frameTone=warm')
        expect(lastRequestedUrl).toContain('wmMode=logo')
        expect(lastRequestedUrl).toContain('wmLogoId=logo-123')
        expect(lastRequestedUrl).not.toContain('wmAnchor=')
        expect(lastRequestedUrl).not.toContain('wmMargin=')
        expect(lastRequestedUrl).not.toContain('wmColor=')
        expect(lastRequestedUrl).not.toContain('wmShadow=')
        expect(within(previewPane).getByText(/1200 × 800 → 1200 × 900/)).toBeTruthy()
      })

      // Switching back to Text while framed keeps Color/Shadow/Position/Margin hidden.
      await selectDropdownOption(modeTrigger, 'Text')
      expect(within(settingsPane).getByLabelText('Watermark text')).toBeTruthy()
      expect(within(settingsPane).queryByRole('radiogroup', { name: 'Watermark color' })).toBeNull()
      expect(within(settingsPane).queryByRole('switch', { name: 'Shadow' })).toBeNull()

      // Switch back to Logo before submitting to verify logo + frame submission payload.
      await selectDropdownOption(modeTrigger, 'Logo')

      // Compare toggle switches preview back to Original.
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
            tone: 'warm',
            fields: expect.objectContaining({ title: true }),
          }),
        }),
      )
    } finally {
      globalThis.fetch = origFetch
      createSpy.mockRestore()
      revokeSpy.mockRestore()
    }
  })

  it('pre-fills global watermark identity, applies saved export presets, and saves new presets', async () => {
    const saveExportPreset = vi.fn(async (preset: ExportPresetDTO) => ({ ...preset, id: 'preset-saved' }))
    mountExportDialog({
      supportedFormats: ['jpeg', 'png', 'webp'],
      assets: [makeAsset(1, { format: 'raw', width: 2400, height: 1600, filename: 'L1040891.DNG' })],
      watermarkIdentity: {
        text: '© Default Signature',
        font: 'mono',
        logoPath: '',
      },
      exportPresets: [
        {
          id: 'preset-web',
          name: 'Web Gallery',
          format: 'webp',
          quality: 82,
          scalePercent: 50,
          filenameTemplate: '{seq}_{name}',
          collisionPolicy: 'suffix',
          watermark: {
            mode: 'text',
            text: '© Web Mark',
            font: 'italic',
            color: 'warm',
            shadow: false,
            logoPath: '',
            sizePercent: 4,
            anchor: 'bottom-left',
            marginPercent: 5,
            opacity: 60,
          },
          frame: {
            template: 'gallery',
            tone: 'warm',
            fields: { camera: true, lens: false, settings: true, date: false, title: true },
          },
        },
      ],
      saveExportPreset,
    })

    const settingsPane = screen.getByLabelText('Export settings')

    // Pre-fill global watermark identity when switching Watermark mode to Text with empty text.
    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Frame & Watermark' }))
    flush()
    const modeTrigger = within(settingsPane).getByRole('button', { name: /Watermark mode/i })
    await selectDropdownOption(modeTrigger, 'Text')
    expect((within(settingsPane).getByLabelText('Watermark text') as HTMLTextAreaElement).value).toBe(
      '© Default Signature',
    )

    // Switch back to Output, apply saved preset, and verify format/dimensions/frame updated.
    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Output' }))
    flush()
    const presetBtn = within(settingsPane).getByRole('button', { name: 'Web Gallery' })
    fireEvent.click(presetBtn)
    flush()
    expect(presetBtn.getAttribute('aria-pressed')).toBe('true')
    expect((within(settingsPane).getByLabelText('Export dimensions scale value') as HTMLInputElement).value).toBe('50')

    fireEvent.click(within(settingsPane).getByRole('radio', { name: 'Frame & Watermark' }))
    flush()
    expect((within(settingsPane).getByLabelText('Watermark text') as HTMLTextAreaElement).value).toBe('© Web Mark')

    // Save current options as a new named preset.
    fireEvent.click(within(settingsPane).getByRole('button', { name: 'Save Preset…' }))
    flush()
    const presetInput = within(settingsPane).getByLabelText('New export preset name') as HTMLInputElement
    fireEvent.input(presetInput, { target: { value: 'My Studio Preset' } })
    flush()
    fireEvent.click(within(settingsPane).getByRole('button', { name: 'Save' }))

    await vi.waitFor(() => {
      expect(saveExportPreset).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'My Studio Preset',
          format: 'webp',
          scalePercent: 50,
          watermark: expect.objectContaining({
            text: '© Web Mark',
            font: 'italic',
          }),
        }),
      )
    })
  })
})
