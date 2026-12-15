export interface WailsBridgeWindow {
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

export function getBridgeWindow(): WailsBridgeWindow {
  return window as unknown as WailsBridgeWindow;
}

export function hasMacWKWebViewBridge(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return typeof getBridgeWindow().webkit?.messageHandlers?.external?.postMessage === "function";
}

export function hasNativeWailsBridge(): boolean {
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

export function isWailsRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const win = getBridgeWindow();
  return Boolean(win._wails || win.wails || window.location.protocol === "wails:");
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
