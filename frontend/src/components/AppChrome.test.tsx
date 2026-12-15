import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { LibraryDTO, RootDTO } from "../api/folio";
import { EmptyLibraryState } from "./EmptyLibraryState";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

const LIBRARIES: readonly LibraryDTO[] = [
  {
    uuid: "lib-default",
    name: "Default Library",
    dir: "/Users/test/.folio/libraries/default",
    lastOpened: 100,
    active: true,
  },
  {
    uuid: "lib-2026",
    name: "2026 Archive",
    dir: "/Volumes/SSD/Folio",
    lastOpened: 90,
    active: false,
  },
];

const ROOTS: readonly RootDTO[] = [
  {
    id: 1,
    absPath: "/Users/test/Pictures/Wallpaper",
    label: "Wallpaper",
    status: "online",
    onlineCount: 4,
    missingCount: 0,
    lastScanAt: 100,
    scanning: false,
    prewarming: false,
  },
];

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("TopBar minimal browse chrome", () => {
  it("omits Badges (J), Add Folder, and Token Gallery buttons while keeping core controls", () => {
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    expect(view.queryByText("Badges (J)")).toBeNull();
    expect(view.queryByText("Add Folder")).toBeNull();
    expect(view.queryByText("Rescan")).toBeNull();
    expect(view.queryByLabelText("Open Design System Gallery")).toBeNull();
    expect(view.queryByLabelText("Grid thumbnail size")).toBeNull();
    expect(view.getByText("Wallpaper")).toBeTruthy();
    expect(view.getByText("4")).toBeTruthy();
    expect(view.getByLabelText("Rescan folders")).toBeTruthy();
    expect(view.getByLabelText("Toggle Darkroom / Paper Light theme")).toBeTruthy();

    const header = view.container.querySelector("header");
    expect(header?.getAttribute("data-scrolled")).toBe("false");
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull();
  });

  it("marks header data-scrolled when canvas scrolls and renders bottom scan progress bar while scanning", () => {
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={true}
        scanProgress={{ active: true, scanned: 10, total: 40 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="light"
        scrolled={true}
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    const header = view.container.querySelector("header");
    expect(header?.getAttribute("data-scrolled")).toBe("true");
    const progressBar = view.container.querySelector("[data-scan-progress-bar='true']");
    expect(progressBar).not.toBeNull();
    const fill = progressBar?.firstElementChild as HTMLElement | null;
    expect(fill?.style.transform).toBe("scaleX(0.25)");
  });

  it("renders traffic-light spacer and sidebar toggle only when sidebar is collapsed or compact", () => {
    const expanded = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));
    expect(expanded.container.querySelector("[data-traffic-lights-spacer='true']")).toBeNull();
    expect(expanded.queryByLabelText("Toggle sidebar")).toBeNull();
    cleanup();

    const collapsedMac = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={true}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));
    expect(
      collapsedMac.container.querySelector("[data-traffic-lights-spacer='true']"),
    ).not.toBeNull();
    expect(collapsedMac.getByLabelText("Toggle sidebar")).toBeTruthy();
    cleanup();

    const collapsedFullscreen = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={true}
        showTrafficLightInset={false}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));
    expect(
      collapsedFullscreen.container.querySelector("[data-traffic-lights-spacer='true']"),
    ).toBeNull();
    const sidebarToggle = collapsedFullscreen.getByLabelText("Toggle sidebar");
    expect(sidebarToggle).toBeTruthy();
    expect(sidebarToggle.className).toContain("folio-btn");
    expect(collapsedFullscreen.getByLabelText("Rescan folders").className).toContain("folio-btn");
    expect(
      collapsedFullscreen.getByLabelText("Toggle Darkroom / Paper Light theme").className,
    ).toContain("folio-btn");
  });

  it("keeps Rescan button enabled with aria-busy during active scan and shows scan/prewarm pills", () => {
    const onRescanAll = vi.fn();
    const onCancelPrewarm = vi.fn();
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={true}
        scanProgress={{ active: true, scanned: 12, total: 50 }}
        prewarm={{ active: true, completed: 3, total: 10 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={onRescanAll}
        onCancelPrewarm={onCancelPrewarm}
        onToggleMode={vi.fn()}
      />
    ));

    expect(view.getByText("Scanning 12/50")).toBeTruthy();
    expect(view.getByText("Thumbnails 3/10")).toBeTruthy();
    fireEvent.click(view.getByLabelText("Cancel thumbnail generation"));
    expect(onCancelPrewarm).toHaveBeenCalledTimes(1);

    const rescanBtn = view.getByLabelText("Rescan folders");
    expect(rescanBtn.hasAttribute("disabled")).toBe(false);
    expect(rescanBtn.getAttribute("aria-busy")).toBe("true");
    expect(rescanBtn.getAttribute("data-scanning")).toBe("true");
    fireEvent.click(rescanBtn);
    expect(onRescanAll).not.toHaveBeenCalled();

    cleanup();

    const onRescanDuringPrewarm = vi.fn();
    const prewarmOnly = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: true, completed: 3, total: 10 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={onRescanDuringPrewarm}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));
    const rescanPrewarm = prewarmOnly.getByLabelText("Rescan folders");
    expect(rescanPrewarm.getAttribute("data-scanning")).toBe("false");
    fireEvent.click(rescanPrewarm);
    expect(onRescanDuringPrewarm).toHaveBeenCalledTimes(1);
  });

  it("completes the current Rescan spin turn on animationiteration when scanning ends", () => {
    const [scanning, setScanning] = createSignal(false);
    const onRescanAll = vi.fn();

    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={scanning()}
        scanProgress={{ active: false, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={onRescanAll}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    const rescanBtn = view.getByLabelText("Rescan folders");
    const spinner = rescanBtn.querySelector("[data-rescan-spinner='true']") as HTMLElement;
    expect(spinner).not.toBeNull();
    expect(spinner.getAttribute("data-spinning")).toBe("false");

    // Clicking Rescan starts spinning immediately even before scanning turns true.
    fireEvent.click(rescanBtn);
    flush();
    expect(onRescanAll).toHaveBeenCalledTimes(1);
    expect(spinner.getAttribute("data-spinning")).toBe("true");

    // While scanning is true, animationiteration keeps spinning active.
    setScanning(true);
    flush();
    fireEvent(spinner, new Event("animationiteration"));
    flush();
    expect(spinner.getAttribute("data-spinning")).toBe("true");

    // Once scanning finishes, spinning stays active until animationiteration completes the turn.
    setScanning(false);
    flush();
    expect(spinner.getAttribute("data-spinning")).toBe("true");

    fireEvent(spinner, new Event("animationiteration"));
    flush();
    expect(spinner.getAttribute("data-spinning")).toBe("false");
  });

  it("delays indeterminate scan chrome by 180ms and suppresses it for shorter scans", () => {
    vi.useFakeTimers();

    const [scanning, setScanning] = createSignal(true);
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={scanning()}
        scanProgress={{ active: true, scanned: 0, total: 0 }}
        prewarm={{ active: false, completed: 0, total: 0 }}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    // Before 180ms, indeterminate scan pill and progress bar stay hidden.
    expect(view.queryByText("Scanning…")).toBeNull();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull();

    vi.advanceTimersByTime(179);
    flush();
    expect(view.queryByText("Scanning…")).toBeNull();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull();

    // At 180ms, both appear.
    vi.advanceTimersByTime(1);
    flush();
    expect(view.getByText("Scanning…")).toBeTruthy();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).not.toBeNull();

    // Ending scanning before 180ms prevents the indeterminate chrome from ever flashing.
    setScanning(false);
    flush();
    expect(view.queryByText("Scanning…")).toBeNull();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull();

    setScanning(true);
    flush();
    vi.advanceTimersByTime(100);
    flush();
    setScanning(false);
    flush();
    vi.advanceTimersByTime(100);
    flush();
    expect(view.queryByText("Scanning…")).toBeNull();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).toBeNull();
  });

  it("keeps indeterminate 180ms scan delay timer intact across unrelated parent prewarm updates", () => {
    vi.useFakeTimers();

    const [prewarm, setPrewarm] = createSignal({ active: true, completed: 0, total: 10 });
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={true}
        scanProgress={{ active: true, scanned: 0, total: 0 }}
        prewarm={prewarm()}
        hasRoots={true}
        wailsConnected={true}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onCancelPrewarm={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    vi.advanceTimersByTime(100);
    flush();
    setPrewarm({ active: true, completed: 1, total: 10 });
    flush();
    vi.advanceTimersByTime(50);
    flush();
    setPrewarm({ active: true, completed: 2, total: 10 });
    flush();
    expect(view.queryByText("Scanning…")).toBeNull();

    vi.advanceTimersByTime(30);
    flush();
    expect(view.getByText("Scanning…")).toBeTruthy();
    expect(view.container.querySelector("[data-scan-progress-bar='true']")).not.toBeNull();
  });
});

