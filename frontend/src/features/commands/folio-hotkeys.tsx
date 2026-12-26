import { createHotkey, HotkeysProvider, useAppHotkeys } from '@tanstack/solid-hotkeys'
import { createMemo } from 'solid-js'
import { folioAppHotkeys, type FolioHotkeyId } from './app-hotkeys'
import { useCommands } from './command-context'

const GLOBAL_IDS: readonly FolioHotkeyId[] = ['command.palette', 'help.shortcuts', 'settings.open', 'edit.undo']

const PHOTO_IDS: readonly FolioHotkeyId[] = [
  'view.toggleInspector',
  'asset.revealInFinder',
  'asset.copyPath',
  'triage.pick',
  'triage.reject',
  'triage.unflag',
  'triage.rate.0',
  'triage.rate.1',
  'triage.rate.2',
  'triage.rate.3',
  'triage.rate.4',
  'triage.rate.5',
  'tags.editSelection',
  'collection.quickAdd',
  'export.open',
]

const BROWSE_IDS: readonly FolioHotkeyId[] = [
  'view.toggleSidebar',
  'view.compare',
  'view.densityDecrease',
  'view.densityIncrease',
  'view.toggleBadges',
  'filter.focusSearch',
  'filter.toggleBar',
  'filter.clearAll',
  'selection.selectAll',
  'selection.clear',
  'collection.removeSelected',
]

function RegisterCommandHotkeys(props: { ids: readonly FolioHotkeyId[] }) {
  const commands = useCommands()
  const appHotkeys = useAppHotkeys()

  for (const id of props.ids) {
    const enabled = createMemo(() => commands.isVisible(id) && commands.isEnabled(id))
    createHotkey(
      () => appHotkeys()[id] ?? folioAppHotkeys[id],
      () => {
        commands.execute(id, undefined, 'shortcut')
      },
      () => ({
        enabled: enabled(),
      }),
    )
  }

  return null
}

export function GlobalHotkeys() {
  return <RegisterCommandHotkeys ids={GLOBAL_IDS} />
}

export function PhotoHotkeys() {
  return (
    <HotkeysProvider scope="photo">
      <RegisterCommandHotkeys ids={PHOTO_IDS} />
    </HotkeysProvider>
  )
}

export function BrowseHotkeys() {
  return <RegisterCommandHotkeys ids={BROWSE_IDS} />
}
