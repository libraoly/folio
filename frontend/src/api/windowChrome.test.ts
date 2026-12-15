import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  detectIsMacDesktop,
  getDensityShortcutDelta,
  isBadgeToggleShortcut,
  isSidebarToggleShortcut,
  shouldReserveTrafficLights,
  subscribeWindowChrome,
  triggerThemeTransition,
  windowBackgroundRGBA,
} from "./windowChrome";

interface TestWindowGlobals {
  _wails?: {
    environment?: { OS?: string };
  };
  webkit?: {
    messageHandlers?: {
      external?: {
        postMessage?: (msg: unknown) => void;
      };
    };
  };
}

const winGlobals = window as unknown as TestWindowGlobals;

afterEach(() => {
  delete winGlobals._wails;
  delete winGlobals.webkit;
});

function makeKeyEvent(
  key: string,
  opts: Partial<{
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    target: HTMLElement | null;
  }> = {},
): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", {
    key,
    metaKey: Boolean(opts.metaKey),
    ctrlKey: Boolean(opts.ctrlKey),
    altKey: Boolean(opts.altKey),
    shiftKey: Boolean(opts.shiftKey),
  });
  if (opts.target !== undefined) {
    Object.defineProperty(ev, "target", { value: opts.target });
  }
  return ev;
}

describe("windowChrome helpers", () => {
  it("reserves macOS traffic light inset only on non-fullscreen macOS", () => {
    expect(shouldReserveTrafficLights({ isMac: true, isFullscreen: false })).toBe(true);
    expect(shouldReserveTrafficLights({ isMac: true, isFullscreen: true })).toBe(false);
    expect(shouldReserveTrafficLights({ isMac: false, isFullscreen: false })).toBe(false);
    expect(shouldReserveTrafficLights({ isMac: false, isFullscreen: true })).toBe(false);
  });

  it("detects macOS via WKWebView bridge before _wails.environment arrives and respects explicit OS", () => {
    expect(detectIsMacDesktop()).toBe(false);

    winGlobals.webkit = {
      messageHandlers: {
        external: {
          postMessage: () => {},
        },
      },
    };
    expect(detectIsMacDesktop()).toBe(true);

    winGlobals._wails = { environment: { OS: "windows" } };
    expect(detectIsMacDesktop()).toBe(false);

    winGlobals._wails = { environment: { OS: "linux" } };
    expect(detectIsMacDesktop()).toBe(false);

    winGlobals._wails = { environment: { OS: "darwin" } };
    expect(detectIsMacDesktop()).toBe(true);
  });

  it("updates macOS state when wails:runtime-config-ready fires and cleans up listener", () => {
    const onMacChange = vi.fn();
    const unsub = subscribeWindowChrome({
      onMacChange,
      onFullscreenChange: vi.fn(),
      onFocusChange: vi.fn(),
    });

    expect(onMacChange).toHaveBeenCalledWith(false);

    winGlobals._wails = { environment: { OS: "darwin" } };
    window.dispatchEvent(new Event("wails:runtime-config-ready"));
    expect(onMacChange).toHaveBeenLastCalledWith(true);

    unsub();
    onMacChange.mockClear();

    winGlobals._wails = { environment: { OS: "windows" } };
    window.dispatchEvent(new Event("wails:runtime-config-ready"));
    expect(onMacChange).not.toHaveBeenCalled();
  });

  it("maps theme appearance modes to matching canvas background RGBA", () => {
    expect(windowBackgroundRGBA("dark")).toEqual({ r: 17, g: 17, b: 17, a: 255 });
    expect(windowBackgroundRGBA("light")).toEqual({ r: 245, g: 245, b: 245, a: 255 });
  });

  it("matches Cmd+\\ and Ctrl+\\ sidebar shortcuts and ignores editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.contentEditable = "true";

    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true }))).toBe(true);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { ctrlKey: true }))).toBe(true);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, shiftKey: true }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, altKey: true }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\"))).toBe(false);
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, target: input }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { ctrlKey: true, target: textarea }))).toBe(
      false,
    );
    expect(isSidebarToggleShortcut(makeKeyEvent("\\", { metaKey: true, target: editable }))).toBe(
      false,
    );
  });

  it("matches plain J badge shortcut and ignores modifiers or editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");

    expect(isBadgeToggleShortcut(makeKeyEvent("j"))).toBe(true);
    expect(isBadgeToggleShortcut(makeKeyEvent("J"))).toBe(true);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { metaKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { ctrlKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { altKey: true }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("j", { target: input }))).toBe(false);
    expect(isBadgeToggleShortcut(makeKeyEvent("J", { target: textarea }))).toBe(false);
  });

  it("matches [ and ] density shortcuts and ignores modifiers or editable targets", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");

    expect(getDensityShortcutDelta(makeKeyEvent("["))).toBe(-20);
    expect(getDensityShortcutDelta(makeKeyEvent("]"))).toBe(20);
    expect(getDensityShortcutDelta(makeKeyEvent("p"))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { metaKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("]", { ctrlKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { altKey: true }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("[", { target: input }))).toBe(0);
    expect(getDensityShortcutDelta(makeKeyEvent("]", { target: textarea }))).toBe(0);
  });

  it("sets and clears data-theme-transitioning during manual theme toggles", () => {
    vi.useFakeTimers();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as typeof window.matchMedia;

    try {
      delete document.documentElement.dataset.themeTransitioning;
      triggerThemeTransition();
      expect(document.documentElement.dataset.themeTransitioning).toBe("true");

      vi.advanceTimersByTime(199);
      expect(document.documentElement.dataset.themeTransitioning).toBe("true");

      vi.advanceTimersByTime(1);
      expect(document.documentElement.dataset.themeTransitioning).toBeUndefined();
    } finally {
      window.matchMedia = originalMatchMedia;
      vi.useRealTimers();
    }
  });
});
