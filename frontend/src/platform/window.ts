import { Events, System, Window } from "@wailsio/runtime";
import type { AppearanceMode } from "@/lib/theme";
import { detectIsMacDesktop, hasNativeWailsBridge, isWailsRuntime } from "./runtime";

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

export function shouldReserveTrafficLights(state: TrafficLightState): boolean {
  return state.isMac && !state.isFullscreen;
}

export function windowBackgroundRGBA(mode: AppearanceMode): WindowRGBA {
  return mode === "dark" ? { r: 17, g: 17, b: 17, a: 255 } : { r: 245, g: 245, b: 245, a: 255 };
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
