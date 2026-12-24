import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createCommandRegistry } from './commandRegistry'

describe('createCommandRegistry', () => {
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.()
    }
    document.body.innerHTML = ''
  })

  it('executes commands via registry and enforces when/enabled predicates', () => {
    let allowRun = false
    const runSpy = vi.fn()
    const registry = createCommandRegistry(() => ({ allowRun }))

    registry.register({
      id: 'sample.act',
      title: (ctx) => (ctx.allowRun ? 'Run Ready' : 'Locked'),
      category: 'view',
      enabled: (ctx) => ctx.allowRun,
      run: runSpy,
    })

    expect(registry.getTitle('sample.act')).toBe('Locked')
    expect(registry.isEnabled('sample.act')).toBe(false)
    expect(registry.execute('sample.act')).toBe(false)
    expect(runSpy).not.toHaveBeenCalled()

    allowRun = true
    expect(registry.getTitle('sample.act')).toBe('Run Ready')
    expect(registry.execute('sample.act')).toBe(true)
    expect(runSpy).toHaveBeenCalledTimes(1)
  })

  it('guards IME composition, repeat, editables, and modal scope on shortcuts', () => {
    let lightboxOpen = false
    const browseSpy = vi.fn()
    const bothSpy = vi.fn()
    const repeatSpy = vi.fn()

    const registry = createCommandRegistry(() => ({}))
    registry.register({
      id: 'browse.only',
      title: 'Browse Only',
      category: 'view',
      shortcut: { binding: 'KeyJ', display: 'J', scope: 'browse' },
      run: browseSpy,
    })
    registry.register({
      id: 'both.action',
      title: 'Both',
      category: 'triage',
      shortcut: { binding: 'KeyP', display: 'P', scope: 'browse-and-lightbox' },
      run: bothSpy,
    })
    registry.register({
      id: 'repeat.action',
      title: 'Repeat',
      category: 'view',
      shortcut: { binding: 'BracketRight', display: ']', allowRepeat: true, scope: 'browse' },
      run: repeatSpy,
    })

    cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => lightboxOpen }))

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', isComposing: true, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', repeat: true, bubbles: true }))
    expect(browseSpy).not.toHaveBeenCalled()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '】', code: 'BracketRight', repeat: true, bubbles: true }))
    expect(repeatSpy).toHaveBeenCalledTimes(1)

    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', bubbles: true }))
    expect(browseSpy).not.toHaveBeenCalled()

    lightboxOpen = true
    const lb = document.createElement('div')
    lb.setAttribute('role', 'dialog')
    lb.setAttribute('data-lightbox', 'true')
    document.body.appendChild(lb)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true }))
    expect(browseSpy).not.toHaveBeenCalled()
    expect(bothSpy).toHaveBeenCalledTimes(1)
  })

  it('evaluates transfersFocus metadata and emits execution source events', () => {
    let dynamicTransfer = false
    const events: Array<{ id: string; source: string; payload?: unknown }> = []
    const registry = createCommandRegistry(() => ({ dynamicTransfer }))

    registry.register<string>({
      id: 'sample.static',
      title: 'Static',
      category: 'view',
      targetScope: 'global',
      palettePriority: 'primary',
      transfersFocus: true,
      shortcut: { binding: 'KeyK', display: 'K', scope: 'browse' },
      run: vi.fn(),
    })

    registry.register({
      id: 'sample.dynamic',
      title: 'Dynamic',
      category: 'collection',
      transfersFocus: (ctx) => ctx.dynamicTransfer,
      run: vi.fn(),
    })

    expect(registry.transfersFocus('sample.static')).toBe(true)
    expect(registry.transfersFocus('sample.missing')).toBe(false)
    expect(registry.transfersFocus('sample.dynamic')).toBe(false)
    dynamicTransfer = true
    expect(registry.transfersFocus('sample.dynamic')).toBe(true)

    const unsub = registry.subscribeExecution((ev) => events.push(ev))
    cleanups.push(unsub)
    cleanups.push(registry.attachShortcuts({ isLightboxOpen: () => false }))

    registry.execute('sample.static', 'payload-1')
    expect(events).toEqual([])

    registry.execute('sample.static', 'payload-2', 'menu')
    expect(events).toEqual([{ id: 'sample.static', source: 'menu', payload: 'payload-2' }])

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true }))
    expect(events).toEqual([
      { id: 'sample.static', source: 'menu', payload: 'payload-2' },
      { id: 'sample.static', source: 'shortcut', payload: undefined },
    ])

    unsub()
    registry.execute('sample.dynamic', undefined, 'palette')
    expect(events).toHaveLength(2)
  })
})
