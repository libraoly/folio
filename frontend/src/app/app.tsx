import { HotkeysProvider, type HotkeyPlatform } from '@tanstack/solid-hotkeys'
import { Errored, lazy, Loading, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import {
  CommandProvider,
  createFolioCommandRegistry,
  folioAppHotkeys,
  GlobalHotkeys,
  PhotoHotkeys,
  type FolioCommandDialogs,
} from '@/features/commands'
import { setPredecodeTargets } from '@/lib/thumb-cache'
import { errorMessage } from '@/lib/error'
import { getMessages } from '@/lib/i18n'
import {
  createLibraryStore,
  createSettingsStore,
  createWorkspaceStore,
  LibraryContext,
  LocaleContext,
  SettingsContext,
  WorkspaceContext,
  type LibraryStore,
  type SettingsStore,
} from '@/stores'
import { Button, I18nProvider } from '@/ui'
import { AppShell } from './app-shell'

export interface AppProps {
  hotkeyPlatform?: HotkeyPlatform
}

const TokenGallery = lazy(() => import('@/devtools/token-gallery'), { export: 'TokenGallery' })

export default function App(props: AppProps = {}) {
  let settingsRef: SettingsStore | undefined
  let libraryRef: LibraryStore | undefined

  const workspace = createWorkspaceStore({
    onPersistAppearance: (pref) => {
      void settingsRef?.updateAppearance(pref)
    },
    onPersistLanguage: (pref) => {
      void settingsRef?.updateLanguage(pref)
    },
  })
  const commandDialogs: FolioCommandDialogs = {}
  const library = createLibraryStore({
    onViewWillChange: () => {
      setPredecodeTargets([])
      workspace.prepareViewSwap()
    },
    onViewSwapFailed: () => workspace.cancelViewSwap(),
    onViewReset: () => {
      workspace.closeLightbox()
      workspace.clearSelection()
      workspace.setGridScrolled(false)
    },
    onCaptureScrollBookmark: () => workspace.captureGridScrollBookmark(),
    onPrepareFilterTransition: (mode, restoreBookmark) => workspace.prepareGridFilterTransition(mode, restoreBookmark),
    onScheduleMountScrollRestore: (bookmark) => workspace.setPendingMountScrollRestore(bookmark),
    onAppearanceSynced: (pref) => {
      workspace.setAppearancePreference(pref)
    },
    onLanguageSynced: (pref) => {
      workspace.setLanguagePreference(pref)
    },
    getLocale: workspace.locale,
    onOpenSettings: (section) => {
      workspace.openSettings(section)
    },
  })
  libraryRef = library

  const settings = createSettingsStore({
    onAppearanceSynced: (pref) => {
      workspace.setAppearancePreference(pref, { animate: true })
    },
    onLanguageSynced: (pref) => {
      workspace.setLanguagePreference(pref)
    },
    getLocale: workspace.locale,
    onError: (err) => {
      libraryRef?.reportError(err)
    },
    onNotice: (notice) => {
      libraryRef?.emitNotice(notice)
    },
    onApplyAppState: (state) => {
      libraryRef?.applyExternalAppState(state)
    },
    onRefreshLibrary: () => libraryRef?.refreshData() ?? Promise.resolve(),
  })
  settingsRef = settings

  const commands = createFolioCommandRegistry(() => ({
    workspace,
    library,
    dialogs: commandDialogs,
  }))

  onSettled(() => {
    const stopWorkspace = workspace.start()
    const stopLibrary = library.start()
    const stopSettings = settings.start()

    return () => {
      stopSettings()
      stopLibrary()
      stopWorkspace()
    }
  })

  return (
    <LocaleContext value={workspace.locale}>
      <I18nProvider locale={workspace.locale()}>
        <Errored
          fallback={(err, reset) => {
            const m = getMessages(workspace.locale())
            return (
              <div
                role="alert"
                class={css({
                  minH: 'screen',
                  bg: 'bg.canvas',
                  color: 'fg.default',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  p: '6',
                  gap: '3',
                  textAlign: 'center',
                })}
              >
                <p class={css({ textStyle: 'title', color: 'fg.default' })}>{m.common.somethingWentWrong}</p>
                <p class={css({ textStyle: 'meta', color: 'fg.secondary', maxW: 'contentMax' })}>
                  {errorMessage(err())}
                </p>
                <Button variant="secondary" size="sm" onClick={reset}>
                  {m.common.retry}
                </Button>
              </div>
            )
          }}
        >
          <HotkeysProvider
            appHotkeys={folioAppHotkeys}
            defaultOptions={{
              platform: props.hotkeyPlatform,
              hotkey: {
                target: typeof window !== 'undefined' ? window : undefined,
                ignoreDefaultPrevented: true,
              },
            }}
          >
            <WorkspaceContext value={workspace}>
              <LibraryContext value={library}>
                <SettingsContext value={settings}>
                  <CommandProvider registry={commands} dialogs={commandDialogs}>
                    <Show
                      when={!workspace.showGallery()}
                      fallback={
                        <Loading fallback={null}>
                          <TokenGallery
                            mode={workspace.mode()}
                            onToggleMode={workspace.toggleMode}
                            onBack={() => workspace.setShowGallery(false)}
                          />
                        </Loading>
                      }
                    >
                      <GlobalHotkeys />
                      <PhotoHotkeys />
                      <AppShell />
                    </Show>
                  </CommandProvider>
                </SettingsContext>
              </LibraryContext>
            </WorkspaceContext>
          </HotkeysProvider>
        </Errored>
      </I18nProvider>
    </LocaleContext>
  )
}
