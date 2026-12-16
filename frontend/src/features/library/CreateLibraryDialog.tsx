import { createEffect, createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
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
      title="Create Library"
      description="Each Folio library stores its own SQLite catalog and local thumbnail cache."
      onOpenChange={(open) => workspace.setCreateLibOpen(open)}
    >
      <form onSubmit={(e) => void handleSubmit(e)} class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <TextField value={name()} onChange={setName}>
          <TextFieldLabel>Library Name</TextFieldLabel>
          <TextFieldInput placeholder="e.g. Studio Client Work" autofocus />
        </TextField>

        <RadioGroup
          value={useCustomDir() ? 'custom' : 'default'}
          onChange={(value) => setUseCustomDir(value === 'custom')}
        >
          <RadioGroupLabel>Location</RadioGroupLabel>
          <RadioGroupItem value="default">Default folder (~/.folio/libraries/)</RadioGroupItem>
          <RadioGroupItem value="custom">Choose custom folder…</RadioGroupItem>
        </RadioGroup>

        <DialogFooter>
          <Button
            variant="secondary"
            size="md"
            onClick={() => workspace.setCreateLibOpen(false)}
            disabled={library.busy()}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={!name().trim() || library.busy()}>
            Create Library
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
