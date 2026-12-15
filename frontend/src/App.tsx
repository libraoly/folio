import { X } from "@lucide/solid";
import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { css } from "styled-system/css";
import { button, toast } from "styled-system/recipes";
import {
  addRootDialog,
  cancelPrewarm,
  createLibrary,
  getAppState,
  isWailsRuntime,
  listAssets,
  openLibraryDialog,
  prewarmRootThumbs,
  purgeThumbCache,
  relocateRootDialog,
  removeRoot,
  subscribeFolioEvents,
  switchLibrary,
  triggerScan,
  type AppStateDTO,
  type AssetDTO,
} from "./api/folio";
import {
  detectIsMacDesktop,
  getDensityShortcutDelta,
  isBadgeToggleShortcut,
  isSidebarToggleShortcut,
  shouldReserveTrafficLights,
  subscribeWindowChrome,
  syncWindowBackground,
  triggerThemeTransition,
} from "./api/windowChrome";
import { CreateLibraryDialog } from "./components/CreateLibraryDialog";
import { EmptyLibraryState } from "./components/EmptyLibraryState";
import { PhotoGrid } from "./components/PhotoGrid";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { WarningBanner } from "./components/WarningBanner";
import { TokenGallery, type AppearanceMode } from "./design-system/TokenGallery";
import { mergeScanBatchAssets, patchAssetThumbhashes } from "./grid/assetMerge";

const COMPACT_SIDEBAR_QUERY = "(max-width: 860px)";

const EMPTY_STATE: AppStateDTO = {
  activeLibrary: { uuid: "", name: "Folio", dir: "", lastOpened: 0, active: true },
  libraries: [],
  roots: [],
  totalOnline: 0,
  totalMissing: 0,
  warnings: [],
  scanning: false,
  scanProgress: { active: false, scanned: 0, total: 0 },
  prewarm: { active: false, completed: 0, total: 0 },
};

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return String(err);
}

