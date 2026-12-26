import { createMemo, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { formatByteSize, THUMB_CAP_OPTIONS } from '@/lib/format-bytes'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useSettingsStore, useWorkspaceStore } from '@/stores'
import { Badge, Button, ProgressBar, Select, type SelectOption } from '@/ui'
import { SettingsBlockRow, SettingsGroup, SettingsRow } from './settings-rows'

const usageStackClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minW: '0',
})

const usageHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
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

export function StorageSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()

  const stats = () => settings?.storageStats() ?? null
  const capBytes = createMemo(() => stats()?.capBytes ?? settings?.librarySettings()?.thumbCapBytes ?? 2 * 1024 ** 3)
  const usedBytes = createMemo(() => stats()?.usedBytes ?? 0)
  const fileCount = createMemo(() => stats()?.fileCount ?? 0)

  const capOptions = createMemo<readonly SelectOption<string>[]>(() => {
    const cur = String(capBytes())
    if (THUMB_CAP_OPTIONS.some((o) => o.value === cur)) {
      return THUMB_CAP_OPTIONS
    }
    const label = capBytes() < 0 ? 'Unlimited' : formatByteSize(capBytes())
    return [{ value: cur, label }, ...THUMB_CAP_OPTIONS]
  })

  const usageSummary = createMemo(() => {
    if (settings?.storageLoading() && !stats()) {
      return 'Measuring thumbnail cache…'
    }
    const usedText = formatByteSize(usedBytes())
    const filesLabel = `${fileCount()} ${fileCount() === 1 ? 'file' : 'files'}`
    if (capBytes() < 0) {
      return `${usedText} · Unlimited · ${filesLabel}`
    }
    return `${usedText} of ${formatByteSize(capBytes())} · ${filesLabel}`
  })

  const usageTone = createMemo(() => {
    const cap = capBytes()
    if (cap <= 0) {
      return 'neutral' as const
    }
    return usedBytes() / cap >= 0.9 ? ('accent' as const) : ('neutral' as const)
  })

  const appData = () => settings?.appData() ?? null
  const overrideLabel = createMemo(() => {
    const src = appData()?.appDirSource
    if (src === 'flag') {
      return '--data-dir'
    }
    if (src === 'env') {
      return 'FOLIO_DATA_DIR'
    }
    return null
  })

  let statsTimer: ReturnType<typeof setTimeout> | undefined
  onSettled(() => () => {
    if (statsTimer !== undefined) {
      clearTimeout(statsTimer)
      statsTimer = undefined
    }
  })

  const handleCapChange = async (value: string) => {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || !settings) {
      return
    }
    const ok = await settings.updateLibrarySettings({ thumbCapBytes: parsed })
    if (ok) {
      if (statsTimer !== undefined) {
        clearTimeout(statsTimer)
      }
      statsTimer = setTimeout(() => {
        statsTimer = undefined
        void settings.refreshStorageStats()
      }, 250)
    }
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup
        title="Thumbnail Cache"
        description={`Regenerable grid thumbnails and 2560px Lightbox previews for “${library.activeLibrary().name}”.`}
      >
        <SettingsBlockRow>
          <div class={usageStackClass}>
            <div class={usageHeaderClass}>
              <span class={css({ textStyle: 'control', color: 'fg.default' })}>Current Usage</span>
              <span class={monoClass}>{usageSummary()}</span>
            </div>
            <Show when={capBytes() > 0}>
              <ProgressBar
                tone={usageTone()}
                value={Math.min(capBytes(), usedBytes())}
                maxValue={capBytes()}
                aria-label="Thumbnail cache disk usage"
              />
            </Show>
          </div>
        </SettingsBlockRow>

        <SettingsRow label="Cache Limit" description="Oldest cached previews are evicted asynchronously above limit.">
          <Select<string>
            aria-label="Thumbnail cache limit"
            size="sm"
            value={String(capBytes())}
            options={capOptions()}
            disabled={!library.wailsConnected()}
            class={css({ w: 'settingsControlW' })}
            onChange={(val) => void handleCapChange(val)}
          />
        </SettingsRow>

        <SettingsRow label="Cache Actions" description="Purging deletes cached thumbnails only; originals stay safe.">
          <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2' })}>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || !stats()?.thumbsDir}
              onClick={() => void settings?.revealPath(stats()?.thumbsDir ?? '')}
            >
              Reveal Folder
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!library.wailsConnected() || library.busy()}
              onClick={() => workspace.setPurgeCacheConfirmOpen(true)}
            >
              Purge Cache…
            </Button>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Application Data">
        <SettingsRow label="Data Directory" description="Stores global config.json, logs, and default libraries.">
          <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
            <Show when={overrideLabel()}>{(src) => <Badge>{src()}</Badge>}</Show>
            <span class={monoClass} title={appData()?.appDir ?? ''}>
              {appData()?.appDir ? middleTruncate(appData()?.appDir ?? '', 30) : '~/.folio'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || !appData()?.appDir}
              onClick={() => void settings?.revealPath(appData()?.appDir ?? '')}
            >
              Reveal
            </Button>
          </div>
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
