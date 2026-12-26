import { describe, expect, it, vi } from 'vite-plus/test'
import { createCommandRegistry } from '@/lib/command-registry'

describe('createCommandRegistry', () => {
  it('executes commands via registry and enforces when/enabled/active predicates', () => {
    let allowRun = false
    let activeFlag = false
    const runSpy = vi.fn()
    const registry = createCommandRegistry(() => ({ allowRun, activeFlag }))

    registry.register({
      id: 'sample.act',
      title: (ctx) => (ctx.allowRun ? 'Run Ready' : 'Locked'),
      category: 'view',
      hotkeyId: 'view.toggleBadges',
      scope: 'browse',
      enabled: (ctx) => ctx.allowRun,
      active: (ctx) => ctx.activeFlag,
      run: runSpy,
    })

    expect(registry.getTitle('sample.act')).toBe('Locked')
    expect(registry.isVisible('sample.act')).toBe(true)
    expect(registry.isEnabled('sample.act')).toBe(false)
    expect(registry.isActive('sample.act')).toBe(false)
    expect(registry.execute('sample.act')).toBe(false)
    expect(runSpy).not.toHaveBeenCalled()

    allowRun = true
    activeFlag = true
    expect(registry.getTitle('sample.act')).toBe('Run Ready')
    expect(registry.isActive('sample.act')).toBe(true)
    expect(registry.get('sample.act')?.hotkeyId).toBe('view.toggleBadges')
    expect(registry.get('sample.act')?.scope).toBe('browse')
    expect(registry.execute('sample.act')).toBe(true)
    expect(runSpy).toHaveBeenCalledTimes(1)
  })

  it('supports payloaded commands and when visibility predicate', () => {
    let showCommand = false
    const runSpy = vi.fn()
    const registry = createCommandRegistry(() => ({ showCommand }))

    registry.register<number>({
      id: 'sample.payload',
      title: (_ctx, id) => `Item ${id}`,
      category: 'folder',
      when: (ctx, id) => ctx.showCommand && id > 0,
      run: (_ctx, id) => runSpy(id),
    })

    expect(registry.isVisible('sample.payload', 3)).toBe(false)
    expect(registry.isEnabled('sample.payload', 3)).toBe(false)
    expect(registry.execute('sample.payload', 3)).toBe(false)

    showCommand = true
    expect(registry.isVisible('sample.payload', 0)).toBe(false)
    expect(registry.isVisible('sample.payload', 3)).toBe(true)
    expect(registry.getTitle('sample.payload', 3)).toBe('Item 3')
    expect(registry.execute('sample.payload', 3)).toBe(true)
    expect(runSpy).toHaveBeenCalledWith(3)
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
      shortcutHint: '0–5',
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

    registry.execute('sample.static', 'payload-1')
    expect(events).toEqual([])

    registry.execute('sample.static', 'payload-2', 'menu')
    expect(events).toEqual([{ id: 'sample.static', source: 'menu', payload: 'payload-2' }])

    registry.execute('sample.dynamic', undefined, 'shortcut')
    expect(events).toEqual([
      { id: 'sample.static', source: 'menu', payload: 'payload-2' },
      { id: 'sample.dynamic', source: 'shortcut', payload: undefined },
    ])

    unsub()
    registry.execute('sample.dynamic', undefined, 'palette')
    expect(events).toHaveLength(2)
  })
})
