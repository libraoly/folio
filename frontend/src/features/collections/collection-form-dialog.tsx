import { createEffect, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, type CollectionDTO } from '@/stores'
import { Button, Dialog, DialogFooter, TextField, TextFieldInput, TextFieldLabel, TextFieldTextArea } from '@/ui'

export type CollectionFormState =
  | { mode: 'create'; initialAssetIds?: readonly number[]; setAsTarget?: boolean }
  | { mode: 'edit'; collection: CollectionDTO }
  | null

export interface CollectionFormDialogProps {
  state: CollectionFormState
  onClose: () => void
}

export function CollectionFormDialog(props: CollectionFormDialogProps) {
  const library = useLibraryStore()
  const [title, setTitle] = createSignal('')
  const [description, setDescription] = createSignal('')
  const [saving, setSaving] = createSignal(false)

  createEffect(
    () => props.state,
    (st) => {
      if (st?.mode === 'edit') {
        setTitle(st.collection.title)
        setDescription(st.collection.description)
      } else if (st?.mode === 'create') {
        setTitle('')
        setDescription('')
      }
    },
  )

  const trimmedTitle = () => title().trim().replace(/\s+/g, ' ')
  const isEdit = () => props.state?.mode === 'edit'
  const initialCount = () => (props.state?.mode === 'create' ? (props.state.initialAssetIds?.length ?? 0) : 0)

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    const nextTitle = trimmedTitle()
    const st = props.state
    if (!st || !nextTitle || saving()) {
      return
    }
    setSaving(true)
    try {
      if (st.mode === 'create') {
        const created = await library.createCollection(nextTitle, description(), {
          initialAssetIds: st.initialAssetIds,
          setAsTarget: st.setAsTarget,
        })
        if (created) {
          props.onClose()
        }
      } else {
        const updated = await library.updateCollection(st.collection.id, nextTitle, description())
        if (updated) {
          props.onClose()
        }
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open={props.state !== null}
      title={isEdit() ? 'Edit Collection' : 'New Collection'}
      description={
        isEdit()
          ? 'Update this collection’s display title and description.'
          : initialCount() > 0
            ? `Group ${initialCount()} selected ${initialCount() === 1 ? 'photo' : 'photos'} into a manually ordered collection.`
            : 'Group selected photos into an ordered collection ready for export.'
      }
      onOpenChange={(open) => {
        if (!open && !saving()) {
          props.onClose()
        }
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)} class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <TextField value={title()} onChange={setTitle} disabled={saving()}>
          <TextFieldLabel>Title</TextFieldLabel>
          <TextFieldInput placeholder="e.g. Kyoto Autumn Finals" autofocus />
        </TextField>

        <TextField value={description()} onChange={setDescription} disabled={saving()}>
          <TextFieldLabel>Description (optional)</TextFieldLabel>
          <TextFieldTextArea placeholder="Notes for print, client review, or export…" />
        </TextField>

        <Show when={props.state?.mode === 'create' && props.state.setAsTarget}>
          <p class={css({ textStyle: 'meta', color: 'fg.muted' })}>
            This collection will also become your active quick-add target (B).
          </p>
        </Show>

        <DialogFooter>
          <Button variant="secondary" size="md" disabled={saving()} onClick={() => props.onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={!trimmedTitle() || saving()}>
            {isEdit() ? 'Save' : 'Create'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
