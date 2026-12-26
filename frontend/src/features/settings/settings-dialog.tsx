import { Folder, HardDrive, Info, Keyboard, Share, SlidersHorizontal } from '@lucide/solid'
import { createEffect, createMemo, For, Match, Switch, type Component } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { navRow } from 'styled-system/recipes'
import { useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore, type SettingsSectionId } from '@/stores'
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
  bg: 'bg.sidebar',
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
  bg: 'bg.sidebar',
  p: '3',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  overflowY: 'auto',
  _compactSidebar: {
    w: 'full',
    flexDirection: 'row',
    borderBottom: 'subtle',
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
  flex: '1',
  minH: '0',
  minW: '0',
  overflowY: 'auto',
  p: '6',
  bg: 'bg.canvas',
})

export function SettingsDialog() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const tabRefs: Array<HTMLButtonElement | undefined> = []

  const navItems = createMemo<readonly NavItem[]>(() => [
    { id: 'general', label: m().settings.tabs.general, icon: SlidersHorizontal },
    { id: 'library', label: m().settings.tabs.library, icon: Folder },
    { id: 'storage', label: m().settings.tabs.storage, icon: HardDrive },
    { id: 'export', label: m().settings.tabs.export, icon: Share },
    { id: 'keyboard', label: m().settings.tabs.keyboard, icon: Keyboard },
    { id: 'about', label: m().settings.tabs.about, icon: Info },
  ])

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
    const items = navItems()
    let nextIdx = -1
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIdx = (index + 1) % items.length
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIdx = (index - 1 + items.length) % items.length
    } else if (e.key === 'Home') {
      nextIdx = 0
    } else if (e.key === 'End') {
      nextIdx = items.length - 1
    } else {
      return
    }
    e.preventDefault()
    const target = items[nextIdx]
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
      title={m().settings.title}
      contentClass={dialogContentClass}
      headerClass={dialogHeaderClass}
      hotkeyScope="settings-dialog"
    >
      <div class={bodyLayoutClass}>
        <nav
          role="tablist"
          aria-label={m().settings.sectionsAria}
          aria-orientation="vertical"
          data-theme-surface="true"
          class={navRailClass}
        >
          <For each={navItems()}>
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

        <div
          role="tabpanel"
          aria-label={navItems().find((n) => n.id === activeSection())?.label ?? activeSection()}
          data-theme-surface="true"
          class={contentPaneClass}
        >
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
