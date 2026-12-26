import { FolderPlus, LoaderCircle } from '@lucide/solid'
import { Show } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button } from '@/ui'

export function EmptyLibraryState() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()

  return (
    <div
      data-theme-surface="true"
      style={workspace.topChromeHeight() ? { 'padding-top': `${workspace.topChromeHeight()}px` } : undefined}
      class={css({
        flex: '1',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: '6',
        bg: 'bg.canvas',
      })}
    >
      <div
        data-theme-surface="true"
        class={css({
          w: 'full',
          maxW: 'modalSm',
          bg: 'bg.card',
          border: 'dashedHairline',
          borderRadius: 'modal',
          p: '8',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: '4',
          animation: 'stageLead',
          _motionReduce: {
            animation: 'stageFadeReduced',
          },
        })}
      >
        <div
          aria-hidden="true"
          class={css({
            w: 'libTrigger',
            h: 'libTrigger',
            borderRadius: 'panel',
            bg: 'bg.fill',
            color: 'fg.muted',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <FolderPlus size={18} />
        </div>

        <div
          class={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '2',
          })}
        >
          <h1 class={css({ textStyle: 'title', color: 'fg.default' })}>{m().emptyLibrary.title}</h1>
          <p class={css({ textStyle: 'body', color: 'fg.secondary' })}>
            {m().emptyLibrary.description(library.activeLibrary().name || m().emptyLibrary.defaultLibraryFallback)}
          </p>
          {!library.wailsConnected() && (
            <p class={css({ textStyle: 'meta', color: 'status.warn' })}>{m().emptyLibrary.backendUnavailable}</p>
          )}
        </div>

        <div
          class={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pt: '1',
          })}
        >
          <Button
            variant="primary"
            size="md"
            onClick={() => library.addRoot()}
            aria-busy={library.addingRoot() ? 'true' : undefined}
            disabled={library.busy() || library.addingRoot() || !library.wailsConnected()}
          >
            <Show when={library.addingRoot()} fallback={m().emptyLibrary.addFolderCta}>
              <LoaderCircle
                size={14}
                aria-hidden="true"
                data-add-folder-spinner="true"
                class={css({
                  animation: 'spin',
                  _motionReduce: { animation: 'none' },
                })}
              />
              {m().emptyLibrary.openingPicker}
            </Show>
          </Button>
        </div>

        <p
          class={css({
            textStyle: 'meta',
            color: 'fg.muted',
          })}
        >
          {m().emptyLibrary.footerHint(workspace.isMac?.() ?? true)}
        </p>
      </div>
    </div>
  )
}
