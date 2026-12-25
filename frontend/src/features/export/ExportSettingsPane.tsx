import { ShieldCheck } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Match, Show, Switch as SolidSwitch, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import {
  EXPORT_TEMPLATE_TOKENS,
  formatExportFormatDescription,
  formatExportFormatLabel,
  type ExportCollisionPolicy,
  type ExportFormatId,
  type ExportResizeMode,
  type FrameOptions,
  type WatermarkOptions,
} from '@/lib/exportTemplate'
import type { ExportExifSummaryDTO, ExportProgressDTO, WatermarkLogoDTO } from '@/platform/bindings'
import { Button, ProgressBar, SegmentedControl, Slider, TextField, TextFieldInput } from '@/ui'
import { ExportFrameTab } from './ExportFrameTab'
import { ExportWatermarkTab } from './ExportWatermarkTab'

export type ExportSettingsTab = 'output' | 'watermark' | 'frame'

const QUALITY_PRESETS = [80, 90, 95] as const
const EDGE_PRESETS = [1600, 2048, 2560, 4096] as const
const RESIZE_MODE_OPTIONS = [
  { value: 'original', label: 'Original Size' },
  { value: 'maxEdge', label: 'Max Long Edge' },
] as const
const COLLISION_POLICY_OPTIONS = [
  { value: 'suffix', label: 'Auto-rename' },
  { value: 'skip', label: 'Skip' },
  { value: 'overwrite', label: 'Overwrite' },
] as const

export interface ExportSettingsPaneProps {
  activeTab: ExportSettingsTab
  onTabChange: (tab: ExportSettingsTab) => void
  supportedFormats: readonly string[]
  format: ExportFormatId
  onFormatChange: (format: ExportFormatId) => void
  quality: number
  onQualityChange: (quality: number) => void
  resizeMode: ExportResizeMode
  onResizeModeChange: (mode: ExportResizeMode) => void
  maxEdge: number
  onMaxEdgeChange: (maxEdge: number) => void
  maxEdgeError: string | null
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
  logoMeta: WatermarkLogoDTO | null
  logoError: string | null
  pickingLogo: boolean
  onPickLogo: () => void
  onClearLogo: () => void
  frame: FrameOptions
  onFrameChange: (next: FrameOptions) => void
  exifSummary: ExportExifSummaryDTO | null
  hasPreviewPhoto: boolean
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
  gap: '4',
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

const fieldGroupClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1.5',
})

const labelRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
})

const labelClass = css({
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.secondary',
})

const hintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

const qualityBoxClass = css({
  h: 'exportQualityRowH',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  gap: '1.5',
  '&[hidden]': {
    display: 'none',
  },
})

const losslessNoteClass = css({
  h: 'exportQualityRowH',
  px: '3',
  bg: 'bg.fill',
  border: 'hairline',
  borderRadius: 'control',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  '&[hidden]': {
    display: 'none',
  },
})

const presetRowClass = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '1',
})

const presetChipClass = css({
  h: 'swatch',
  px: '2',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  color: 'fg.secondary',
  textStyle: 'mono',
  fontSize: 'badge',
  cursor: 'pointer',
  transitionProperty: 'background-color, border-color, color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
    color: 'fg.default',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  "&[data-active='true']": {
    borderColor: 'accent.default',
    color: 'fg.default',
    bg: 'bg.surface',
  },
})

const edgeInputRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
})

const noSpinInputClass = css({
  '&::-webkit-inner-spin-button, &::-webkit-outer-spin-button': {
    WebkitAppearance: 'none',
    margin: '0',
  },
})

const privacyRowClass = css({
  pt: '2',
  borderTop: 'hairline',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  color: 'fg.muted',
  textStyle: 'meta',
})

