import { RotateCcw } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import {
  buildExifOverridePatch,
  formatExifSummaryLine,
  getExifFieldDescriptors,
  type ExifFieldDescriptor,
  type ExifFieldKey,
  resolveExifField,
} from '@/lib/exif'
import type { AssetDetailDTO, ExifOverridePatchDTO } from '@/platform/bindings'
import { useAppLocale, useMessages } from '@/stores'
import {
  Badge,
  Button,
  SurfaceGroup,
  Switch,
  TextField,
  TextFieldInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/ui'

export interface ExifSectionProps {
  detail: AssetDetailDTO
  busy?: boolean
  onSaveOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void> | void
}

const summaryLineClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
  lineHeight: 'control',
  px: '0.5',
})

const rowWrapClass = css({
  minW: '0',
})

const rowTriggerClass = css({
  w: 'full',
  minH: 'row',
  px: '2.5',
  py: '1.5',
  bg: 'transparent',
  border: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  textAlign: 'left',
  cursor: 'pointer',
  transitionProperty: 'background-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '-0.5',
  },
  _disabled: {
    cursor: 'default',
    _hover: {
      bg: 'transparent',
    },
  },
})

const rowKeyClass = css({
  w: 'inspectorKeyW',
  flexShrink: 0,
  textStyle: 'meta',
  color: 'fg.secondary',
})

const rowValueWrapClass = css({
  flex: '1',
  minW: '0',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '1.5',
})

const rowValueClass = css({
  textStyle: 'mono',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  "&[data-state='override']": {
    color: 'accent.default',
  },
  "&[data-state='empty']": {
    color: 'fg.muted',
  },
  "&[data-state='hidden']": {
    color: 'fg.muted',
    textDecoration: 'line-through',
  },
})

const overrideDotClass = css({
  w: 'dot',
  h: 'dot',
  borderRadius: 'full',
  bg: 'accent.default',
  flexShrink: 0,
})

const editorCardClass = css({
  mx: '0.5',
  mb: '2',
  p: '2.5',
  bg: 'bg.raised',
  border: 'hairline',
  borderRadius: 'control',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
})

const editorHeaderRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '1.5',
})

const originalHintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
})

const editorActionsClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '1.5',
  pt: '0.5',
})

const editorPrimaryGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
})

