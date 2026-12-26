import { Copy, Image, Pencil, Trash2, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { formatExportFormatLabel } from '@/lib/export-template'
import { middleTruncate } from '@/lib/text'
import type { ExportPresetDTO, SystemFontDTO, WatermarkLogoDTO } from '@/platform/bindings'
import { useLibraryStore, useSettingsStore } from '@/stores'
import { AlertDialog, Button, Combobox, TextField, TextFieldInput, type ComboboxOption } from '@/ui'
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
  _hover: {
    bg: 'bg.raised',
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
    borderBottom: 'hairline',
  },
})

const presetItemClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  py: '2.5',
  minW: '0',
})

function summarizePreset(p: ExportPresetDTO): string {
  const parts: string[] = [formatExportFormatLabel(p.format)]
  if (p.format.toLowerCase() !== 'png' && p.quality > 0) {
    parts.push(`${p.quality}%`)
  }
  parts.push(`${p.scalePercent || 100}% scale`)
  if (p.frame.template && p.frame.template !== 'none') {
    parts.push(`${p.frame.template} frame`)
  }
  if (p.watermark.mode && p.watermark.mode !== 'none') {
    parts.push(`${p.watermark.mode} watermark`)
  }
  return parts.join(' · ')
}

export function ExportSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()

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
          setLogoError('Default PNG logo file could not be loaded.')
        }
      })
    },
  )

  const fontOptions = createMemo<readonly FontComboboxOption[]>(() => {
    if (systemFonts().length > 0) {
      return systemFonts().map((f) => ({
        value: f.id,
        label: f.label || f.family,
        cssFamily: f.cssFamily,
      }))
    }
    return [
      { value: 'sans', label: 'Default Sans', cssFamily: '' },
      { value: 'mono', label: 'Default Mono', cssFamily: '' },
      { value: 'italic', label: 'Default Italic', cssFamily: '' },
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
      name: `${preset.name} Copy`,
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

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup
        title="Watermark Identity"
        description="Shared defaults pre-filled across libraries when enabling text or PNG logo watermarks."
      >
        <SettingsRow label="Signature Text">
          <TextField size="sm" value={textDraft()} class={css({ w: 'settingsControlW' })}>
            <TextFieldInput
              type="text"
              aria-label="Default signature text"
              placeholder="© Your Name"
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

        <SettingsRow label="Default Font">
          <Combobox<string>
            aria-label="Default watermark font"
            value={identity().font || 'sans'}
            options={fontOptions()}
            placeholder="Search fonts…"
            emptyText="No matching font"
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

        <SettingsRow label="Default PNG Logo" align={logoError() ? 'start' : 'center'}>
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '1', w: 'settingsControlW' })}>
            <div class={css({ display: 'flex', alignItems: 'center', gap: '1.5', minW: '0' })}>
              <button
                type="button"
                class={logoTriggerClass}
                aria-label="Choose default PNG watermark logo"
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
                    ? 'Choosing…'
                    : logoMeta()
                      ? middleTruncate(logoMeta()?.filename ?? '', 20)
                      : identity().logoPath
                        ? middleTruncate(identity().logoPath, 20)
                        : 'Choose PNG…'}
                </span>
              </button>
              <Show when={identity().logoPath.length > 0}>
                <Button
                  variant="ghost"
                  size="iconSm"
                  aria-label="Clear default PNG logo"
                  title="Clear logo"
                  onClick={handleClearLogo}
                >
                  <X size={13} />
                </Button>
              </Show>
            </div>
            <Show when={logoError()}>
              {(err) => <span class={css({ textStyle: 'meta', color: 'status.reject' })}>{err()}</span>}
            </Show>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup
        title="Export Presets"
        description="Named presets available from the Export dialog across all libraries."
      >
        <SettingsBlockRow>
          <Show
            when={presets().length > 0}
            fallback={
              <p class={css({ textStyle: 'meta', color: 'fg.muted', py: '2' })}>
                No saved presets yet. Configure output, frame, and watermark options in the Export dialog and click Save
                Preset… to create one.
              </p>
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
                            class={css({
                              textStyle: 'control',
                              color: 'fg.default',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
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
                            aria-label="Rename export preset"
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
                      <span class={monoSummaryClass}>{summarizePreset(preset())}</span>
                    </div>

                    <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '1', flexShrink: 0 })}>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Rename ${preset().name}`}
                        title="Rename preset"
                        onClick={() => {
                          setRenamingID(preset().id)
                          setRenameDraft(preset().name)
                        }}
                      >
                        <Pencil size={13} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Duplicate ${preset().name}`}
                        title="Duplicate preset"
                        onClick={() => void handleDuplicate(preset())}
                      >
                        <Copy size={13} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Delete ${preset().name}`}
                        title="Delete preset"
                        onClick={() => setConfirmDelete(preset())}
                      >
                        <Trash2 size={13} />
                      </Button>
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
        title={confirmDelete() ? `Delete preset “${confirmDelete()?.name}”?` : 'Delete export preset?'}
        description="This removes the saved preset from your global configuration."
        cancelLabel="Cancel"
        cancelDisabled={deleting()}
        hotkeyScope="settings-delete-preset-dialog"
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting()) {
            setConfirmDelete(null)
          }
        }}
        action={
          <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirmDelete()}>
            {deleting() ? 'Deleting…' : 'Delete Preset'}
          </Button>
        }
      />
    </div>
  )
}
