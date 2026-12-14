import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { LibraryDTO, RootDTO } from "../api/folio";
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
  },
];

afterEach(() => {
  cleanup();
});

describe("TopBar minimal browse chrome", () => {
  it("omits Badges (J), Add Folder, and Token Gallery buttons while keeping core controls", () => {
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        hasRoots={true}
        wailsConnected={true}
        targetRowHeight={220}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onChangeRowHeight={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    expect(view.queryByText("Badges (J)")).toBeNull();
    expect(view.queryByText("Add Folder")).toBeNull();
    expect(view.queryByText("Rescan")).toBeNull();
    expect(view.queryByLabelText("Open Design System Gallery")).toBeNull();
    expect(view.getByText("Wallpaper")).toBeTruthy();
    expect(view.getByText("4")).toBeTruthy();
    expect(view.getByLabelText("Grid thumbnail size")).toBeTruthy();
    expect(view.getByLabelText("Rescan folders")).toBeTruthy();
    expect(view.getByLabelText("Toggle Darkroom / Paper Light theme")).toBeTruthy();
  });

  it("renders traffic-light spacer and sidebar toggle only when sidebar is collapsed or compact", () => {
    const expanded = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={false}
        hasRoots={true}
        wailsConnected={true}
        targetRowHeight={220}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onChangeRowHeight={vi.fn()}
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
        hasRoots={true}
        wailsConnected={true}
        targetRowHeight={220}
        mode="dark"
        showSidebarToggle={true}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onChangeRowHeight={vi.fn()}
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
        hasRoots={true}
        wailsConnected={true}
        targetRowHeight={220}
        mode="dark"
        showSidebarToggle={true}
        showTrafficLightInset={false}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={vi.fn()}
        onChangeRowHeight={vi.fn()}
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

  it("keeps Rescan button enabled with aria-busy during active scan and ignores duplicate clicks", () => {
    const onRescanAll = vi.fn();
    const view = render(() => (
      <TopBar
        viewTitle="Wallpaper"
        photoCount={4}
        scanning={true}
        hasRoots={true}
        wailsConnected={true}
        targetRowHeight={220}
        mode="dark"
        showSidebarToggle={false}
        showTrafficLightInset={true}
        windowFocused={true}
        onToggleSidebar={vi.fn()}
        onRescanAll={onRescanAll}
        onChangeRowHeight={vi.fn()}
        onToggleMode={vi.fn()}
      />
    ));

    const rescanBtn = view.getByLabelText("Rescan folders");
    expect(rescanBtn.hasAttribute("disabled")).toBe(false);
    expect(rescanBtn.getAttribute("aria-busy")).toBe("true");
    expect(rescanBtn.getAttribute("data-scanning")).toBe("true");
    fireEvent.click(rescanBtn);
    expect(onRescanAll).not.toHaveBeenCalled();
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
        onRelocateRoot={vi.fn()}
        onRemoveRoot={vi.fn(async () => {})}
      />
    ));

    const folderRow = view.getByTitle("/Users/test/Pictures/Wallpaper").parentElement;
    expect(folderRow).not.toBeNull();
    fireEvent.contextMenu(folderRow!);

    await waitFor(() => {
      expect(screen.getByRole("menuitem", { name: "Rescan Folder" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Relocate Folder…" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Remove Folder…" })).toBeTruthy();
    });

    const rescanItem = screen.getByRole("menuitem", { name: "Rescan Folder" });
    fireEvent.pointerDown(rescanItem, { button: 0, pointerType: "mouse" });
    fireEvent.pointerUp(rescanItem, { button: 0, pointerType: "mouse" });
    expect(onRescanRoot).toHaveBeenCalledWith(1);
  });
});
