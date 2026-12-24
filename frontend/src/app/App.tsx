import { HotkeysProvider, type HotkeyPlatform } from '@tanstack/solid-hotkeys'
import { Errored, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { TokenGallery } from '@/devtools/TokenGallery'
import {
  CommandProvider,
  createFolioCommandRegistry,
  folioAppHotkeys,
  GlobalHotkeys,
  NavigationHotkeys,
  PhotoHotkeys,
  type FolioCommandDialogs,
} from '@/features/commands'
import { setPredecodeTargets } from '@/features/grid/thumbCache'
import { errorMessage } from '@/lib/error'
import { createLibraryStore, createWorkspaceStore, LibraryContext, WorkspaceContext } from '@/stores'
import { Button } from '@/ui'
import { AppShell } from './AppShell'

export interface AppProps {
  hotkeyPlatform?: HotkeyPlatform
}

export default function App(props: AppProps = {}) {
  const workspace = createWorkspaceStore()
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
  })
  const commands = createFolioCommandRegistry(() => ({
    workspace,
    library,
    dialogs: commandDialogs,
  }))

  onSettled(() => {
    const stopWorkspace = workspace.start()
    const stopLibrary = library.start()

    return () => {
      stopLibrary()
      stopWorkspace()
    }
  })

  return (
    <Errored
      fallback={(err, reset) => (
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
          <p class={css({ textStyle: 'title', color: 'fg.default' })}>Something went wrong</p>
          <p class={css({ textStyle: 'meta', color: 'fg.secondary', maxW: 'contentMax' })}>{errorMessage(err())}</p>
          <Button variant="secondary" size="sm" onClick={reset}>
            Retry
          </Button>
        </div>
      )}
    >
      <HotkeysProvider
        appHotkeys={folioAppHotkeys}
        defaultOptions={{
          platform: props.hotkeyPlatform,
          hotkey: {
            target: typeof window !== 'undefined' ? window : undefined,
            ignoreDefaultPrevented: true,
          },
          hotkeyHint: {
            delay: 180,
          },
        }}
      >
        <WorkspaceContext value={workspace}>
          <LibraryContext value={library}>
            <CommandProvider registry={commands} dialogs={commandDialogs}>
              <Show
                when={!workspace.showGallery()}
                fallback={
                  <TokenGallery
                    mode={workspace.mode()}
                    onToggleMode={workspace.toggleMode}
                    onBack={() => workspace.setShowGallery(false)}
                  />
                }
              >
                <GlobalHotkeys />
                <NavigationHotkeys />
                <PhotoHotkeys />
                <AppShell />
              </Show>
            </CommandProvider>
          </LibraryContext>
        </WorkspaceContext>
      </HotkeysProvider>
    </Errored>
  )
}
