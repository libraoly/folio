import { createContext, createMemo, createSignal, useContext, type Accessor } from 'solid-js'
import { getMessages, normalizeLanguagePreference, type AppLocale, type LanguagePreference } from '@/lib/i18n'
import { normalizeAppearancePreference, type AppearancePreference } from '@/lib/theme'
import {
  deleteExportPreset,
  getSettings,
  getStorageStats,
  openLogDirectory,
  pickDefaultExportDir,
  removeRegisteredLibrary,
  revealPath,
  saveExportPreset,
  updateAppearance,
  updateLanguage,
  updateLibrarySettings,
  updateWatermarkIdentity,
  type AboutInfoDTO,
  type AppDataInfoDTO,
  type AppStateDTO,
  type ExportPresetDTO,
  type GlobalSettingsDTO,
  type LibrarySettingsDTO,
  type SettingsSnapshotDTO,
  type StorageStatsDTO,
  type UpdateLibrarySettingsRequestDTO,
  type WatermarkIdentityDTO,
} from '@/platform/bindings'
import { isWailsRuntime } from '@/platform/runtime'

export interface SettingsStoreApi {
  isWailsRuntime: () => boolean
  getSettings: () => Promise<SettingsSnapshotDTO>
  getStorageStats: () => Promise<StorageStatsDTO>
  updateAppearance: (appearance: string) => Promise<GlobalSettingsDTO>
  updateLanguage: (language: string) => Promise<GlobalSettingsDTO>
  updateWatermarkIdentity: (identity: WatermarkIdentityDTO) => Promise<GlobalSettingsDTO>
  saveExportPreset: (preset: ExportPresetDTO) => Promise<GlobalSettingsDTO>
  deleteExportPreset: (presetID: string) => Promise<GlobalSettingsDTO>
  updateLibrarySettings: (req: UpdateLibrarySettingsRequestDTO) => Promise<LibrarySettingsDTO>
  removeRegisteredLibrary: (dir: string) => Promise<AppStateDTO>
  pickDefaultExportDir: () => Promise<string>
  revealPath: (path: string) => Promise<void>
  openLogDirectory: () => Promise<void>
}

const defaultApi: SettingsStoreApi = {
  isWailsRuntime,
  getSettings,
  getStorageStats,
  updateAppearance,
  updateLanguage,
  updateWatermarkIdentity,
  saveExportPreset,
  deleteExportPreset,
  updateLibrarySettings,
  removeRegisteredLibrary,
  pickDefaultExportDir,
  revealPath,
  openLogDirectory,
}

export interface SettingsStoreDeps {
  api?: Partial<SettingsStoreApi>
  onAppearanceSynced?: (pref: AppearancePreference) => void
  onLanguageSynced?: (pref: LanguagePreference) => void
  getLocale?: () => AppLocale
  onError?: (err: unknown) => void
  onNotice?: (notice: {
    title: string
    description?: string
    tone?: 'default' | 'warn' | 'success'
    duration?: number
  }) => void
  onApplyAppState?: (state: AppStateDTO) => void
  onRefreshLibrary?: () => Promise<void>
}

const EMPTY_WATERMARK_IDENTITY: WatermarkIdentityDTO = {
  text: '',
  font: 'sans',
  logoPath: '',
}

const EMPTY_GLOBAL_SETTINGS: GlobalSettingsDTO = {
  appearance: 'system',
  language: 'system',
  watermarkIdentity: EMPTY_WATERMARK_IDENTITY,
  exportPresets: [],
}

export interface SettingsStore {
  snapshot: Accessor<SettingsSnapshotDTO | null>
  globalSettings: Accessor<GlobalSettingsDTO>
  watermarkIdentity: Accessor<WatermarkIdentityDTO>
  exportPresets: Accessor<ExportPresetDTO[]>
  librarySettings: Accessor<LibrarySettingsDTO | null>
  appData: Accessor<AppDataInfoDTO | null>
  about: Accessor<AboutInfoDTO | null>
  loading: Accessor<boolean>
  saving: Accessor<boolean>
  storageStats: Accessor<StorageStatsDTO | null>
  storageLoading: Accessor<boolean>
  start: () => () => void
  ensureLoaded: () => Promise<SettingsSnapshotDTO | null>
  refreshSettings: () => Promise<SettingsSnapshotDTO | null>
  refreshStorageStats: () => Promise<StorageStatsDTO | null>
  updateAppearance: (pref: AppearancePreference) => Promise<boolean>
  updateLanguage: (pref: LanguagePreference) => Promise<boolean>
  updateWatermarkIdentity: (identity: WatermarkIdentityDTO) => Promise<boolean>
  saveExportPreset: (preset: ExportPresetDTO, options?: { silent?: boolean }) => Promise<ExportPresetDTO | null>
  deleteExportPreset: (presetID: string) => Promise<boolean>
  updateLibrarySettings: (req: UpdateLibrarySettingsRequestDTO) => Promise<boolean>
  removeRegisteredLibrary: (dir: string) => Promise<boolean>
  pickDefaultExportDir: () => Promise<string | null>
  revealPath: (path: string) => Promise<void>
  openLogDirectory: () => Promise<void>
}

