import { Events, System, Window } from "@wailsio/runtime";
import type { AppearanceMode } from "../design-system/TokenGallery";
import { isWailsRuntime } from "./folio";

export interface TrafficLightState {
  isMac: boolean;
  isFullscreen: boolean;
}

export interface WindowRGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface WailsBridgeWindow {
  _wails?: {
    environment?: {
      OS?: string;
    };
  };
  webkit?: {
    messageHandlers?: {
      external?: {
        postMessage?: unknown;
      };
    };
  };
  chrome?: {
    webview?: {
      postMessage?: unknown;
    };
  };
  wails?: {
    invoke?: unknown;
  };
}

function getBridgeWindow(): WailsBridgeWindow {
  return window as unknown as WailsBridgeWindow;
}

function hasMacWKWebViewBridge(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return typeof getBridgeWindow().webkit?.messageHandlers?.external?.postMessage === "function";
}

function hasNativeWailsBridge(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const win = getBridgeWindow();
  return (
    hasMacWKWebViewBridge() ||
    typeof win.chrome?.webview?.postMessage === "function" ||
    typeof win.wails?.invoke === "function" ||
    window.location.protocol === "wails:" ||
    Boolean(win._wails?.environment)
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

export function shouldReserveTrafficLights(state: TrafficLightState): boolean {
  return state.isMac && !state.isFullscreen;
}

export function windowBackgroundRGBA(mode: AppearanceMode): WindowRGBA {
  return mode === "dark" ? { r: 17, g: 17, b: 17, a: 255 } : { r: 245, g: 245, b: 245, a: 255 };
}

export function isSidebarToggleShortcut(e: KeyboardEvent): boolean {
  if (e.altKey || e.shiftKey) {
    return false;
  }
  if (!e.metaKey && !e.ctrlKey) {
    return false;
  }
  if (e.key !== "\\") {
    return false;
  }
  return !isEditableTarget(e.target);
}

export function isBadgeToggleShortcut(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) {
    return false;
  }
  if (e.key !== "j" && e.key !== "J") {
    return false;
  }
  return !isEditableTarget(e.target);
}

export function getDensityShortcutDelta(e: KeyboardEvent): -20 | 20 | 0 {
  if (e.metaKey || e.ctrlKey || e.altKey) {
    return 0;
  }
  if (isEditableTarget(e.target)) {
    return 0;
  }
  if (e.key === "[") {
    return -20;
  }
  if (e.key === "]") {
    return 20;
  }
  return 0;
}

let themeTransitionTimer: ReturnType<typeof setTimeout> | undefined;

export function triggerThemeTransition(): void {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return;
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const root = document.documentElement;
  root.dataset.themeTransitioning = "true";
  if (themeTransitionTimer !== undefined) {
    clearTimeout(themeTransitionTimer);
  }
  themeTransitionTimer = setTimeout(() => {
    themeTransitionTimer = undefined;
    delete root.dataset.themeTransitioning;
  }, 200);
}

export function detectIsMacDesktop(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const os = getBridgeWindow()._wails?.environment?.OS;
  if (os !== undefined) {
    return os === "darwin";
  }
  return hasMacWKWebViewBridge();
}

export function syncWindowBackground(mode: AppearanceMode): void {
  if (!hasNativeWailsBridge()) {
    return;
  }
  const { r, g, b, a } = windowBackgroundRGBA(mode);
  void Window.SetBackgroundColour(r, g, b, a).catch((err: unknown) => {
    console.warn("syncWindowBackground failed", err);
  });
}

export function subscribeWindowChrome(handlers: {
  onMacChange?: (isMac: boolean) => void;
  onFullscreenChange: (fullscreen: boolean) => void;
  onFocusChange: (focused: boolean) => void;
}): () => void {
  const unsubs: Array<() => void> = [];

  handlers.onMacChange?.(detectIsMacDesktop());

  const queryNativeWindowState = () => {
    if (!hasNativeWailsBridge()) {
      return;
    }
    void System.Environment()
      .then((env) => handlers.onMacChange?.(env?.OS === "darwin"))
      .catch((err: unknown) => {
        console.warn("System.Environment failed", err);
      });
    void Window.IsFullscreen()
      .then((fs) => handlers.onFullscreenChange(Boolean(fs)))
      .catch((err: unknown) => {
        console.warn("Window.IsFullscreen failed", err);
      });
    void Window.IsFocused()
      .then((focused) => handlers.onFocusChange(Boolean(focused)))
      .catch((err: unknown) => {
        console.warn("Window.IsFocused failed", err);
      });
  };

  queryNativeWindowState();

  const handleRuntimeConfigReady = () => {
    handlers.onMacChange?.(detectIsMacDesktop());
    queryNativeWindowState();
  };
  window.addEventListener("wails:runtime-config-ready", handleRuntimeConfigReady);
  unsubs.push(() => {
    window.removeEventListener("wails:runtime-config-ready", handleRuntimeConfigReady);
  });

  if (isWailsRuntime() || hasNativeWailsBridge()) {
    const enterFullscreenEvents = [
      Events.Types.Mac.WindowWillEnterFullScreen,
      Events.Types.Mac.WindowDidEnterFullScreen,
      Events.Types.Common.WindowFullscreen,
    ] as const;
    for (const evName of enterFullscreenEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFullscreenChange(true)));
    }

    const exitFullscreenEvents = [
      Events.Types.Mac.WindowWillExitFullScreen,
      Events.Types.Mac.WindowDidExitFullScreen,
      Events.Types.Common.WindowUnFullscreen,
    ] as const;
    for (const evName of exitFullscreenEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFullscreenChange(false)));
    }

    const focusEvents = [
      Events.Types.Common.WindowFocus,
      Events.Types.Mac.WindowDidBecomeKey,
    ] as const;
    for (const evName of focusEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFocusChange(true)));
    }

    const blurEvents = [
      Events.Types.Common.WindowLostFocus,
      Events.Types.Mac.WindowDidResignKey,
    ] as const;
    for (const evName of blurEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFocusChange(false)));
    }
  }

  const handleFocus = () => handlers.onFocusChange(true);
  const handleBlur = () => handlers.onFocusChange(false);
  window.addEventListener("focus", handleFocus);
  window.addEventListener("blur", handleBlur);
  unsubs.push(() => {
    window.removeEventListener("focus", handleFocus);
    window.removeEventListener("blur", handleBlur);
  });

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}
