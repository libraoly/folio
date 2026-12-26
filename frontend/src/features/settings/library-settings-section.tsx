import { Copy, FolderOpen, Plus, Trash2 } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useSettingsStore, useWorkspaceStore, type LibraryDTO } from '@/stores'
import { AlertDialog, Badge, Button, TextField, TextFieldInput } from '@/ui'
import { SettingsBlockRow, SettingsGroup, SettingsRow } from './settings-rows'

const pathRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
})

const monoValueClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
})

const libListClass = css({
  display: 'flex',
  flexDirection: 'column',
  '& > *:not(:last-child)': {
    borderBottom: 'hairline',
  },
})

const libItemClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  py: '2.5',
  minW: '0',
})

const libMetaColClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
  minW: '0',
  flex: '1',
})

const libTitleRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
})

const libActionsClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

function formatLastOpened(ms: number): string {
  if (!ms || ms <= 0) {
    return ''
  }
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  } catch {
    return ''
  }
}

export function LibrarySettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()

  const activeName = createMemo(() => settings?.librarySettings()?.name ?? library.activeLibrary().name)
  const activeDir = createMemo(() => settings?.librarySettings()?.dir ?? library.activeLibrary().dir)
  const defaultExportDir = createMemo(() => settings?.librarySettings()?.defaultExportDir ?? '')
  const formatVersion = createMemo(() => settings?.librarySettings()?.formatVersion ?? 1)
  const schemaVersion = createMemo(() => settings?.librarySettings()?.schemaVersion ?? 3)

  const [nameDraft, setNameDraft] = createSignal(untrack(activeName))
  const [nameError, setNameError] = createSignal<string | null>(null)
  const [confirmRemoveLib, setConfirmRemoveLib] = createSignal<LibraryDTO | null>(null)
  const [removingLib, setRemovingLib] = createSignal(false)
  const [pickingDir, setPickingDir] = createSignal(false)

  createEffect(
    () => activeName(),
    (next) => {
      setNameDraft(next)
      setNameError(null)
    },
  )

  const commitName = async () => {
    const trimmed = nameDraft().trim()
    if (!trimmed) {
      setNameError('Library name cannot be empty.')
      setNameDraft(activeName())
      return
    }
    if (trimmed === activeName()) {
      setNameError(null)
      return
    }
    setNameError(null)
    const ok = await settings?.updateLibrarySettings({ name: trimmed })
    if (!ok) {
      setNameDraft(activeName())
    }
  }

  const handleCopyPath = async () => {
    const dir = activeDir()
    if (!dir || typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }
    try {
      await navigator.clipboard.writeText(dir)
      library.emitNotice({ title: 'Copied library path', duration: 2500 })
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const handleChooseExportDir = async () => {
    if (!settings || pickingDir()) {
      return
    }
    setPickingDir(true)
    try {
      const chosen = await settings.pickDefaultExportDir()
      if (chosen) {
        await settings.updateLibrarySettings({ defaultExportDir: chosen })
      }
    } finally {
      setPickingDir(false)
    }
  }

  const handleResetExportDir = () => {
    void settings?.updateLibrarySettings({ defaultExportDir: '' })
  }

  const handleConfirmRemove = async () => {
    const target = confirmRemoveLib()
    if (!target || !settings || removingLib()) {
      return
    }
    setRemovingLib(true)
    try {
      const ok = await settings.removeRegisteredLibrary(target.dir)
      if (ok) {
        setConfirmRemoveLib(null)
      }
    } finally {
      setRemovingLib(false)
    }
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup title="Current Library">
        <SettingsRow label="Name" align={nameError() ? 'start' : 'center'}>
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '1', alignItems: 'flex-end' })}>
            <TextField size="sm" value={nameDraft()} class={css({ w: 'settingsControlW' })}>
              <TextFieldInput
                type="text"
                aria-label="Library name"
                value={nameDraft()}
                maxlength={120}
                disabled={!library.wailsConnected()}
                onInput={(e) => {
                  setNameDraft(e.currentTarget.value)
                  if (nameError()) {
                    setNameError(null)
                  }
                }}
                onBlur={() => {
                  void commitName()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.blur()
                  } else if (e.key === 'Escape') {
                    setNameDraft(activeName())
                    setNameError(null)
                  }
                }}
              />
            </TextField>
            <Show when={nameError()}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
          </div>
        </SettingsRow>

        <SettingsRow label="Location">
          <div class={pathRowClass}>
            <span class={monoValueClass} title={activeDir()}>
              {activeDir() ? middleTruncate(activeDir(), 34) : '—'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || !activeDir()}
              onClick={() => void settings?.revealPath(activeDir())}
            >
              Reveal
            </Button>
            <Button
              variant="ghost"
              size="iconSm"
              aria-label="Copy library path"
              title="Copy library path"
              disabled={!activeDir()}
              onClick={() => void handleCopyPath()}
            >
              <Copy size={13} />
            </Button>
          </div>
        </SettingsRow>

        <SettingsRow label="Default Export Folder" description="Saved inside this library’s library.json.">
          <div class={pathRowClass}>
            <span class={monoValueClass} title={defaultExportDir() || library.defaultExportDir()}>
              {defaultExportDir() ? middleTruncate(defaultExportDir(), 26) : 'Downloads (Default)'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || pickingDir()}
              onClick={() => void handleChooseExportDir()}
            >
              {pickingDir() ? 'Choosing…' : 'Choose…'}
            </Button>
            <Show when={defaultExportDir().length > 0}>
              <Button variant="ghost" size="sm" onClick={handleResetExportDir}>
                Reset
              </Button>
            </Show>
          </div>
        </SettingsRow>

        <SettingsRow label="Format">
          <span class={monoValueClass}>
            v{formatVersion()} · SQLite Schema v{schemaVersion()}
          </span>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup
        title="Registered Libraries"
        action={
          <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '1.5' })}>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || library.busy()}
              onClick={() => {
                workspace.closeSettings()
                workspace.setCreateLibOpen(true)
              }}
            >
              <Plus size={13} />
              New…
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || library.busy()}
              onClick={() => {
                workspace.closeSettings()
                library.openLibraryDialog()
              }}
            >
              <FolderOpen size={13} />
              Open…
            </Button>
          </div>
        }
      >
        <SettingsBlockRow>
          <div class={libListClass}>
            <For each={library.registeredLibraries()} keyed={(lib) => lib.dir}>
              {(lib) => {
                const openedLabel = () => formatLastOpened(lib().lastOpened)
                return (
                  <div class={libItemClass}>
                    <div class={libMetaColClass}>
                      <div class={libTitleRowClass}>
                        <span
                          class={css({
                            textStyle: 'control',
                            color: 'fg.default',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          })}
                        >
                          {lib().name}
                        </span>
                        <Show when={lib().active}>
                          <Badge tone="accent">Active</Badge>
                        </Show>
                        <Show when={!lib().exists}>
                          <Badge tone="warn">Missing</Badge>
                        </Show>
                      </div>
                      <span class={monoValueClass} title={lib().dir}>
                        {middleTruncate(lib().dir, 46)}
                        {openedLabel() ? ` · ${openedLabel()}` : ''}
                      </span>
                    </div>

                    <div class={libActionsClass}>
                      <Show when={!lib().active && lib().exists}>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={!library.wailsConnected() || library.busy()}
                          onClick={() => library.switchLibrary(lib().dir)}
                        >
                          Switch
                        </Button>
                      </Show>
                      <Show when={lib().exists}>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!library.wailsConnected()}
                          onClick={() => void settings?.revealPath(lib().dir)}
                        >
                          Reveal
                        </Button>
                      </Show>
                      <Show when={!lib().active}>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label={`Remove ${lib().name} from list`}
                          title="Remove from list"
                          disabled={!library.wailsConnected() || removingLib()}
                          onClick={() => setConfirmRemoveLib(lib())}
                        >
                          <Trash2 size={13} />
                        </Button>
                      </Show>
                    </div>
                  </div>
                )
              }}
            </For>
          </div>
        </SettingsBlockRow>
      </SettingsGroup>

      <AlertDialog
        open={confirmRemoveLib() !== null}
        title={confirmRemoveLib() ? `Remove “${confirmRemoveLib()?.name}” from list?` : 'Remove library from list?'}
        description="This only removes the library from Folio’s recent list. The library folder, database, and photos on disk remain untouched."
        cancelLabel="Cancel"
        cancelDisabled={removingLib()}
        hotkeyScope="settings-remove-library-dialog"
        onOpenChange={(isOpen) => {
          if (!isOpen && !removingLib()) {
            setConfirmRemoveLib(null)
          }
        }}
        action={
          <Button variant="danger" size="md" disabled={removingLib()} onClick={() => void handleConfirmRemove()}>
            {removingLib() ? 'Removing…' : 'Remove from List'}
          </Button>
        }
      />
    </div>
  )
}
