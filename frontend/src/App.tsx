import { X } from "@lucide/solid";
import { createEffect, createMemo, createSignal, onSettled, Show } from "solid-js";
import { css } from "styled-system/css";
import {
  addRootDialog,
  createLibrary,
  getAppState,
  isWailsRuntime,
  listAssets,
  openLibraryDialog,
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
  isBadgeToggleShortcut,
  isSidebarToggleShortcut,
  shouldReserveTrafficLights,
  subscribeWindowChrome,
  syncWindowBackground,
} from "./api/windowChrome";
import { CreateLibraryDialog } from "./components/CreateLibraryDialog";
import { EmptyLibraryState } from "./components/EmptyLibraryState";
import { PhotoGrid } from "./components/PhotoGrid";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { WarningBanner } from "./components/WarningBanner";
import { TokenGallery, type AppearanceMode } from "./design-system/TokenGallery";

const COMPACT_SIDEBAR_QUERY = "(max-width: 860px)";

const EMPTY_STATE: AppStateDTO = {
  activeLibrary: { uuid: "", name: "Folio", dir: "", lastOpened: 0, active: true },
  libraries: [],
  roots: [],
  totalOnline: 0,
  totalMissing: 0,
  warnings: [],
  scanning: false,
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
  const [showBadges, setShowBadges] = createSignal(true);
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
  const [errorNotice, setErrorNotice] = createSignal<string | null>(null);

  createEffect(
    () => mode(),
    (current) => {
      document.documentElement.dataset.theme = current;
      syncWindowBackground(current);
    },
  );

  const toggleMode = () => setMode((current) => (current === "dark" ? "light" : "dark"));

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

  const refreshData = async (rootID = selectedRootId()) => {
    try {
      const nextState = await getAppState();
      setWailsConnected(true);
      const nextRoots = nextState.roots ?? [];
      const resolvedRoot = rootID !== 0 && !nextRoots.some((r) => r.id === rootID) ? 0 : rootID;
      if (resolvedRoot !== selectedRootId()) {
        setSelectedRootId(resolvedRoot);
      }
      setAppState(nextState);
      const nextAssets = await listAssets(resolvedRoot);
      setAssets(nextAssets);
    } catch (err) {
      if (!isWailsRuntime()) {
        setWailsConnected(false);
        return;
      }
      setErrorNotice(errorMessage(err));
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

    let thumbRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubEvents = subscribeFolioEvents({
      onStateChanged: () => {
        void refreshData(selectedRootId());
      },
      onThumbsUpdated: () => {
        if (thumbRefreshTimer !== undefined) {
          clearTimeout(thumbRefreshTimer);
        }
        thumbRefreshTimer = setTimeout(() => {
          setThumbEpoch((n) => n + 1);
          void refreshData(selectedRootId());
        }, 120);
      },
      onScanCompleted: (summary) => {
        setThumbEpoch((n) => n + 1);
        if (summary?.errors && summary.errors.length > 0) {
          setErrorNotice(summary.errors[0]);
        }
        void refreshData(selectedRootId());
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
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      if (thumbRefreshTimer !== undefined) {
        clearTimeout(thumbRefreshTimer);
      }
      mediaQuery.removeEventListener("change", handleMediaChange);
      unsubChrome();
      unsubEvents();
      window.removeEventListener("keydown", handleKeyDown);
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
    setSelectedRootId(rootID);
    setSelectedAssetId(null);
    void refreshData(rootID);
  };

  const handleSwitchLibrary = (dir: string) => {
    void runAction(async () => {
      const next = await switchLibrary(dir);
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      setAssets(await listAssets(0));
    });
  };

  const handleCreateLibrary = async (name: string, useCustomDir: boolean) => {
    await runAction(async () => {
      const next = await createLibrary(name, useCustomDir);
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      setCreateLibOpen(false);
      setAssets(await listAssets(0));
    });
  };

  const handleOpenLibraryDialog = () => {
    void runAction(async () => {
      const next = await openLibraryDialog();
      setAppState(next);
      setSelectedRootId(0);
      setSelectedAssetId(null);
      setWarningsDismissed(false);
      setAssets(await listAssets(0));
    });
  };

  const handleAddRoot = () => {
    void runAction(async () => {
      const next = await addRootDialog();
      setAppState(next);
      setAssets(await listAssets(selectedRootId()));
    });
  };

  const handleRelocateRoot = (rootID: number) => {
    void runAction(async () => {
      const next = await relocateRootDialog(rootID);
      setAppState(next);
      setAssets(await listAssets(selectedRootId()));
    });
  };

  const handleRemoveRoot = async (rootID: number) => {
    await runAction(async () => {
      const next = await removeRoot(rootID);
      const nextRoot = selectedRootId() === rootID ? 0 : selectedRootId();
      setSelectedRootId(nextRoot);
      setSelectedAssetId(null);
      setAppState(next);
      setAssets(await listAssets(nextRoot));
    });
  };

  const handleRescan = (rootIDs: number[] = []) => {
    void runAction(async () => {
      await triggerScan(rootIDs);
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
          })}
        >
          <TopBar
            viewTitle={currentViewTitle()}
            photoCount={assets().length}
            scanning={appState().scanning}
            hasRoots={activeRoots().length > 0}
            wailsConnected={wailsConnected()}
            targetRowHeight={targetRowHeight()}
            mode={mode()}
            showSidebarToggle={showTopBarSidebarToggle()}
            showTrafficLightInset={showTrafficLightInset()}
            windowFocused={windowFocused()}
            onToggleSidebar={handleToggleSidebar}
            onRescanAll={() => handleRescan([])}
            onChangeRowHeight={setTargetRowHeight}
            onToggleMode={toggleMode}
          />

          <WarningBanner warnings={activeWarnings()} onDismiss={() => setWarningsDismissed(true)} />

          <Show
            when={activeRoots().length > 0 || assets().length > 0}
            fallback={
              <EmptyLibraryState
                libraryName={appState().activeLibrary.name}
                wailsConnected={wailsConnected()}
                busy={busy()}
                onAddFolder={handleAddRoot}
              />
            }
          >
            <Show
              when={assets().length > 0}
              fallback={
                <div
                  class={css({
                    flex: "1",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    p: "6",
                    bg: "bg.canvas",
                  })}
                >
                  <p class={css({ textStyle: "body", color: "fg.muted" })}>
                    {appState().scanning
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
            <div
              role="alert"
              class={css({
                position: "fixed",
                bottom: "4",
                right: "4",
                maxW: "toastMax",
                zIndex: "toast",
                bg: "bg.float",
                border: "hairline",
                borderRadius: "panel",
                boxShadow: "float",
                px: "3",
                py: "2.5",
                display: "flex",
                alignItems: "center",
                gap: "2",
              })}
            >
              <span class={css({ textStyle: "meta", color: "status.reject", flex: "1" })}>
                {msg()}
              </span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setErrorNotice(null)}
                class={css({
                  w: "swatch",
                  h: "swatch",
                  borderRadius: "control",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "fg.secondary",
                  cursor: "pointer",
                  _canHover: { bg: "bg.fill", color: "fg.default" },
                })}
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
