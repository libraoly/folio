import { tinykeys } from 'tinykeys'

export type CommandCategory =
  | 'view'
  | 'selection'
  | 'filter'
  | 'triage'
  | 'tags'
  | 'collection'
  | 'missing'
  | 'folder'
  | 'tag'
  | 'library'
export type CommandTone = 'default' | 'danger'
export type ShortcutScope = 'browse' | 'browse-and-lightbox'
export type CommandTargetScope = 'photo' | 'collection' | 'filter' | 'global'
export type CommandPalettePriority = 'primary' | 'normal' | 'low'
export type CommandExecutionSource = 'palette' | 'menu' | 'batchbar' | 'sidebar' | 'shortcut'

export interface CommandExecutionEvent {
  id: string
  source: CommandExecutionSource
  payload?: unknown
}

export interface CommandShortcut {
  binding?: string
  extraBindings?: readonly string[]
  display: string
  allowRepeat?: boolean
  allowInEditable?: boolean
  scope: ShortcutScope
}

export interface CommandDefinition<TCtx, TPayload = void> {
  id: string
  title: string | ((ctx: TCtx, payload: TPayload) => string)
  category: CommandCategory
  keywords?: readonly string[]
  tone?: CommandTone
  palette?: boolean
  targetScope?: CommandTargetScope
  palettePriority?: CommandPalettePriority
  transfersFocus?: boolean | ((ctx: TCtx, payload: TPayload) => boolean)
  shortcut?: CommandShortcut
  when?: (ctx: TCtx, payload: TPayload) => boolean
  enabled?: (ctx: TCtx, payload: TPayload) => boolean
  active?: (ctx: TCtx, payload: TPayload) => boolean
  run: (ctx: TCtx, payload: TPayload) => void
}

interface StoredCommand<TCtx> {
  id: string
  title: string | ((ctx: TCtx, payload: unknown) => string)
  category: CommandCategory
  keywords?: readonly string[]
  tone?: CommandTone
  palette?: boolean
  targetScope?: CommandTargetScope
  palettePriority?: CommandPalettePriority
  transfersFocus?: boolean | ((ctx: TCtx, payload: unknown) => boolean)
  shortcut?: CommandShortcut
  when?: (ctx: TCtx, payload: unknown) => boolean
  enabled?: (ctx: TCtx, payload: unknown) => boolean
  active?: (ctx: TCtx, payload: unknown) => boolean
  run: (ctx: TCtx, payload: unknown) => void
}

export interface AttachShortcutsOptions {
  isLightboxOpen: () => boolean
  isBlocked?: () => boolean
  target?: Window | HTMLElement
}

