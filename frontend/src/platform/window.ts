import { Events, System, Window } from '@wailsio/runtime'
import type { AppearanceMode } from '@/lib/theme'
import { detectIsMacDesktop, hasNativeWailsBridge } from './runtime'

export interface TrafficLightState {
  isMac: boolean
  isFullscreen: boolean
}

export interface WindowRGBA {
  r: number
  g: number
  b: number
  a: number
}

export function shouldReserveTrafficLights(state: TrafficLightState): boolean {
  return state.isMac && !state.isFullscreen
}

export function windowBackgroundRGBA(mode: AppearanceMode): WindowRGBA {
  return mode === 'dark' ? { r: 17, g: 17, b: 17, a: 255 } : { r: 245, g: 245, b: 245, a: 255 }
}

let lastSyncedBackgroundMode: AppearanceMode | null =
  typeof document !== 'undefined' &&
  (document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'dark')
    ? (document.documentElement.dataset.theme as AppearanceMode)
    : null

export function syncWindowBackground(mode: AppearanceMode): void {
  if (!hasNativeWailsBridge()) {
    return
  }
  if (lastSyncedBackgroundMode === mode) {
    return
  }
  lastSyncedBackgroundMode = mode
  const { r, g, b, a } = windowBackgroundRGBA(mode)
  void Window.SetBackgroundColour(r, g, b, a).catch((err: unknown) => {
    console.warn('syncWindowBackground failed', err)
  })
}

export function subscribeWindowChrome(handlers: {
  onMacChange?: (isMac: boolean) => void
  onFullscreenChange: (fullscreen: boolean) => void
  onFocusChange: (focused: boolean) => void
  onSystemThemeChange?: (isDark: boolean) => void
}): () => void {
  const unsubs: Array<() => void> = []

  handlers.onMacChange?.(detectIsMacDesktop())

  const colorSchemeQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  if (colorSchemeQuery) {
    handlers.onSystemThemeChange?.(colorSchemeQuery.matches)
    const handleColorSchemeChange = (e: MediaQueryListEvent) => {
      handlers.onSystemThemeChange?.(e.matches)
    }
    colorSchemeQuery.addEventListener('change', handleColorSchemeChange)
    unsubs.push(() => {
      colorSchemeQuery.removeEventListener('change', handleColorSchemeChange)
    })
  }

  let queryInFlight = false
  const queryNativeWindowState = () => {
    if (!hasNativeWailsBridge() || queryInFlight) {
      return
    }
    queryInFlight = true
    const wailsEnv = (window as { _wails?: { environment?: { OS?: string } } })._wails?.environment
    const pEnv = wailsEnv?.OS
      ? (handlers.onMacChange?.(wailsEnv.OS === 'darwin'), Promise.resolve())
      : System.Environment()
          .then((env) => handlers.onMacChange?.(env?.OS === 'darwin'))
          .catch((err: unknown) => {
            console.warn('System.Environment failed', err)
          })
    const pDark = System.IsDarkMode()
      .then((dark) => handlers.onSystemThemeChange?.(Boolean(dark)))
      .catch((err: unknown) => {
        console.warn('System.IsDarkMode failed', err)
      })
    const pFs = Window.IsFullscreen()
      .then((fs) => handlers.onFullscreenChange(Boolean(fs)))
      .catch((err: unknown) => {
        console.warn('Window.IsFullscreen failed', err)
      })
    const pFocus = Window.IsFocused()
      .then((focused) => handlers.onFocusChange(Boolean(focused)))
      .catch((err: unknown) => {
        console.warn('Window.IsFocused failed', err)
      })
    void Promise.allSettled([pEnv, pDark, pFs, pFocus]).finally(() => {
      queryInFlight = false
    })
  }

  queryNativeWindowState()

  const handleRuntimeConfigReady = () => {
    handlers.onMacChange?.(detectIsMacDesktop())
    queryNativeWindowState()
  }
  window.addEventListener('wails:runtime-config-ready', handleRuntimeConfigReady)
  unsubs.push(() => {
    window.removeEventListener('wails:runtime-config-ready', handleRuntimeConfigReady)
  })

  if (hasNativeWailsBridge()) {
    const enterFullscreenEvents = [
      Events.Types.Mac.WindowWillEnterFullScreen,
      Events.Types.Mac.WindowDidEnterFullScreen,
      Events.Types.Common.WindowFullscreen,
    ] as const
    for (const evName of enterFullscreenEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFullscreenChange(true)))
    }

    const exitFullscreenEvents = [
      Events.Types.Mac.WindowWillExitFullScreen,
      Events.Types.Mac.WindowDidExitFullScreen,
      Events.Types.Common.WindowUnFullscreen,
    ] as const
    for (const evName of exitFullscreenEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFullscreenChange(false)))
    }

    const focusEvents = [Events.Types.Common.WindowFocus, Events.Types.Mac.WindowDidBecomeKey] as const
    for (const evName of focusEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFocusChange(true)))
    }

    const blurEvents = [Events.Types.Common.WindowLostFocus, Events.Types.Mac.WindowDidResignKey] as const
    for (const evName of blurEvents) {
      unsubs.push(Events.On(evName, () => handlers.onFocusChange(false)))
    }

    unsubs.push(
      Events.On(Events.Types.Mac.ApplicationDidChangeTheme, () => {
        void System.IsDarkMode()
          .then((dark) => handlers.onSystemThemeChange?.(Boolean(dark)))
          .catch((err: unknown) => {
            console.warn('System.IsDarkMode failed', err)
          })
      }),
    )
  }

  const handleFocus = () => handlers.onFocusChange(true)
  const handleBlur = () => handlers.onFocusChange(false)
  window.addEventListener('focus', handleFocus)
  window.addEventListener('blur', handleBlur)
  unsubs.push(() => {
    window.removeEventListener('focus', handleFocus)
    window.removeEventListener('blur', handleBlur)
  })

  return () => {
    for (const unsub of unsubs) {
      unsub()
    }
  }
}
