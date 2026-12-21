import { createRoot, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type { AppStateDTO, AssetDTO, FolioEventHandlers, LibraryDTO, RootDTO } from '@/platform/bindings'
import { createLibraryStore, EMPTY_APP_STATE } from './library.store'

function makeLib(uuid: string, name: string, dir: string, active = true): LibraryDTO {
  return { uuid, name, dir, lastOpened: 100, active }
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
          listAssets: () =>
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
          listAssets: async () => [makeAsset(1, 1)],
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
          listAssets: async () => [makeAsset(1, 1)],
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
    expect(store.errorNotice()).toBe('name exists')
    store.dismissError()
    flush()
    expect(store.errorNotice()).toBeNull()
  })

  it('protects against same-tick re-entrancy on selectRoot and createLibrary', async () => {
    const listAssets = vi.fn(async (rootId: number) => [makeAsset(rootId + 1, rootId)])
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
          listAssets,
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
    await vi.waitFor(() => expect(listAssets).toHaveBeenCalledWith(0))
    expect(store.selectedRootId()).toBe(0)

    // Same-tick duplicate createLibrary must invoke the RPC only once.
    const [ok1, ok2] = await Promise.all([store.createLibrary('A', false), store.createLibrary('B', false)])
    expect(ok1).toBe(true)
    expect(ok2).toBe(false)
    expect(createLibraryApi).toHaveBeenCalledTimes(1)
  })

  it('treats canceled pickers (null) as no-ops without triggering view reset or listAssets', async () => {
    const onViewWillChange = vi.fn()
    const onViewReset = vi.fn()
    const listAssets = vi.fn(async () => [makeAsset(1, 1)])

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          listAssets,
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
    expect(listAssets).not.toHaveBeenCalled()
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
          listAssets: async () => [],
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
    expect(store.errorNotice()).toBe('remove failed')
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
          listAssets: async (rootId: number) => {
            if (failNextList) {
              throw new Error(`list failed for ${rootId}`)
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
    await store.refreshData(0)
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
          listAssets: async () => [base],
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
    await vi.waitFor(() => expect(store.errorNotice()).toBe('sqlite busy'))
    flush()
    expect(store.assets()[0].rating).toBe(5)
  })
})
