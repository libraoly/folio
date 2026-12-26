import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { detectIsMacDesktop, isWailsRuntime } from '@/platform/runtime'
import { shouldReserveTrafficLights, subscribeWindowChrome, windowBackgroundRGBA } from '@/platform/window'

interface TestWindowGlobals {
  _wails?: {
    environment?: { OS?: string }
  }
  webkit?: {
    messageHandlers?: {
      external?: {
        postMessage?: (msg: unknown) => void
      }
    }
  }
}

const winGlobals = window as unknown as TestWindowGlobals

afterEach(() => {
  vi.restoreAllMocks()
  delete winGlobals._wails
  delete winGlobals.webkit
})

describe('window chrome helpers', () => {
  it('reserves macOS traffic light inset only on non-fullscreen macOS', () => {
    expect(shouldReserveTrafficLights({ isMac: true, isFullscreen: false })).toBe(true)
    expect(shouldReserveTrafficLights({ isMac: true, isFullscreen: true })).toBe(false)
    expect(shouldReserveTrafficLights({ isMac: false, isFullscreen: false })).toBe(false)
    expect(shouldReserveTrafficLights({ isMac: false, isFullscreen: true })).toBe(false)
  })

  it('detects macOS via WKWebView bridge before _wails.environment arrives and respects explicit OS', () => {
    expect(detectIsMacDesktop()).toBe(false)

    winGlobals.webkit = {
      messageHandlers: {
        external: {
          postMessage: () => {},
        },
      },
    }
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    expect(detectIsMacDesktop()).toBe(true)

    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15')
    expect(detectIsMacDesktop()).toBe(false)

    winGlobals._wails = { environment: { OS: 'windows' } }
    expect(detectIsMacDesktop()).toBe(false)

    winGlobals._wails = { environment: { OS: 'linux' } }
    expect(detectIsMacDesktop()).toBe(false)

    winGlobals._wails = { environment: { OS: 'darwin' } }
    expect(detectIsMacDesktop()).toBe(true)
  })

  it('updates macOS state when wails:runtime-config-ready fires and cleans up listener', () => {
    const onMacChange = vi.fn()
    const unsub = subscribeWindowChrome({
      onMacChange,
      onFullscreenChange: vi.fn(),
      onFocusChange: vi.fn(),
    })

    expect(onMacChange).toHaveBeenCalledWith(false)

    winGlobals._wails = { environment: { OS: 'darwin' } }
    window.dispatchEvent(new Event('wails:runtime-config-ready'))
    expect(onMacChange).toHaveBeenLastCalledWith(true)

    unsub()
    onMacChange.mockClear()

    winGlobals._wails = { environment: { OS: 'windows' } }
    window.dispatchEvent(new Event('wails:runtime-config-ready'))
    expect(onMacChange).not.toHaveBeenCalled()
  })

  it('maps theme appearance modes to matching canvas background RGBA', () => {
    expect(windowBackgroundRGBA('dark')).toEqual({ r: 21, g: 21, b: 21, a: 255 })
    expect(windowBackgroundRGBA('light')).toEqual({ r: 239, g: 239, b: 239, a: 255 })
  })

  it('detects native Wails runtime without treating bare @wailsio/runtime browser stub as connected', () => {
    expect(isWailsRuntime()).toBe(false)

    winGlobals._wails = {}
    expect(isWailsRuntime()).toBe(false)

    winGlobals._wails = { environment: { OS: 'darwin' } }
    expect(isWailsRuntime()).toBe(true)

    delete winGlobals._wails
    winGlobals.webkit = {
      messageHandlers: {
        external: {
          postMessage: () => {},
        },
      },
    }
    expect(isWailsRuntime()).toBe(true)
  })
})
