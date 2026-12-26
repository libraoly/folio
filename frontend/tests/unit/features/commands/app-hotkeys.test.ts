import { findAppHotkeyConflicts, formatForAria, formatForDisplay, type DisplayHotkey } from '@tanstack/solid-hotkeys'
import { describe, expect, it } from 'vite-plus/test'
import { folioAppHotkeys, SHORTCUT_GROUP_ORDER } from '@/features/commands/app-hotkeys'

function requireDisplayHotkey(binding: DisplayHotkey | null): DisplayHotkey {
  if (!binding) {
    throw new Error('Expected non-null hotkey binding')
  }
  return binding
}

describe('folioAppHotkeys', () => {
  it('declares zero hotkey conflicts across mac, windows, and linux', () => {
    expect(findAppHotkeyConflicts(folioAppHotkeys, { platforms: ['mac', 'windows', 'linux'] })).toEqual([])
  })

  it('assigns every hotkey to a known cheat sheet group', () => {
    const validGroups = new Set<string>(SHORTCUT_GROUP_ORDER)
    for (const [id, entry] of Object.entries(folioAppHotkeys)) {
      expect(entry.meta?.name, `Missing meta.name for ${id}`).toBeTruthy()
      expect(validGroups.has(entry.meta?.group ?? ''), `Invalid group for ${id}`).toBe(true)
    }
  })

  it('formats display labels and aria-keyshortcuts per platform', () => {
    expect(formatForDisplay(requireDisplayHotkey(folioAppHotkeys['command.palette'].hotkey), { platform: 'mac' })).toBe(
      '⌘ K',
    )
    expect(
      formatForDisplay(requireDisplayHotkey(folioAppHotkeys['command.palette'].hotkey), { platform: 'windows' }),
    ).toBe('Ctrl+K')
    expect(
      formatForDisplay(requireDisplayHotkey(folioAppHotkeys['view.toggleSidebar'].hotkey), { platform: 'mac' }),
    ).toBe('⌘ \\')
    expect(formatForDisplay(requireDisplayHotkey(folioAppHotkeys['filter.clearAll'].hotkey), { platform: 'mac' })).toBe(
      '⇧ ⌘ ⌫',
    )
    expect(formatForDisplay(requireDisplayHotkey(folioAppHotkeys['help.shortcuts'].hotkey), { platform: 'mac' })).toBe(
      '?',
    )
    expect(
      formatForDisplay(requireDisplayHotkey(folioAppHotkeys['filter.focusSearch'].hotkey), { platform: 'mac' }),
    ).toBe('⌘ F')

    expect(formatForAria(folioAppHotkeys['command.palette'].hotkey, { platform: 'mac' })).toBe('Meta+K')
    expect(formatForAria(folioAppHotkeys['command.palette'].hotkey, { platform: 'linux' })).toBe('Control+K')
    expect(formatForAria(folioAppHotkeys['triage.pick'].hotkey, { platform: 'mac' })).toBe('P')
  })
})
