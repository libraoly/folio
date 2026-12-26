import { HotkeyManager, KeyStateTracker } from '@tanstack/solid-hotkeys'
import { afterEach } from 'vite-plus/test'

const originalFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.pathname
  }
  return input.url
}

function resolveRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) {
    return init.method.toUpperCase()
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase()
  }
  return 'GET'
}

// @wailsio/runtime probes /wails/* endpoints (custom.js HEAD, runtime POST, stream)
// on import and call; stub them so Vitest stays free of AbortError/connection-refused noise.
const stubFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = resolveRequestUrl(input)
  if (url.startsWith('/wails/') || url.includes('/wails/')) {
    return Promise.resolve(new Response(null, { status: 404 }))
  }
  if (originalFetch) {
    return originalFetch(input, init)
  }
  return Promise.reject(new Error(`Unexpected fetch in test environment: ${resolveRequestMethod(input, init)} ${url}`))
}

globalThis.fetch = stubFetch
if (typeof window !== 'undefined') {
  window.fetch = stubFetch
}

// happy-dom's Element.prototype.textContent setter checks `if (textContent)` without
// string coercion, so `el.textContent = 0` drops child text nodes and breaks
// SolidJS 2.0 `parent.firstChild.data = value` updates on `0 -> N` transitions.
if (typeof Element !== 'undefined') {
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'textContent')
  if (desc?.get && desc.set) {
    Object.defineProperty(Element.prototype, 'textContent', {
      configurable: true,
      enumerable: desc.enumerable ?? true,
      get(this: Element): string {
        return (desc.get?.call(this) as string | null) ?? ''
      },
      set(this: Element, value: unknown) {
        const coerced =
          typeof value === 'string'
            ? value
            : value === null || value === undefined
              ? ''
              : typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
                ? String(value)
                : Object.prototype.toString.call(value)
        desc.set?.call(this, coerced)
      },
    })
  }
}

afterEach(() => {
  HotkeyManager.resetInstance()
  KeyStateTracker.resetInstance()
})
