import { createEffect, createSignal, onSettled, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { detectIsMacDesktop } from '@/platform/runtime'
import { useMessages } from '@/stores'
import { TextField, TextFieldInput, TextFieldLabel, TextFieldTextArea } from '@/ui'

export interface TextMetadataPatch {
  title?: string
  caption?: string
  alt?: string
}

export interface MetadataFieldsProps {
  assetId: number
  title: string
  caption: string
  alt: string
  disabled?: boolean
  onSave: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void> | void
}

type EditableField = 'title' | 'caption' | 'alt'

const fieldsStackClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2.5',
})

const quietInputClass = css({
  bg: 'transparent',
  borderColor: 'transparent',
  px: '1.5',
  mx: '-1.5',
  borderRadius: 'control',
  transitionProperty: 'background-color, border-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
  },
  _focus: {
    bg: 'bg.surface',
    borderColor: 'accent.default',
  },
})

const hintTextClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

export function MetadataFields(props: MetadataFieldsProps) {
  const m = useMessages()
  const isMac = detectIsMacDesktop()
  const [titleDraft, setTitleDraft] = createSignal(untrack(() => props.title))
  const [captionDraft, setCaptionDraft] = createSignal(untrack(() => props.caption))
  const [altDraft, setAltDraft] = createSignal(untrack(() => props.alt))
  const [editingField, setEditingField] = createSignal<EditableField | null>(null)

  let confirmedId = untrack(() => props.assetId)
  let confirmedTitle = untrack(() => props.title)
  let confirmedCaption = untrack(() => props.caption)
  let confirmedAlt = untrack(() => props.alt)

  const buildDirtyPatch = (): TextMetadataPatch | null =>
    untrack(() => {
      const t = titleDraft()
      const c = captionDraft()
      const a = altDraft()
      const patch: TextMetadataPatch = {}
      let hasChanges = false
      if (t !== confirmedTitle) {
        patch.title = t
        hasChanges = true
      }
      if (c !== confirmedCaption) {
        patch.caption = c
        hasChanges = true
      }
      if (a !== confirmedAlt) {
        patch.alt = a
        hasChanges = true
      }
      return hasChanges ? patch : null
    })

  const flushPending = (targetId: number, force = false) => {
    if (!force && untrack(() => props.disabled)) {
      return
    }
    const patch = buildDirtyPatch()
    if (!patch) {
      return
    }
    confirmedTitle = patch.title ?? confirmedTitle
    confirmedCaption = patch.caption ?? confirmedCaption
    confirmedAlt = patch.alt ?? confirmedAlt
    void props.onSave(targetId, patch)
  }

  const commitField = (field: EditableField) => {
    setEditingField((cur) => (cur === field ? null : cur))
    if (props.disabled) {
      return
    }
    let nextVal = ''
    let prevVal = ''
    if (field === 'title') {
      nextVal = untrack(titleDraft)
      prevVal = confirmedTitle
    } else if (field === 'caption') {
      nextVal = untrack(captionDraft)
      prevVal = confirmedCaption
    } else {
      nextVal = untrack(altDraft)
      prevVal = confirmedAlt
    }
    if (nextVal === prevVal) {
      return
    }
    if (field === 'title') {
      confirmedTitle = nextVal
      void props.onSave(props.assetId, { title: nextVal })
    } else if (field === 'caption') {
      confirmedCaption = nextVal
      void props.onSave(props.assetId, { caption: nextVal })
    } else {
      confirmedAlt = nextVal
      void props.onSave(props.assetId, { alt: nextVal })
    }
  }

  const revertField = (field: EditableField, el: HTMLInputElement | HTMLTextAreaElement) => {
    if (field === 'title') {
      setTitleDraft(confirmedTitle)
    } else if (field === 'caption') {
      setCaptionDraft(confirmedCaption)
    } else {
      setAltDraft(confirmedAlt)
    }
    setEditingField((cur) => (cur === field ? null : cur))
    el.blur()
  }

  createEffect(
    () => ({
      id: props.assetId,
      title: props.title,
      caption: props.caption,
      alt: props.alt,
      disabled: Boolean(props.disabled),
    }),
    (next, prev) => {
      if (prev && prev.id !== next.id) {
        flushPending(prev.id, !prev.disabled)
        confirmedId = next.id
        confirmedTitle = next.title
        confirmedCaption = next.caption
        confirmedAlt = next.alt
        setEditingField(null)
        setTitleDraft(next.title)
        setCaptionDraft(next.caption)
        setAltDraft(next.alt)
        return
      }
      if (prev && !prev.disabled && next.disabled) {
        flushPending(next.id, true)
        setEditingField(null)
      }
      confirmedId = next.id
      untrack(() => {
        if (editingField() !== 'title' && titleDraft() === confirmedTitle) {
          setTitleDraft(next.title)
        }
        confirmedTitle = next.title
        if (editingField() !== 'caption' && captionDraft() === confirmedCaption) {
          setCaptionDraft(next.caption)
        }
        confirmedCaption = next.caption
        if (editingField() !== 'alt' && altDraft() === confirmedAlt) {
          setAltDraft(next.alt)
        }
        confirmedAlt = next.alt
      })
    },
  )

  onSettled(() => {
    return () => {
      flushPending(confirmedId)
    }
  })

  return (
    <div class={fieldsStackClass}>
      <TextField size="sm" value={titleDraft()} onChange={setTitleDraft} disabled={props.disabled}>
        <TextFieldLabel>{m().inspector.fieldTitle}</TextFieldLabel>
        <TextFieldInput
          size="sm"
          class={quietInputClass}
          placeholder={m().inspector.titlePlaceholder}
          aria-label={m().inspector.fieldTitle}
          onFocus={() => setEditingField('title')}
          onBlur={() => commitField('title')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              revertField('title', e.currentTarget)
            }
          }}
        />
      </TextField>

      <TextField size="sm" value={captionDraft()} onChange={setCaptionDraft} disabled={props.disabled}>
        <TextFieldLabel>{m().inspector.fieldCaption}</TextFieldLabel>
        <TextFieldTextArea
          size="sm"
          autoResize
          class={quietInputClass}
          placeholder={m().inspector.captionPlaceholder}
          aria-label={m().inspector.fieldCaption}
          onFocus={() => setEditingField('caption')}
          onBlur={() => commitField('caption')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              revertField('caption', e.currentTarget)
            }
          }}
        />
      </TextField>

      <TextField size="sm" value={altDraft()} onChange={setAltDraft} disabled={props.disabled}>
        <TextFieldLabel>{m().inspector.fieldAlt}</TextFieldLabel>
        <TextFieldTextArea
          size="sm"
          autoResize
          class={quietInputClass}
          placeholder={m().inspector.altPlaceholder}
          aria-label={m().inspector.fieldAlt}
          onFocus={() => setEditingField('alt')}
          onBlur={() => commitField('alt')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              revertField('alt', e.currentTarget)
            }
          }}
        />
        <span class={hintTextClass}>{m().inspector.textSaveHint(isMac)}</span>
      </TextField>
    </div>
  )
}