export default function App() {
  const [mode, setMode] = createSignal<AppearanceMode>("dark");
  const [showGallery, setShowGallery] = createSignal(
    new URLSearchParams(window.location.search).get("gallery") === "1",
  );
  const [wailsConnected, setWailsConnected] = createSignal(isWailsRuntime());
  const [appState, setAppState] = createSignal<AppStateDTO>(EMPTY_STATE);
  const [assets, setAssets] = createSignal<AssetDTO[]>([]);
  const [selectedRootId, setSelectedRootId] = createSignal(0);
  const [selectedAssetId, setSelectedAssetId] = createSignal<number | null>(null);
  const [targetRowHeight, setTargetRowHeight] = createSignal(220);
  const [showBadges, setShowBadges] = createSignal(false);
  const [thumbEpoch, setThumbEpoch] = createSignal(0);
  const [busy, setBusy] = createSignal(false);
  const [sidebarCollapsed, setSidebarCollapsed] = createSignal(false);
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [isCompact, setIsCompact] = createSignal(
    typeof window !== "undefined" ? window.matchMedia(COMPACT_SIDEBAR_QUERY).matches : false,
  );
  const [isMac, setIsMac] = createSignal(detectIsMacDesktop());
  const [isFullscreen, setIsFullscreen] = createSignal(false);
  const [windowFocused, setWindowFocused] = createSignal(true);
  const [createLibOpen, setCreateLibOpen] = createSignal(false);
  const [warningsDismissed, setWarningsDismissed] = createSignal(false);
  const [gridScrolled, setGridScrolled] = createSignal(false);
  const [topChromeHeight, setTopChromeHeight] = createSignal(44);
  const [errorNotice, setErrorNotice] = createSignal<string | null>(null);
  const errorToast = toast({ tone: "error" });
  let topChromeEl: HTMLDivElement | undefined;

  createEffect(
    () => mode(),
    (current) => {
      document.documentElement.dataset.theme = current;
      syncWindowBackground(current);
    },
  );

  const toggleMode = () => {
    triggerThemeTransition();
    setMode((current) => (current === "dark" ? "light" : "dark"));
  };

  const activeRoots = createMemo(() => appState().roots ?? []);
  const registeredLibraries = createMemo(() => appState().libraries ?? []);
  const activeWarnings = createMemo(() => (warningsDismissed() ? [] : (appState().warnings ?? [])));
  const showTrafficLightInset = createMemo(() =>
    shouldReserveTrafficLights({ isMac: isMac(), isFullscreen: isFullscreen() }),
  );
  const showTopBarSidebarToggle = createMemo(() => isCompact() || sidebarCollapsed());

  const currentViewTitle = createMemo(() => {
    const rid = selectedRootId();
    if (rid === 0) {
      return "All Photos";
    }
    const found = activeRoots().find((r) => r.id === rid);
    return found?.label || "Folder";
  });

  const currentViewScanning = createMemo(() => {
    const rid = selectedRootId();
    if (rid === 0) {
      return appState().scanning;
    }
    return activeRoots().some((r) => r.id === rid && r.scanning);
  });

  let refreshSeq = 0;
  let viewSwitchInFlight = false;

  const refreshData = async (rootID = selectedRootId()) => {
    const seq = ++refreshSeq;
    try {
      const nextState = await getAppState();
      if (seq !== refreshSeq) {
        return;
      }
      setWailsConnected(true);
      const nextRoots = nextState.roots ?? [];
      const resolvedRoot = rootID !== 0 && !nextRoots.some((r) => r.id === rootID) ? 0 : rootID;
      if (resolvedRoot !== selectedRootId()) {
        setSelectedRootId(resolvedRoot);
      }
      setAppState(nextState);
      const nextAssets = await listAssets(resolvedRoot);
      if (seq !== refreshSeq) {
        return;
      }
      setAssets(nextAssets);
    } catch (err) {
      if (seq !== refreshSeq) {
        return;
      }
      if (!isWailsRuntime()) {
        setWailsConnected(false);
        return;
      }
      setErrorNotice(errorMessage(err));
    } finally {
      if (seq === refreshSeq) {
        viewSwitchInFlight = false;
      }
    }
  };

  onSettled(() => {
    void refreshData(0);

    const mediaQuery = window.matchMedia(COMPACT_SIDEBAR_QUERY);
    setIsCompact(mediaQuery.matches);
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsCompact(e.matches);
      if (!e.matches) {
        setDrawerOpen(false);
      }
    };
    mediaQuery.addEventListener("change", handleMediaChange);

    const unsubChrome = subscribeWindowChrome({
      onMacChange: setIsMac,
      onFullscreenChange: setIsFullscreen,
      onFocusChange: setWindowFocused,
    });

    const unsubEvents = subscribeFolioEvents({
      onStateChanged: (libraryUUID) => {
        const activeUUID = appState().activeLibrary.uuid;
        if (activeUUID && libraryUUID && libraryUUID !== activeUUID) {
          return;
        }
        void refreshData(selectedRootId());
      },
      onScanBatch: (batch) => {
        if (!batch) {
          return;
        }
        const activeUUID = appState().activeLibrary.uuid;
        if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
          return;
        }
        const incoming = batch.assets ?? [];
        const missingIds = batch.missingIds ?? [];
        setAssets((prev) => mergeScanBatchAssets(prev, incoming, missingIds, selectedRootId()));
        setAppState((prev) => {
          const countsByRoot = new Map((batch.roots ?? []).map((r) => [r.rootId, r]));
          const prevRoots = prev.roots ?? [];
          let rootsChanged = false;
          const mappedRoots = prevRoots.map((r) => {
            const snap = countsByRoot.get(r.id);
            if (
              !snap ||
              (r.status === snap.status &&
                r.onlineCount === snap.onlineCount &&
                r.missingCount === snap.missingCount)
            ) {
              return r;
            }
            rootsChanged = true;
            return {
              ...r,
              status: snap.status,
              onlineCount: snap.onlineCount,
              missingCount: snap.missingCount,
            };
          });
          return {
            ...prev,
            roots: rootsChanged ? mappedRoots : prevRoots,
            totalOnline: batch.totalOnline,
            totalMissing: batch.totalMissing,
            scanning: true,
            scanProgress: {
              active: true,
              scanned: batch.scanned,
              total: batch.total,
            },
          };
        });
      },
      onScanCompleted: (summary) => {
        const activeUUID = appState().activeLibrary.uuid;
        if (activeUUID && summary?.libraryUuid && summary.libraryUuid !== activeUUID) {
          return;
        }
        if (!summary?.canceled && summary?.errors && summary.errors.length > 0) {
          setErrorNotice(summary.errors[0]);
        }
        void refreshData(selectedRootId());
      },
      onPrewarmChanged: (st) => {
        if (!st) {
          return;
        }
        const activeUUID = appState().activeLibrary.uuid;
        if (activeUUID && st.libraryUuid && st.libraryUuid !== activeUUID) {
          return;
        }
        const activeIds = new Set(st.rootIds ?? []);
        setAppState((prev) => {
          const prevRoots = prev.roots ?? [];
          let rootsChanged = false;
          const mappedRoots = prevRoots.map((r) => {
            const nextPrewarming = st.active && activeIds.has(r.id);
            if (r.prewarming === nextPrewarming) {
              return r;
            }
            rootsChanged = true;
            return {
              ...r,
              prewarming: nextPrewarming,
            };
          });
          return {
            ...prev,
            roots: rootsChanged ? mappedRoots : prevRoots,
            prewarm: {
              active: st.active,
              completed: st.completed,
              total: st.total,
            },
          };
        });
      },
      onThumbhashesUpdated: (batch) => {
        if (!batch?.updates || batch.updates.length === 0 || viewSwitchInFlight) {
          return;
        }
        const activeUUID = appState().activeLibrary.uuid;
        if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
          return;
        }
        const updates = batch.updates;
        setAssets((prev) => patchAssetThumbhashes(prev, updates));
      },
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isSidebarToggleShortcut(e)) {
        e.preventDefault();
        if (isCompact()) {
          setDrawerOpen((prev) => !prev);
        } else {
          setSidebarCollapsed((prev) => !prev);
        }
        return;
      }
      if (isBadgeToggleShortcut(e)) {
        e.preventDefault();
        setShowBadges((prev) => !prev);
        return;
      }
      const densityDelta = getDensityShortcutDelta(e);
      if (densityDelta !== 0) {
        if (document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) {
          return;
        }
        e.preventDefault();
        setTargetRowHeight((prev) => Math.max(140, Math.min(360, prev + densityDelta)));
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    let topChromeObserver: ResizeObserver | undefined;
    if (topChromeEl) {
      if (topChromeEl.offsetHeight > 0) {
        setTopChromeHeight(topChromeEl.offsetHeight);
      }
      if (typeof ResizeObserver !== "undefined") {
        topChromeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const nextH = Math.round(entry.contentRect.height);
            if (nextH > 0) {
              setTopChromeHeight(nextH);
            }
          }
        });
        topChromeObserver.observe(topChromeEl);
      }
    }

    return () => {
      mediaQuery.removeEventListener("change", handleMediaChange);
      unsubChrome();
      unsubEvents();
      window.removeEventListener("keydown", handleKeyDown);
      topChromeObserver?.disconnect();
    };
  });

  const runAction = async (fn: () => Promise<void>) => {
    if (busy()) {
      return;
    }
    setBusy(true);
    setErrorNotice(null);
    try {
      await fn();
    } catch (err) {
      setErrorNotice(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSidebar = () => {
    if (isCompact()) {
      setDrawerOpen((prev) => !prev);
      return;
    }
    setSidebarCollapsed((prev) => !prev);
  };

  const handleSelectRoot = (rootID: number) => {
    viewSwitchInFlight = true;
    setSelectedRootId(rootID);
    setSelectedAssetId(null);
    setGridScrolled(false);
    void refreshData(rootID);
  };

  const handleSwitchLibrary = (dir: string) => {
    void runAction(async () => {
      const next = await switchLibrary(dir);
      const seq = ++refreshSeq;
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      const nextAssets = await listAssets(0);
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleCreateLibrary = async (name: string, useCustomDir: boolean) => {
    await runAction(async () => {
      const next = await createLibrary(name, useCustomDir);
      const seq = ++refreshSeq;
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      setCreateLibOpen(false);
      const nextAssets = await listAssets(0);
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleOpenLibraryDialog = () => {
    void runAction(async () => {
      const next = await openLibraryDialog();
      const seq = ++refreshSeq;
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      const nextAssets = await listAssets(0);
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleAddRoot = () => {
    void runAction(async () => {
      const next = await addRootDialog();
      const seq = ++refreshSeq;
      setAppState(next);
      const nextAssets = await listAssets(selectedRootId());
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleRelocateRoot = (rootID: number) => {
    void runAction(async () => {
      const next = await relocateRootDialog(rootID);
      const seq = ++refreshSeq;
      setAppState(next);
      const nextAssets = await listAssets(selectedRootId());
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleRemoveRoot = async (rootID: number) => {
    await runAction(async () => {
      const next = await removeRoot(rootID);
      const seq = ++refreshSeq;
      const nextRoot = selectedRootId() === rootID ? 0 : selectedRootId();
      setSelectedRootId(nextRoot);
      setSelectedAssetId(null);
      setAppState(next);
      const nextAssets = await listAssets(nextRoot);
      if (seq === refreshSeq) {
        setAssets(nextAssets);
      }
    });
  };

  const handleRescan = (rootIDs: number[] = []) => {
    void runAction(async () => {
      await triggerScan(rootIDs);
    });
  };

  const handlePrewarmRoot = (rootID: number) => {
    void runAction(async () => {
      await prewarmRootThumbs(rootID);
    });
  };

  const handleCancelPrewarm = () => {
    void runAction(async () => {
      await cancelPrewarm();
    });
  };

  const handlePurgeCache = () => {
    void runAction(async () => {
      await purgeThumbCache();
      setThumbEpoch((n) => n + 1);
    });
  };

  return (
    <Show
      when={!showGallery()}
      fallback={
        <TokenGallery
          mode={mode()}
          onToggleMode={toggleMode}
          onBack={() => setShowGallery(false)}
        />
      }
    >
      <div
        class={css({
          h: "screen",
          bg: "bg.canvas",
          color: "fg.default",
          display: "flex",
          flexDirection: "row",
          overflow: "hidden",
        })}
      >
        <Sidebar
          open={drawerOpen()}
          isCompact={isCompact()}
          collapsed={sidebarCollapsed()}
          showTrafficLightInset={showTrafficLightInset()}
          windowFocused={windowFocused()}
          activeLibrary={appState().activeLibrary}
          libraries={registeredLibraries()}
          roots={activeRoots()}
          totalOnline={appState().totalOnline}
          totalMissing={appState().totalMissing}
          selectedRootId={selectedRootId()}
          wailsConnected={wailsConnected()}
          scanning={appState().scanning}
          onClose={() => setDrawerOpen(false)}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          onSwitchLibrary={handleSwitchLibrary}
          onOpenCreateLibrary={() => setCreateLibOpen(true)}
          onOpenLibraryDialog={handleOpenLibraryDialog}
          onPurgeCache={handlePurgeCache}
          onSelectRoot={handleSelectRoot}
          onAddRoot={handleAddRoot}
          onRescanRoot={(id) => handleRescan([id])}
          onPrewarmRoot={handlePrewarmRoot}
          onRelocateRoot={handleRelocateRoot}
          onRemoveRoot={handleRemoveRoot}
        />

        <div
          class={css({
            flex: "1",
            minH: "0",
            minW: "0",
            display: "flex",
            flexDirection: "column",
            position: "relative",
            overflow: "hidden",
          })}
        >
          <div
            ref={(el) => {
              topChromeEl = el;
            }}
            class={css({
              position: "absolute",
              top: "0",
              left: "0",
              right: "0",
              zIndex: "sticky",
              display: "flex",
              flexDirection: "column",
              pointerEvents: "none",
            })}
          >
            <TopBar
              viewTitle={currentViewTitle()}
              photoCount={assets().length}
              scanning={appState().scanning}
              scanProgress={appState().scanProgress}
              prewarm={appState().prewarm}
              hasRoots={activeRoots().length > 0}
              wailsConnected={wailsConnected()}
              mode={mode()}
              scrolled={assets().length > 0 && gridScrolled()}
              showSidebarToggle={showTopBarSidebarToggle()}
              showTrafficLightInset={showTrafficLightInset()}
              windowFocused={windowFocused()}
              onToggleSidebar={handleToggleSidebar}
              onRescanAll={() => handleRescan([])}
              onCancelPrewarm={handleCancelPrewarm}
              onToggleMode={toggleMode}
            />

            <WarningBanner
              warnings={activeWarnings()}
              onDismiss={() => setWarningsDismissed(true)}
            />
          </div>

          <Show
            when={activeRoots().length > 0 || assets().length > 0}
            fallback={
              <EmptyLibraryState
                libraryName={appState().activeLibrary.name}
                wailsConnected={wailsConnected()}
                busy={busy()}
                topInset={topChromeHeight()}
                onAddFolder={handleAddRoot}
              />
            }
          >
            <Show
              when={assets().length > 0}
              fallback={
                <div
                  data-theme-surface="true"
                  style={{ "padding-top": `${topChromeHeight() + 24}px` }}
                  class={css({
                    flex: "1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    p: "6",
                    bg: "bg.canvas",
                    opacity: 1,
                    transitionProperty: "opacity",
                    transitionDuration: "popover",
                    transitionTimingFunction: "out",
                    _starting: {
                      opacity: 0,
                    },
                  })}
                >
                  <p class={css({ textStyle: "body", color: "fg.muted" })}>
                    {currentViewScanning()
                      ? "Scanning folder contents…"
                      : "No indexed photos in this view yet."}
                  </p>
                </div>
              }
            >
              <PhotoGrid
                assets={assets()}
                targetRowHeight={targetRowHeight()}
                selectedAssetId={selectedAssetId()}
                showBadges={showBadges()}
                thumbEpoch={thumbEpoch()}
                sidebarOpenOnDesktop={!isCompact() && !sidebarCollapsed()}
                viewKey={`${appState().activeLibrary.uuid}:${selectedRootId()}`}
                topInset={topChromeHeight()}
                onScrolledChange={setGridScrolled}
                onSelectAsset={setSelectedAssetId}
              />
            </Show>
          </Show>
        </div>

        <CreateLibraryDialog
          open={createLibOpen()}
          busy={busy()}
          onOpenChange={setCreateLibOpen}
          onSubmit={handleCreateLibrary}
        />

        <Show when={errorNotice()}>
          {(msg) => (
            <div role="alert" class={errorToast.root}>
              <span class={errorToast.message}>{msg()}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setErrorNotice(null)}
                class={button({ variant: "ghost", size: "iconXs" })}
              >
                <X size={13} />
              </button>
            </div>
          )}
        </Show>
      </div>
    </Show>
  );
}
