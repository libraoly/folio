import { getMessages, type AppLocale } from '@/lib/i18n'
import type {
  AppStateDTO,
  AssetDTO,
  ExportProgressDTO,
  ExportSummaryDTO,
  FolioEventHandlers,
  ScanProgressDTO,
  ThumbhashProgressDTO,
} from '@/platform/bindings'
import { mergeScanBatchAssets } from './asset-merge'

export interface ScanOutcomeState {
  seq: number
  libraryUuid: string
  ok: boolean
}

export interface ExportOutcomeState {
  seq: number
  libraryUuid: string
  ok: boolean
}

export interface ScanNoticeContent {
  title: string
  description?: string
}

export function formatScanErrorNotice(errors: readonly string[], locale: AppLocale = 'en'): ScanNoticeContent {
  const m = getMessages(locale)
  const first = errors[0]?.trim() || m.notices.scanErrorFallback
  if (errors.length <= 1) {
    return { title: m.notices.scanErrorSingle, description: first }
  }
  return {
    title: m.notices.scanErrorMultiple(errors.length),
    description: m.notices.scanErrorMore(first, errors.length - 1),
  }
}

export function formatScanUnreadableNotice(
  count: number,
  sampleNames?: readonly string[] | null,
  locale: AppLocale = 'en',
): ScanNoticeContent {
  const m = getMessages(locale)
  const first = sampleNames?.find((name) => Boolean(name?.trim()))?.trim()
  if (count <= 1) {
    return {
      title: m.notices.scanUnreadableSingle,
      description: first,
    }
  }
  return {
    title: m.notices.scanUnreadableMultiple(count),
    description: first ? m.notices.scanUnreadableMore(first, count - 1) : undefined,
  }
}

export interface LibraryEventDeps {
  subscribeFolioEvents: (handlers: FolioEventHandlers) => () => void
  getActiveLibraryUUID: () => string
  getFilterRootId: () => number
  getLocale?: () => AppLocale
  isRestrictedView: () => boolean
  isOrderPreserved?: () => boolean
  setAssets: (updater: (prev: AssetDTO[]) => AssetDTO[]) => void
  setScanProgress: (progress: ScanProgressDTO) => void
  setAppState: (updater: (prev: AppStateDTO) => AppStateDTO) => void
  setThumbhashProgress: (progress: ThumbhashProgressDTO) => void
  setExportProgress: (progress: ExportProgressDTO) => void
  setThumbhashById: (fn: (draft: Record<number, string>) => void) => void
  setLastScanOutcome: (updater: (prev: ScanOutcomeState) => ScanOutcomeState) => void
  setLastExportOutcome: (updater: (prev: ExportOutcomeState) => ExportOutcomeState) => void
  reportScanError: (notice: ScanNoticeContent) => void
  emitScanWarning: (notice: ScanNoticeContent) => void
  onExportSummary?: (summary: ExportSummaryDTO) => void
  onOpenSettings?: (section?: string) => void
  onMenuAction?: (action?: string) => void
  onFilesDropped?: (paths?: string[]) => void
  bumpRetryFailedEpoch: () => void
  handleIncomingScanAssets: (incoming: readonly AssetDTO[]) => void
  snapshot: {
    refreshData: () => Promise<void>
    applyPrewarmUpdate: (
      active: boolean,
      manual: boolean,
      completed: number,
      total: number,
      rootIds: readonly number[],
    ) => void
    isSnapshotInFlight: () => boolean
    isMutatingSnapshotInFlight: () => boolean
    markPendingExternalRefresh: () => void
    bufferScanBatch: (batch: { libraryUuid: string; assets: AssetDTO[]; missingIds: number[] }) => void
    bufferPrewarm: (state: {
      libraryUuid: string
      active: boolean
      manual: boolean
      completed: number
      total: number
      rootIds: number[]
    }) => void
    bufferThumbhashProgress: (state: { libraryUuid: string; active: boolean; completed: number; total: number }) => void
    bufferExportProgress: (state: ExportProgressDTO) => void
    bufferThumbhashes: (batch: { libraryUuid: string; updates: Array<{ id: number; thumbhash: string }> }) => void
  }
}

