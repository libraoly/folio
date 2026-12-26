import { Plus } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Match, Show, Switch as SolidSwitch, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import {
  EXPORT_TEMPLATE_TOKENS,
  formatExportFormatLabel,
  type ExportCollisionPolicy,
  type ExportFormatId,
  type FrameOptions,
  type WatermarkOptions,
} from '@/lib/export-template'
import type {
  ExportExifSummaryDTO,
  ExportPresetDTO,
  ExportProgressDTO,
  SystemFontDTO,
  WatermarkLogoDTO,
} from '@/platform/bindings'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuItem,
  ProgressBar,
  SegmentedControl,
  Select,
  TextField,
  TextFieldInput,
  type SelectOption,
} from '@/ui'
import { ExportFieldRow, ExportSliderRow } from './export-form'
import { ExportPresentationTab } from './export-presentation-tab'

export type ExportSettingsTab = 'output' | 'presentation'

const COLLISION_POLICY_OPTIONS: readonly SelectOption<ExportCollisionPolicy>[] = [
  { value: 'ask', label: 'Ask' },
  { value: 'suffix', label: 'Auto-rename' },
  { value: 'skip', label: 'Skip' },
  { value: 'overwrite', label: 'Overwrite' },
]

export interface ExportSettingsPaneProps {
  activeTab: ExportSettingsTab
  onTabChange: (tab: ExportSettingsTab) => void
  availableFormats: readonly ExportFormatId[]
  format: ExportFormatId
  onFormatChange: (format: ExportFormatId) => void
  quality: number
  onQualityChange: (quality: number) => void
  scalePercent: number
  onScalePercentChange: (scalePercent: number) => void
  filenameTemplate: string
  onFilenameTemplateChange: (template: string) => void
  templateError: string | null
  collisionPolicy: ExportCollisionPolicy
  onCollisionPolicyChange: (policy: ExportCollisionPolicy) => void
  showScopeToggle: boolean
  scopeMode: 'selection' | 'collection'
  selectionCount: number
  collectionCount: number
  onScopeModeChange: (mode: 'selection' | 'collection') => void
  activeExport: ExportProgressDTO
  onCancelActiveExport: () => void
  watermark: WatermarkOptions
  onWatermarkChange: (next: WatermarkOptions) => void
  systemFonts: readonly SystemFontDTO[]
  logoMeta: WatermarkLogoDTO | null
  logoError: string | null
  pickingLogo: boolean
  onPickLogo: () => void
  onClearLogo: () => void
  frame: FrameOptions
  onFrameChange: (next: FrameOptions) => void
  exifSummary: ExportExifSummaryDTO | null
  hasPreviewPhoto: boolean
  presets?: readonly ExportPresetDTO[]
  selectedPresetId?: string
  onApplyPreset?: (presetId: string) => void
  onSavePreset?: (name: string) => Promise<boolean>
  canSavePreset?: boolean
}

const paneClass = css({
  minW: '0',
  minH: '0',
  display: 'flex',
  flexDirection: 'column',
  bg: 'bg.surface',
})

const tabHeaderClass = css({
  px: '4',
  py: '2.5',
  borderBottom: 'hairline',
  flexShrink: 0,
})

const scrollBodyClass = css({
  flex: '1',
  minH: '0',
  overflowY: 'auto',
  p: '4',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
})

const activeJobBannerClass = css({
  p: '2.5',
  bg: 'bg.raised',
  border: 'hairline',
  borderRadius: 'control',
  display: 'flex',
  flexDirection: 'column',
  gap: '1.5',
})

const activeJobHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
})

const losslessValueClass = css({
  h: 'controlSm',
  display: 'inline-flex',
  alignItems: 'center',
  textStyle: 'mono',
  color: 'fg.muted',
})

const filenameStackClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  minW: '0',
})

const filenameRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  minW: '0',
})

const tokenMenuItemClass = css({
  justifyContent: 'space-between',
  gap: '3',
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
})