describe("Sidebar split header and bottom library switcher", () => {
  it("renders traffic-light header strip and bottom library switcher menu", async () => {
    const onSwitchLibrary = vi.fn();
    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={onSwitchLibrary}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const header = view.container.querySelector("[data-sidebar-header='true']");
    expect(header).not.toBeNull();
    expect(header?.querySelector("[data-traffic-lights-spacer='true']")).not.toBeNull();

    const footer = view.container.querySelector("[data-sidebar-footer='true']");
    expect(footer).not.toBeNull();

    const trigger = view.getByTitle("/Users/test/.folio/libraries/default");
    expect(footer?.contains(trigger)).toBe(true);
    expect(trigger.querySelector("svg")).not.toBeNull();
    expect(view.getByText("Default Library")).toBeTruthy();
    expect(view.getByLabelText("Toggle sidebar").className).toContain("folio-btn");
    expect(view.getByLabelText("Add photo folder").className).toContain("folio-btn");
    expect(view.getByLabelText("Actions for Wallpaper").className).toContain("folio-btn");
    const allPhotosButton = view.getByRole("button", { name: /All Photos/ });
    expect(allPhotosButton.className).toContain("folio-nav-row");
    expect(allPhotosButton.getAttribute("data-active")).toBe("false");
    expect(allPhotosButton.getAttribute("aria-current")).toBeNull();

    const folderButton = view.getByTitle("/Users/test/Pictures/Wallpaper");
    expect(folderButton.getAttribute("data-active")).toBe("true");
    expect(folderButton.getAttribute("aria-current")).toBe("page");

    const folderRow = folderButton.parentElement;
    expect(folderRow?.className).toContain("folio-nav-row");
    expect(folderRow?.getAttribute("data-active")).toBe("true");

    fireEvent.keyDown(trigger, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("2026 Archive")).toBeTruthy();
      expect(screen.getByText("New Library…")).toBeTruthy();
      expect(screen.getByText("Open Library Folder…")).toBeTruthy();
      const purgeItem = screen.getByRole("menuitem", { name: "Purge Thumbnail Cache" });
      expect(purgeItem).toBeTruthy();
      expect(purgeItem.className).toContain("folio-menu__item--tone_danger");
    });

    const targetItem = screen.getByRole("menuitem", { name: "2026 Archive" });
    fireEvent.pointerDown(targetItem, { button: 0, pointerType: "mouse" });
    fireEvent.pointerUp(targetItem, { button: 0, pointerType: "mouse" });
    expect(onSwitchLibrary).toHaveBeenCalledWith("/Volumes/SSD/Folio");
  });

  it("omits traffic-light spacer in sidebar header when fullscreen or non-macOS", () => {
    const { container } = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={false}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const header = container.querySelector("[data-sidebar-header='true']");
    expect(header).not.toBeNull();
    expect(header?.querySelector("[data-traffic-lights-spacer='true']")).toBeNull();
  });

  it("marks All Photos with aria-current when selectedRootId is 0 and clears folder active state", () => {
    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={0}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const allPhotosButton = view.getByRole("button", { name: /All Photos/ });
    expect(allPhotosButton.getAttribute("data-active")).toBe("true");
    expect(allPhotosButton.getAttribute("aria-current")).toBe("page");

    const folderButton = view.getByTitle("/Users/test/Pictures/Wallpaper");
    expect(folderButton.getAttribute("data-active")).toBe("false");
    expect(folderButton.getAttribute("aria-current")).toBeNull();
  });

  it("keeps sidebar mounted for interruptible collapse and compact drawer transitions", () => {
    const desktopCollapsed = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={true}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const aside = desktopCollapsed.container.querySelector(
      "aside[aria-label='Library Navigation']",
    );
    expect(aside).not.toBeNull();
    expect(aside?.className).toContain("folio-drawer__panel");
    expect(aside?.getAttribute("data-open")).toBe("false");
    expect(aside?.getAttribute("aria-hidden")).toBe("true");
    expect(aside?.hasAttribute("inert")).toBe(true);
    expect(aside?.parentElement?.className).toContain("folio-drawer__shell");
    expect(aside?.parentElement?.getAttribute("data-open")).toBe("false");
    expect(desktopCollapsed.container.querySelector(".folio-drawer__backdrop")).toBeNull();
    cleanup();

    const compactClosed = render(() => (
      <Sidebar
        open={false}
        isCompact={true}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const backdrop = compactClosed.container.querySelector(".folio-drawer__backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.getAttribute("data-open")).toBe("false");
    expect(
      compactClosed.container
        .querySelector("aside[aria-label='Library Navigation']")
        ?.getAttribute("data-open"),
    ).toBe("false");
  });

  it("opens folder right-click context menu and triggers Rescan Folder", async () => {
    const onRescanRoot = vi.fn();
    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={onRescanRoot}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const folderRow = view.getByTitle("/Users/test/Pictures/Wallpaper").parentElement;
    expect(folderRow).not.toBeNull();
    fireEvent.contextMenu(folderRow!);

    await waitFor(() => {
      expect(screen.getByRole("menuitem", { name: "Rescan Folder" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Pre-generate Thumbnails" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Relocate Folder…" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Remove Folder…" })).toBeTruthy();
    });

    const rescanItem = screen.getByRole("menuitem", { name: "Rescan Folder" });
    fireEvent.pointerDown(rescanItem, { button: 0, pointerType: "mouse" });
    fireEvent.pointerUp(rescanItem, { button: 0, pointerType: "mouse" });
    expect(onRescanRoot).toHaveBeenCalledWith(1);
  });

  it("shows scanning indicator per root, keeps rescan enabled during prewarm, and warns on remove", async () => {
    const onPrewarmRoot = vi.fn();
    const stateRoots: readonly RootDTO[] = [
      {
        id: 1,
        absPath: "/Users/test/Pictures/Wallpaper",
        label: "Wallpaper",
        status: "online",
        onlineCount: 4,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
      {
        id: 2,
        absPath: "/Users/test/Pictures/Portraits",
        label: "Portraits",
        status: "online",
        onlineCount: 2,
        missingCount: 0,
        lastScanAt: 100,
        scanning: false,
        prewarming: true,
      },
    ];

    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={stateRoots}
        totalOnline={6}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={true}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={onPrewarmRoot}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    expect(view.getByLabelText("Scanning Wallpaper")).toBeTruthy();
    expect(view.queryByLabelText("Scanning Portraits")).toBeNull();

    const portraitsRow = view.getByTitle("/Users/test/Pictures/Portraits").parentElement!;
    fireEvent.contextMenu(portraitsRow);
    await waitFor(() => {
      const rescanPortraits = screen.getByRole("menuitem", { name: "Rescan Folder" });
      expect(rescanPortraits.getAttribute("aria-disabled")).not.toBe("true");
      const prewarmPortraits = screen.getByRole("menuitem", { name: "Pre-generate Thumbnails" });
      expect(prewarmPortraits.getAttribute("aria-disabled")).toBe("true");
    });

    const wallpaperRow = view.getByTitle("/Users/test/Pictures/Wallpaper").parentElement!;
    fireEvent.contextMenu(wallpaperRow);
    await waitFor(() => {
      const rescanWallpaper = screen.getByRole("menuitem", { name: "Rescan Folder" });
      expect(rescanWallpaper.getAttribute("aria-disabled")).toBe("true");
    });

    const removeItem = screen.getByRole("menuitem", { name: "Remove Folder…" });
    fireEvent.pointerDown(removeItem, { button: 0, pointerType: "mouse" });
    fireEvent.pointerUp(removeItem, { button: 0, pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getByText(/Active indexing for this folder will be canceled\./)).toBeTruthy();
    });
  });

  it("keeps folder dropdown menu open and row DOM stable when streaming updates replace RootDTO objects", async () => {
    const [roots, setRoots] = createSignal<readonly RootDTO[]>([
      {
        id: 1,
        absPath: "/Users/test/Pictures/Wallpaper",
        label: "Wallpaper",
        status: "online",
        onlineCount: 4,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
    ]);

    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={roots()}
        totalOnline={roots()[0].onlineCount}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={true}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const initialRow = view.getByTitle("/Users/test/Pictures/Wallpaper").parentElement!;
    const actionsBtn = view.getByLabelText("Actions for Wallpaper");
    fireEvent.keyDown(actionsBtn, { key: "Enter" });

    let removeItem: HTMLElement | null = null;
    await waitFor(() => {
      removeItem = screen.getByRole("menuitem", { name: "Remove Folder…" });
      expect(removeItem).toBeTruthy();
    });

    // Simulate repeated streaming scan batches and prewarm ticks allocating fresh RootDTO objects.
    setRoots([
      {
        id: 1,
        absPath: "/Users/test/Pictures/Wallpaper",
        label: "Wallpaper",
        status: "online",
        onlineCount: 54,
        missingCount: 0,
        lastScanAt: 100,
        scanning: true,
        prewarming: false,
      },
    ]);
    setRoots([
      {
        id: 1,
        absPath: "/Users/test/Pictures/Wallpaper",
        label: "Wallpaper",
        status: "online",
        onlineCount: 104,
        missingCount: 0,
        lastScanAt: 100,
        scanning: false,
        prewarming: true,
      },
    ]);

    await waitFor(() => {
      expect(view.getAllByText("104")).toHaveLength(2);
    });

    const currentRow = view.getByTitle("/Users/test/Pictures/Wallpaper").parentElement!;
    expect(currentRow).toBe(initialRow);

    const persistedRemoveItem = screen.getByRole("menuitem", { name: "Remove Folder…" });
    expect(persistedRemoveItem).toBe(removeItem);

    fireEvent.pointerDown(persistedRemoveItem, { button: 0, pointerType: "mouse" });
    fireEvent.pointerUp(persistedRemoveItem, { button: 0, pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getByText("Remove Folder from Library?")).toBeTruthy();
      expect(screen.getByText(/Active indexing for this folder will be canceled\./)).toBeTruthy();
    });
  });

  it("disables Add photo folder and shows spinner while addingRoot or busy is active", () => {
    const [addingRoot, setAddingRoot] = createSignal(false);
    const [busy, setBusy] = createSignal(false);

    const view = render(() => (
      <Sidebar
        open={false}
        isCompact={false}
        collapsed={false}
        showTrafficLightInset={true}
        windowFocused={true}
        activeLibrary={LIBRARIES[0]}
        libraries={LIBRARIES}
        roots={ROOTS}
        totalOnline={4}
        totalMissing={0}
        selectedRootId={1}
        wailsConnected={true}
        scanning={false}
        busy={busy()}
        addingRoot={addingRoot()}
        onClose={vi.fn()}
        onToggleCollapse={vi.fn()}
        onSwitchLibrary={vi.fn()}
        onOpenCreateLibrary={vi.fn()}
        onOpenLibraryDialog={vi.fn()}
        onPurgeCache={vi.fn()}
        onSelectRoot={vi.fn()}
        onAddRoot={vi.fn()}
        onRescanRoot={vi.fn()}
        onPrewarmRoot={vi.fn()}
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const addBtn = view.getByLabelText("Add photo folder") as HTMLButtonElement;
    expect(addBtn.disabled).toBe(false);
    expect(addBtn.getAttribute("aria-busy")).toBeNull();
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull();

    setAddingRoot(true);
    flush();

    expect(addBtn.disabled).toBe(true);
    expect(addBtn.getAttribute("aria-busy")).toBe("true");
    expect(addBtn.getAttribute("title")).toBe("Opening folder picker…");
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).not.toBeNull();

    setAddingRoot(false);
    setBusy(true);
    flush();

    expect(addBtn.disabled).toBe(true);
    expect(addBtn.getAttribute("aria-busy")).toBeNull();
    expect(addBtn.querySelector("[data-add-folder-spinner='true']")).toBeNull();
  });
});

describe("EmptyLibraryState add folder pending state", () => {
  it("renders disabled Opening Folder Picker state with spinner while addingRoot is true", () => {
    const [addingRoot, setAddingRoot] = createSignal(false);
    const view = render(() => (
      <EmptyLibraryState
        libraryName="Default Library"
        wailsConnected={true}
        busy={false}
        addingRoot={addingRoot()}
        onAddFolder={vi.fn()}
      />
    ));

    const cta = view.getByRole("button", { name: "Add Photo Folder…" }) as HTMLButtonElement;
    expect(cta.disabled).toBe(false);
    expect(cta.getAttribute("aria-busy")).toBeNull();
    expect(cta.querySelector("[data-add-folder-spinner='true']")).toBeNull();

    setAddingRoot(true);
    flush();

    expect(cta.disabled).toBe(true);
    expect(cta.getAttribute("aria-busy")).toBe("true");
    expect(cta.textContent).toContain("Opening Folder Picker…");
    expect(cta.querySelector("[data-add-folder-spinner='true']")).not.toBeNull();
  });
});
