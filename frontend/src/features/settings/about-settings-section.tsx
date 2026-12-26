import { Copy, FolderOpen } from '@lucide/solid'
import { createMemo } from 'solid-js'
import { css } from 'styled-system/css'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useMessages, useSettingsStore } from '@/stores'
import { Button, FolioMark } from '@/ui'
import { SettingsGroup, SettingsRow } from './settings-rows'

const heroClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '3',
  pb: '2',
})

const monoClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

export function AboutSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const m = useMessages()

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
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <div class={heroClass}>
        <FolioMark size={24} class={css({ color: 'fg.default', flexShrink: 0 })} />
        <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
          <span class={css({ textStyle: 'title', color: 'fg.default' })}>Folio</span>
          <span class={css({ textStyle: 'mono', color: 'fg.secondary' })}>
            v{about()?.version ?? '0.6.1'} ({about()?.commit ?? 'dev'}) · {about()?.os ?? 'macOS'}/
            {about()?.arch ?? 'arm64'}
          </span>
        </div>
      </div>

      <SettingsGroup title={m().settings.about.runtimeGroup}>
        <SettingsRow label={m().settings.about.mediaEngine}>
          <span class={monoClass}>{about()?.mediaBackend ?? 'macOS ImageIO / CoreGraphics (purego)'}</span>
        </SettingsRow>
        <SettingsRow label={m().settings.about.exportFormats}>
          <span class={monoClass}>{formatsLabel() || 'JPEG, PNG, WEBP'}</span>
        </SettingsRow>
        <SettingsRow label={m().settings.about.goRuntime}>
          <span class={monoClass}>{about()?.goVersion ?? '—'}</span>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m().settings.about.diagnosticsGroup}>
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
      </SettingsGroup>
    </div>
  )
}
