import { Copy, Image, Pencil, Trash2, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { formatExportFormatLabel } from '@/lib/export-template'
import { formatBuiltinWatermarkFontLabel, getMessages, type AppLocale } from '@/lib/i18n'
import { middleTruncate } from '@/lib/text'
import type { ExportPresetDTO, SystemFontDTO, WatermarkLogoDTO } from '@/platform/bindings'
import { useAppLocale, useLibraryStore, useMessages, useSettingsStore } from '@/stores'
import {
  AlertDialog,
  Button,
  Combobox,
  TextField,
  TextFieldInput,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type ComboboxOption,
} from '@/ui'
import { SettingsBlockRow, SettingsGroup, SettingsRow } from './settings-rows'

interface FontComboboxOption extends ComboboxOption<string> {
  cssFamily: string
}

const monoSummaryClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const logoTriggerClass = css({
  flex: '1',
  minW: '0',
  h: 'control',
  px: '2',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  textAlign: 'left',
  cursor: 'pointer',
  transitionProperty: 'background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
  },
  _active: {
    transform: 'scale(0.99)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _motionReduce: {
    transitionProperty: 'background-color',
    _active: {
      transform: 'none',
    },
  },
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
  },
})

const logoThumbBoxClass = css({
  w: 'swatch',
  h: 'swatch',
  borderRadius: 'photo',
  border: 'hairline',
  bg: 'bg.raised',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
  flexShrink: 0,
})

const presetListClass = css({
  display: 'flex',
  flexDirection: 'column',
  '& > *:not(:last-child)': {
    borderBottom: 'subtle',
  },
})

const signaturePreviewBoxClass = css({
  w: 'full',
  h: 'signaturePreviewH',
  borderRadius: 'control',
  border: 'subtle',
  overflow: 'hidden',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
})

const signaturePreviewPaperClass = css({
  bg: 'swatch.paper',
  color: 'swatch.darkroom',
  px: '3',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
})

const signaturePreviewDarkClass = css({
  bg: 'swatch.darkroom',
  color: 'swatch.paper',
  px: '3',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
})

const signaturePreviewTextClass = css({
  textStyle: 'control',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
})

const presetItemClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  py: '2.5',
  minW: '0',
})

function summarizePreset(p: ExportPresetDTO, locale: AppLocale): string {
  const sm = getMessages(locale).settings.export
  const parts: string[] = [formatExportFormatLabel(p.format)]
  if (p.format.toLowerCase() !== 'png' && p.quality > 0) {
    parts.push(`${p.quality}%`)
  }
  parts.push(sm.presetSummaryScale(p.scalePercent || 100))
  if (p.frame.template && p.frame.template !== 'none') {
    parts.push(sm.presetSummaryFrame(p.frame.template))
  }
  if (p.watermark.mode && p.watermark.mode !== 'none') {
    parts.push(sm.presetSummaryWatermark(p.watermark.mode))
  }
  return parts.join(' · ')
}

