import { createRoot, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { createWorkspaceStore } from "./workspace.store";

describe("createWorkspaceStore", () => {
  const disposers: Array<() => void> = [];

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
    delete document.documentElement.dataset.theme;
  });

  it("clamps density and toggles theme and badges", () => {
    const { store, cleanup } = createRoot((dispose) => {
      const s = createWorkspaceStore();
      return { store: s, cleanup: dispose };
    });
    disposers.push(cleanup);

    expect(store.targetRowHeight()).toBe(220);
    store.adjustDensity(-500);
    flush();
    expect(store.targetRowHeight()).toBe(140);
    store.adjustDensity(500);
    flush();
    expect(store.targetRowHeight()).toBe(360);

    expect(store.mode()).toBe("dark");
    store.toggleMode();
    flush();
    expect(store.mode()).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    expect(store.showBadges()).toBe(false);
    store.toggleBadges();
    flush();
    expect(store.showBadges()).toBe(true);
  });

  it("toggles desktop collapse and compact drawer consistently", () => {
    const { store, cleanup } = createRoot((dispose) => {
      const s = createWorkspaceStore();
      return { store: s, cleanup: dispose };
    });
    disposers.push(cleanup);

    expect(store.sidebarOpenOnDesktop()).toBe(true);
    store.toggleSidebar();
    flush();
    expect(store.sidebarCollapsed()).toBe(true);
    expect(store.sidebarOpenOnDesktop()).toBe(false);
    expect(store.showTopBarSidebarToggle()).toBe(true);
  });
});
