import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { createSignal, flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { CommandProvider, folioAppHotkeys } from '@/features/commands'
import { createFilterForScope } from '@/lib/filter'
import { normalizeLanguagePreference, resolveLocale, type LanguagePreference } from '@/lib/i18n'
import type { AppearancePreference } from '@/lib/theme'
import {
  createSettingsStore,
  EMPTY_APP_STATE,
  LibraryContext,
  LocaleContext,
  SettingsContext,
  WorkspaceContext,
  type AppStateDTO,
  type LibraryDTO,
  type LibraryStore,
  type SettingsSnapshotDTO,
  type SettingsStoreApi,
  type StorageStatsDTO,
  type WorkspaceStore,
} from '@/stores'
import { PurgeCacheDialog } from '@/features/settings/purge-cache-dialog'
import { SettingsDialog } from '@/features/settings/settings-dialog'

const LIBRARIES: LibraryDTO[] = [
  {
    uuid: 'lib-1',
    name: 'Default Library',
    dir: '/Users/test/.folio/libraries/default',
    lastOpened: 1000,
    active: true,
    exists: true,
  },
  {
    uuid: 'lib-2',
    name: 'Kyoto 2026',
    dir: '/Volumes/SSD/Kyoto',
    lastOpened: 500,
    active: false,
    exists: true,
  },
]

function makeSnapshot(overrides: Partial<SettingsSnapshotDTO> = {}): SettingsSnapshotDTO {
  return {
    global: {
      appearance: 'system',
      language: 'system',
      watermarkIdentity: {
        text: '© Folio Studio',
        font: 'sans',
        logoPath: '',
      },
      exportPresets: [
        {
          id: 'preset-1',
          name: 'Web 2048',
          format: 'jpeg',
          quality: 88,
          scalePercent: 75,
          filenameTemplate: '{seq}_{name}',
          collisionPolicy: 'suffix',
          watermark: {
            mode: 'text',
            text: '© Folio Studio',
            font: 'sans',
            color: 'white',
            shadow: true,
            logoPath: '',
            sizePercent: 3.5,
            anchor: 'bottom-right',
            marginPercent: 4,
            opacity: 75,
          },
          frame: {
            template: 'classic',
            tone: 'paper',
            fields: { camera: true, lens: true, settings: true, date: true, title: false },
          },
        },
      ],
    },
    library: {
      uuid: 'lib-1',
      name: 'Default Library',
      dir: '/Users/test/.folio/libraries/default',
      formatVersion: 1,
      schemaVersion: 3,
      thumbCapBytes: 2 * 1024 ** 3,
      defaultExportDir: '',
    },
    appData: {
      appDir: '/Users/test/.folio',
      appDirSource: 'flag',
      logDir: '/Users/test/.folio/logs',
    },
    about: {
      version: '0.6.1',
      commit: 'abc1234',
      goVersion: 'go1.25.0',
      os: 'darwin',
      arch: 'arm64',
      mediaBackend: 'macOS ImageIO / CoreGraphics (purego)',
      supportedExportFormats: ['jpeg', 'png', 'heic', 'webp'],
    },
    ...overrides,
  }
}

function renderSettingsHarness(
  options: { section?: 'general' | 'library' | 'storage' | 'export' | 'keyboard' | 'about' } = {},
) {
  let snap = makeSnapshot()
  let libs = [...LIBRARIES]
  const stats: StorageStatsDTO = {
    usedBytes: 512 * 1024 * 1024,
    fileCount: 42,
    capBytes: 2 * 1024 ** 3,
    thumbsDir: '/Users/test/.folio/libraries/default/thumbs',
  }

  const [settingsOpen, setSettingsOpen] = createSignal(true)
  const [settingsSection, setSettingsSection] = createSignal(options.section ?? 'general')
  const [purgeCacheConfirmOpen, setPurgeCacheConfirmOpen] = createSignal(false)
  const [hapticsEnabled, setHapticsEnabled] = createSignal(true)
  const [soundEffectsEnabled, setSoundEffectsEnabled] = createSignal(false)
  const [appearancePref, setAppearancePref] = createSignal<AppearancePreference>('system')
  const [langPref, setLangPref] = createSignal<LanguagePreference>('system')
  const activeLocale = () => resolveLocale(langPref(), 'en-US')
  const [appState, setAppState] = createSignal<AppStateDTO>({
    ...EMPTY_APP_STATE,
    activeLibrary: LIBRARIES[0],
    libraries: libs,
    supportedExportFormats: ['jpeg', 'png', 'heic', 'webp'],
    defaultExportDir: '/Users/test/Downloads',
  })

  const purgeCache = vi.fn(async () => true)
  const refreshData = vi.fn(async () => {})
  const emitNotice = vi.fn()
  const reportError = vi.fn()

  const settingsApi: SettingsStoreApi = {
    isWailsRuntime: () => true,
    getSettings: vi.fn(async () => snap),
    getStorageStats: vi.fn(async () => stats),
    updateAppearance: vi.fn(async (appearance: string) => {
      snap = { ...snap, global: { ...snap.global, appearance } }
      return snap.global
    }),
    updateLanguage: vi.fn(async (language: string) => {
      snap = { ...snap, global: { ...snap.global, language } }
      return snap.global
    }),
    updateWatermarkIdentity: vi.fn(async (watermarkIdentity) => {
      snap = { ...snap, global: { ...snap.global, watermarkIdentity } }
      return snap.global
    }),
    saveExportPreset: vi.fn(async (preset) => {
      const next = [...(snap.global.exportPresets ?? [])]
      const idx = next.findIndex((p) => p.id === preset.id)
      if (idx >= 0) {
        next[idx] = preset
      } else {
        next.push({ ...preset, id: preset.id || 'preset-new' })
      }
      snap = { ...snap, global: { ...snap.global, exportPresets: next } }
      return snap.global
    }),
    deleteExportPreset: vi.fn(async (presetID: string) => {
      snap = {
        ...snap,
        global: {
          ...snap.global,
          exportPresets: (snap.global.exportPresets ?? []).filter((p) => p.id !== presetID),
        },
      }
      return snap.global
    }),
    updateLibrarySettings: vi.fn(async (req) => {
      snap = {
        ...snap,
        library: {
          ...snap.library,
          ...(req.name !== undefined && req.name !== null ? { name: req.name } : {}),
          ...(req.thumbCapBytes !== undefined && req.thumbCapBytes !== null
            ? { thumbCapBytes: req.thumbCapBytes }
            : {}),
          ...(req.defaultExportDir !== undefined && req.defaultExportDir !== null
            ? { defaultExportDir: req.defaultExportDir }
            : {}),
        },
      }
      return snap.library
    }),
    removeRegisteredLibrary: vi.fn(async (dir: string) => {
      libs = libs.filter((l) => l.dir !== dir)
      const nextState = { ...appState(), libraries: libs }
      setAppState(nextState)
      return nextState
    }),
    pickDefaultExportDir: vi.fn(async () => '/Users/test/Exports'),
    revealPath: vi.fn(async () => {}),
    openLogDirectory: vi.fn(async () => {}),
  }

  const libraryStore = {
    wailsConnected: () => true,
    appState,
    activeLibrary: () => appState().activeLibrary,
    activeLibraryUUID: () => appState().activeLibrary.uuid,
    registeredLibraries: () => appState().libraries ?? [],
    supportedExportFormats: () => appState().supportedExportFormats ?? [],
    defaultExportDir: () => appState().defaultExportDir,
    thumbEpoch: () => 0,
    busy: () => false,
    assets: () => [],
    activeRoots: () => [],
    tags: () => [],
    collections: () => [],
    filter: () => createFilterForScope({ kind: 'all' }),
    selectedRootId: () => 0,
    selectedTagId: () => 0,
    selectedCollectionId: () => 0,
    purgeCache,
    refreshData,
    switchLibrary: vi.fn(),
    openLibraryDialog: vi.fn(),
    listSystemFonts: vi.fn(async () => [
      { id: 'sans', family: 'Default Sans', style: 'Medium', label: 'Default Sans', cssFamily: '', builtin: true },
    ]),
    pickWatermarkLogo: vi.fn(async () => null),
    inspectWatermarkLogo: vi.fn(async () => null),
    emitNotice,
    reportError,
    applyExternalAppState: (nextState: AppStateDTO) => setAppState(nextState),
  } as unknown as LibraryStore

  const workspaceStore = {
    appearancePreference: appearancePref,
    systemDark: () => true,
    mode: () => (appearancePref() === 'light' ? 'light' : 'dark'),
    setAppearancePreference: (pref: AppearancePreference) => setAppearancePref(pref),
    languagePreference: langPref,
    systemLanguage: () => 'en-US',
    locale: activeLocale,
    setLanguagePreference: (pref: LanguagePreference) => setLangPref(normalizeLanguagePreference(pref) ?? 'system'),
    toggleMode: vi.fn(),
    settingsOpen,
    settingsSection,
    setSettingsSection,
    openSettings: (sec?: string) => {
      if (sec) {
        setSettingsSection(sec as 'general')
      }
      setSettingsOpen(true)
    },
    closeSettings: () => setSettingsOpen(false),
    purgeCacheConfirmOpen,
    setPurgeCacheConfirmOpen,
    hapticsEnabled,
    setHapticsEnabled,
    soundEffectsEnabled,
    setSoundEffectsEnabled,
    triggerHapticDetent: vi.fn(),
    setCreateLibOpen: vi.fn(),
  } as unknown as WorkspaceStore

  const settingsStore = createSettingsStore({
    api: settingsApi,
    onAppearanceSynced: (pref) => setAppearancePref(pref),
    onLanguageSynced: (pref) => setLangPref(pref),
    onError: reportError,
    onNotice: emitNotice,
    onApplyAppState: (next) => setAppState(next),
    onRefreshLibrary: refreshData,
  })

  const view = render(() => (
    <HotkeysProvider appHotkeys={folioAppHotkeys}>
      <LocaleContext value={activeLocale}>
        <WorkspaceContext value={workspaceStore}>
          <LibraryContext value={libraryStore}>
            <SettingsContext value={settingsStore}>
              <CommandProvider>
                <SettingsDialog />
                <PurgeCacheDialog />
              </CommandProvider>
            </SettingsContext>
          </LibraryContext>
        </WorkspaceContext>
      </LocaleContext>
    </HotkeysProvider>
  ))

  return { view, settingsApi, purgeCache, setSettingsSection }
}

afterEach(() => {
  cleanup()
})

describe('SettingsDialog', () => {
  it('switches theme in General and navigates across all 6 settings sections', async () => {
    const { settingsApi } = renderSettingsHarness()

    await waitFor(() => {
      const themeGroup = screen.getByRole('radiogroup', { name: 'Appearance theme' })
      expect(within(themeGroup).getByRole('radio', { name: 'System' }).getAttribute('aria-checked')).toBe('true')
    })

    fireEvent.click(screen.getByRole('radio', { name: 'Paper Light' }))
    await waitFor(() => {
      expect(settingsApi.updateAppearance).toHaveBeenCalledWith('light')
    })

    // Library section: displays current library metadata and allows removing inactive library after confirmation.
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('Default Library')).toBeTruthy()
      expect(screen.getByText('Kyoto 2026')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove Kyoto 2026 from list' }))
    await waitFor(() => {
      expect(screen.getByRole('alertdialog')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Remove from List' }))
    await waitFor(() => {
      expect(settingsApi.removeRegisteredLibrary).toHaveBeenCalledWith('/Volumes/SSD/Kyoto')
      expect(screen.queryByRole('alertdialog')).toBeNull()
    })

    // Storage section: shows disk stats, override badge, and confirms cache purge through AlertDialog.
    fireEvent.click(screen.getByRole('tab', { name: 'Storage' }))
    await waitFor(() => {
      expect(screen.getByText('512 MB of 2 GB · 42 files')).toBeTruthy()
      expect(screen.getByText('--data-dir')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Purge Cache…' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Purge Cache' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Purge Cache' }))
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Purge Cache' })).toBeNull()
    })

    // Export section: shows watermark identity and saved presets.
    fireEvent.click(screen.getByRole('tab', { name: 'Export' }))
    await waitFor(() => {
      expect(screen.getByDisplayValue('© Folio Studio')).toBeTruthy()
      expect(screen.getByText('Web 2048')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Web 2048' }))
    await waitFor(() => {
      expect(settingsApi.saveExportPreset).toHaveBeenCalledWith(
        expect.objectContaining({ id: '', name: 'Web 2048 Copy' }),
      )
    })

    // Keyboard section: renders read-only searchable shortcuts.
    fireEvent.click(screen.getByRole('tab', { name: 'Keyboard' }))
    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search shortcuts…')).toBeTruthy()
    })

    // About section: shows colophon and expands runtime/diagnostics on demand.
    fireEvent.click(screen.getByRole('tab', { name: 'About' }))
    flush()
    await waitFor(() => {
      expect(screen.getByText(/v0\.6\.1 \(abc1234\)/)).toBeTruthy()
    })
    const diagBtn = screen.getByRole('button', { name: 'Runtime & diagnostics' })
    expect(diagBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(diagBtn)
    await waitFor(() => {
      expect(diagBtn.getAttribute('aria-expanded')).toBe('true')
      expect(screen.getByText('macOS ImageIO / CoreGraphics (purego)')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open Log Folder' }))
    expect(settingsApi.openLogDirectory).toHaveBeenCalledTimes(1)
  })

  it('switches language live to zh-CN while keeping About diagnostic clipboard text in English', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    const { settingsApi } = renderSettingsHarness()

    const langGroup = await screen.findByRole('radiogroup', { name: 'Display language' })
    expect(within(langGroup).getByRole('radio', { name: 'English' })).toBeTruthy()
    fireEvent.click(within(langGroup).getByRole('radio', { name: '简体中文' }))

    await waitFor(() => {
      expect(settingsApi.updateLanguage).toHaveBeenCalledWith('zh-CN')
      expect(screen.getByText('界面语言')).toBeTruthy()
      expect(screen.getByText('外观')).toBeTruthy()
      expect(screen.getByRole('heading', { name: '设置' })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('tab', { name: '关于' }))
    flush()
    fireEvent.click(await screen.findByRole('button', { name: '运行环境与诊断' }))
    const copyBtn = await screen.findByRole('button', { name: '复制信息' })
    fireEvent.click(copyBtn)
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    const copiedText = (writeText.mock.calls as unknown as [[string]])[0][0]
    expect(copiedText).toContain('Runtime: go1.25.0')
    expect(copiedText).toContain('Media Backend: macOS ImageIO / CoreGraphics (purego)')
    expect(copiedText).toContain('Active Library: Default Library')
  })
})