export function ExportSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const locale = useAppLocale()
  const m = useMessages()

  const identity = createMemo(() => settings?.watermarkIdentity() ?? { text: '', font: 'sans', logoPath: '' })
  const presets = createMemo(() => settings?.exportPresets() ?? [])

  const [textDraft, setTextDraft] = createSignal(untrack(() => identity().text))
  const [systemFonts, setSystemFonts] = createSignal<SystemFontDTO[]>([])
  const [logoMeta, setLogoMeta] = createSignal<WatermarkLogoDTO | null>(null)
  const [logoError, setLogoError] = createSignal<string | null>(null)
  const [pickingLogo, setPickingLogo] = createSignal(false)

  const [renamingID, setRenamingID] = createSignal<string | null>(null)
  const [renameDraft, setRenameDraft] = createSignal('')
  const [confirmDelete, setConfirmDelete] = createSignal<ExportPresetDTO | null>(null)
  const [deleting, setDeleting] = createSignal(false)

  let logoInspectSeq = 0

  onSettled(() => {
    void library.listSystemFonts().then((fonts) => setSystemFonts(fonts))
  })

  onCleanup(() => {
    const draftText = textDraft()
    const curIdentity = identity()
    if (draftText !== curIdentity.text) {
      void settings?.updateWatermarkIdentity({ ...curIdentity, text: draftText })
    }
  })

  createEffect(
    () => identity().text,
    (next) => {
      setTextDraft(next)
    },
  )

  createEffect(
    () => identity().logoPath,
    (logoPath) => {
      const seq = ++logoInspectSeq
      if (!logoPath || !library.wailsConnected()) {
        setLogoMeta(null)
        setLogoError(null)
        return
      }
      void library.inspectWatermarkLogo(logoPath).then((dto) => {
        if (seq !== logoInspectSeq) {
          return
        }
        if (dto) {
          setLogoMeta(dto)
          setLogoError(null)
        } else {
          setLogoMeta(null)
          setLogoError(m().settings.export.defaultLogoLoadError)
        }
      })
    },
  )

  const fontOptions = createMemo<readonly FontComboboxOption[]>(() => {
    const loc = locale()
    if (systemFonts().length > 0) {
      return systemFonts().map((f) => ({
        value: f.id,
        label: formatBuiltinWatermarkFontLabel(f, loc),
        cssFamily: f.cssFamily,
      }))
    }
    return [
      { value: 'sans', label: m().export.builtinFontSans, cssFamily: '' },
      { value: 'mono', label: m().export.builtinFontMono, cssFamily: '' },
      { value: 'italic', label: m().export.builtinFontItalic, cssFamily: '' },
    ]
  })

  const saveIdentity = (patch: Partial<{ text: string; font: string; logoPath: string }>) => {
    const cur = identity()
    void settings?.updateWatermarkIdentity({
      text: patch.text !== undefined ? patch.text : cur.text,
      font: patch.font !== undefined ? patch.font : cur.font,
      logoPath: patch.logoPath !== undefined ? patch.logoPath : cur.logoPath,
    })
  }

  const commitText = () => {
    const cur = identity()
    if (textDraft() === cur.text) {
      return
    }
    saveIdentity({ text: textDraft() })
  }

  const handlePickLogo = async () => {
    if (pickingLogo() || !library.wailsConnected()) {
      return
    }
    setPickingLogo(true)
    try {
      const dto = await library.pickWatermarkLogo()
      if (dto) {
        setLogoMeta(dto)
        setLogoError(null)
        saveIdentity({ logoPath: dto.path })
      }
    } finally {
      setPickingLogo(false)
    }
  }

  const handleClearLogo = () => {
    logoInspectSeq += 1
    setLogoMeta(null)
    setLogoError(null)
    saveIdentity({ logoPath: '' })
  }

  const commitRename = async (preset: ExportPresetDTO) => {
    const nextName = renameDraft().trim()
    setRenamingID(null)
    if (!nextName || nextName === preset.name || !settings) {
      return
    }
    await settings.saveExportPreset({ ...preset, name: nextName })
  }

  const handleDuplicate = async (preset: ExportPresetDTO) => {
    if (!settings) {
      return
    }
    await settings.saveExportPreset({
      ...preset,
      id: '',
      name: m().settings.export.copySuffix(preset.name),
    })
  }

  const handleConfirmDelete = async () => {
    const target = confirmDelete()
    if (!target || !settings || deleting()) {
      return
    }
    setDeleting(true)
    try {
      const ok = await settings.deleteExportPreset(target.id)
      if (ok) {
        setConfirmDelete(null)
      }
    } finally {
      setDeleting(false)
    }
  }

  const activeFontStyle = createMemo(() => {
    const id = identity().font || 'sans'
    if (id === 'mono') {
      return { 'font-family': 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace' }
    }
    if (id === 'italic') {
      return { 'font-style': 'italic', 'font-family': 'Georgia, serif' }
    }
    const found = systemFonts().find((f) => f.id === id)
    if (found?.cssFamily) {
      return { 'font-family': `"${found.cssFamily}", sans-serif` }
    }
    return undefined
  })

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup title={m().settings.export.identityGroup} description={m().settings.export.identityDesc}>
        <SettingsBlockRow>
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '1.5' })}>
            <span class={css({ textStyle: 'meta', color: 'fg.muted' })}>
              {m().settings.export.signaturePreviewLabel}
            </span>
            <div class={signaturePreviewBoxClass} aria-label={m().settings.export.signaturePreviewLabel}>
              <div class={signaturePreviewPaperClass}>
                <span class={signaturePreviewTextClass} style={activeFontStyle()}>
                  {textDraft().trim() || m().settings.export.signaturePreviewSample}
                </span>
              </div>
              <div class={signaturePreviewDarkClass}>
                <span class={signaturePreviewTextClass} style={activeFontStyle()}>
                  {textDraft().trim() || m().settings.export.signaturePreviewSample}
                </span>
              </div>
            </div>
          </div>
        </SettingsBlockRow>

        <SettingsRow label={m().settings.export.signatureLabel}>
          <TextField size="sm" value={textDraft()} class={css({ w: 'settingsControlW' })}>
            <TextFieldInput
              type="text"
              aria-label={m().settings.export.signatureAria}
              placeholder={m().settings.export.signaturePlaceholder}
              maxlength={200}
              value={textDraft()}
              disabled={!library.wailsConnected()}
              onInput={(e) => setTextDraft(e.currentTarget.value)}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.blur()
                } else if (e.key === 'Escape') {
                  setTextDraft(identity().text)
                }
              }}
            />
          </TextField>
        </SettingsRow>

        <SettingsRow label={m().settings.export.defaultFontLabel}>
          <Combobox<string>
            aria-label={m().settings.export.defaultFontAria}
            value={identity().font || 'sans'}
            options={fontOptions()}
            placeholder={m().export.searchFonts}
            emptyText={m().export.noMatchingFont}
            disabled={!library.wailsConnected()}
            class={css({ w: 'settingsControlW' })}
            onChange={(font) => saveIdentity({ font })}
            renderOption={(opt) => {
              const cssFamily = (opt as FontComboboxOption).cssFamily
              return (
                <span style={cssFamily ? { 'font-family': `"${cssFamily}", sans-serif` } : undefined}>{opt.label}</span>
              )
            }}
          />
        </SettingsRow>

        <SettingsRow label={m().settings.export.defaultLogoLabel} align={logoError() ? 'start' : 'center'}>
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '1', w: 'settingsControlW' })}>
            <div class={css({ display: 'flex', alignItems: 'center', gap: '1.5', minW: '0' })}>
              <button
                type="button"
                class={logoTriggerClass}
                aria-label={m().settings.export.defaultLogoAria}
                disabled={pickingLogo() || !library.wailsConnected()}
                onClick={() => void handlePickLogo()}
              >
                <span class={logoThumbBoxClass}>
                  <Show
                    when={logoMeta()?.previewDataUrl}
                    fallback={<Image size={13} class={css({ color: 'fg.muted' })} />}
                  >
                    {(src) => (
                      <img src={src()} alt="" class={css({ maxW: 'full', maxH: 'full', objectFit: 'contain' })} />
                    )}
                  </Show>
                </span>
                <span
                  class={css({
                    textStyle: 'meta',
                    color: logoMeta() || identity().logoPath ? 'fg.default' : 'fg.muted',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minW: '0',
                  })}
                >
                  {pickingLogo()
                    ? m().common.choosing
                    : logoMeta()
                      ? middleTruncate(logoMeta()?.filename ?? '', 20)
                      : identity().logoPath
                        ? middleTruncate(identity().logoPath, 20)
                        : m().settings.export.choosePngPlaceholder}
                </span>
              </button>
              <Show when={identity().logoPath.length > 0}>
                <Tooltip>
                  <TooltipTrigger
                    as={Button}
                    variant="ghost"
                    size="iconSm"
                    aria-label={m().settings.export.clearLogoAria}
                    onClick={handleClearLogo}
                  >
                    <X size={13} />
                  </TooltipTrigger>
                  <TooltipContent>{m().settings.export.clearLogoTitle}</TooltipContent>
                </Tooltip>
              </Show>
            </div>
            <Show when={logoError()}>
              {(err) => <span class={css({ textStyle: 'meta', color: 'status.reject' })}>{err()}</span>}
            </Show>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m().settings.export.presetsGroup} description={m().settings.export.presetsDesc}>
        <SettingsBlockRow>
          <Show
            when={presets().length > 0}
            fallback={
              <p class={css({ textStyle: 'meta', color: 'fg.muted', py: '2' })}>{m().settings.export.noPresets}</p>
            }
          >
            <div class={presetListClass}>
              <For each={presets()} keyed={(p) => p.id}>
                {(preset) => (
                  <div class={presetItemClass}>
                    <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0', flex: '1' })}>
                      <Show
                        when={renamingID() === preset().id}
                        fallback={
                          <span
                            onDblClick={() => {
                              setRenamingID(preset().id)
                              setRenameDraft(preset().name)
                            }}
                            class={css({
                              textStyle: 'control',
                              color: 'fg.default',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              cursor: 'text',
                            })}
                          >
                            {preset().name}
                          </span>
                        }
                      >
                        <TextField size="sm" value={renameDraft()} class={css({ maxW: 'settingsControlW' })}>
                          <TextFieldInput
                            autofocus
                            type="text"
                            aria-label={m().settings.export.renamePresetAria}
                            maxlength={80}
                            value={renameDraft()}
                            onInput={(e) => setRenameDraft(e.currentTarget.value)}
                            onBlur={() => void commitRename(preset())}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                e.currentTarget.blur()
                              } else if (e.key === 'Escape') {
                                e.stopPropagation()
                                setRenamingID(null)
                              }
                            }}
                          />
                        </TextField>
                      </Show>
                      <span class={monoSummaryClass}>{summarizePreset(preset(), locale())}</span>
                    </div>

                    <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '1', flexShrink: 0 })}>
                      <Tooltip>
                        <TooltipTrigger
                          as={Button}
                          variant="ghost"
                          size="iconSm"
                          aria-label={m().settings.export.renamePresetBtnAria(preset().name)}
                          onClick={() => {
                            setRenamingID(preset().id)
                            setRenameDraft(preset().name)
                          }}
                        >
                          <Pencil size={13} />
                        </TooltipTrigger>
                        <TooltipContent>{m().settings.export.renamePresetTitle}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger
                          as={Button}
                          variant="ghost"
                          size="iconSm"
                          aria-label={m().settings.export.duplicatePresetBtnAria(preset().name)}
                          onClick={() => void handleDuplicate(preset())}
                        >
                          <Copy size={13} />
                        </TooltipTrigger>
                        <TooltipContent>{m().settings.export.duplicatePresetTitle}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger
                          as={Button}
                          variant="ghost"
                          size="iconSm"
                          aria-label={m().settings.export.deletePresetBtnAria(preset().name)}
                          onClick={() => setConfirmDelete(preset())}
                        >
                          <Trash2 size={13} />
                        </TooltipTrigger>
                        <TooltipContent>{m().settings.export.deletePresetTitle}</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </SettingsBlockRow>
      </SettingsGroup>

      <AlertDialog
        open={confirmDelete() !== null}
        title={m().settings.export.deletePresetDialogTitle(confirmDelete()?.name)}
        description={m().settings.export.deletePresetDialogDesc}
        cancelLabel={m().common.cancel}
        cancelDisabled={deleting()}
        hotkeyScope="settings-delete-preset-dialog"
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting()) {
            setConfirmDelete(null)
          }
        }}
        action={
          <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirmDelete()}>
            {deleting() ? m().settings.export.deletePresetBusy : m().settings.export.deletePresetConfirm}
          </Button>
        }
      />
    </div>
  )
}
