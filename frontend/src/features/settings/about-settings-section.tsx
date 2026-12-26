import { ChevronDown, ChevronRight, Copy, FolderOpen } from '@lucide/solid'
import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useMessages, useSettingsStore } from '@/stores'
import { Button, FolioMark, SurfaceGroup } from '@/ui'
import { SettingsRow } from './settings-rows'

const colophonCardClass = css({
  p: '6',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
})

const colophonHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '3',
})

const monoClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const disclosureTriggerClass = css({
  w: 'full',
  px: '4',
  py: '3',
  bg: 'transparent',
  border: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  cursor: 'pointer',
  textStyle: 'control',
  color: 'fg.secondary',
  textAlign: 'left',
  transitionProperty: 'color, background-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    color: 'fg.default',
    bg: 'bg.fill',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
})

export function AboutSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const m = useMessages()
  const [diagExpanded, setDiagExpanded] = createSignal(false)

  const about = () => settings?.about() ?? null
  const appData = () => settings?.appData() ?? null

  const formatsLabel = createMemo(() => {
    const list = about()?.supportedExportFormats ?? library.supportedExportFormats()
    return list.map((f) => f.toUpperCase()).join(', ')
  })

  const handleCopyDiagnostics = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }
    const a = about()
    const d = appData()
    const lib = settings?.librarySettings()
    const lines = [
      `Folio ${a?.version ?? '0.6.1'} (${a?.commit ?? 'dev'})`,
      `Runtime: ${a?.goVersion ?? 'unknown'} · ${a?.os ?? 'unknown'}/${a?.arch ?? 'unknown'}`,
      `Media Backend: ${a?.mediaBackend ?? 'unknown'}`,
      `Export Formats: ${formatsLabel()}`,
      `Data Dir: ${d?.appDir ?? '~/.folio'} (${d?.appDirSource ?? 'default'})`,
      `Log Dir: ${d?.logDir ?? '—'}`,
      `Active Library: ${lib?.name ?? library.activeLibrary().name} (v${lib?.formatVersion ?? 1}, schema v${lib?.schemaVersion ?? 3})`,
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      library.emitNotice({ title: m().settings.about.copiedDiagnosticsNotice, duration: 2500 })
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '4' })}>
      <SurfaceGroup class={colophonCardClass}>
        <div class={colophonHeaderClass}>
          <FolioMark size={26} class={css({ color: 'fg.default', flexShrink: 0 })} />
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
            <span class={css({ textStyle: 'title', color: 'fg.default' })}>Folio</span>
            <span class={css({ textStyle: 'mono', color: 'fg.muted' })}>
              v{about()?.version ?? '0.6.1'} ({about()?.commit ?? 'dev'}) · {about()?.os ?? 'macOS'}/
              {about()?.arch ?? 'arm64'}
            </span>
          </div>
        </div>
        <p class={css({ textStyle: 'body', color: 'fg.secondary' })}>{m().settings.about.colophon}</p>
      </SurfaceGroup>

      <SurfaceGroup divided>
        <button
          type="button"
          class={disclosureTriggerClass}
          aria-expanded={diagExpanded() ? 'true' : 'false'}
          onClick={() => setDiagExpanded((prev) => !prev)}
        >
          <span>{m().settings.about.diagnosticsDisclosure}</span>
          <Show when={diagExpanded()} fallback={<ChevronRight size={14} />}>
            <ChevronDown size={14} />
          </Show>
        </button>

        <Show when={diagExpanded()}>
          <SettingsRow label={m().settings.about.mediaEngine}>
            <span class={monoClass}>{about()?.mediaBackend ?? 'macOS ImageIO / CoreGraphics (purego)'}</span>
          </SettingsRow>
          <SettingsRow label={m().settings.about.exportFormats}>
            <span class={monoClass}>{formatsLabel() || 'JPEG, PNG, WEBP'}</span>
          </SettingsRow>
          <SettingsRow label={m().settings.about.goRuntime}>
            <span class={monoClass}>{about()?.goVersion ?? '—'}</span>
          </SettingsRow>
          <SettingsRow label={m().settings.about.logFolder}>
            <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
              <span class={monoClass} title={appData()?.logDir ?? ''}>
                {appData()?.logDir ? middleTruncate(appData()?.logDir ?? '', 30) : m().settings.about.unavailable}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={!library.wailsConnected() || !appData()?.logDir}
                onClick={() => void settings?.openLogDirectory()}
              >
                <FolderOpen size={13} />
                {m().settings.about.openLogFolder}
              </Button>
            </div>
          </SettingsRow>
          <SettingsRow label={m().settings.about.diagnosticSummary} description={m().settings.about.diagnosticDesc}>
            <Button variant="secondary" size="sm" onClick={() => void handleCopyDiagnostics()}>
              <Copy size={13} />
              {m().settings.about.copyInfo}
            </Button>
          </SettingsRow>
        </Show>
      </SurfaceGroup>
    </div>
  )
}
