export interface WailsBridgeWindow {
  _wails?: {
    environment?: {
      OS?: string
    }
  }
  webkit?: {
    messageHandlers?: {
      external?: {
        postMessage?: unknown
      }
    }
  }
  chrome?: {
    webview?: {
      postMessage?: unknown
    }
  }
  wails?: {
    invoke?: unknown
  }
}

export function getBridgeWindow(): WailsBridgeWindow {
  return window as unknown as WailsBridgeWindow
}

export function hasMacWKWebViewBridge(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  return typeof getBridgeWindow().webkit?.messageHandlers?.external?.postMessage === 'function'
}

export function hasNativeWailsBridge(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  const win = getBridgeWindow()
  return (
    hasMacWKWebViewBridge() ||
    typeof win.chrome?.webview?.postMessage === 'function' ||
    typeof win.wails?.invoke === 'function' ||
    window.location.protocol === 'wails:' ||
    Boolean(win._wails?.environment)
  )
}

export function isWailsRuntime(): boolean {
  return hasNativeWailsBridge()
}

export function detectIsMacDesktop(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  const os = getBridgeWindow()._wails?.environment?.OS
  if (os !== undefined) {
    return os === 'darwin'
  }
  if (!hasMacWKWebViewBridge()) {
    return false
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined
  const platform = nav?.platform ?? ''
  const ua = nav?.userAgent ?? ''
  return /Mac|iPhone|iPad|iPod/i.test(platform) || /Macintosh|Mac OS X/i.test(ua)
}
