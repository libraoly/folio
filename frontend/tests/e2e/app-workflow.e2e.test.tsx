import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { flush } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type {
  AppStateDTO,
  AssetDTO,
  AssetDetailDTO,
  AssetFilterDTO,
  CollectionDTO,
  SettingsSnapshotDTO,
} from '@/platform/bindings'
import { EMPTY_APP_STATE } from '@/stores'

function cancellable<T>(value: T): Promise<T> & { cancel: () => void } {
  const p = Promise.resolve(value) as Promise<T> & { cancel: () => void }
  p.cancel = () => {}
  return p
}

function makeAssets(): AssetDTO[] {
  return [
    {
      id: 1,
      uuid: 'asset-1',
      rev: 1,
      rootId: 1,
      relPath: 'kyoto_01.png',
      filename: 'kyoto_01.png',
      status: 'online',
      format: 'png',
      width: 1800,
      height: 1200,
      thumbhash: '',
      rating: 4,
      pickStatus: 'pick',
      capturedAt: 1730000000000,
      thumbUrl: '/thumbs/lib-1/asset-1/1/grid',
      previewUrl: '/thumbs/lib-1/asset-1/1/preview',
    },
    {
      id: 2,
      uuid: 'asset-2',
      rev: 1,
      rootId: 1,
      relPath: 'street_02.jpg',
      filename: 'street_02.jpg',
      status: 'online',
      format: 'jpeg',
      width: 1200,
      height: 1800,
      thumbhash: '',
      rating: 0,
      pickStatus: 'none',
      capturedAt: 1730000100000,
      thumbUrl: '/thumbs/lib-1/asset-2/1/grid',
      previewUrl: '/thumbs/lib-1/asset-2/1/preview',
    },
  ]
}

const sampleCollection: CollectionDTO = {
  id: 20,
  title: 'Autumn Print',
  description: 'Selected frames',
  coverAssetId: 1,
  effectiveCoverAssetId: 1,
  coverThumbUrl: '/thumbs/lib-1/asset-1/1/grid',
  coverThumbhash: '',
  itemCount: 1,
  createdAt: 1730000000000,
  updatedAt: 1730000000000,
}

const initialAppState: AppStateDTO = {
  ...EMPTY_APP_STATE,
  activeLibrary: {
    uuid: 'lib-1',
    name: 'Studio Archive',
    dir: '/tmp/folio/studio',
    lastOpened: 1730000000000,
    active: true,
    exists: true,
  },
  libraries: [
    {
      uuid: 'lib-1',
      name: 'Studio Archive',
      dir: '/tmp/folio/studio',
      lastOpened: 1730000000000,
      active: true,
      exists: true,
    },
  ],
  roots: [
    {
      id: 1,
      absPath: '/tmp/photos',
      label: 'Kyoto Roll',
      status: 'online',
      onlineCount: 2,
      missingCount: 0,
      lastScanAt: 1730000000000,
      scanning: false,
      prewarming: false,
    },
  ],
  tags: [{ id: 10, name: '京都', assetCount: 1 }],
  collections: [sampleCollection],
  formats: [
    { format: 'png', count: 1 },
    { format: 'jpeg', count: 1 },
  ],
  years: [{ year: 2024, count: 2 }],
  totalOnline: 2,
  supportedExportFormats: ['jpeg', 'png', 'heic', 'webp'],
  defaultExportDir: '/tmp/export',
}

const initialSettings: SettingsSnapshotDTO = {
  global: {
    appearance: 'dark',
    language: 'system',
    watermarkIdentity: { text: '© Folio', font: 'sans', logoPath: '' },
    exportPresets: [],
  },
  library: {
    uuid: 'lib-1',
    name: 'Studio Archive',
    dir: '/tmp/folio/studio',
    thumbCapBytes: 2 * 1024 * 1024 * 1024,
    defaultExportDir: '/tmp/export',
    schemaVersion: 3,
    formatVersion: 1,
  },
  appData: {
    appDir: '/tmp/.folio',
    appDirSource: 'default',
    logDir: '/tmp/.folio/logs',
  },
  about: {
    version: '0.6.1',
    commit: 'dev',
    goVersion: 'go1.27.4',
    os: 'darwin',
    arch: 'arm64',
    mediaBackend: 'ImageIO + CoreGraphics (purego)',
    supportedExportFormats: ['jpeg', 'png', 'heic', 'webp'],
  },
}

