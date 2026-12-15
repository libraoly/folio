import { createRoot, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type {
  AppStateDTO,
  AssetDTO,
  FolioEventHandlers,
  LibraryDTO,
  RootDTO,
} from "@/platform/bindings";
import { createLibraryStore, EMPTY_APP_STATE } from "./library.store";

function makeLib(uuid: string, name: string, dir: string, active = true): LibraryDTO {
  return { uuid, name, dir, lastOpened: 100, active };
}

function makeRoot(id: number, label = "Photos"): RootDTO {
  return {
    id,
    absPath: `/tmp/${label}`,
    label,
    status: "online",
    onlineCount: 1,
    missingCount: 0,
    lastScanAt: 100,
    scanning: false,
    prewarming: false,
  };
}

function makeAsset(id: number, rootId = 1, thumbhash = ""): AssetDTO {
  return {
    id,
    uuid: `asset-${id}`,
    rev: 1,
    rootId,
    relPath: `img_${id}.jpg`,
    filename: `img_${id}.jpg`,
    status: "online",
    format: "jpeg",
    width: 3000,
    height: 2000,
    thumbhash,
    rating: 0,
    pickStatus: "none",
    capturedAt: 1700000000 + id,
    thumbUrl: `/thumbs/lib-1/asset-${id}/1/grid`,
  };
}

function makeAppState(overrides: Partial<AppStateDTO> = {}): AppStateDTO {
  return {
    ...EMPTY_APP_STATE,
    activeLibrary: makeLib("lib-1", "Default", "/tmp/default", true),
    libraries: [makeLib("lib-1", "Default", "/tmp/default", true)],
    roots: [makeRoot(1)],
    totalOnline: 1,
    ...overrides,
  };
}

describe("createLibraryStore", () => {
  const disposers: Array<() => void> = [];

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
  });

  it("buffers scan batches, thumbhashes, and prewarm events arriving during an in-flight snapshot", async () => {
    let handlers: FolioEventHandlers | undefined;
    let resolveList!: (assets: AssetDTO[]) => void;

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          listAssets: () =>
            new Promise<AssetDTO[]>((resolve) => {
              resolveList = resolve;
            }),
          subscribeFolioEvents: (h) => {
            handlers = h;
            return () => {};
          },
        },
      });
      return { store: s, cleanup: dispose };
    });
    disposers.push(cleanup);

    const stop = store.start();
    disposers.push(stop);

    await vi.waitFor(() => expect(resolveList).toBeDefined());

    handlers?.onScanBatch({
      libraryUuid: "lib-1",
      assets: [makeAsset(2, 1)],
      missingIds: [],
      scanned: 2,
      total: 2,
      roots: [{ rootId: 1, status: "online", onlineCount: 2, missingCount: 0 }],
      totalOnline: 2,
      totalMissing: 0,
    });
    handlers?.onThumbhashesUpdated({
      libraryUuid: "lib-1",
      updates: [{ id: 1, thumbhash: "hash-1" }],
    });
    handlers?.onPrewarmChanged({
      libraryUuid: "lib-1",
      active: true,
      completed: 1,
      total: 2,
      rootIds: [1],
    });

    resolveList([makeAsset(1, 1)]);
    await vi.waitFor(() => expect(store.assets()).toHaveLength(2));
    flush();

    expect(store.wailsConnected()).toBe(true);
    expect(store.assets().find((a) => a.id === 1)?.thumbhash).toBe("hash-1");
    expect(store.prewarm()).toEqual({ active: true, completed: 1, total: 2 });
    expect(store.activeRoots()[0].prewarming).toBe(true);
  });

  it("resets view state on library switch and captures RPC errors", async () => {
    const onViewWillChange = vi.fn();
    const onViewReset = vi.fn();

    const { store, cleanup } = createRoot((dispose) => {
      const s = createLibraryStore({
        api: {
          isWailsRuntime: () => true,
          getAppState: async () => makeAppState(),
          listAssets: async () => [makeAsset(1, 1)],
          switchLibrary: async () =>
            makeAppState({
              activeLibrary: makeLib("lib-2", "Second", "/tmp/second", true),
              libraries: [
                makeLib("lib-1", "Default", "/tmp/default", false),
                makeLib("lib-2", "Second", "/tmp/second", true),
              ],
              roots: [],
              totalOnline: 0,
            }),
          createLibrary: async () => {
            throw new Error("name exists");
          },
          subscribeFolioEvents: () => () => {},
        },
        onViewWillChange,
        onViewReset,
      });
      return { store: s, cleanup: dispose };
    });
    disposers.push(cleanup);

    store.selectRoot(1);
    flush();
    expect(store.selectedRootId()).toBe(1);
    expect(onViewWillChange).toHaveBeenCalledTimes(1);
    expect(onViewReset).toHaveBeenCalledTimes(1);

    store.switchLibrary("/tmp/second");
    await vi.waitFor(() => expect(store.activeLibrary().uuid).toBe("lib-2"));
    flush();

    expect(store.selectedRootId()).toBe(0);
    expect(onViewReset).toHaveBeenCalledTimes(2);

    const ok = await store.createLibrary("Duplicate", false);
    flush();
    expect(ok).toBe(false);
    expect(store.errorNotice()).toBe("name exists");
    store.dismissError();
    flush();
    expect(store.errorNotice()).toBeNull();
  });
});
