import { lazy } from 'solid-js'

export {
  folioAppHotkeys,
  isFolioHotkeyId,
  SHORTCUT_GROUP_ORDER,
  type FolioHotkeyId,
  type ShortcutGroupName,
} from './app-hotkeys'
export const CommandPalette = lazy(() => import('./command-palette'), { export: 'CommandPalette' })
export function preloadCommandPalette(): void {
  void import('./command-palette')
}
export {
  CommandContext,
  CommandDialogsContext,
  CommandMenuItem,
  CommandProvider,
  useCommands,
  useRegisterCommandDialogs,
  type CommandMenuItemProps,
  type CommandProviderProps,
} from './command-context'
export { BrowseHotkeys, GlobalHotkeys, PhotoHotkeys } from './folio-hotkeys'
export {
  createFolioCommandRegistry,
  resolveActiveLibraryUuid,
  resolveCommandTargetIds,
  resolveMissingTargetIds,
  type FolioCommandContext,
  type FolioCommandDialogs,
  type FolioCommandRegistry,
} from './folio-commands'
export { ShortcutKbd, type ShortcutKbdProps } from './shortcut-kbd'
export { ShortcutReferenceList, type ShortcutReferenceListProps } from './shortcut-reference-list'
export const ShortcutsDialog = lazy(() => import('./shortcuts-dialog'), { export: 'ShortcutsDialog' })
export { ShortcutTooltip, useHotkeyAria, type ShortcutTooltipProps } from './shortcut-tooltip'
