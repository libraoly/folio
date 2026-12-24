import { createHotkey, HotkeysProvider, useAppHotkeys } from '@tanstack/solid-hotkeys'
import { folioAppHotkeys, type FolioHotkeyId } from './appHotkeys'
import { useCommands } from './CommandContext'

const GLOBAL_IDS: readonly FolioHotkeyId[] = ['command.palette', 'help.shortcuts', 'edit.undo']

const NAVIGATION_IDS: readonly FolioHotkeyId[] = [
  'nav.allPhotos',
  'nav.missing',
  'nav.targetCollection',
  'nav.jumpCollections',
  'nav.jumpFolders',
  'nav.jumpTags',
]

const PHOTO_IDS: readonly FolioHotkeyId[] = [
  'view.toggleInspector',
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
]

const BROWSE_IDS: readonly FolioHotkeyId[] = [
  'view.toggleSidebar',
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
    createHotkey(
      () => appHotkeys()[id] ?? folioAppHotkeys[id],
      () => {
        commands.execute(id, undefined, 'shortcut')
      },
      () => ({
        enabled: commands.isVisible(id) && commands.isEnabled(id),
      }),
    )
  }

  return null
}

export function GlobalHotkeys() {
  return <RegisterCommandHotkeys ids={GLOBAL_IDS} />
}

export function NavigationHotkeys() {
  return (
    <HotkeysProvider scope="navigation">
      <RegisterCommandHotkeys ids={NAVIGATION_IDS} />
    </HotkeysProvider>
  )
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