export function createSettingsStore(deps: SettingsStoreDeps = {}): SettingsStore {
  const api: SettingsStoreApi = { ...defaultApi, ...deps.api }
  const [snapshot, setSnapshot] = createSignal<SettingsSnapshotDTO | null>(null)
  const [loading, setLoading] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [storageStats, setStorageStats] = createSignal<StorageStatsDTO | null>(null)
  const [storageLoading, setStorageLoading] = createSignal(false)
  let settingsSeq = 0
  let statsSeq = 0

  const globalSettings = createMemo<GlobalSettingsDTO>(() => snapshot()?.global ?? EMPTY_GLOBAL_SETTINGS)
  const watermarkIdentity = createMemo<WatermarkIdentityDTO>(
    () => globalSettings().watermarkIdentity ?? EMPTY_WATERMARK_IDENTITY,
  )
  const exportPresets = createMemo<ExportPresetDTO[]>(() => globalSettings().exportPresets ?? [])
  const librarySettings = createMemo<LibrarySettingsDTO | null>(() => snapshot()?.library ?? null)
  const appData = createMemo<AppDataInfoDTO | null>(() => snapshot()?.appData ?? null)
  const about = createMemo<AboutInfoDTO | null>(() => snapshot()?.about ?? null)

  const syncGlobal = (nextGlobal: GlobalSettingsDTO) => {
    setSnapshot((prev) => (prev ? { ...prev, global: nextGlobal } : prev))
    const parsedAppearance = normalizeAppearancePreference(nextGlobal.appearance)
    if (parsedAppearance) {
      deps.onAppearanceSynced?.(parsedAppearance)
    }
    const parsedLanguage = normalizeLanguagePreference(nextGlobal.language)
    if (parsedLanguage) {
      deps.onLanguageSynced?.(parsedLanguage)
    }
  }

  const refreshSettings = async (): Promise<SettingsSnapshotDTO | null> => {
    if (!api.isWailsRuntime()) {
      return null
    }
    const seq = ++settingsSeq
    setLoading(true)
    try {
      const next = await api.getSettings()
      if (seq !== settingsSeq) {
        return null
      }
      setSnapshot(next)
      const parsedAppearance = normalizeAppearancePreference(next.global?.appearance)
      if (parsedAppearance) {
        deps.onAppearanceSynced?.(parsedAppearance)
      }
      const parsedLanguage = normalizeLanguagePreference(next.global?.language)
      if (parsedLanguage) {
        deps.onLanguageSynced?.(parsedLanguage)
      }
      return next
    } catch (err) {
      if (seq === settingsSeq) {
        deps.onError?.(err)
      }
      return null
    } finally {
      if (seq === settingsSeq) {
        setLoading(false)
      }
    }
  }

  const refreshStorageStats = async (): Promise<StorageStatsDTO | null> => {
    if (!api.isWailsRuntime()) {
      return null
    }
    const seq = ++statsSeq
    setStorageLoading(true)
    try {
      const stats = await api.getStorageStats()
      if (seq !== statsSeq) {
        return null
      }
      setStorageStats(stats)
      return stats
    } catch (err) {
      if (seq === statsSeq) {
        deps.onError?.(err)
      }
      return null
    } finally {
      if (seq === statsSeq) {
        setStorageLoading(false)
      }
    }
  }

  return {
    snapshot,
    globalSettings,
    watermarkIdentity,
    exportPresets,
    librarySettings,
    appData,
    about,
    loading,
    saving,
    storageStats,
    storageLoading,
    start: () => {
      return () => {
        settingsSeq += 1
        statsSeq += 1
      }
    },
    ensureLoaded: () => (snapshot() ? Promise.resolve(snapshot()) : refreshSettings()),
    refreshSettings,
    refreshStorageStats,
    updateAppearance: async (pref: AppearancePreference) => {
      deps.onAppearanceSynced?.(pref)
      if (!api.isWailsRuntime()) {
        return true
      }
      setSaving(true)
      try {
        const nextGlobal = await api.updateAppearance(pref)
        syncGlobal(nextGlobal)
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    updateLanguage: async (pref: LanguagePreference) => {
      deps.onLanguageSynced?.(pref)
      if (!api.isWailsRuntime()) {
        return true
      }
      setSaving(true)
      try {
        const nextGlobal = await api.updateLanguage(pref)
        syncGlobal(nextGlobal)
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    updateWatermarkIdentity: async (identity: WatermarkIdentityDTO) => {
      if (!api.isWailsRuntime()) {
        return false
      }
      setSaving(true)
      try {
        const nextGlobal = await api.updateWatermarkIdentity(identity)
        syncGlobal(nextGlobal)
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    saveExportPreset: async (preset: ExportPresetDTO, options?: { silent?: boolean }) => {
      if (!api.isWailsRuntime()) {
        return null
      }
      setSaving(true)
      try {
        const nextGlobal = await api.saveExportPreset(preset)
        syncGlobal(nextGlobal)
        const list = nextGlobal.exportPresets ?? []
        const saved =
          (preset.id ? list.find((p) => p.id === preset.id) : undefined) ??
          list.find((p) => p.name === preset.name.trim()) ??
          list[list.length - 1] ??
          null
        if (!options?.silent) {
          const m = getMessages(deps.getLocale?.() ?? 'en')
          deps.onNotice?.({
            title: preset.id ? m.notices.presetUpdated : m.notices.presetSaved,
            description: saved?.name ?? preset.name,
            tone: 'success',
            duration: 3500,
          })
        }
        return saved
      } catch (err) {
        deps.onError?.(err)
        return null
      } finally {
        setSaving(false)
      }
    },
    deleteExportPreset: async (presetID: string) => {
      if (!api.isWailsRuntime()) {
        return false
      }
      setSaving(true)
      try {
        const nextGlobal = await api.deleteExportPreset(presetID)
        syncGlobal(nextGlobal)
        const m = getMessages(deps.getLocale?.() ?? 'en')
        deps.onNotice?.({ title: m.notices.presetDeleted, duration: 3500 })
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    updateLibrarySettings: async (req: UpdateLibrarySettingsRequestDTO) => {
      if (!api.isWailsRuntime()) {
        return false
      }
      setSaving(true)
      try {
        const nextLib = await api.updateLibrarySettings(req)
        setSnapshot((prev) => (prev ? { ...prev, library: nextLib } : prev))
        if (req.thumbCapBytes !== undefined) {
          setStorageStats((prev) => (prev ? { ...prev, capBytes: nextLib.thumbCapBytes } : prev))
        }
        await deps.onRefreshLibrary?.()
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    removeRegisteredLibrary: async (dir: string) => {
      if (!api.isWailsRuntime()) {
        return false
      }
      setSaving(true)
      try {
        const nextAppState = await api.removeRegisteredLibrary(dir)
        deps.onApplyAppState?.(nextAppState)
        const m = getMessages(deps.getLocale?.() ?? 'en')
        deps.onNotice?.({ title: m.notices.removedLibraryFromList, duration: 3500 })
        return true
      } catch (err) {
        deps.onError?.(err)
        return false
      } finally {
        setSaving(false)
      }
    },
    pickDefaultExportDir: async () => {
      if (!api.isWailsRuntime()) {
        return null
      }
      try {
        const chosen = await api.pickDefaultExportDir()
        return chosen || null
      } catch (err) {
        deps.onError?.(err)
        return null
      }
    },
    revealPath: async (path: string) => {
      if (!api.isWailsRuntime() || !path) {
        return
      }
      try {
        await api.revealPath(path)
      } catch (err) {
        deps.onError?.(err)
      }
    },
    openLogDirectory: async () => {
      if (!api.isWailsRuntime()) {
        return
      }
      try {
        await api.openLogDirectory()
      } catch (err) {
        deps.onError?.(err)
      }
    },
  }
}

export const SettingsContext = createContext<SettingsStore | null>(null)

export function useSettingsStore(): SettingsStore | null {
  return useContext(SettingsContext)
}