export function ExportSettingsPane(props: ExportSettingsPaneProps) {
  const [maxEdgeDraft, setMaxEdgeDraft] = createSignal(untrack(() => String(props.maxEdge || 2560)))
  const [templateDraft, setTemplateDraft] = createSignal(untrack(() => props.filenameTemplate))
  let templateInputEl: HTMLInputElement | undefined

  createEffect(
    () => props.maxEdge,
    (edge) => {
      const next = String(edge)
      if (Number(untrack(maxEdgeDraft)) !== edge) {
        setMaxEdgeDraft(next)
      }
    },
  )

  createEffect(
    () => props.filenameTemplate,
    (tmpl) => {
      if (tmpl !== untrack(templateDraft)) {
        setTemplateDraft(tmpl)
      }
    },
  )

  const formatOptions = createMemo(() => {
    const allowed: ExportFormatId[] = ['jpeg', 'png', 'heic', 'webp']
    const supported = new Set(props.supportedFormats.map((f) => f.toLowerCase()))
    const list = allowed.filter((f) => supported.has(f))
    const finalList = list.length > 0 ? list : (['jpeg', 'png', 'webp'] as ExportFormatId[])
    return finalList.map((f) => ({ value: f, label: formatExportFormatLabel(f) }))
  })

  const watermarkActive = createMemo(
    () =>
      (props.watermark.mode === 'text' && props.watermark.text.trim().length > 0) ||
      (props.watermark.mode === 'logo' && Boolean(props.logoMeta)),
  )

  const frameActive = createMemo(() => props.frame.template !== 'none')

  const tabOptions = createMemo(() => [
    { value: 'output' as const, label: 'Output' },
    { value: 'watermark' as const, label: 'Watermark', indicator: watermarkActive() },
    { value: 'frame' as const, label: 'EXIF Frame', indicator: frameActive() },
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

        <SolidSwitch>
          <Match when={props.activeTab === 'output'}>
            <Show when={props.showScopeToggle}>
              <div class={fieldGroupClass}>
                <span class={labelClass}>Export Target</span>
                <SegmentedControl
                  aria-label="Export target"
                  value={props.scopeMode}
                  onChange={(val) => props.onScopeModeChange(val)}
                  options={[
                    { value: 'selection', label: `Selected (${props.selectionCount})` },
                    { value: 'collection', label: `Entire Collection (${props.collectionCount})` },
                  ]}
                />
              </div>
            </Show>

            <div class={fieldGroupClass}>
              <span class={labelClass}>Format</span>
              <SegmentedControl
                aria-label="Export format"
                value={props.format}
                onChange={(val) => props.onFormatChange(val)}
                options={formatOptions()}
              />
              <span class={hintClass}>{formatExportFormatDescription(props.format)}</span>
            </div>

            <div class={fieldGroupClass}>
              <div class={qualityBoxClass} hidden={props.format === 'png'}>
                <Slider
                  label="Quality"
                  value={props.format === 'png' ? 85 : props.quality}
                  minValue={1}
                  maxValue={100}
                  step={1}
                  disabled={props.format === 'png'}
                  valueText={`${props.format === 'png' ? 85 : props.quality}%`}
                  onChange={(val) => props.onQualityChange(val)}
                />
                <div class={presetRowClass}>
                  <For each={QUALITY_PRESETS}>
                    {(preset) => (
                      <button
                        type="button"
                        data-active={props.quality === preset ? 'true' : 'false'}
                        class={presetChipClass}
                        onClick={() => props.onQualityChange(preset)}
                      >
                        {preset}
                      </button>
                    )}
                  </For>
                </div>
              </div>
              <div class={losslessNoteClass} hidden={props.format !== 'png'}>
                <span class={labelClass}>Quality</span>
                <span class={css({ textStyle: 'mono', color: 'fg.muted' })}>Lossless (PNG)</span>
              </div>
            </div>

            <div class={fieldGroupClass}>
              <div class={labelRowClass}>
                <span class={labelClass}>Dimensions</span>
                <span class={hintClass}>Never upscales</span>
              </div>
              <SegmentedControl
                aria-label="Dimensions mode"
                value={props.resizeMode}
                onChange={(val) => props.onResizeModeChange(val)}
                options={RESIZE_MODE_OPTIONS}
              />
              <Show when={props.resizeMode === 'maxEdge'}>
                <div class={edgeInputRowClass}>
                  <TextField size="sm" value={maxEdgeDraft()} class={css({ flex: '1', minW: '0' })}>
                    <TextFieldInput
                      type="number"
                      min={16}
                      max={32768}
                      step={1}
                      aria-label="Max long edge pixels"
                      class={noSpinInputClass}
                      value={maxEdgeDraft()}
                      onInput={(e) => {
                        const raw = e.currentTarget.value
                        setMaxEdgeDraft(raw)
                        const parsed = Number(raw)
                        if (raw.trim() !== '' && Number.isFinite(parsed)) {
                          props.onMaxEdgeChange(Math.round(parsed))
                        } else {
                          props.onMaxEdgeChange(0)
                        }
                      }}
                    />
                  </TextField>
                  <span class={css({ textStyle: 'mono', color: 'fg.muted', flexShrink: 0 })}>px</span>
                </div>
                <div class={presetRowClass}>
                  <For each={EDGE_PRESETS}>
                    {(edge) => (
                      <button
                        type="button"
                        data-active={props.maxEdge === edge ? 'true' : 'false'}
                        class={presetChipClass}
                        onClick={() => {
                          setMaxEdgeDraft(String(edge))
                          props.onMaxEdgeChange(edge)
                        }}
                      >
                        {edge}px
                      </button>
                    )}
                  </For>
                </div>
                <Show when={props.maxEdgeError}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
              </Show>
            </div>

            <div class={fieldGroupClass}>
              <div class={labelRowClass}>
                <span class={labelClass}>Filename Pattern</span>
                <span class={hintClass}>Default: {'{name}'}</span>
              </div>
              <TextField size="sm" value={templateDraft()}>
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
              <div class={presetRowClass}>
                <For each={EXPORT_TEMPLATE_TOKENS}>
                  {(item) => (
                    <button
                      type="button"
                      title={item.description}
                      class={presetChipClass}
                      onClick={() => insertToken(item.token)}
                    >
                      {item.label}
                    </button>
                  )}
                </For>
              </div>
              <Show when={props.templateError}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
            </div>

            <div class={fieldGroupClass}>
              <span class={labelClass}>Existing Files</span>
              <SegmentedControl
                aria-label="Existing files policy"
                value={props.collisionPolicy}
                onChange={(val) => props.onCollisionPolicyChange(val)}
                options={COLLISION_POLICY_OPTIONS}
              />
            </div>

            <div class={privacyRowClass}>
              <ShieldCheck size={14} class={css({ flexShrink: 0 })} />
              <span>All EXIF, XMP, GPS, and device serials are stripped on export.</span>
            </div>
          </Match>

          <Match when={props.activeTab === 'watermark'}>
            <ExportWatermarkTab
              watermark={props.watermark}
              onChange={props.onWatermarkChange}
              logoMeta={props.logoMeta}
              logoError={props.logoError}
              pickingLogo={props.pickingLogo}
              onPickLogo={props.onPickLogo}
              onClearLogo={props.onClearLogo}
            />
          </Match>

          <Match when={props.activeTab === 'frame'}>
            <ExportFrameTab
              frame={props.frame}
              onChange={props.onFrameChange}
              exifSummary={props.exifSummary}
              hasPreviewPhoto={props.hasPreviewPhoto}
            />
          </Match>
        </SolidSwitch>
      </div>
    </section>
  )
}