export function subscribeLibraryEvents(deps: LibraryEventDeps): () => void {
  const { snapshot } = deps

  return deps.subscribeFolioEvents({
    onStateChanged: (libraryUUID) => {
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && libraryUUID && libraryUUID !== activeUUID) {
        return
      }
      if (snapshot.isMutatingSnapshotInFlight()) {
        snapshot.markPendingExternalRefresh()
        return
      }
      void snapshot.refreshData()
    },
    onScanBatch: (batch) => {
      if (!batch) {
        return
      }
      const incoming = batch.assets ?? []
      const missingIds = batch.missingIds ?? []
      if (snapshot.isSnapshotInFlight()) {
        snapshot.bufferScanBatch({
          libraryUuid: batch.libraryUuid,
          assets: incoming,
          missingIds,
        })
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
        return
      }
      if (incoming.length > 0) {
        deps.setThumbhashById((draft) => {
          for (const asset of incoming) {
            if (draft[asset.id] !== undefined) {
              delete draft[asset.id]
            }
          }
        })
        deps.handleIncomingScanAssets(incoming)
      }
      deps.setAssets((prev) =>
        mergeScanBatchAssets(
          prev,
          incoming,
          missingIds,
          deps.getFilterRootId(),
          deps.isRestrictedView(),
          Boolean(deps.isOrderPreserved?.()),
        ),
      )
      deps.setScanProgress({ active: true, scanned: batch.scanned, total: batch.total })
      deps.setAppState((prev) => {
        const countsByRoot = new Map((batch.roots ?? []).map((r) => [r.rootId, r]))
        const prevRoots = prev.roots ?? []
        let rootsChanged = false
        const mappedRoots = prevRoots.map((r) => {
          const snap = countsByRoot.get(r.id)
          if (
            !snap ||
            (r.status === snap.status && r.onlineCount === snap.onlineCount && r.missingCount === snap.missingCount)
          ) {
            return r
          }
          rootsChanged = true
          return {
            ...r,
            status: snap.status,
            onlineCount: snap.onlineCount,
            missingCount: snap.missingCount,
          }
        })
        if (
          !rootsChanged &&
          prev.totalOnline === batch.totalOnline &&
          prev.totalMissing === batch.totalMissing &&
          prev.scanning
        ) {
          return prev
        }
        return {
          ...prev,
          roots: rootsChanged ? mappedRoots : prevRoots,
          totalOnline: batch.totalOnline,
          totalMissing: batch.totalMissing,
          scanning: true,
        }
      })
    },
    onScanCompleted: (summary) => {
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && summary?.libraryUuid && summary.libraryUuid !== activeUUID) {
        return
      }
      const errorList = summary?.errors ?? []
      const unreadableCount = summary?.unreadableFiles ?? 0
      const ok = !summary?.canceled && errorList.length === 0 && unreadableCount === 0
      deps.setLastScanOutcome((prev) => ({
        seq: prev.seq + 1,
        libraryUuid: summary?.libraryUuid || activeUUID,
        ok,
      }))
      if (!summary?.canceled) {
        const locale = deps.getLocale?.() ?? 'en'
        if (errorList.length > 0) {
          deps.reportScanError(formatScanErrorNotice(errorList, locale))
        } else if (unreadableCount > 0) {
          deps.emitScanWarning(formatScanUnreadableNotice(unreadableCount, summary?.unreadableSampleNames, locale))
        }
      }
      if (
        !summary?.canceled &&
        ((summary?.touched ?? 0) > 0 || (summary?.relinked ?? 0) > 0 || (summary?.onlineRoots ?? 0) > 0)
      ) {
        deps.bumpRetryFailedEpoch()
      }
      if (snapshot.isMutatingSnapshotInFlight()) {
        snapshot.markPendingExternalRefresh()
        return
      }
      void snapshot.refreshData()
    },
    onPrewarmChanged: (st) => {
      if (!st) {
        return
      }
      if (snapshot.isSnapshotInFlight()) {
        snapshot.bufferPrewarm({
          libraryUuid: st.libraryUuid,
          active: st.active,
          manual: Boolean(st.manual),
          completed: st.completed,
          total: st.total,
          rootIds: st.rootIds ?? [],
        })
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && st.libraryUuid && st.libraryUuid !== activeUUID) {
        return
      }
      snapshot.applyPrewarmUpdate(st.active, Boolean(st.manual), st.completed, st.total, st.rootIds ?? [])
    },
    onThumbhashProgress: (st) => {
      if (!st) {
        return
      }
      if (snapshot.isSnapshotInFlight()) {
        snapshot.bufferThumbhashProgress({
          libraryUuid: st.libraryUuid,
          active: st.active,
          completed: st.completed,
          total: st.total,
        })
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && st.libraryUuid && st.libraryUuid !== activeUUID) {
        return
      }
      deps.setThumbhashProgress({ active: st.active, completed: st.completed, total: st.total })
    },
    onThumbhashesUpdated: (batch) => {
      if (!batch?.updates || batch.updates.length === 0) {
        return
      }
      if (snapshot.isSnapshotInFlight()) {
        snapshot.bufferThumbhashes({
          libraryUuid: batch.libraryUuid,
          updates: batch.updates,
        })
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
        return
      }
      const updates = batch.updates
      deps.setThumbhashById((draft) => {
        for (const u of updates) {
          if (u.thumbhash && draft[u.id] !== u.thumbhash) {
            draft[u.id] = u.thumbhash
          }
        }
      })
    },
    onExportProgress: (progress) => {
      if (!progress) {
        return
      }
      if (snapshot.isSnapshotInFlight()) {
        snapshot.bufferExportProgress(progress)
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (activeUUID && progress.libraryUuid && progress.libraryUuid !== activeUUID) {
        return
      }
      deps.setExportProgress(progress)
    },
    onExportCompleted: (summary) => {
      if (!summary) {
        return
      }
      const activeUUID = deps.getActiveLibraryUUID()
      if (!activeUUID || !summary.libraryUuid || summary.libraryUuid === activeUUID) {
        deps.setExportProgress({
          libraryUuid: activeUUID || summary.libraryUuid,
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
        })
      }
      deps.setLastExportOutcome((prev) => ({
        seq: prev.seq + 1,
        libraryUuid: summary.libraryUuid || activeUUID,
        ok: !summary.canceled && summary.failed === 0,
      }))
      deps.onExportSummary?.(summary)
    },
    onOpenSettings: (section) => {
      deps.onOpenSettings?.(section)
    },
    onMenuAction: (action) => {
      deps.onMenuAction?.(action)
    },
    onFilesDropped: (paths) => {
      deps.onFilesDropped?.(paths)
    },
  })
}
