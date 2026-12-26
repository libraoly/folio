import { createEffect, createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import {
  Button,
  Dialog,
  DialogFooter,
  RadioGroup,
  RadioGroupItem,
  RadioGroupLabel,
  TextField,
  TextFieldInput,
  TextFieldLabel,
} from '@/ui'

export function CreateLibraryDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const [name, setName] = createSignal('')
  const [useCustomDir, setUseCustomDir] = createSignal(false)

  createEffect(
    () => workspace.createLibOpen(),
    (open) => {
      if (open) {
        setName('')
        setUseCustomDir(false)
      }
    },
  )

  let submitting = false
  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    const trimmed = name().trim()
    if (!trimmed || submitting || library.busy()) {
      return
    }
    submitting = true
    try {
      const ok = await library.createLibrary(trimmed, useCustomDir())
      if (ok) {
        workspace.setCreateLibOpen(false)
      }
    } finally {
      submitting = false
    }
  }

  return (
    <Dialog
      open={workspace.createLibOpen()}
      title={m().dialogs.createLibTitle}
      description={m().dialogs.createLibDesc}
      onOpenChange={(open) => workspace.setCreateLibOpen(open)}
    >
      <form onSubmit={(e) => void handleSubmit(e)} class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <TextField value={name()} onChange={setName}>
          <TextFieldLabel>{m().dialogs.libNameLabel}</TextFieldLabel>
          <TextFieldInput placeholder={m().dialogs.libNamePlaceholder} autofocus />
        </TextField>

        <RadioGroup
          value={useCustomDir() ? 'custom' : 'default'}
          onChange={(value) => setUseCustomDir(value === 'custom')}
        >
          <RadioGroupLabel>{m().dialogs.libLocationLabel}</RadioGroupLabel>
          <RadioGroupItem value="default">{m().dialogs.libLocationDefault}</RadioGroupItem>
          <RadioGroupItem value="custom">{m().dialogs.libLocationCustom}</RadioGroupItem>
        </RadioGroup>

        <DialogFooter>
          <Button
            variant="secondary"
            size="md"
            onClick={() => workspace.setCreateLibOpen(false)}
            disabled={library.busy()}
          >
            {m().common.cancel}
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={!name().trim() || library.busy()}>
            {m().dialogs.createLibSubmit}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
