import { Folder, HardDrive, Info, Keyboard, Share, SlidersHorizontal } from '@lucide/solid'
import { createEffect, For, Match, Switch, type Component } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { navRow } from 'styled-system/recipes'
import { useLibraryStore, useSettingsStore, useWorkspaceStore, type SettingsSectionId } from '@/stores'
import { Dialog } from '@/ui'
import { AboutSettingsSection } from './about-settings-section'
import { ExportSettingsSection } from './export-settings-section'
import { GeneralSettingsSection } from './general-settings-section'
import { KeyboardSettingsSection } from './keyboard-settings-section'
import { LibrarySettingsSection } from './library-settings-section'
import { StorageSettingsSection } from './storage-settings-section'

interface NavItem {
  id: SettingsSectionId
  label: string
  icon: Component<{ size?: number; class?: string }>
}

const SETTINGS_NAV: readonly NavItem[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'library', label: 'Library', icon: Folder },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'export', label: 'Export', icon: Share },
  { id: 'keyboard', label: 'Keyboard', icon: Keyboard },
  { id: 'about', label: 'About', icon: Info },
]

const dialogContentClass = css({
  maxW: 'settingsModalW',
  h: 'settingsModalH',
  maxH: 'full',
  p: '0',
  gap: '0',
  overflow: 'hidden',
})

const dialogHeaderClass = css({
  px: '4',
  h: 'topbar',
  borderBottom: 'hairline',
  flexShrink: 0,
})

const bodyLayoutClass = css({
  flex: '1',
  minH: '0',
  minW: '0',
  display: 'flex',
  flexDirection: 'row',
  _compactSidebar: {
    flexDirection: 'column',
  },
})

const navRailClass = css({
  w: 'settingsNavW',
  flexShrink: 0,
  bg: 'bg.surface',
  borderRight: 'hairline',
  p: '3',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  overflowY: 'auto',
  _compactSidebar: {
    w: 'full',
    flexDirection: 'row',
    borderRight: 'none',
    borderBottom: 'hairline',
    overflowY: 'hidden',
    overflowX: 'auto',
    py: '2',
  },
})

const navTabClass = cx(
  navRow(),
  css({
    flexShrink: 0,
    justifyContent: 'flex-start',
    gap: '2',
    border: 'none',
    bg: 'transparent',
    textAlign: 'left',
  }),
)

const contentPaneClass = css({
  minH: '0',
  minW: '0',
  overflowY: 'auto',
  p: '6',
  bg: 'bg.float',
})

export function SettingsDialog() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const tabRefs: Array<HTMLButtonElement | undefined> = []

  const open = () => workspace.settingsOpen()
  const activeSection = () => workspace.settingsSection()

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) {
        return
      }
      void settings?.refreshSettings()
    },
  )

  createEffect(
    () => (open() && activeSection() === 'storage' ? library.thumbEpoch() : -1),
    (epoch) => {
      if (epoch < 0) {
        return
      }
      void settings?.refreshStorageStats()
    },
  )

  const handleNavKeyDown = (index: number, e: KeyboardEvent) => {
    let nextIdx = -1
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (index + 1) % SETTINGS_NAV.length
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (index - 1 + SETTINGS_NAV.length) % SETTINGS_NAV.length
    } else if (e.key === 'Home') {
      nextIdx = 0
    } else if (e.key === 'End') {
      nextIdx = SETTINGS_NAV.length - 1
    } else {
      return
    }
    e.preventDefault()
    const target = SETTINGS_NAV[nextIdx]
    if (target) {
      workspace.setSettingsSection(target.id)
      tabRefs[nextIdx]?.focus()
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          workspace.closeSettings()
        }
      }}
      title="Settings"
      contentClass={dialogContentClass}
      headerClass={dialogHeaderClass}
      hotkeyScope="settings-dialog"
    >
      <div class={bodyLayoutClass}>
        <nav role="tablist" aria-label="Settings sections" aria-orientation="vertical" class={navRailClass}>
          <For each={SETTINGS_NAV}>
            {(item, index) => {
              const Icon = item.icon
              const selected = () => activeSection() === item.id
              return (
                <button
                  ref={(el) => {
                    tabRefs[index()] = el
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected() ? 'true' : 'false'}
                  data-active={selected() ? 'true' : 'false'}
                  tabindex={selected() ? 0 : -1}
                  class={navTabClass}
                  onClick={() => workspace.setSettingsSection(item.id)}
                  onKeyDown={(e) => handleNavKeyDown(index(), e)}
                >
                  <Icon size={15} class={css({ flexShrink: 0 })} />
                  <span>{item.label}</span>
                </button>
              )
            }}
          </For>
        </nav>

        <div role="tabpanel" aria-label={activeSection()} class={contentPaneClass}>
          <Switch>
            <Match when={activeSection() === 'general'}>
              <GeneralSettingsSection />
            </Match>
            <Match when={activeSection() === 'library'}>
              <LibrarySettingsSection />
            </Match>
            <Match when={activeSection() === 'storage'}>
              <StorageSettingsSection />
            </Match>
            <Match when={activeSection() === 'export'}>
              <ExportSettingsSection />
            </Match>
            <Match when={activeSection() === 'keyboard'}>
              <KeyboardSettingsSection />
            </Match>
            <Match when={activeSection() === 'about'}>
              <AboutSettingsSection />
            </Match>
          </Switch>
        </div>
      </div>
    </Dialog>
  )
}