export function ExifSection(props: ExifSectionProps) {
  const locale = useAppLocale()
  const m = useMessages()
  const descriptors = createMemo(() => getExifFieldDescriptors(locale()))
  const [editingKey, setEditingKey] = createSignal<ExifFieldKey | null>(null)
  const [inputDraft, setInputDraft] = createSignal('')
  const [hiddenDraft, setHiddenDraft] = createSignal(false)
  const [errorText, setErrorText] = createSignal('')

  createEffect(
    () => props.detail.asset.id,
    () => {
      setEditingKey(null)
      setErrorText('')
    },
  )

  const openEditor = (desc: ExifFieldDescriptor) => {
    if (props.busy) {
      return
    }
    if (editingKey() === desc.key) {
      setEditingKey(null)
      setErrorText('')
      return
    }
    const resolved = resolveExifField(
      desc.key,
      props.detail.exif,
      props.detail.overrides,
      props.detail.clearedFields,
      locale(),
    )
    setEditingKey(desc.key)
    setInputDraft(resolved.rawInputValue)
    setHiddenDraft(resolved.isHidden)
    setErrorText('')
  }

  const closeEditor = () => {
    setEditingKey(null)
    setErrorText('')
  }

  const saveEditor = async (desc: ExifFieldDescriptor) => {
    const result = buildExifOverridePatch(desc.key, inputDraft(), hiddenDraft(), locale())
    if (!result.ok) {
      setErrorText(result.error)
      return
    }
    setErrorText('')
    const patch: ExifOverridePatchDTO = {
      field: result.patch.field,
      restore: result.patch.restore,
      hidden: result.patch.hidden,
      stringValue: result.patch.stringValue ?? null,
      floatValue: result.patch.floatValue ?? null,
      intValue: result.patch.intValue ?? null,
      capturedAtMs: result.patch.capturedAtMs ?? null,
    }
    const ok = await props.onSaveOverride(props.detail.asset.id, patch)
    if (ok !== false) {
      setEditingKey(null)
    }
  }

  const restoreField = async (desc: ExifFieldDescriptor) => {
    setErrorText('')
    const ok = await props.onSaveOverride(props.detail.asset.id, {
      field: desc.key,
      restore: true,
      hidden: false,
    })
    if (ok !== false) {
      setEditingKey(null)
    }
  }

  const summaryLine = createMemo(() =>
    formatExifSummaryLine(props.detail.exif, props.detail.overrides, props.detail.clearedFields, locale()),
  )

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '2' })}>
      <Show when={summaryLine()}>{(line) => <p class={summaryLineClass}>{line()}</p>}</Show>
      <SurfaceGroup divided>
        <For each={descriptors()} keyed={(desc) => desc.key}>
          {(desc) => {
            const resolved = () =>
              resolveExifField(
                desc().key,
                props.detail.exif,
                props.detail.overrides,
                props.detail.clearedFields,
                locale(),
              )
            const isEditing = () => editingKey() === desc().key

            return (
              <div class={rowWrapClass}>
                <Tooltip openDelay={300} disabled={resolved().state === 'exif' || resolved().state === 'empty'}>
                  <TooltipTrigger
                    type="button"
                    class={rowTriggerClass}
                    aria-expanded={isEditing() ? 'true' : 'false'}
                    onClick={() => openEditor(desc())}
                  >
                    <span class={rowKeyClass}>{desc().label}</span>
                    <span class={rowValueWrapClass}>
                      <Show when={resolved().state === 'override'}>
                        <span class={overrideDotClass} aria-label={m().inspector.editedValueAria} />
                      </Show>
                      <Show
                        when={resolved().state === 'hidden'}
                        fallback={
                          <span class={rowValueClass} data-state={resolved().state}>
                            {resolved().effectiveDisplay}
                          </span>
                        }
                      >
                        <Show when={resolved().exifDisplay !== '—'}>
                          <span class={rowValueClass} data-state="hidden">
                            {resolved().exifDisplay}
                          </span>
                        </Show>
                        <Badge tone="neutral" pad="sm">
                          {m().inspector.hiddenBadge}
                        </Badge>
                      </Show>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <Show
                      when={resolved().state === 'hidden'}
                      fallback={<span>{m().inspector.tooltipEdited(resolved().exifDisplay)}</span>}
                    >
                      <span>{m().inspector.tooltipHidden(resolved().exifDisplay)}</span>
                    </Show>
                  </TooltipContent>
                </Tooltip>

                <Show when={isEditing()}>
                  <div class={editorCardClass}>
                    <TextField
                      size="sm"
                      value={inputDraft()}
                      onChange={(val) => {
                        setInputDraft(val)
                        setErrorText('')
                      }}
                    >
                      <TextFieldInput
                        size="sm"
                        type={desc().kind === 'datetime' ? 'datetime-local' : 'text'}
                        step={desc().kind === 'datetime' ? '1' : undefined}
                        placeholder={desc().placeholder}
                        aria-label={m().inspector.editFieldAria(desc().label)}
                        autofocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void saveEditor(desc())
                          } else if (e.key === 'Escape') {
                            e.preventDefault()
                            e.stopPropagation()
                            closeEditor()
                          }
                        }}
                      />
                    </TextField>

                    <Show when={resolved().exifDisplay !== '—' || resolved().hasOverride}>
                      <div class={editorHeaderRowClass}>
                        <Show when={resolved().exifDisplay !== '—'} fallback={<span />}>
                          <span class={originalHintClass}>{m().inspector.originalExif(resolved().exifDisplay)}</span>
                        </Show>
                        <Show when={resolved().hasOverride}>
                          <Badge tone="accent" pad="sm">
                            {m().inspector.overrideBadge}
                          </Badge>
                        </Show>
                      </div>
                    </Show>

                    <Switch
                      checked={hiddenDraft()}
                      onChange={setHiddenDraft}
                      label={m().inspector.hideInFrame}
                      aria-label={m().inspector.hideFieldInFrameAria(desc().label)}
                    />

                    <Show when={errorText()}>
                      {(msg) => (
                        <span class={errorTextClass} role="alert">
                          {msg()}
                        </span>
                      )}
                    </Show>

                    <div class={editorActionsClass}>
                      <div class={editorPrimaryGroupClass}>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={props.busy}
                          onClick={() => void saveEditor(desc())}
                        >
                          {m().common.save}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={closeEditor}>
                          {m().common.cancel}
                        </Button>
                      </div>
                      <Show when={resolved().hasOverride || resolved().isHidden}>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={props.busy}
                          onClick={() => void restoreField(desc())}
                          title={m().inspector.restoreOriginalTitle}
                        >
                          <RotateCcw size={12} />
                          {m().inspector.restore}
                        </Button>
                      </Show>
                    </div>
                  </div>
                </Show>
              </div>
            )
          }}
        </For>
      </SurfaceGroup>
    </div>
  )
}
