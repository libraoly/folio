import { createEffect, createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, type TagDTO } from '@/stores'
import { Button, Dialog, DialogFooter, TextField, TextFieldInput, TextFieldLabel } from '@/ui'

export type TagFormState = { mode: 'create' } | { mode: 'rename'; tag: TagDTO } | null

export interface TagFormDialogProps {
  state: TagFormState
  onClose: () => void
}

export function TagFormDialog(props: TagFormDialogProps) {
  const library = useLibraryStore()
  const [name, setName] = createSignal('')
  const [saving, setSaving] = createSignal(false)

  createEffect(
    () => props.state,
    (st) => {
      if (st?.mode === 'rename') {
        setName(st.tag.name)
      } else if (st?.mode === 'create') {
        setName('')
      }
    },
  )

  const trimmed = () => name().trim().replace(/\s+/g, ' ')
  const isRename = () => props.state?.mode === 'rename'

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    const nextName = trimmed()
    const st = props.state
    if (!st || !nextName || saving()) {
      return
    }
    setSaving(true)
    try {
      const ok =
        st.mode === 'create'
          ? (await library.createTag(nextName)) !== null
          : (await library.renameTag(st.tag.id, nextName)) !== null
      if (ok) {
        props.onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={props.state !== null}
      title={isRename() ? 'Rename Tag' : 'Create Tag'}
      description={
        isRename()
          ? 'Updates this tag across all tagged photos and search results.'
          : 'Flat tags can contain Chinese or Latin text.'
      }
      onOpenChange={(open) => {
        if (!open && !saving()) {
          props.onClose()
        }
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)} class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <TextField value={name()} onChange={setName} disabled={saving()}>
          <TextFieldLabel>Tag Name</TextFieldLabel>
          <TextFieldInput placeholder="e.g. 京都 or Portrait" autofocus />
        </TextField>

        <DialogFooter>
          <Button variant="secondary" size="md" disabled={saving()} onClick={() => props.onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={!trimmed() || saving()}>
            {isRename() ? 'Rename' : 'Create'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