const queryAssetsMock = vi.fn<(filter: AssetFilterDTO) => ReturnType<typeof cancellable<AssetDTO[]>>>()
const batchUpdateTriageMock =
  vi.fn<(req: { assetIds: number[]; rating?: number; pickStatus?: string }) => Promise<{ updated: number }>>()
const getAssetDetailMock = vi.fn<(id: number) => ReturnType<typeof cancellable<AssetDetailDTO>>>()

vi.mock('@/platform/runtime', () => ({
  isWailsRuntime: () => true,
  detectIsMacDesktop: () => true,
  hasMacWKWebViewBridge: () => false,
  hasNativeWailsBridge: () => false,
  getBridgeWindow: () => ({}),
}))

vi.mock('@/platform/bindings', () => ({
  getAppState: () => cancellable(initialAppState),
  queryAssets: (filter: AssetFilterDTO) => queryAssetsMock(filter),
  getAssetDetail: (id: number) => getAssetDetailMock(id),
  getAssetPath: vi.fn(async () => '/tmp/photos/kyoto_01.png'),
  revealAssetInFileManager: vi.fn(async () => {}),
  updateAssetMetadata: vi.fn(async () => ({})),
  batchUpdateTriage: (req: { assetIds: number[]; rating?: number; pickStatus?: string }) => batchUpdateTriageMock(req),
  restoreAssetsTriage: vi.fn(async () => {}),
  relocateMissingAssetDialog: vi.fn(async () => null),
  batchRelocateMissingAssetsDialog: vi.fn(async () => null),
  purgeMissingAssets: vi.fn(async () => ({ purgedIds: [] })),
  listTags: vi.fn(async () => initialAppState.tags),
  createTag: vi.fn(async () => ({ id: 11, name: 'New', assetCount: 0 })),
  renameTag: vi.fn(async () => ({ id: 10, name: 'Renamed', assetCount: 1 })),
  deleteTag: vi.fn(async () => {}),
  getSelectionTags: vi.fn(async () => []),
  batchUpdateAssetTags: vi.fn(async () => ({ tags: initialAppState.tags, selectionTags: [], restoreOps: [] })),
  restoreAssetTags: vi.fn(async () => initialAppState.tags),
  listCollections: vi.fn(async () => [sampleCollection]),
  createCollection: vi.fn(async () => sampleCollection),
  updateCollection: vi.fn(async () => sampleCollection),
  deleteCollection: vi.fn(async () => {}),
  setCollectionCover: vi.fn(async () => sampleCollection),
  addAssetsToCollection: vi.fn(async () => ({
    collection: sampleCollection,
    addedIds: [],
    alreadyCount: 0,
  })),
  removeAssetsFromCollection: vi.fn(async () => ({
    collection: sampleCollection,
    removed: [],
    previousCoverId: null,
  })),
  restoreCollectionItems: vi.fn(async () => sampleCollection),
  reorderCollectionItems: vi.fn(async () => sampleCollection),
  getSelectionCollections: vi.fn(async () => []),
  updateAssetExifOverride: vi.fn(async () => ({})),
  switchLibrary: vi.fn(async () => initialAppState),
  createLibrary: vi.fn(async () => initialAppState),
  openLibraryDialog: vi.fn(async () => null),
  addRootDialog: vi.fn(async () => null),
  addRootsFromPaths: vi.fn(async () => null),
  relocateRootDialog: vi.fn(async () => null),
  removeRoot: vi.fn(async () => initialAppState),
  triggerScan: vi.fn(async () => {}),
  prewarmRootThumbs: vi.fn(async () => {}),
  cancelPrewarm: vi.fn(async () => {}),
  purgeThumbCache: vi.fn(async () => {}),
  pickExportDirectory: vi.fn(async () => ''),
  pickWatermarkLogo: vi.fn(async () => null),
  inspectWatermarkLogo: vi.fn(async () => null),
  getExportCollectionPreview: vi.fn(async () => ({ asset: null, allJpeg: false, count: 0 })),
  checkExportConflicts: vi.fn(async () => ({ conflictCount: 0, sampleNames: [] })),
  listSystemFonts: vi.fn(async () => []),
  getExportExifSummary: vi.fn(async () => ({
    camera: 'X-T5',
    lens: 'XF23mm',
    settings: 'f/2 · 1/250s · ISO 400',
    date: '2024-10-27',
    hasAny: true,
  })),
  startExport: vi.fn(async () => ({
    libraryUuid: 'lib-1',
    jobId: 'job-1',
    active: false,
    label: '',
    completed: 0,
    total: 0,
    failed: 0,
    destinationDir: '/tmp/export',
  })),
  cancelExport: vi.fn(async () => {}),
  openExportFolder: vi.fn(async () => {}),
  getSettings: () => cancellable(initialSettings),
  getStorageStats: () =>
    cancellable({
      thumbCacheBytes: 1024,
      thumbCacheFiles: 2,
      capBytes: 2 * 1024 * 1024 * 1024,
      libraryDbBytes: 4096,
      unlimited: false,
    }),
  updateAppearance: vi.fn(async () => initialSettings.global),
  updateLanguage: vi.fn(async (language: string) => ({ ...initialSettings.global, language })),
  updateWatermarkIdentity: vi.fn(async () => initialSettings.global),
  saveExportPreset: vi.fn(async () => initialSettings.global),
  deleteExportPreset: vi.fn(async () => initialSettings.global),
  updateLibrarySettings: vi.fn(async () => initialSettings.library),
  removeRegisteredLibrary: vi.fn(async () => initialAppState),
  pickDefaultExportDir: vi.fn(async () => ''),
  revealPath: vi.fn(async () => {}),
  openLogDirectory: vi.fn(async () => {}),
  triggerHaptic: vi.fn(async () => {}),
  subscribeFolioEvents: () => () => {},
}))