export interface CommandRegistry<TCtx> {
  register: <TPayload = void>(cmd: CommandDefinition<TCtx, TPayload>) => void
  get: (id: string) => CommandDefinition<TCtx, unknown> | undefined
  list: (category?: CommandCategory) => CommandDefinition<TCtx, unknown>[]
  isVisible: <TPayload = void>(id: string, payload?: TPayload) => boolean
  isEnabled: <TPayload = void>(id: string, payload?: TPayload) => boolean
  isActive: <TPayload = void>(id: string, payload?: TPayload) => boolean
  getTitle: <TPayload = void>(id: string, payload?: TPayload) => string
  getShortcutDisplay: (id: string) => string | undefined
  transfersFocus: <TPayload = void>(id: string, payload?: TPayload) => boolean
  execute: <TPayload = void>(id: string, payload?: TPayload, source?: CommandExecutionSource) => boolean
  subscribeExecution: (listener: (event: CommandExecutionEvent) => void) => () => void
  attachShortcuts: (options: AttachShortcutsOptions) => () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

function isModalOrMenuOpen(excludeLightbox: boolean): boolean {
  const selector = excludeLightbox
    ? "[role='dialog']:not([data-lightbox='true']), [role='alertdialog'], [role='menu']"
    : "[role='dialog'], [role='alertdialog'], [role='menu']"
  return Boolean(document.querySelector(selector))
}

export function createCommandRegistry<TCtx>(getContext: () => TCtx): CommandRegistry<TCtx> {
  const commands = new Map<string, StoredCommand<TCtx>>()
  const executionListeners = new Set<(event: CommandExecutionEvent) => void>()

  const notifyExecution = (id: string, source: CommandExecutionSource, payload: unknown) => {
    for (const listener of executionListeners) {
      listener({ id, source, payload })
    }
  }

  const register = <TPayload = void>(cmd: CommandDefinition<TCtx, TPayload>) => {
    commands.set(cmd.id, cmd as unknown as StoredCommand<TCtx>)
  }

  const get = (id: string) => commands.get(id)

  const list = (category?: CommandCategory) => {
    const all = Array.from(commands.values())
    if (!category) {
      return all
    }
    return all.filter((cmd) => cmd.category === category)
  }

  const isVisible = <TPayload = void>(id: string, payload?: TPayload): boolean => {
    const cmd = commands.get(id)
    if (!cmd) {
      return false
    }
    if (!cmd.when) {
      return true
    }
    return cmd.when(getContext(), payload)
  }

  const isEnabled = <TPayload = void>(id: string, payload?: TPayload): boolean => {
    const cmd = commands.get(id)
    if (!cmd) {
      return false
    }
    if (cmd.when && !cmd.when(getContext(), payload)) {
      return false
    }
    if (!cmd.enabled) {
      return true
    }
    return cmd.enabled(getContext(), payload)
  }

  const isActive = <TPayload = void>(id: string, payload?: TPayload): boolean => {
    const cmd = commands.get(id)
    if (!cmd || !cmd.active) {
      return false
    }
    return cmd.active(getContext(), payload)
  }

  const getTitle = <TPayload = void>(id: string, payload?: TPayload): string => {
    const cmd = commands.get(id)
    if (!cmd) {
      return ''
    }
    return typeof cmd.title === 'function' ? cmd.title(getContext(), payload) : cmd.title
  }

  const getShortcutDisplay = (id: string): string | undefined => commands.get(id)?.shortcut?.display

  const transfersFocus = <TPayload = void>(id: string, payload?: TPayload): boolean => {
    const cmd = commands.get(id)
    if (!cmd || cmd.transfersFocus === undefined) {
      return false
    }
    return typeof cmd.transfersFocus === 'function' ? cmd.transfersFocus(getContext(), payload) : cmd.transfersFocus
  }

  const execute = <TPayload = void>(id: string, payload?: TPayload, source?: CommandExecutionSource): boolean => {
    const cmd = commands.get(id)
    if (!cmd) {
      return false
    }
    const ctx = getContext()
    if (cmd.when && !cmd.when(ctx, payload)) {
      return false
    }
    if (cmd.enabled && !cmd.enabled(ctx, payload)) {
      return false
    }
    cmd.run(ctx, payload)
    if (source !== undefined) {
      notifyExecution(id, source, payload)
    }
    return true
  }

  const subscribeExecution = (listener: (event: CommandExecutionEvent) => void): (() => void) => {
    executionListeners.add(listener)
    return () => {
      executionListeners.delete(listener)
    }
  }

  const attachShortcuts = (options: AttachShortcutsOptions): (() => void) => {
    const keyMap: Record<string, (e: KeyboardEvent) => void> = {}

    for (const cmd of commands.values()) {
      const sc = cmd.shortcut
      if (!sc?.binding && (!sc?.extraBindings || sc.extraBindings.length === 0)) {
        continue
      }
      const handler = (e: KeyboardEvent) => {
        if (e.defaultPrevented || e.isComposing || e.keyCode === 229) {
          return
        }
        if (options.isBlocked?.()) {
          return
        }
        if (!sc.allowRepeat && e.repeat) {
          return
        }
        if (sc.scope === 'browse' && options.isLightboxOpen()) {
          return
        }
        if (isEditableTarget(e.target)) {
          const allowModInEditable = Boolean(sc.allowInEditable && (e.metaKey || e.ctrlKey))
          if (!allowModInEditable) {
            return
          }
        }
        if (isModalOrMenuOpen(sc.scope === 'browse-and-lightbox')) {
          return
        }
        const ctx = getContext()
        if (cmd.when && !cmd.when(ctx, undefined)) {
          return
        }
        if (cmd.enabled && !cmd.enabled(ctx, undefined)) {
          return
        }
        e.preventDefault()
        cmd.run(ctx, undefined)
        notifyExecution(cmd.id, 'shortcut', undefined)
      }
      if (sc.binding) {
        keyMap[sc.binding] = handler
      }
      if (sc.extraBindings) {
        for (const extra of sc.extraBindings) {
          keyMap[extra] = handler
        }
      }
    }

    return tinykeys(options.target ?? window, keyMap, { ignore: () => false })
  }

  return {
    register,
    get,
    list,
    isVisible,
    isEnabled,
    isActive,
    getTitle,
    getShortcutDisplay,
    transfersFocus,
    execute,
    subscribeExecution,
    attachShortcuts,
  }
}
