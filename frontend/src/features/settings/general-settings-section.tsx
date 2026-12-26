import { createMemo, For } from 'solid-js'
import { css } from 'styled-system/css'
import { resolveActiveLibraryUuid } from '@/features/commands'
import { resetCommandUsage } from '@/lib/command-usage'
import type { LanguagePreference } from '@/lib/i18n'
import type { AppearancePreference } from '@/lib/theme'
import { useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore } from '@/stores'
import { Button, SegmentedControl, Switch, type SegmentedOption } from '@/ui'
import { SettingsBlockRow, SettingsGroup, SettingsRow } from './settings-rows'

const cardsGridClass = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: '3',
})

const themeCardBtnClass = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '1.5',
  p: '1.5',
  bg: 'transparent',
  borderRadius: 'panel',
  borderStyle: 'solid',
  borderWidth: 'hairline',
  borderColor: 'transparent',
  cursor: 'pointer',
  userSelect: 'none',
  transitionProperty: 'border-color, background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
  },
  _active: {
    transform: 'scale(0.98)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  "&[aria-checked='true']": {
    borderColor: 'accent.default',
    bg: 'bg.fill',
  },
  _motionReduce: {
    transitionProperty: 'border-color, background-color',
    _active: {
      transform: 'none',
    },
  },
})

const themePreviewFrameClass = css({
  position: 'relative',
  w: 'full',
  h: 'themePreviewH',
  borderRadius: 'control',
  border: 'subtle',
  overflow: 'hidden',
  display: 'flex',
})

const lightHalfClass = css({
  flex: '1',
  h: 'full',
  display: 'flex',
  bg: 'paper.sidebar',
})

const lightCanvasPreviewClass = css({
  flex: '1',
  m: '1',
  ml: '0',
  borderRadius: 'badge',
  bg: 'paper.canvas',
  p: '1.5',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '1',
})

const lightTileSwatchClass = css({
  borderRadius: 'photo',
  bg: 'paper.raised',
})

const darkHalfClass = css({
  flex: '1',
  h: 'full',
  display: 'flex',
  bg: 'graphite.sidebar',
})

const darkCanvasPreviewClass = css({
  flex: '1',
  m: '1',
  ml: '0',
  borderRadius: 'badge',
  bg: 'graphite.canvas',
  p: '1.5',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '1',
})

const darkTileSwatchClass = css({
  borderRadius: 'photo',
  bg: 'graphite.raised',
})

const cardLabelClass = css({
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.secondary',
  "[aria-checked='true'] &": {
    color: 'fg.default',
  },
})

function ThemePreviewThumb(props: { mode: AppearancePreference }) {
  if (props.mode === 'light') {
    return (
      <div class={themePreviewFrameClass} aria-hidden="true">
        <div class={lightHalfClass}>
          <div class={css({ w: 'colThumb', flexShrink: 0 })} />
          <div class={lightCanvasPreviewClass}>
            <div class={lightTileSwatchClass} />
            <div class={lightTileSwatchClass} />
            <div class={lightTileSwatchClass} />
            <div class={lightTileSwatchClass} />
          </div>
        </div>
      </div>
    )
  }
  if (props.mode === 'dark') {
    return (
      <div class={themePreviewFrameClass} aria-hidden="true">
        <div class={darkHalfClass}>
          <div class={css({ w: 'colThumb', flexShrink: 0 })} />
          <div class={darkCanvasPreviewClass}>
            <div class={darkTileSwatchClass} />
            <div class={darkTileSwatchClass} />
            <div class={darkTileSwatchClass} />
            <div class={darkTileSwatchClass} />
          </div>
        </div>
      </div>
    )
  }
  return (
    <div class={themePreviewFrameClass} aria-hidden="true">
      <div class={lightHalfClass}>
        <div class={css({ w: 'anchorDot', flexShrink: 0 })} />
        <div class={lightCanvasPreviewClass}>
          <div class={lightTileSwatchClass} />
          <div class={lightTileSwatchClass} />
        </div>
      </div>
      <div class={darkHalfClass}>
        <div class={css({ w: 'anchorDot', flexShrink: 0 })} />
        <div class={darkCanvasPreviewClass}>
          <div class={darkTileSwatchClass} />
          <div class={darkTileSwatchClass} />
        </div>
      </div>
    </div>
  )
}

export function GeneralSettingsSection() {
  const workspace = useWorkspaceStore()
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const m = useMessages()
  const cardRefs: Array<HTMLButtonElement | undefined> = []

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

  const handleThemeKeyDown = (index: number, e: KeyboardEvent) => {
    const opts = appearanceOptions()
    let nextIdx = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (index + 1) % opts.length
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (index - 1 + opts.length) % opts.length
    } else {
      return
    }
    e.preventDefault()
    const target = opts[nextIdx]
    if (target) {
      handleAppearanceChange(target.value)
      cardRefs[nextIdx]?.focus()
    }
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup title={m().settings.general.appearanceGroup} description={m().settings.general.themeDesc}>
        <SettingsBlockRow>
          <div role="radiogroup" aria-label={m().settings.general.themeAria} class={cardsGridClass}>
            <For each={appearanceOptions()}>
              {(opt, index) => {
                const selected = () => workspace.appearancePreference() === opt.value
                return (
                  <button
                    ref={(el) => {
                      cardRefs[index()] = el
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected() ? 'true' : 'false'}
                    tabindex={selected() ? 0 : -1}
                    class={themeCardBtnClass}
                    onClick={() => handleAppearanceChange(opt.value)}
                    onKeyDown={(e) => handleThemeKeyDown(index(), e)}
                  >
                    <ThemePreviewThumb mode={opt.value} />
                    <span class={cardLabelClass}>{opt.label}</span>
                  </button>
                )
              }}
            </For>
          </div>
        </SettingsBlockRow>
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

      <SettingsGroup title={m().settings.general.feedbackGroup}>
        <SettingsRow label={m().settings.general.hapticsLabel} description={m().settings.general.hapticsDesc}>
          <Switch
            checked={workspace.hapticsEnabled()}
            onChange={(checked) => workspace.setHapticsEnabled(checked)}
            aria-label={m().settings.general.hapticsLabel}
          />
        </SettingsRow>
        <SettingsRow label={m().settings.general.soundLabel} description={m().settings.general.soundDesc}>
          <Switch
            checked={workspace.soundEffectsEnabled()}
            onChange={(checked) => workspace.setSoundEffectsEnabled(checked)}
            aria-label={m().settings.general.soundLabel}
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