const { default: App } = await import('@/app/app')

describe('Folio App end-to-end workflows', () => {
  beforeEach(() => {
    window.localStorage.clear()
    queryAssetsMock.mockReset()
    batchUpdateTriageMock.mockReset()
    getAssetDetailMock.mockReset()

    const assets = makeAssets()
    queryAssetsMock.mockImplementation((filter) => {
      const q = (filter.query ?? '').trim().toLowerCase()
      if (!q) {
        return cancellable(assets)
      }
      return cancellable(assets.filter((a) => a.filename.toLowerCase().includes(q)))
    })
    batchUpdateTriageMock.mockResolvedValue({ updated: 1 })
    getAssetDetailMock.mockImplementation((id) => {
      const asset = assets.find((a) => a.id === id) ?? assets[0]
      return cancellable({
        asset,
        title: 'Kyoto Sunset',
        caption: '',
        alt: '',
        sizeBytes: 204800,
        mtimeMs: 1730000000000,
        orientation: 1,
        rootLabel: 'Kyoto Roll',
        rootStatus: 'online',
        tags: [],
        collections: [],
        exif: { make: 'FUJIFILM', model: 'X-T5' },
        exifMeta: { colorSpace: 'Display P3', cameraSerial: '', lensSerial: '' },
        overrides: {},
        clearedFields: [],
      })
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('boots full app, filters catalog, triages selection, opens Lightbox, and invokes Cmd+K palette', async () => {
    render(() => <App hotkeyPlatform="mac" />)
    flush()

    // 1. Catalog loads into sidebar and grid.
    await waitFor(() => {
      expect(screen.getByText('Kyoto Roll')).toBeTruthy()
      expect(screen.getByText('Autumn Print')).toBeTruthy()
    })
    expect(queryAssetsMock).toHaveBeenCalled()

    // 2. Toggle FilterBar via Cmd+F and search query narrows backend query.
    fireEvent.keyDown(window, { key: 'f', code: 'KeyF', metaKey: true })
    flush()
    const searchInput = await screen.findByPlaceholderText(/Search/i)
    fireEvent.input(searchInput, { target: { value: 'kyoto' } })
    await waitFor(
      () => {
        expect(queryAssetsMock.mock.calls.some((c) => c[0]?.query === 'kyoto')).toBe(true)
      },
      { timeout: 1500 },
    )

    fireEvent.input(searchInput, { target: { value: '' } })
    await waitFor(() => {
      expect(queryAssetsMock.mock.calls.at(-1)?.[0]?.query).toBe('')
      expect(screen.getAllByText('2').length).toBeGreaterThan(0)
    })
    fireEvent.keyDown(searchInput, { key: 'Escape', code: 'Escape' })
    searchInput.blur()
    flush()

    // 3. Select all (Cmd+A) to activate multi-select batch bar, then triage Pick (P).
    // Asset 1 is already picked, so only asset 2 needs persistence; then Reject (X) updates both.
    fireEvent.keyDown(window, { key: 'a', code: 'KeyA', metaKey: true })
    fireEvent.keyUp(window, { key: 'a', code: 'KeyA', metaKey: true })
    flush()
    await waitFor(() => {
      expect(screen.getByText(/2 selected/i)).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'p', code: 'KeyP' })
    fireEvent.keyUp(window, { key: 'p', code: 'KeyP' })
    await waitFor(() => {
      expect(batchUpdateTriageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          assetIds: [2],
          pickStatus: 'pick',
        }),
      )
    })
    fireEvent.keyDown(window, { key: 'x', code: 'KeyX' })
    fireEvent.keyUp(window, { key: 'x', code: 'KeyX' })
    await waitFor(() => {
      expect(batchUpdateTriageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          assetIds: [1, 2],
          pickStatus: 'reject',
        }),
      )
    })

    // 4. Open Lightbox via Space, toggle Inspector (I) to load detail, and close Lightbox via Space.
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    flush()
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /kyoto_01\.png|street_02\.jpg/i })).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'i', code: 'KeyI' })
    fireEvent.keyUp(window, { key: 'i', code: 'KeyI' })
    flush()
    await waitFor(() => {
      expect(getAssetDetailMock).toHaveBeenCalled()
    })
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    fireEvent.keyUp(window, { key: ' ', code: 'Space' })
    flush()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /kyoto_01\.png|street_02\.jpg/i })).toBeNull()
    })

    // 5. Open Cmd+K Command Palette, search for Settings, and open SettingsDialog.
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', metaKey: true })
    fireEvent.keyUp(window, { key: 'k', code: 'KeyK', metaKey: true })
    flush()
    const paletteInput = await screen.findByLabelText('Command palette search')
    expect(paletteInput).toBeTruthy()

    fireEvent.input(paletteInput, { target: { value: 'Settings' } })
    flush()
    const settingsOption = await screen.findByRole('option', { name: /Settings/i })
    fireEvent.click(settingsOption)
    flush()

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
    })

    // Close SettingsDialog cleanly.
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    fireEvent.keyUp(document, { key: 'Escape', code: 'Escape' })
    flush()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
    })
    // 6. Launch contextual Compare (C) from multi-select BatchActionBar and switch to Curtain (W).
    fireEvent.keyDown(window, { key: 'a', code: 'KeyA', metaKey: true })
    fireEvent.keyUp(window, { key: 'a', code: 'KeyA', metaKey: true })
    flush()
    await waitFor(() => {
      expect(screen.getByText(/2 selected/i)).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'c', code: 'KeyC' })
    fireEvent.keyUp(window, { key: 'c', code: 'KeyC' })
    flush()
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /Compare 2 Photos/i })).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'w', code: 'KeyW' })
    fireEvent.keyUp(window, { key: 'w', code: 'KeyW' })
    flush()
    await waitFor(() => {
      expect(screen.getByRole('slider', { name: /curtain/i })).toBeTruthy()
    })
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' })
    fireEvent.keyUp(window, { key: 'Escape', code: 'Escape' })
    flush()
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Compare 2 Photos/i })).toBeNull()
    })
  })

  it('switches display language live to zh-CN from Settings and updates app chrome', async () => {
    render(() => <App hotkeyPlatform="mac" />)

    await waitFor(() => {
      expect(screen.getAllByText('All Photos').length).toBeGreaterThan(0)
    })

    fireEvent.keyDown(window, { key: ',', code: 'Comma', metaKey: true })
    fireEvent.keyUp(window, { key: ',', code: 'Comma', metaKey: true })
    flush()

    const zhRadio = await screen.findByRole('radio', { name: '简体中文' })
    fireEvent.click(zhRadio)

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('zh-CN')
      expect(screen.getAllByText('全部照片').length).toBeGreaterThan(0)
    })

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    fireEvent.keyUp(document, { key: 'Escape', code: 'Escape' })
    flush()

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByRole('button', { name: '导出照片' })).toBeTruthy()
    })
  })
})
