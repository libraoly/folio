import { createRoot, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { GridScrollBookmark } from '@/lib/filter'
import type {
  AppStateDTO,
  AssetDTO,
  AssetFilterDTO,
  CollectionDTO,
  FolioEventHandlers,
  LibraryDTO,
  RootDTO,
} from '@/platform/bindings'
import { createLibraryStore, EMPTY_APP_STATE } from '@/stores/library.store'

function makeLib(uuid: string, name: string, dir: string, active = true): LibraryDTO {
  return { uuid, name, dir, lastOpened: 100, active, exists: true }
}

function makeRoot(id: number, label = 'Photos'): RootDTO {
  return {
    id,
    absPath: `/tmp/${label}`,
    label,
    status: 'online',
    onlineCount: 1,
    missingCount: 0,
    lastScanAt: 100,
    scanning: false,
    prewarming: false,
  }
}

function makeAsset(id: number, rootId = 1, thumbhash = ''): AssetDTO {
  return {
    id,
    uuid: `asset-${id}`,
    rev: 1,
    rootId,
    relPath: `img_${id}.jpg`,
    filename: `img_${id}.jpg`,
    status: 'online',
    format: 'jpeg',
    width: 3000,
    height: 2000,
    thumbhash,
    rating: 0,
    pickStatus: 'none',
    capturedAt: 1700000000 + id,
    thumbUrl: `/thumbs/lib-1/asset-${id}/1/grid`,
    previewUrl: `/thumbs/lib-1/asset-${id}/1/preview`,
  }
}

function makeAppState(overrides: Partial<AppStateDTO> = {}): AppStateDTO {
  return {
    ...EMPTY_APP_STATE,
    activeLibrary: makeLib('lib-1', 'Default', '/tmp/default', true),
    libraries: [makeLib('lib-1', 'Default', '/tmp/default', true)],
    roots: [makeRoot(1)],
    totalOnline: 1,
    ...overrides,
  }
}

describe('createLibraryStore', () => {
  const disposers: Array<() => void> = []

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.()
    }
  })

  it('buffers scan batches, thumbhashes, and prewarm events arriving during an in-flight snapshot', async () => {
    let handlers: FolioEventHandlers | undefined
    let resolveList!: (assets: AssetDTO[]) => void

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets: () =>
            new Promise<AssetDTO[]>((resolve) => {
              resolveList = resolve
            }),
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)

    await vi.waitFor(() => expect(resolveList).toBeDefined())

    handlers?.onScanBatch({
      libraryUuid: 'lib-1',
      assets: [makeAsset(2, 1)],
      missingIds: [],
      scanned: 2,
      total: 2,
      roots: [{ rootId: 1, status: 'online', onlineCount: 2, missingCount: 0 }],
      totalOnline: 2,
      totalMissing: 0,
    })
    handlers?.onThumbhashesUpdated({
      libraryUuid: 'lib-1',
      updates: [{ id: 1, thumbhash: 'hash-1' }],
    })
    handlers?.onPrewarmChanged({
      libraryUuid: 'lib-1',
      active: true,
      manual: true,
      completed: 1,
      total: 2,
      rootIds: [1],
    })
    handlers?.onThumbhashProgress({
      libraryUuid: 'lib-1',
      active: true,
      completed: 3,
      total: 10,
    })

    resolveList([makeAsset(1, 1)])
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2))
    flush()

    expect(store.wailsConnected()).toBe(true)
    expect(store.assets().find((a) => a.id === 1)?.thumbhash).toBe('hash-1')
    expect(store.prewarm()).toEqual({ active: true, manual: true, completed: 1, total: 2 })
    expect(store.thumbhashProgress()).toEqual({ active: true, completed: 3, total: 10 })
    expect(store.activeRoots()[0].prewarming).toBe(true)

    handlers?.onPrewarmChanged({
      libraryUuid: 'lib-1',
      active: true,
      manual: false,
      completed: 1,
      total: 2,
      rootIds: [1],
    })
    flush()
    expect(store.prewarm()).toEqual({ active: true, manual: false, completed: 1, total: 2 })

    store.cancelPrewarm()
    flush()
    expect(store.prewarmCancelSeq()).toBe(1)
  })

  it('hydrates thumbhashProgress from AppState and filters events by active library UUID', async () => {
    let handlers: FolioEventHandlers | undefined

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () =>
            makeAppState({
              thumbhash: { active: true, completed: 4, total: 12 },
            }),
          queryAssets: async () => [makeAsset(1, 1)],
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)

    await vi.waitFor(() => expect(store.thumbhashProgress()).toEqual({ active: true, completed: 4, total: 12 }))

    handlers?.onThumbhashProgress({
      libraryUuid: 'lib-other',
      active: false,
      completed: 99,
      total: 99,
    })
    flush()
    expect(store.thumbhashProgress()).toEqual({ active: true, completed: 4, total: 12 })

    handlers?.onThumbhashProgress({
      libraryUuid: 'lib-1',
      active: false,
      completed: 12,
      total: 12,
    })
    flush()
    expect(store.thumbhashProgress()).toEqual({ active: false, completed: 12, total: 12 })
  })

  it('resets view state on library switch and captures RPC errors', async () => {
    const onViewWillChange = vi.fn()
    const onViewReset = vi.fn()

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets: async () => [makeAsset(1, 1)],
          switchLibrary: async () =>
            makeAppState({
              activeLibrary: makeLib('lib-2', 'Second', '/tmp/second', true),
              libraries: [
                makeLib('lib-1', 'Default', '/tmp/default', false),
                makeLib('lib-2', 'Second', '/tmp/second', true),
              ],
              roots: [],
              totalOnline: 0,
            }),
          createLibrary: async () => {
            throw new Error('name exists')
          },
          subscribeFolioEvents: () => () => {},
        },
        onViewWillChange,
        onViewReset,
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    store.selectRoot(1)
    flush()
    expect(store.selectedRootId()).toBe(1)
    expect(onViewWillChange).toHaveBeenCalledTimes(1)
    expect(onViewReset).toHaveBeenCalledTimes(1)

    store.switchLibrary('/tmp/second')
    await vi.waitFor(() => expect(store.activeLibrary().uuid).toBe('lib-2'))
    flush()

    expect(store.selectedRootId()).toBe(0)
    expect(onViewReset).toHaveBeenCalledTimes(2)

    const ok = await store.createLibrary('Duplicate', false)
    flush()
    expect(ok).toBe(false)
    expect(store.errorNotice()?.title).toBe('name exists')
    expect(store.errorNotice()?.persistent).toBe(true)
    store.dismissError()
    flush()
    expect(store.errorNotice()).toBeNull()
  })

  it('protects against same-tick re-entrancy on selectRoot and createLibrary', async () => {
    const queryAssets = vi.fn(async (filter: AssetFilterDTO) => [makeAsset(filter.rootId + 1, filter.rootId)])
    const createLibraryApi = vi.fn(async () =>
      makeAppState({
        activeLibrary: makeLib('lib-2', 'Second', '/tmp/second', true),
      }),
    )

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets,
          createLibrary: createLibraryApi,
          subscribeFolioEvents: () => () => {},
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    // Same-tick selectRoot(1) -> selectRoot(0) must not treat 0 as unchanged.
    store.selectRoot(1)
    store.selectRoot(0)
    flush()
    await vi.waitFor(() => expect(queryAssets).toHaveBeenCalledWith(expect.objectContaining({ rootId: 0 })))
    expect(store.selectedRootId()).toBe(0)

    // Same-tick duplicate createLibrary must invoke the RPC only once.
    const [ok1, ok2] = await Promise.all([store.createLibrary('A', false), store.createLibrary('B', false)])
    expect(ok1).toBe(true)
    expect(ok2).toBe(false)
    expect(createLibraryApi).toHaveBeenCalledTimes(1)
  })

  it('treats canceled pickers (null) as no-ops without triggering view reset or queryAssets', async () => {
    const onViewWillChange = vi.fn()
    const onViewReset = vi.fn()
    const queryAssets = vi.fn(async () => [makeAsset(1, 1)])

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets,
          createLibrary: async () => null,
          openLibraryDialog: async () => null,
          addRootDialog: async () => null,
          subscribeFolioEvents: () => () => {},
        },
        onViewWillChange,
        onViewReset,
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const created = await store.createLibrary('Custom', true)
    expect(created).toBe(false)

    store.openLibraryDialog()
    await vi.waitFor(() => expect(store.busy()).toBe(false))

    store.addRoot()
    await vi.waitFor(() => expect(store.busy()).toBe(false))

    expect(onViewWillChange).not.toHaveBeenCalled()
    expect(onViewReset).not.toHaveBeenCalled()
    expect(queryAssets).not.toHaveBeenCalled()
  })

  it('keeps removeRoot commit intact across concurrent scan events and returns false on RPC error', async () => {
    let handlers: FolioEventHandlers | undefined
    let resolveRemove!: (state: AppStateDTO) => void
    const onViewReset = vi.fn()
    let getAppStateCalls = 0

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => {
            getAppStateCalls += 1
            return makeAppState({ roots: [], totalOnline: 0 })
          },
          queryAssets: async () => [],
          removeRoot: vi
            .fn<(id: number) => Promise<AppStateDTO>>()
            .mockImplementationOnce(
              () =>
                new Promise<AppStateDTO>((resolve) => {
                  resolveRemove = resolve
                }),
            )
            .mockRejectedValueOnce(new Error('remove failed')),
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
        onViewReset,
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(getAppStateCalls).toBe(1))
    getAppStateCalls = 0

    const removePromise = store.removeRoot(1)
    await vi.waitFor(() => expect(resolveRemove).toBeDefined())

    // Events arriving while removeRoot is committing must defer follow-up refresh rather than aborting removeRoot.
    handlers?.onScanCompleted({
      libraryUuid: 'lib-1',
      onlineRoots: 0,
      offlineRoots: 0,
      newAssets: 0,
      relinked: 0,
      updated: 0,
      touched: 0,
      missing: 0,
      canceled: true,
      unreadableFiles: 0,
      unreadableSampleNames: [],
      errors: [],
    })
    handlers?.onStateChanged('lib-1')

    resolveRemove(makeAppState({ roots: [], totalOnline: 0 }))
    const ok = await removePromise
    flush()

    expect(ok).toBe(true)
    expect(store.lastScanOutcome()).toEqual({ seq: 1, libraryUuid: 'lib-1', ok: false })
    expect(onViewReset).toHaveBeenCalledTimes(1)
    expect(store.activeRoots()).toHaveLength(0)
    await vi.waitFor(() => expect(getAppStateCalls).toBe(1))

    const failed = await store.removeRoot(2)
    flush()
    expect(failed).toBe(false)
    expect(store.errorNotice()?.title).toBe('remove failed')
  })

  it('patches thumbhashById O(1) on live events without replacing assets array and handles failed view swap', async () => {
    let handlers: FolioEventHandlers | undefined
    const onViewWillChange = vi.fn()
    const onViewSwapFailed = vi.fn()
    let failNextList = false

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets: async (filter: AssetFilterDTO) => {
            if (failNextList) {
              throw new Error(`list failed for ${filter.rootId}`)
            }
            return [makeAsset(1, 1), makeAsset(2, 1)]
          },
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
        onViewWillChange,
        onViewSwapFailed,
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2))
    flush()

    const initialAssetsRef = store.assets()
    handlers?.onThumbhashesUpdated({
      libraryUuid: 'lib-1',
      updates: [{ id: 1, thumbhash: 'live-hash-1' }],
    })
    flush()

    // Live updates write to thumbhashById store while keeping assets() reference identical.
    expect(store.assets()).toBe(initialAssetsRef)
    expect(store.thumbhashById[1]).toBe('live-hash-1')
    expect(store.thumbhashById[2]).toBeUndefined()

    // Scan batch carrying updated asset #1 clears stale thumbhash override in thumbhashById.
    handlers?.onScanBatch({
      libraryUuid: 'lib-1',
      assets: [makeAsset(1, 1, 'batch-hash-1')],
      missingIds: [],
      scanned: 1,
      total: 1,
      roots: [{ rootId: 1, status: 'online', onlineCount: 2, missingCount: 0 }],
      totalOnline: 2,
      totalMissing: 0,
    })
    flush()
    expect(store.thumbhashById[1]).toBeUndefined()

    // Refresh clears remaining overrides.
    handlers?.onThumbhashesUpdated({
      libraryUuid: 'lib-1',
      updates: [{ id: 2, thumbhash: 'live-hash-2' }],
    })
    flush()
    expect(store.thumbhashById[2]).toBe('live-hash-2')
    await store.refreshData()
    flush()
    expect(store.thumbhashById[2]).toBeUndefined()

    // Failed selectRoot invokes onViewSwapFailed.
    failNextList = true
    store.selectRoot(1)
    await vi.waitFor(() => expect(onViewSwapFailed).toHaveBeenCalledTimes(1))
    expect(onViewWillChange).toHaveBeenCalledTimes(1)
  })

  it('performs 0ms optimistic triage, serializes rapid mutations, and rolls back on failure', async () => {
    const base = makeAsset(1, 1)
    let serverAsset = { ...base }
    const calls: Array<{ rating?: number | null; pickStatus?: string | null }> = []
    let rejectNext = false

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets: async () => [base],
          updateAssetMetadata: async (_id, patch) => {
            calls.push({ rating: patch.rating, pickStatus: patch.pickStatus })
            if (rejectNext) {
              throw new Error('sqlite busy')
            }
            serverAsset = {
              ...serverAsset,
              rating: patch.rating ?? serverAsset.rating,
              pickStatus: patch.pickStatus ?? serverAsset.pickStatus,
            }
            return {
              asset: serverAsset,
              title: '',
              caption: '',
              alt: '',
              sizeBytes: 100,
              mtimeMs: 100,
              orientation: 1,
              rootLabel: 'Photos',
              rootStatus: 'online',
              exif: {},
              exifMeta: { colorSpace: 'sRGB', cameraSerial: '', lensSerial: '' },
              overrides: {},
              clearedFields: [],
              tags: [],
              collections: [],
            }
          },
          subscribeFolioEvents: () => () => {},
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(1))
    flush()

    store.setAssetPickStatus(1, 'pick')
    store.setAssetRating(1, 5)
    flush()

    // Immediate optimistic update at 0ms.
    expect(store.assets()[0].pickStatus).toBe('pick')
    expect(store.assets()[0].rating).toBe(5)

    await vi.waitFor(() => expect(calls).toHaveLength(2))
    flush()
    expect(store.assets()[0].rating).toBe(5)

    // Subsequent failure rolls back to last confirmed state and surfaces errorNotice.
    rejectNext = true
    store.setAssetRating(1, 2)
    flush()
    expect(store.assets()[0].rating).toBe(2)
    await vi.waitFor(() => expect(store.errorNotice()?.title).toBe('sqlite busy'))
    flush()
    expect(store.assets()[0].rating).toBe(5)
  })

  it('supports tag views, scan isolation in tag views, batch triage undo, and batch tag undo', async () => {
    let handlers: FolioEventHandlers | undefined
    const asset1 = makeAsset(1, 1)
    const asset2 = { ...makeAsset(2, 1), rating: 3, pickStatus: 'reject' }
    const asset3 = makeAsset(3, 1)
    const restoreTriageSpy = vi.fn(async () => undefined)
    const restoreTagsSpy = vi.fn(async () => [{ id: 10, name: '京都', assetCount: 1 }])

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () =>
            makeAppState({
              tags: [{ id: 10, name: '京都', assetCount: 1 }],
            }),
          queryAssets: async (filter: AssetFilterDTO) => {
            if ((filter.tagIds?.length ?? 0) > 0) {
              return [asset1]
            }
            return [asset1, asset2]
          },
          batchUpdateTriage: async () => ({ updated: 2 }),
          restoreAssetsTriage: restoreTriageSpy,
          batchUpdateAssetTags: async () => ({
            tags: [{ id: 10, name: '京都', assetCount: 2 }],
            added: [{ tagId: 10, name: '京都', assetIds: [2] }],
            removed: [],
            selectionTags: [{ tagId: 10, name: '京都', count: 2 }],
          }),
          restoreAssetTags: restoreTagsSpy,
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2))
    flush()

    // Batch rating updates both assets optimistically and emits Undo notice.
    store.applyRating([1, 2], 5)
    flush()
    expect(store.assets().map((a) => a.rating)).toEqual([5, 5])
    await vi.waitFor(() => expect(store.batchNotice()?.title).toContain('Rated 2 photos'))

    store.batchNotice()?.onUndo?.()
    flush()
    expect(store.assets().map((a) => a.rating)).toEqual([0, 3])
    await vi.waitFor(() => expect(restoreTriageSpy).toHaveBeenCalledTimes(1))

    // Switch to tag view: scan batch must NOT append untagged asset 3.
    store.selectTag(10)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(1))
    flush()
    expect(store.currentViewTitle()).toBe('京都')

    handlers?.onScanBatch({
      libraryUuid: 'lib-1',
      assets: [asset3],
      missingIds: [],
      scanned: 1,
      total: 1,
      roots: [{ rootId: 1, status: 'online', onlineCount: 3, missingCount: 0 }],
      totalOnline: 3,
      totalMissing: 0,
    })
    flush()
    expect(store.assets()).toHaveLength(1)
    expect(store.assets()[0].id).toBe(1)

    // Batch tag update emits Undo notice calling restoreAssetTags.
    await store.batchUpdateAssetTags([1, 2], ['京都'], [])
    flush()
    expect(store.tags()[0].assetCount).toBe(2)
    expect(store.batchNotice()?.title).toBe('Updated tags on 2 photos')
    store.batchNotice()?.onUndo?.()
    await vi.waitFor(() => expect(restoreTagsSpy).toHaveBeenCalledTimes(1))
  })

  it('cancels superseded search queries, tracks pre-filter scroll bookmark, isolates scan batches while filtered, and refreshes year facets on captured_at override', async () => {
    let handlers: FolioEventHandlers | undefined
    const asset1 = makeAsset(1, 1)
    const asset2 = makeAsset(2, 1)
    const asset3 = makeAsset(3, 1)

    let firstQueryCancel = vi.fn()
    let rejectFirstQuery!: (err: Error) => void
    let callIdx = 0
    let appStateYears = [{ year: 2025, count: 2 }]

    const bookmark: GridScrollBookmark = { scrollTop: 1440, anchorUuid: 'asset-2', anchorOffsetY: 120 }
    const onCaptureScrollBookmark = vi.fn(() => bookmark)
    const onPrepareFilterTransition = vi.fn()
    const onScheduleMountScrollRestore = vi.fn()
    const onViewReset = vi.fn()

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () =>
            makeAppState({
              tags: [{ id: 10, name: '京都', assetCount: 1 }],
              formats: [{ format: 'jpeg', count: 2 }],
              years: appStateYears,
            }),
          queryAssets: (filter: AssetFilterDTO) => {
            callIdx += 1
            if (callIdx === 1) {
              return Promise.resolve([asset1, asset2])
            }
            if (filter.query === '京') {
              const p = new Promise<AssetDTO[]>((_resolve, reject) => {
                rejectFirstQuery = reject
              }) as Promise<AssetDTO[]> & { cancel?: (cause?: unknown) => void }
              firstQueryCancel = vi.fn(() => {
                const cancelErr = new Error('superseded')
                cancelErr.name = 'CancelError'
                rejectFirstQuery(cancelErr)
              })
              p.cancel = firstQueryCancel
              return p
            }
            if (filter.query === '京都') {
              return Promise.resolve([])
            }
            return Promise.resolve([asset1, asset2])
          },
          updateAssetExifOverride: async () => ({
            asset: { ...asset1, capturedAt: 1640995200000 },
            title: '',
            caption: '',
            alt: '',
            sizeBytes: 100,
            mtimeMs: 100,
            orientation: 1,
            rootLabel: 'Photos',
            rootStatus: 'online',
            tags: [],
            collections: [],
            exif: {},
            exifMeta: { colorSpace: 'sRGB', cameraSerial: '', lensSerial: '' },
            overrides: { capturedAt: 1640995200000 },
            clearedFields: [],
          }),
          deleteTag: async () => {},
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
        onViewReset,
        onCaptureScrollBookmark,
        onPrepareFilterTransition,
        onScheduleMountScrollRestore,
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2))
    flush()
    onViewReset.mockClear()

    // Typing '京' captures pre-filter bookmark once; refining to '京都' cancels '京' cleanly with 0 errorNotice.
    store.setSearchQuery('京')
    expect(onCaptureScrollBookmark).toHaveBeenCalledTimes(1)
    store.setSearchQuery('京都')
    await vi.waitFor(() => expect(store.queryLoading()).toBe(false))
    flush()

    expect(firstQueryCancel).toHaveBeenCalledTimes(1)
    expect(store.errorNotice()).toBeNull()
    expect(store.assets()).toHaveLength(0)
    expect(store.hasActiveFilters()).toBe(true)
    expect(onViewReset).not.toHaveBeenCalled()

    // Scan batch during active filter does not leak unmatched asset3.
    handlers?.onScanBatch({
      libraryUuid: 'lib-1',
      assets: [asset3],
      missingIds: [],
      scanned: 1,
      total: 1,
      roots: [{ rootId: 1, status: 'online', onlineCount: 3, missingCount: 0 }],
      totalOnline: 3,
      totalMissing: 0,
    })
    flush()
    expect(store.assets()).toHaveLength(0)

    // Clearing filters from 0-asset state schedules mount scroll restore with pre-filter bookmark.
    store.clearFilters()
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2))
    flush()
    expect(onScheduleMountScrollRestore).toHaveBeenCalledWith(bookmark)
    expect(store.hasActiveFilters()).toBe(false)

    // Adding non-zero filter and clearing while grid mounted uses prepareFilterTransition('restore').
    store.toggleFilterTagId(10)
    await vi.waitFor(() => expect(onPrepareFilterTransition).toHaveBeenCalledWith('anchor', undefined))
    await store.deleteTag(10)
    await vi.waitFor(() => expect(onPrepareFilterTransition).toHaveBeenCalledWith('restore', bookmark))

    // Updating captured_at EXIF override refreshes yearFacets quietly.
    appStateYears = [
      { year: 2025, count: 1 },
      { year: 2022, count: 1 },
    ]
    const updated = await store.updateAssetExifOverride(1, {
      field: 'captured_at',
      restore: false,
      hidden: false,
      capturedAtMs: 1640995200000,
    })
    expect(updated).toBe(true)
    await vi.waitFor(() => expect(store.yearFacets()).toHaveLength(2))
  })

  it('summarizes unreadable scan files as transient warn toast and routes real scan errors to errorNotice', async () => {
    let handlers: FolioEventHandlers | undefined

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          queryAssets: async () => [],
          addRootDialog: async () => {
            throw new Error('Cannot add parent folder\n“folio-samples” already includes linked folder “01-lr-ps-png”.')
          },
          subscribeFolioEvents: (h) => {
            handlers = h
            return () => {}
          },
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.wailsConnected()).toBe(true))
    flush()

    // Two-line validation error parses into title + description with persistent=false, and bumps seq on repeat.
    store.addRoot()
    await vi.waitFor(() => expect(store.errorNotice()?.seq).toBe(1))
    expect(store.errorNotice()).toEqual({
      seq: 1,
      title: 'Cannot add parent folder',
      description: '“folio-samples” already includes linked folder “01-lr-ps-png”.',
      persistent: false,
    })
    store.addRoot()
    await vi.waitFor(() => expect(store.errorNotice()?.seq).toBe(2))

    store.dismissError()
    flush()

    const baseSummary = {
      libraryUuid: 'lib-1',
      onlineRoots: 1,
      offlineRoots: 0,
      newAssets: 1,
      relinked: 0,
      updated: 0,
      touched: 0,
      missing: 0,
      canceled: false,
      unreadableFiles: 0,
      unreadableSampleNames: [] as string[],
      errors: [] as string[],
    }

    handlers?.onScanCompleted({
      ...baseSummary,
      unreadableFiles: 1,
      unreadableSampleNames: ['corrupt_bad_header.png'],
    })
    flush()
    expect(store.errorNotice()).toBeNull()
    expect(store.batchNotice()?.tone).toBe('warn')
    expect(store.batchNotice()?.title).toBe('Scan finished with 1 unreadable file')
    expect(store.batchNotice()?.description).toBe('corrupt_bad_header.png')
    expect(store.lastScanOutcome().ok).toBe(false)

    handlers?.onScanCompleted({
      ...baseSummary,
      unreadableFiles: 3,
      unreadableSampleNames: ['corrupt_bad_header.png', 'corrupt_truncated.jpg', 'corrupt_zero_byte.png'],
    })
    flush()
    expect(store.errorNotice()).toBeNull()
    expect(store.batchNotice()?.tone).toBe('warn')
    expect(store.batchNotice()?.title).toBe('Scan finished with 3 unreadable files')
    expect(store.batchNotice()?.description).toBe('corrupt_bad_header.png and 2 more.')

    store.dismissBatchNotice()
    handlers?.onScanCompleted({
      ...baseSummary,
      unreadableFiles: 2,
      unreadableSampleNames: ['corrupt_bad_header.png'],
      errors: ['Permission denied reading “locked.jpg”.', 'Could not read “sub”.'],
    })
    flush()
    expect(store.errorNotice()).toEqual({
      seq: 3,
      title: 'Scan finished with 2 errors',
      description: 'Permission denied reading “locked.jpg”. (+1 more)',
      persistent: true,
    })
    expect(store.batchNotice()).toBeNull()
    expect(store.lastScanOutcome().ok).toBe(false)

    store.dismissError()
    handlers?.onScanCompleted({
      ...baseSummary,
      canceled: true,
      unreadableFiles: 1,
      unreadableSampleNames: ['corrupt_bad_header.png'],
      errors: ['canceled'],
    })
    flush()
    expect(store.errorNotice()).toBeNull()
    expect(store.batchNotice()).toBeNull()
  })

  it('filters cross-folder missing assets via setFilterAssetStatus and selectMissing and prunes relocated entries', async () => {
    const missing1 = { ...makeAsset(1, 1), status: 'missing' }
    const missing2 = { ...makeAsset(2, 2), status: 'missing' }
    const online3 = makeAsset(3, 1)
    const queries: AssetFilterDTO[] = []

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () =>
            makeAppState({
              roots: [makeRoot(1, 'A'), makeRoot(2, 'B')],
              totalOnline: 1,
              totalMissing: 2,
            }),
          queryAssets: async (filter: AssetFilterDTO) => {
            queries.push(filter)
            if (filter.status === 'missing') {
              return filter.rootId > 0 ? [missing1] : [missing1, missing2]
            }
            if (filter.status === 'online') {
              return [online3]
            }
            return [online3, missing1, missing2]
          },
          relocateMissingAssetDialog: async (assetID: number) => ({
            relocated: [{ ...makeAsset(assetID, 1), status: 'online' }],
            unmatchedIds: [],
            state: makeAppState({
              roots: [makeRoot(1, 'A'), makeRoot(2, 'B')],
              totalOnline: 2,
              totalMissing: 1,
            }),
          }),
          subscribeFolioEvents: () => () => {},
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.assets()).toHaveLength(3))

    // Filter to missing across folders via facet setter.
    store.setFilterAssetStatus('missing')
    await vi.waitFor(() => expect(store.assets().map((a) => a.id)).toEqual([1, 2]))
    expect(store.filter().status).toBe('missing')
    expect(store.activeFacetCount()).toBe(1)

    // Switch into a specific root, then use selectMissing() to gather cross-folder missing photos again.
    store.selectRoot(1)
    await vi.waitFor(() => expect(store.selectedRootId()).toBe(1))
    store.selectMissing()
    await vi.waitFor(() => expect(store.selectedRootId()).toBe(0))
    await vi.waitFor(() => expect(store.assets().map((a) => a.id)).toEqual([1, 2]))
    expect(queries[queries.length - 1]).toEqual(expect.objectContaining({ rootId: 0, status: 'missing' }))

    // Relocating a missing asset while filtered to Missing removes it immediately once online.
    await store.relocateMissingAssets([1])
    flush()
    expect(store.assets().map((a) => a.id)).toEqual([2])
  })

  it('manages collections CRUD, B target persistence, reorder rollback, and remove Undo', async () => {
    window.localStorage.clear()
    const a1 = makeAsset(1, 1)
    const a2 = makeAsset(2, 1)
    const a3 = makeAsset(3, 1)
    let colOrder = [a1.id, a2.id, a3.id]
    let rejectNextReorder = false

    const makeCol = (id: number, title: string, ids: number[]): CollectionDTO => ({
      id,
      title,
      description: '',
      coverAssetId: null,
      effectiveCoverAssetId: ids[0] ?? null,
      coverThumbUrl: ids[0] ? `/thumbs/lib-1/asset-${ids[0]}/1/grid` : '',
      coverThumbhash: '',
      itemCount: ids.length,
      createdAt: 100,
      updatedAt: 200,
    })

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () =>
            makeAppState({
              collections: [makeCol(10, 'Print Finals', colOrder)],
              totalOnline: 3,
            }),
          queryAssets: async (filter: AssetFilterDTO) => {
            if (filter.collectionId === 10) {
              const map = new Map([
                [1, a1],
                [2, a2],
                [3, a3],
              ])
              return colOrder.map((id) => map.get(id)).filter((a): a is AssetDTO => a !== undefined)
            }
            return [a1, a2, a3]
          },
          createCollection: async (req) => makeCol(11, req.title, req.initialAssetIds ?? []),
          removeAssetsFromCollection: async (collectionID, assetIDs) => {
            colOrder = colOrder.filter((id) => !assetIDs.includes(id))
            return {
              collection: makeCol(collectionID, 'Print Finals', colOrder),
              removed: assetIDs.map((id, idx) => ({ assetId: id, position: idx, addedAt: 100 })),
              previousCoverId: null,
            }
          },
          restoreCollectionItems: async (req) => {
            for (const item of req.items ?? []) {
              if (!colOrder.includes(item.assetId)) {
                colOrder.splice(item.position, 0, item.assetId)
              }
            }
            return makeCol(req.collectionId, 'Print Finals', colOrder)
          },
          reorderCollectionItems: async (collectionID, orderedAssetIDs) => {
            if (rejectNextReorder) {
              throw new Error('database busy')
            }
            colOrder = [...(orderedAssetIDs ?? [])]
            return makeCol(collectionID, 'Print Finals', colOrder)
          },
          deleteCollection: async () => {},
          subscribeFolioEvents: () => () => {},
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.collections()).toHaveLength(1))

    store.selectCollection(10)
    await vi.waitFor(() => expect(store.selectedCollectionId()).toBe(10))
    await vi.waitFor(() => expect(store.assets().map((a) => a.id)).toEqual([1, 2, 3]))
    expect(store.canReorderActiveCollection()).toBe(true)

    // Reorder succeeds and preserves custom order.
    const ok = await store.reorderActiveCollection([3, 1, 2])
    flush()
    expect(ok).toBe(true)
    expect(store.assets().map((a) => a.id)).toEqual([3, 1, 2])
    expect(store.collections()[0].effectiveCoverAssetId).toBe(3)

    // Failed reorder rolls back to confirmed order and surfaces error notice.
    rejectNextReorder = true
    const failed = await store.reorderActiveCollection([2, 3, 1])
    flush()
    expect(failed).toBe(false)
    expect(store.assets().map((a) => a.id)).toEqual([3, 1, 2])
    expect(store.errorNotice()).not.toBeNull()

    // B target collection persists per library UUID.
    store.setTargetCollection(10)
    flush()
    expect(store.targetCollectionId()).toBe(10)
    expect(window.localStorage.getItem('folio:targetCollection:lib-1')).toBe('10')

    // Remove item emits Undo toast; invoking onUndo restores collection item.
    await store.removeAssetsFromCollection(10, [1])
    flush()
    expect(store.assets().map((a) => a.id)).toEqual([3, 2])
    expect(store.batchNotice()?.onUndo).toBeTypeOf('function')
    store.batchNotice()?.onUndo?.()
    await vi.waitFor(() => expect(store.assets().map((a) => a.id)).toEqual([1, 3, 2]))

    // Deleting target collection clears target and swaps back to All Photos.
    const deleted = await store.deleteCollection(10)
    flush()
    expect(deleted).toBe(true)
    expect(store.targetCollectionId()).toBe(0)
    expect(store.selectedCollectionId()).toBe(0)
  })

  it('does not auto-set the first created collection as quick-add target unless requested', async () => {
    window.localStorage.clear()
    let nextId = 10
    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState({ collections: [], totalOnline: 0 }),
          queryAssets: async () => [],
          createCollection: async (req) => ({
            id: nextId++,
            title: req.title,
            description: req.description,
            coverAssetId: null,
            effectiveCoverAssetId: null,
            coverThumbUrl: '',
            coverThumbhash: '',
            itemCount: 0,
            createdAt: 100,
            updatedAt: 200,
          }),
          subscribeFolioEvents: () => () => {},
        },
      })
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    const stop = store.start()
    disposers.push(stop)
    await vi.waitFor(() => expect(store.wailsConnected()).toBe(true))

    const c1 = await store.createCollection('C1', '')
    flush()
    expect(c1?.id).toBe(10)
    expect(store.targetCollectionId()).toBe(0)
    expect(window.localStorage.getItem('folio:targetCollection:lib-1')).toBeNull()

    const c2 = await store.createCollection('C2', '', { setAsTarget: true })
    flush()
    expect(c2?.id).toBe(11)
    expect(store.targetCollectionId()).toBe(11)
    expect(window.localStorage.getItem('folio:targetCollection:lib-1')).toBe('11')
  })
})
