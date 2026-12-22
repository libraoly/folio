import * as FolioEvents from '@bindings/events'
import * as AssetService from '@bindings/folio/internal/desktop/assetservice'
import * as LibraryService from '@bindings/folio/internal/desktop/libraryservice'
import type {
  AppStateDTO,
  AssetDTO,
  AssetDetailDTO,
  AssetMetadataPatchDTO,
  AssetTriageRestoreEntryDTO,
  BatchAssetTagsRequestDTO,
  BatchAssetTagsResultDTO,
  BatchTriageRequestDTO,
  BatchTriageResultDTO,
  ExifOverridePatchDTO,
  ExifReadOnlyDTO,
  ExifValuesDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  PrewarmStateDTO,
  PurgeMissingResultDTO,
  RelocateMissingResultDTO,
  RootCountDTO,
  RootDTO,
  ScanBatchDTO,
  ScanProgressDTO,
  ScanSummaryDTO,
  SelectionTagStateDTO,
  TagDTO,
  TagDeltaDTO,
  TagRestoreOpDTO,
  TagSummaryDTO,
  ThumbhashBatchDTO,
  ThumbhashProgressDTO,
  ThumbhashStateDTO,
  ThumbhashUpdateDTO,
} from '@bindings/folio/internal/desktop/models'
import * as RootService from '@bindings/folio/internal/desktop/rootservice'
import * as TagService from '@bindings/folio/internal/desktop/tagservice'
import { Events, type CancellablePromise } from '@wailsio/runtime'

export type {
  AppStateDTO,
  AssetDTO,
  AssetDetailDTO,
  AssetMetadataPatchDTO,
  AssetTriageRestoreEntryDTO,
  BatchAssetTagsRequestDTO,
  BatchAssetTagsResultDTO,
  BatchTriageRequestDTO,
  BatchTriageResultDTO,
  ExifOverridePatchDTO,
  ExifReadOnlyDTO,
  ExifValuesDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  PrewarmStateDTO,
  PurgeMissingResultDTO,
  RelocateMissingResultDTO,
  RootCountDTO,
  RootDTO,
  ScanBatchDTO,
  ScanProgressDTO,
  ScanSummaryDTO,
  SelectionTagStateDTO,
  TagDTO,
  TagDeltaDTO,
  TagRestoreOpDTO,
  TagSummaryDTO,
  ThumbhashBatchDTO,
  ThumbhashProgressDTO,
  ThumbhashStateDTO,
  ThumbhashUpdateDTO,
}

export function getAppState(): CancellablePromise<AppStateDTO> {
  return LibraryService.GetAppState()
}

export function listAssets(rootID: number): CancellablePromise<AssetDTO[]> {
  return AssetService.ListAssets(rootID).then((rows) => rows ?? [])
}

export function listAssetsByTag(tagID: number): CancellablePromise<AssetDTO[]> {
  return AssetService.ListAssetsByTag(tagID).then((rows) => rows ?? [])
}

export function getAssetDetail(assetID: number): CancellablePromise<AssetDetailDTO> {
  return AssetService.GetAssetDetail(assetID)
}

export function updateAssetMetadata(assetID: number, patch: AssetMetadataPatchDTO): CancellablePromise<AssetDetailDTO> {
  return AssetService.UpdateAssetMetadata(assetID, patch)
}

export function batchUpdateTriage(req: BatchTriageRequestDTO): CancellablePromise<BatchTriageResultDTO> {
  return AssetService.BatchUpdateTriage(req)
}

export function restoreAssetsTriage(entries: AssetTriageRestoreEntryDTO[]): CancellablePromise<void> {
  return AssetService.RestoreAssetsTriage(entries)
}

export function relocateMissingAssetDialog(assetID: number): CancellablePromise<RelocateMissingResultDTO | null> {
  return AssetService.RelocateMissingAssetDialog(assetID)
}

export function batchRelocateMissingAssetsDialog(
  assetIDs: number[],
): CancellablePromise<RelocateMissingResultDTO | null> {
  return AssetService.BatchRelocateMissingAssetsDialog(assetIDs)
}

export function purgeMissingAssets(assetIDs: number[]): CancellablePromise<PurgeMissingResultDTO> {
  return AssetService.PurgeMissingAssets(assetIDs)
}

export function listTags(): CancellablePromise<TagDTO[]> {
  return TagService.ListTags().then((rows) => rows ?? [])
}

