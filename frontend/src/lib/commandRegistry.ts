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
export type CommandScope = 'global' | 'navigation' | 'photo' | 'browse' | 'lightbox'
export type CommandTargetScope = 'photo' | 'collection' | 'filter' | 'global'
export type CommandPalettePriority = 'primary' | 'normal' | 'low'
export type CommandExecutionSource = 'palette' | 'menu' | 'batchbar' | 'sidebar' | 'shortcut'

export interface CommandExecutionEvent {
  id: string
  source: CommandExecutionSource
  payload?: unknown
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
  hotkeyId?: string
  shortcutHint?: string
  scope?: CommandScope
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
  hotkeyId?: string
  shortcutHint?: string
  scope?: CommandScope
  when?: (ctx: TCtx, payload: unknown) => boolean
  enabled?: (ctx: TCtx, payload: unknown) => boolean
  active?: (ctx: TCtx, payload: unknown) => boolean
  run: (ctx: TCtx, payload: unknown) => void
}

export interface CommandRegistry<TCtx> {
  register: <TPayload = void>(cmd: CommandDefinition<TCtx, TPayload>) => void
  get: (id: string) => CommandDefinition<TCtx, unknown> | undefined
  list: (category?: CommandCategory) => CommandDefinition<TCtx, unknown>[]
  isVisible: <TPayload = void>(id: string, payload?: TPayload) => boolean
  isEnabled: <TPayload = void>(id: string, payload?: TPayload) => boolean
  isActive: <TPayload = void>(id: string, payload?: TPayload) => boolean
  getTitle: <TPayload = void>(id: string, payload?: TPayload) => string
  transfersFocus: <TPayload = void>(id: string, payload?: TPayload) => boolean
  execute: <TPayload = void>(id: string, payload?: TPayload, source?: CommandExecutionSource) => boolean
  subscribeExecution: (listener: (event: CommandExecutionEvent) => void) => () => void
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

  return {
    register,
    get,
    list,
    isVisible,
    isEnabled,
    isActive,
    getTitle,
    transfersFocus,
    execute,
    subscribeExecution,
  }
}
