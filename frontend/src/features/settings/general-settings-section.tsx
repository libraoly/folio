import { css } from 'styled-system/css'
import { resolveActiveLibraryUuid } from '@/features/commands'
import { resetCommandUsage } from '@/lib/command-usage'
import type { AppearancePreference } from '@/lib/theme'
import { useLibraryStore, useSettingsStore, useWorkspaceStore } from '@/stores'
import { Button, SegmentedControl, type SegmentedOption } from '@/ui'
import { SettingsGroup, SettingsRow } from './settings-rows'

const APPEARANCE_OPTIONS: readonly SegmentedOption<AppearancePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Paper Light' },
  { value: 'dark', label: 'Darkroom' },
]

export function GeneralSettingsSection() {
  const workspace = useWorkspaceStore()
  const library = useLibraryStore()
  const settings = useSettingsStore()

  const handleAppearanceChange = (next: AppearancePreference) => {
    if (settings) {
      void settings.updateAppearance(next)
      return
    }
    workspace.setAppearancePreference(next, { animate: true, persist: true })
  }

  const handleResetRanking = () => {
    resetCommandUsage(resolveActiveLibraryUuid(library))
    library.emitNotice({ title: 'Command palette ranking reset', duration: 3000 })
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup title="Appearance">
        <SettingsRow label="Theme" description="Follow macOS appearance or lock to neutral Paper Light or Darkroom.">
          <SegmentedControl<AppearancePreference>
            aria-label="Appearance theme"
            value={workspace.appearancePreference()}
            options={APPEARANCE_OPTIONS}
            onChange={handleAppearanceChange}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Command Palette">
        <SettingsRow
          label="Ranking History"
          description="Clear learned command frequency and query affinity for the active library."
        >
          <Button variant="secondary" size="sm" onClick={handleResetRanking}>
            Reset Ranking
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
