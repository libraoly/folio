import * as FolioEvents from "@bindings/events";
import * as AssetService from "@bindings/folio/internal/desktop/assetservice";
import * as LibraryService from "@bindings/folio/internal/desktop/libraryservice";
import type {
  AppStateDTO,
  AssetDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  PrewarmStateDTO,
  RootCountDTO,
  RootDTO,
  ScanBatchDTO,
  ScanProgressDTO,
  ScanSummaryDTO,
  ThumbhashBatchDTO,
  ThumbhashUpdateDTO,
} from "@bindings/folio/internal/desktop/models";
import * as RootService from "@bindings/folio/internal/desktop/rootservice";
import { Events } from "@wailsio/runtime";

export type {
  AppStateDTO,
  AssetDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  PrewarmStateDTO,
  RootCountDTO,
  RootDTO,
  ScanBatchDTO,
  ScanProgressDTO,
  ScanSummaryDTO,
  ThumbhashBatchDTO,
  ThumbhashUpdateDTO,
};

export async function getAppState(): Promise<AppStateDTO> {
  return await LibraryService.GetAppState();
}

export async function listAssets(rootID: number): Promise<AssetDTO[]> {
  const rows = await AssetService.ListAssets(rootID);
  return rows ?? [];
}

export async function switchLibrary(dir: string): Promise<AppStateDTO> {
  return await LibraryService.SwitchLibrary(dir);
}

export async function createLibrary(name: string, useCustomDir: boolean): Promise<AppStateDTO> {
  return await LibraryService.CreateLibrary(name, useCustomDir);
}

export async function openLibraryDialog(): Promise<AppStateDTO> {
  return await LibraryService.OpenLibraryDialog();
}

export async function addRootDialog(): Promise<AppStateDTO> {
  return await RootService.AddRootDialog();
}

export async function relocateRootDialog(rootID: number): Promise<AppStateDTO> {
  return await RootService.RelocateRootDialog(rootID);
}

export async function removeRoot(rootID: number): Promise<AppStateDTO> {
  return await RootService.RemoveRoot(rootID);
}

export async function triggerScan(rootIDs: number[] = []): Promise<void> {
  await RootService.TriggerScan(rootIDs);
}

export async function prewarmRootThumbs(rootID: number): Promise<void> {
  await RootService.PrewarmRootThumbs(rootID);
}

export async function cancelPrewarm(): Promise<void> {
  await RootService.CancelPrewarm();
}

export async function purgeThumbCache(): Promise<void> {
  await LibraryService.PurgeThumbCache();
}

export interface FolioEventHandlers {
  onStateChanged: (libraryUUID?: string) => void;
  onScanBatch: (batch?: ScanBatchDTO) => void;
  onScanCompleted: (summary?: ScanSummaryDTO) => void;
  onPrewarmChanged: (state?: PrewarmStateDTO) => void;
  onThumbhashesUpdated: (batch?: ThumbhashBatchDTO) => void;
}

export function subscribeFolioEvents(handlers: FolioEventHandlers): () => void {
  const unsubState = Events.On(FolioEvents.FolioStateChanged, (ev) => {
    handlers.onStateChanged(typeof ev.data === "string" ? ev.data : undefined);
  });
  const unsubBatch = Events.On(FolioEvents.FolioScanBatch, (ev) => {
    handlers.onScanBatch(ev.data ?? undefined);
  });
  const unsubScan = Events.On(FolioEvents.FolioScanCompleted, (ev) => {
    handlers.onScanCompleted(ev.data ?? undefined);
  });
  const unsubPrewarm = Events.On(FolioEvents.FolioPrewarmChanged, (ev) => {
    handlers.onPrewarmChanged(ev.data ?? undefined);
  });
  const unsubThumbhashes = Events.On(FolioEvents.FolioThumbhashesUpdated, (ev) => {
    handlers.onThumbhashesUpdated(ev.data ?? undefined);
  });

  return () => {
    unsubState();
    unsubBatch();
    unsubScan();
    unsubPrewarm();
    unsubThumbhashes();
  };
}
