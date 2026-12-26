import { createMemo } from 'solid-js'
import { css } from 'styled-system/css'
import { resolveActiveLibraryUuid } from '@/features/commands'
import { resetCommandUsage } from '@/lib/command-usage'
import type { LanguagePreference } from '@/lib/i18n'
import type { AppearancePreference } from '@/lib/theme'
import { useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore } from '@/stores'
import { Button, SegmentedControl, type SegmentedOption } from '@/ui'
import { SettingsGroup, SettingsRow } from './settings-rows'

export function GeneralSettingsSection() {
  const workspace = useWorkspaceStore()
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const m = useMessages()

  const appearanceOptions = createMemo<readonly SegmentedOption<AppearancePreference>[]>(() => [
    { value: 'system', label: m().settings.general.themeSystem },
    { value: 'light', label: m().settings.general.themeLight },
    { value: 'dark', label: m().settings.general.themeDark },
  ])

  const languageOptions = createMemo<readonly SegmentedOption<LanguagePreference>[]>(() => [
    { value: 'system', label: m().settings.general.languageSystem },
    { value: 'en', label: 'English' },
    { value: 'zh-CN', label: '简体中文' },
  ])

  const handleAppearanceChange = (next: AppearancePreference) => {
    if (settings) {
      void settings.updateAppearance(next)
      return
    }
    workspace.setAppearancePreference(next, { animate: true, persist: true })
  }

  const handleLanguageChange = (next: LanguagePreference) => {
    if (settings?.updateLanguage) {
      void settings.updateLanguage(next)
      return
    }
    workspace.setLanguagePreference?.(next, { persist: true })
  }

  const handleResetRanking = () => {
    resetCommandUsage(resolveActiveLibraryUuid(library))
    library.emitNotice({ title: m().settings.general.rankingResetNotice, duration: 3000 })
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup title={m().settings.general.appearanceGroup}>
        <SettingsRow label={m().settings.general.themeLabel} description={m().settings.general.themeDesc}>
          <SegmentedControl<AppearancePreference>
            aria-label={m().settings.general.themeAria}
            value={workspace.appearancePreference()}
            options={appearanceOptions()}
            onChange={handleAppearanceChange}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m().settings.general.languageGroup}>
        <SettingsRow label={m().settings.general.languageLabel} description={m().settings.general.languageDesc}>
          <SegmentedControl<LanguagePreference>
            aria-label={m().settings.general.languageAria}
            value={workspace.languagePreference?.() ?? 'system'}
            options={languageOptions()}
            onChange={handleLanguageChange}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m().settings.general.paletteGroup}>
        <SettingsRow label={m().settings.general.rankingLabel} description={m().settings.general.rankingDesc}>
          <Button variant="secondary" size="sm" onClick={handleResetRanking}>
            {m().settings.general.resetRankingBtn}
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