export function ExportSettingsPane(props: ExportSettingsPaneProps) {
  const [templateDraft, setTemplateDraft] = createSignal(untrack(() => props.filenameTemplate))
  const [savingPresetMode, setSavingPresetMode] = createSignal(false)
  const [presetNameDraft, setPresetNameDraft] = createSignal('')
  const [savingPreset, setSavingPreset] = createSignal(false)
  let templateInputEl: HTMLInputElement | undefined

  const presetOptions = createMemo<readonly SelectOption<string>[]>(() =>
    (props.presets ?? []).map((p) => ({ value: p.id, label: p.name })),
  )

  const handleSavePresetSubmit = async () => {
    const name = presetNameDraft().trim()
    if (!name || !props.onSavePreset || savingPreset()) {
      return
    }
    setSavingPreset(true)
    try {
      const ok = await props.onSavePreset(name)
      if (ok) {
        setPresetNameDraft('')
        setSavingPresetMode(false)
      }
    } finally {
      setSavingPreset(false)
    }
  }

  createEffect(
    () => props.filenameTemplate,
    (tmpl) => {
      if (tmpl !== untrack(templateDraft)) {
        setTemplateDraft(tmpl)
      }
    },
  )

  const formatOptions = createMemo<readonly SelectOption<ExportFormatId>[]>(() =>
    props.availableFormats.map((f) => ({ value: f, label: formatExportFormatLabel(f) })),
  )

  const scopeOptions = createMemo<readonly SelectOption<'selection' | 'collection'>[]>(() => [
    { value: 'selection', label: `Selected (${props.selectionCount})` },
    { value: 'collection', label: `Entire Collection (${props.collectionCount})` },
  ])

  const watermarkActive = createMemo(
    () =>
      (props.watermark.mode === 'text' && props.watermark.text.trim().length > 0) ||
      (props.watermark.mode === 'logo' && Boolean(props.logoMeta)),
  )

  const frameActive = createMemo(() => props.frame.template !== 'none')

  const presentationActive = createMemo(() => watermarkActive() || frameActive())

  const tabOptions = createMemo(() => [
    { value: 'output' as const, label: 'Output' },
    { value: 'presentation' as const, label: 'Frame & Watermark', indicator: presentationActive() },
  ])

  const insertToken = (token: string) => {
    const el = templateInputEl
    const current = templateDraft()
    if (!el) {
      const next = current ? `${current}_${token}` : token
      setTemplateDraft(next)
      props.onFilenameTemplateChange(next)
      return
    }
    const start = el.selectionStart ?? current.length
    const end = el.selectionEnd ?? current.length
    const next = current.slice(0, start) + token + current.slice(end)
    setTemplateDraft(next)
    props.onFilenameTemplateChange(next)
    requestAnimationFrame(() => {
      el.focus()
      const caret = start + token.length
      el.setSelectionRange(caret, caret)
    })
  }

  return (
    <section aria-label="Export settings" class={paneClass}>
      <div class={tabHeaderClass}>
        <SegmentedControl
          aria-label="Export settings sections"
          value={props.activeTab}
          onChange={(tab) => props.onTabChange(tab)}
          options={tabOptions()}
        />
      </div>

      <div class={scrollBodyClass}>
        <Show when={props.activeExport.active}>
          <div class={activeJobBannerClass}>
            <div class={activeJobHeaderClass}>
              <span
                class={css({
                  textStyle: 'control',
                  color: 'fg.default',
                  minW: '0',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                })}
              >
                {props.activeExport.label || 'Exporting photos'}
              </span>
              <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', flexShrink: 0 })}>
                <span class={css({ textStyle: 'mono', color: 'fg.secondary' })}>
                  {props.activeExport.completed} / {props.activeExport.total}
                </span>
                <Button variant="ghost" size="sm" onClick={() => props.onCancelActiveExport()}>
                  Cancel
                </Button>
              </div>
            </div>
            <ProgressBar
              tone="accent"
              size="sm"
              value={props.activeExport.completed}
              maxValue={props.activeExport.total}
              indeterminate={props.activeExport.total <= 0}
              aria-label="Active export progress"
            />
          </div>
        </Show>

        <Show when={props.onApplyPreset || props.onSavePreset}>
          <div
            class={css({
              display: 'flex',
              alignItems: 'center',
              gap: '1.5',
              pb: '2',
              borderBottom: 'hairline',
            })}
          >
            <Show
              when={!savingPresetMode()}
              fallback={
                <>
                  <TextField size="sm" value={presetNameDraft()} class={css({ flex: '1', minW: '0' })}>
                    <TextFieldInput
                      autofocus
                      type="text"
                      aria-label="New export preset name"
                      placeholder="Preset name…"
                      maxlength={80}
                      value={presetNameDraft()}
                      onInput={(e) => setPresetNameDraft(e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleSavePresetSubmit()
                        } else if (e.key === 'Escape') {
                          e.stopPropagation()
                          setSavingPresetMode(false)
                          setPresetNameDraft('')
                        }
                      }}
                    />
                  </TextField>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!presetNameDraft().trim() || savingPreset()}
                    onClick={() => void handleSavePresetSubmit()}
                  >
                    Save
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={savingPreset()}
                    onClick={() => {
                      setSavingPresetMode(false)
                      setPresetNameDraft('')
                    }}
                  >
                    Cancel
                  </Button>
                </>
              }
            >
              <Show when={presetOptions().length > 0}>
                <Select<string>
                  aria-label="Apply export preset"
                  size="sm"
                  placeholder="Apply preset…"
                  value={props.selectedPresetId ?? ''}
                  options={presetOptions()}
                  class={css({ flex: '1', minW: '0' })}
                  onChange={(id) => props.onApplyPreset?.(id)}
                />
              </Show>
              <Show when={props.canSavePreset}>
                <Button
                  variant="secondary"
                  size="sm"
                  class={presetOptions().length === 0 ? css({ ml: 'auto' }) : undefined}
                  onClick={() => setSavingPresetMode(true)}
                >
                  Save Preset…
                </Button>
              </Show>
            </Show>
          </div>
        </Show>

        <SolidSwitch>
          <Match when={props.activeTab === 'output'}>
            <Show when={props.showScopeToggle}>
              <ExportFieldRow label="Scope">
                <Select<'selection' | 'collection'>
                  aria-label="Export target"
                  value={props.scopeMode}
                  options={scopeOptions()}
                  onChange={(val) => props.onScopeModeChange(val)}
                />
              </ExportFieldRow>
            </Show>

            <ExportFieldRow label="Format">
              <Select<ExportFormatId>
                aria-label="Export format"
                value={props.format}
                options={formatOptions()}
                onChange={(val) => props.onFormatChange(val)}
              />
            </ExportFieldRow>

            <Show
              when={props.format !== 'png'}
              fallback={
                <ExportFieldRow label="Quality">
                  <span class={losslessValueClass}>Lossless</span>
                </ExportFieldRow>
              }
            >
              <ExportSliderRow
                label="Quality"
                value={props.quality}
                minValue={1}
                maxValue={100}
                step={1}
                suffix="%"
                aria-label="Export quality"
                onChange={(val) => props.onQualityChange(val)}
              />
            </Show>

            <ExportSliderRow
              label="Dimensions"
              value={props.scalePercent}
              minValue={10}
              maxValue={100}
              step={1}
              suffix="%"
              aria-label="Export dimensions scale"
              onChange={(val) => props.onScalePercentChange(val)}
            />

            <ExportFieldRow label="Filename" align={props.templateError ? 'start' : 'center'}>
              <div class={filenameStackClass}>
                <div class={filenameRowClass}>
                  <TextField size="sm" value={templateDraft()} class={css({ flex: '1', minW: '0' })}>
                    <TextFieldInput
                      ref={(el: HTMLInputElement) => {
                        templateInputEl = el
                      }}
                      type="text"
                      aria-label="Filename pattern"
                      placeholder="{name}"
                      value={templateDraft()}
                      onInput={(e) => {
                        const next = e.currentTarget.value
                        setTemplateDraft(next)
                        props.onFilenameTemplateChange(next)
                      }}
                    />
                  </TextField>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      as={Button}
                      variant="secondary"
                      size="iconSm"
                      aria-label="Insert filename token"
                    >
                      <Plus size={14} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <For each={EXPORT_TEMPLATE_TOKENS}>
                        {(item) => (
                          <MenuItem class={tokenMenuItemClass} onSelect={() => insertToken(item.token)}>
                            <span class={css({ textStyle: 'mono', color: 'fg.default' })}>{item.label}</span>
                            <span class={css({ textStyle: 'meta', color: 'fg.muted', ml: 'auto' })}>
                              {item.description}
                            </span>
                          </MenuItem>
                        )}
                      </For>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <Show when={props.templateError}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
              </div>
            </ExportFieldRow>

            <ExportFieldRow label="Existing Files">
              <Select<ExportCollisionPolicy>
                aria-label="Existing files policy"
                value={props.collisionPolicy}
                options={COLLISION_POLICY_OPTIONS}
                onChange={(val) => props.onCollisionPolicyChange(val)}
              />
            </ExportFieldRow>
          </Match>

          <Match when={props.activeTab === 'presentation'}>
            <ExportPresentationTab
              frame={props.frame}
              onFrameChange={props.onFrameChange}
              exifSummary={props.exifSummary}
              hasPreviewPhoto={props.hasPreviewPhoto}
              watermark={props.watermark}
              onWatermarkChange={props.onWatermarkChange}
              systemFonts={props.systemFonts}
              logoMeta={props.logoMeta}
              logoError={props.logoError}
              pickingLogo={props.pickingLogo}
              onPickLogo={props.onPickLogo}
              onClearLogo={props.onClearLogo}
            />
          </Match>
        </SolidSwitch>
      </div>
    </section>
  )
}
