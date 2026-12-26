import { createContext, onSettled, Show, useContext, type ParentProps } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { recordPaletteUsage } from '@/lib/command-usage'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { MenuItem } from '@/ui'
import { isFolioHotkeyId } from './app-hotkeys'
import {
  createFolioCommandRegistry,
  resolveActiveLibraryUuid,
  type FolioCommandDialogs,
  type FolioCommandRegistry,
} from './folio-commands'
import { ShortcutKbd } from './shortcut-kbd'

export const CommandContext = createContext<FolioCommandRegistry | null>(null)
export const CommandDialogsContext = createContext<((dialogs: FolioCommandDialogs) => () => void) | null>(null)

export interface CommandProviderProps extends ParentProps {
  dialogs?: FolioCommandDialogs
  registry?: FolioCommandRegistry
}

export function CommandProvider(props: CommandProviderProps) {
  const workspace = useWorkspaceStore()
  const library = useLibraryStore()
  const activeDialogs: FolioCommandDialogs = props.dialogs ?? {}

  const registry =
    props.registry ??
    createFolioCommandRegistry(() => ({
      workspace,
      library,
      dialogs: activeDialogs,
    }))

  onSettled(() => {
    return registry.subscribeExecution((ev) => {
      if (ev.source !== 'menu' && ev.source !== 'batchbar' && ev.source !== 'sidebar') {
        return
      }
      if (
        ev.id === 'command.palette' ||
        ev.id === 'help.shortcuts' ||
        ev.id === 'edit.undo' ||
        ev.id === 'palette.resetRanking'
      ) {
        return
      }
      let usageKey: string
      if (ev.id.startsWith('triage.rate.')) {
        usageKey = 'cmd:triage.setRating'
      } else {
        const def = registry.get(ev.id)
        if (!def || def.palette === false) {
          return
        }
        usageKey = `cmd:${ev.id}`
      }
      const isPhotoContext = workspace.lightboxOpen() || workspace.selectedAssetIds().size > 0
      recordPaletteUsage(resolveActiveLibraryUuid(library), usageKey, {
        source: ev.source,
        isPhotoContext,
      })
    })
  })

  const registerDialogs = (next: FolioCommandDialogs) => {
    const prev = { ...activeDialogs }
    Object.assign(activeDialogs, next)
    return () => {
      for (const key of Object.keys(next) as Array<keyof FolioCommandDialogs>) {
        if (prev[key] !== undefined) {
          ;(activeDialogs as Record<string, unknown>)[key] = prev[key]
        } else {
          delete activeDialogs[key]
        }
      }
    }
  }

  return (
    <CommandContext value={registry}>
      <CommandDialogsContext value={registerDialogs}>{props.children}</CommandDialogsContext>
    </CommandContext>
  )
}

export function useCommands(): FolioCommandRegistry {
  const ctx = useContext(CommandContext)
  if (!ctx) {
    throw new Error('useCommands must be used within CommandProvider')
  }
  return ctx
}

export function useRegisterCommandDialogs() {
  return useContext(CommandDialogsContext) ?? undefined
}

export interface CommandMenuItemProps<TPayload = void> {
  id: string
  payload?: TPayload
  icon?: JSX.Element
  label?: string
  showShortcut?: boolean
  class?: string
}

export function CommandMenuItem<TPayload = void>(props: CommandMenuItemProps<TPayload>) {
  const commands = useCommands()
  const cmd = () => commands.get(props.id)
  const visible = () => commands.isVisible(props.id, props.payload)
  const disabled = () => !commands.isEnabled(props.id, props.payload)
  const title = () => props.label ?? commands.getTitle(props.id, props.payload)
  const shortcutEl = () => {
    if (props.showShortcut === false) {
      return undefined
    }
    const def = cmd()
    if (!def) {
      return undefined
    }
    if (def.hotkeyId && isFolioHotkeyId(def.hotkeyId)) {
      return <ShortcutKbd id={def.hotkeyId} />
    }
    if (def.shortcutHint) {
      return <ShortcutKbd label={def.shortcutHint} />
    }
    return undefined
  }

  return (
    <Show when={visible()}>
      <MenuItem
        tone={cmd()?.tone}
        disabled={disabled()}
        shortcut={shortcutEl()}
        active={commands.isActive(props.id, props.payload)}
        class={props.class}
        onSelect={() => commands.execute(props.id, props.payload, 'menu')}
      >
        {props.icon}
        <span>{title()}</span>
      </MenuItem>
    </Show>
  )
}
