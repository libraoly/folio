import { createEffect, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useMessages, type CollectionDTO } from '@/stores'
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
  const m = useMessages()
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
      title={isEdit() ? m().collections.editTitle : m().collections.newTitle}
      description={
        isEdit()
          ? m().collections.editDesc
          : initialCount() > 0
            ? m().collections.newDescWithCount(initialCount())
            : m().collections.newDescEmpty
      }
      onOpenChange={(open) => {
        if (!open && !saving()) {
          props.onClose()
        }
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)} class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
        <TextField value={title()} onChange={setTitle} disabled={saving()}>
          <TextFieldLabel>{m().collections.titleLabel}</TextFieldLabel>
          <TextFieldInput placeholder={m().collections.titlePlaceholder} autofocus />
        </TextField>

        <TextField value={description()} onChange={setDescription} disabled={saving()}>
          <TextFieldLabel>{m().collections.descLabel}</TextFieldLabel>
          <TextFieldTextArea placeholder={m().collections.descPlaceholder} />
        </TextField>

        <Show when={props.state?.mode === 'create' && props.state.setAsTarget}>
          <p class={css({ textStyle: 'meta', color: 'fg.muted' })}>{m().collections.quickAddFormHint}</p>
        </Show>

        <DialogFooter>
          <Button variant="secondary" size="md" disabled={saving()} onClick={() => props.onClose()}>
            {m().common.cancel}
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={!trimmedTitle() || saving()}>
            {isEdit() ? m().common.save : m().common.create}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