export function createTag(name: string): CancellablePromise<TagDTO> {
  return TagService.CreateTag(name)
}

export function renameTag(tagID: number, name: string): CancellablePromise<TagDTO> {
  return TagService.RenameTag(tagID, name)
}

export function deleteTag(tagID: number): CancellablePromise<void> {
  return TagService.DeleteTag(tagID)
}

export function getSelectionTags(assetIDs: number[]): CancellablePromise<SelectionTagStateDTO[]> {
  return TagService.GetSelectionTags(assetIDs).then((rows) => rows ?? [])
}

export function batchUpdateAssetTags(req: BatchAssetTagsRequestDTO): CancellablePromise<BatchAssetTagsResultDTO> {
  return TagService.BatchUpdateAssetTags(req)
}

export function restoreAssetTags(ops: TagRestoreOpDTO[]): CancellablePromise<TagDTO[]> {
  return TagService.RestoreAssetTags(ops).then((rows) => rows ?? [])
}

export function updateAssetExifOverride(
  assetID: number,
  patch: ExifOverridePatchDTO,
): CancellablePromise<AssetDetailDTO> {
  return AssetService.UpdateAssetExifOverride(assetID, patch)
}

export function switchLibrary(dir: string): CancellablePromise<AppStateDTO> {
  return LibraryService.SwitchLibrary(dir)
}

export function createLibrary(name: string, useCustomDir: boolean): CancellablePromise<AppStateDTO | null> {
  return LibraryService.CreateLibrary(name, useCustomDir)
}

export function openLibraryDialog(): CancellablePromise<AppStateDTO | null> {
  return LibraryService.OpenLibraryDialog()
}

export function addRootDialog(): CancellablePromise<AppStateDTO | null> {
  return RootService.AddRootDialog()
}

export function relocateRootDialog(rootID: number): CancellablePromise<AppStateDTO | null> {
  return RootService.RelocateRootDialog(rootID)
}

export function removeRoot(rootID: number): CancellablePromise<AppStateDTO> {
  return RootService.RemoveRoot(rootID)
}

export function triggerScan(rootIDs: number[] = []): CancellablePromise<void> {
  return RootService.TriggerScan(rootIDs)
}

export function prewarmRootThumbs(rootID: number): CancellablePromise<void> {
  return RootService.PrewarmRootThumbs(rootID)
}

export function cancelPrewarm(): CancellablePromise<void> {
  return RootService.CancelPrewarm()
}

export function purgeThumbCache(): CancellablePromise<void> {
  return LibraryService.PurgeThumbCache()
}

export interface FolioEventHandlers {
  onStateChanged: (libraryUUID?: string) => void
  onScanBatch: (batch?: ScanBatchDTO) => void
  onScanCompleted: (summary?: ScanSummaryDTO) => void
  onPrewarmChanged: (state?: PrewarmStateDTO) => void
  onThumbhashProgress: (state?: ThumbhashStateDTO) => void
  onThumbhashesUpdated: (batch?: ThumbhashBatchDTO) => void
}

export function subscribeFolioEvents(handlers: FolioEventHandlers): () => void {
  const unsubState = Events.On(FolioEvents.FolioStateChanged, (ev) => {
    handlers.onStateChanged(typeof ev.data === 'string' ? ev.data : undefined)
  })
  const unsubBatch = Events.On(FolioEvents.FolioScanBatch, (ev) => {
    handlers.onScanBatch(ev.data ?? undefined)
  })
  const unsubScan = Events.On(FolioEvents.FolioScanCompleted, (ev) => {
    handlers.onScanCompleted(ev.data ?? undefined)
  })
  const unsubPrewarm = Events.On(FolioEvents.FolioPrewarmChanged, (ev) => {
    handlers.onPrewarmChanged(ev.data ?? undefined)
  })
  const unsubThumbhashProgress = Events.On(FolioEvents.FolioThumbhashProgress, (ev) => {
    handlers.onThumbhashProgress(ev.data ?? undefined)
  })
  const unsubThumbhashes = Events.On(FolioEvents.FolioThumbhashesUpdated, (ev) => {
    handlers.onThumbhashesUpdated(ev.data ?? undefined)
  })

  return () => {
    unsubState()
    unsubBatch()
    unsubScan()
    unsubPrewarm()
    unsubThumbhashProgress()
    unsubThumbhashes()
  }
}
