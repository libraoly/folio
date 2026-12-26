import { Check, ChevronsUpDown, FolderOpen, Plus, Settings } from '@lucide/solid'
import { For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem } from '@/features/commands'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  FolioMark,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from '@/ui'

export function LibrarySwitcher() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()

  return (
    <div
      data-sidebar-footer="true"
      class={css({
        flexShrink: 0,
        px: '3',
        py: '2',
        borderTop: 'hairline',
      })}
    >
      <DropdownMenu placement="top-start" gutter={6} sameWidth>
        <DropdownMenuTrigger
          as={Button}
          variant="ghost"
          disabled={!library.wailsConnected()}
          title={library.activeLibrary().dir || library.activeLibrary().name}
          class={css({
            w: 'full',
            h: 'libTrigger',
            px: '2',
            color: 'fg.default',
            display: 'flex',
            justifyContent: 'space-between',
            _active: {
              transform: 'scale(0.985)',
            },
            _motionReduce: {
              _active: {
                transform: 'none',
              },
            },
          })}
        >
          <span
            class={css({
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2',
              minW: '0',
            })}
          >
            <FolioMark size={14} class={css({ color: 'fg.secondary', flexShrink: 0 })} />
            <span
              class={css({
                textStyle: 'control',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              })}
            >
              {middleTruncate(library.activeLibrary().name || 'Folio', 20)}
            </span>
          </span>
          <ChevronsUpDown size={13} class={css({ color: 'fg.muted', flexShrink: 0 })} />
        </DropdownMenuTrigger>

        <DropdownMenuContent>
          <MenuGroup>
            <MenuGroupLabel>{m().sidebar.libraries}</MenuGroupLabel>
            <For each={library.registeredLibraries()} keyed={(lib) => lib.dir}>
              {(lib) => (
                <MenuItem
                  onSelect={() => {
                    if (!lib().active) {
                      library.switchLibrary(lib().dir)
                    }
                  }}
                >
                  <span
                    class={css({
                      flex: '1',
                      minW: '0',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    })}
                    title={lib().dir}
                  >
                    {lib().name}
                  </span>
                  <Show when={lib().active}>
                    <span class={css({ color: 'accent.default', flexShrink: 0 })}>
                      <Check size={14} />
                    </span>
                  </Show>
                </MenuItem>
              )}
            </For>
          </MenuGroup>

          <MenuSeparator />

          <MenuItem onSelect={() => workspace.setCreateLibOpen(true)}>
            <Plus size={14} />
            {m().sidebar.newLibrary}
          </MenuItem>
          <MenuItem onSelect={() => library.openLibraryDialog()}>
            <FolderOpen size={14} />
            {m().sidebar.openLibraryFolder}
          </MenuItem>

          <MenuSeparator />

          <CommandMenuItem id="settings.open" icon={<Settings size={14} />} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
