import { Events } from "@wailsio/runtime";
import * as FolioBindings from "../../bindings/folio/cmd/folio/folioservice";
import type {
  AppStateDTO,
  AssetDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  RootDTO,
  ScanProgressDTO,
} from "../../bindings/folio/cmd/folio/models";

export type { AppStateDTO, AssetDTO, LibraryDTO, PrewarmProgressDTO, RootDTO, ScanProgressDTO };

export interface RootCountDTO {
  rootId: number;
  status: string;
  onlineCount: number;
  missingCount: number;
}

export interface ScanBatchDTO {
  libraryUuid: string;
  assets: AssetDTO[] | null;
  missingIds: number[] | null;
  scanned: number;
  total: number;
  roots: RootCountDTO[] | null;
  totalOnline: number;
  totalMissing: number;
}

export interface PrewarmStateDTO {
  libraryUuid: string;
  active: boolean;
  completed: number;
  total: number;
  rootIds: number[] | null;
}

export interface ThumbhashUpdateDTO {
  id: number;
  thumbhash: string;
}

export interface ThumbhashBatchDTO {
  libraryUuid: string;
  updates: ThumbhashUpdateDTO[] | null;
}

export interface ScanSummaryDTO {
  libraryUuid: string;
  onlineRoots: number;
  offlineRoots: number;
  newAssets: number;
  relinked: number;
  updated: number;
  touched: number;
  missing: number;
  canceled: boolean;
  errors: string[] | null;
}

export function isWailsRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const win = window as unknown as { _wails?: unknown; wails?: unknown };
  return Boolean(win._wails || win.wails || window.location.protocol === "wails:");
}

export async function getAppState(): Promise<AppStateDTO> {
  return await FolioBindings.GetAppState();
}

export async function listAssets(rootID: number): Promise<AssetDTO[]> {
  const rows = await FolioBindings.ListAssets(rootID);
  return rows ?? [];
}

export async function switchLibrary(dir: string): Promise<AppStateDTO> {
  return await FolioBindings.SwitchLibrary(dir);
}

export async function createLibrary(name: string, useCustomDir: boolean): Promise<AppStateDTO> {
  return await FolioBindings.CreateLibrary(name, useCustomDir);
}

export async function openLibraryDialog(): Promise<AppStateDTO> {
  return await FolioBindings.OpenLibraryDialog();
}

export async function addRootDialog(): Promise<AppStateDTO> {
  return await FolioBindings.AddRootDialog();
}

export async function relocateRootDialog(rootID: number): Promise<AppStateDTO> {
  return await FolioBindings.RelocateRootDialog(rootID);
}

export async function removeRoot(rootID: number): Promise<AppStateDTO> {
  return await FolioBindings.RemoveRoot(rootID);
}

export async function triggerScan(rootIDs: number[] = []): Promise<void> {
  await FolioBindings.TriggerScan(rootIDs);
}

export async function prewarmRootThumbs(rootID: number): Promise<void> {
  await FolioBindings.PrewarmRootThumbs(rootID);
}

export async function cancelPrewarm(): Promise<void> {
  await FolioBindings.CancelPrewarm();
}

export async function purgeThumbCache(): Promise<void> {
  await FolioBindings.PurgeThumbCache();
}

export function subscribeFolioEvents(handlers: {
  onStateChanged: (libraryUUID?: string) => void;
  onScanBatch: (batch?: ScanBatchDTO) => void;
  onScanCompleted: (summary?: ScanSummaryDTO) => void;
  onPrewarmChanged: (state?: PrewarmStateDTO) => void;
  onThumbhashesUpdated: (batch?: ThumbhashBatchDTO) => void;
}): () => void {
  const unsubState = Events.On("folio:state-changed", (ev) => {
    handlers.onStateChanged(typeof ev.data === "string" ? ev.data : undefined);
  });
  const unsubBatch = Events.On("folio:scan-batch", (ev) => {
    handlers.onScanBatch((ev.data as ScanBatchDTO | undefined) ?? undefined);
  });
  const unsubScan = Events.On("folio:scan-completed", (ev) => {
    handlers.onScanCompleted((ev.data as ScanSummaryDTO | undefined) ?? undefined);
  });
  const unsubPrewarm = Events.On("folio:prewarm-changed", (ev) => {
    handlers.onPrewarmChanged((ev.data as PrewarmStateDTO | undefined) ?? undefined);
  });
  const unsubThumbhashes = Events.On("folio:thumbhashes-updated", (ev) => {
    handlers.onThumbhashesUpdated((ev.data as ThumbhashBatchDTO | undefined) ?? undefined);
  });

  return () => {
    unsubState();
    unsubBatch();
    unsubScan();
    unsubPrewarm();
    unsubThumbhashes();
  };
}
