import { Events } from "@wailsio/runtime";
import * as FolioBindings from "../../bindings/folio/cmd/folio/folioservice";
import type {
  AppStateDTO,
  AssetDTO,
  LibraryDTO,
  RootDTO,
} from "../../bindings/folio/cmd/folio/models";

export type { AppStateDTO, AssetDTO, LibraryDTO, RootDTO };

export interface ScanSummaryDTO {
  libraryUuid: string;
  onlineRoots: number;
  offlineRoots: number;
  newAssets: number;
  relinked: number;
  updated: number;
  touched: number;
  missing: number;
  thumbsGenerated: number;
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

export async function purgeThumbCache(): Promise<void> {
  await FolioBindings.PurgeThumbCache();
}

export function subscribeFolioEvents(handlers: {
  onStateChanged: (libraryUUID?: string) => void;
  onThumbsUpdated: (libraryUUID?: string) => void;
  onScanCompleted: (summary?: ScanSummaryDTO) => void;
}): () => void {
  const unsubState = Events.On("folio:state-changed", (ev) => {
    handlers.onStateChanged(typeof ev.data === "string" ? ev.data : undefined);
  });
  const unsubThumbs = Events.On("folio:thumbs-updated", (ev) => {
    handlers.onThumbsUpdated(typeof ev.data === "string" ? ev.data : undefined);
  });
  const unsubScan = Events.On("folio:scan-completed", (ev) => {
    handlers.onScanCompleted((ev.data as ScanSummaryDTO | undefined) ?? undefined);
  });

  return () => {
    unsubState();
    unsubThumbs();
    unsubScan();
  };
}
