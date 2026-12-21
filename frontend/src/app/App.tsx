import { Errored, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { TokenGallery } from '@/devtools/TokenGallery'
import { setPredecodeTargets } from '@/features/grid/thumbCache'
import { errorMessage } from '@/lib/error'
import { createLibraryStore, createWorkspaceStore, LibraryContext, WorkspaceContext } from '@/stores'
import { Button } from '@/ui'
import { AppShell } from './AppShell'
import { attachGlobalShortcuts } from './shortcuts'

export default function App() {
  const workspace = createWorkspaceStore()
  const library = createLibraryStore({
    onViewWillChange: () => {
      setPredecodeTargets([])
      workspace.prepareViewSwap()
    },
    onViewSwapFailed: () => workspace.cancelViewSwap(),
    onViewReset: () => {
      workspace.closeLightbox()
      workspace.setSelectedAssetId(null)
      workspace.setGridScrolled(false)
    },
  })

  onSettled(() => {
    const stopWorkspace = workspace.start()
    const stopLibrary = library.start()
    const stopShortcuts = attachGlobalShortcuts(workspace, {
      setAssetRating: library.setAssetRating,
      setAssetPickStatus: library.setAssetPickStatus,
      canToggleBrowseInspector: () => library.assets().length > 0,
    })

    return () => {
      stopShortcuts()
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
      <WorkspaceContext value={workspace}>
        <LibraryContext value={library}>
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
            <AppShell />
          </Show>
        </LibraryContext>
      </WorkspaceContext>
    </Errored>
  )
}
