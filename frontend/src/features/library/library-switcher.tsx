import { Check, ChevronsUpDown, FolderOpen, Moon, Plus, RefreshCw, Settings, Sun } from '@lucide/solid'
import { For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem, ShortcutTooltip, useHotkeyAria } from '@/features/commands'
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/ui'

export function LibrarySwitcher() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const settingsAria = useHotkeyAria(() => 'settings.open')

  return (
    <div
      data-sidebar-footer="true"
      class={css({
        flexShrink: 0,
        px: '3',
        py: '2',
        borderTop: 'subtle',
        display: 'flex',
        alignItems: 'center',
        gap: '1',
      })}
    >
      <div class={css({ flex: '1', minW: '0' })}>
        <DropdownMenu placement="top-start" gutter={6} sameWidth>
          <Tooltip>
            <TooltipTrigger
              as={DropdownMenuTrigger}
              class={css({
                w: 'full',
                h: 'control',
                px: '2',
                borderRadius: 'control',
                border: 'none',
                bg: 'transparent',
                color: 'fg.default',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '1.5',
                cursor: 'pointer',
                userSelect: 'none',
                transitionProperty: 'background-color, transform',
                transitionDuration: 'press',
                transitionTimingFunction: 'out',
                _hover: {
                  bg: 'bg.fill',
                },
                _active: {
                  transform: 'scale(0.985)',
                },
                _focusVisible: {
                  outlineStyle: 'solid',
                  outlineWidth: 'selection',
                  outlineColor: 'accent.default',
                  outlineOffset: '0.5',
                },
                _disabled: {
                  opacity: 0.42,
                  cursor: 'not-allowed',
                },
                _motionReduce: {
                  _active: {
                    transform: 'none',
                  },
                },
              })}
              disabled={!library.wailsConnected()}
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
                  {middleTruncate(library.activeLibrary().name || 'Folio', 16)}
                </span>
              </span>
              <ChevronsUpDown size={12} class={css({ color: 'fg.muted', flexShrink: 0 })} />
            </TooltipTrigger>
            <TooltipContent>{library.activeLibrary().dir || library.activeLibrary().name}</TooltipContent>
          </Tooltip>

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

      <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '0.5', flexShrink: 0 })}>
        <Tooltip>
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="iconXs"
            disabled={!library.wailsConnected() || !library.hasRoots() || library.isScanning()}
            aria-busy={library.isScanning() ? 'true' : undefined}
            data-scanning={library.isScanning() ? 'true' : 'false'}
            aria-label={m().topBar.rescanFolders}
            onClick={() => {
              if (!library.isScanning()) {
                library.rescan([])
              }
            }}
          >
            <RefreshCw size={13} />
          </TooltipTrigger>
          <TooltipContent>
            {library.isScanning() ? m().topBar.scanningFolders : m().topBar.rescanFolders}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="iconXs"
            aria-label={m().topBar.toggleThemeAria}
            onClick={() => workspace.toggleMode()}
          >
            <Show when={workspace.mode() === 'dark'} fallback={<Moon size={13} />}>
              <Sun size={13} />
            </Show>
          </TooltipTrigger>
          <TooltipContent>
            {workspace.mode() === 'dark' ? m().topBar.switchToLight : m().topBar.switchToDark}
          </TooltipContent>
        </Tooltip>

        <ShortcutTooltip label={m().settings.title} hotkeyId="settings.open">
          <Button
            variant="ghost"
            size="iconXs"
            aria-label={m().settings.title}
            aria-keyshortcuts={settingsAria()}
            onClick={() => workspace.openSettings()}
          >
            <Settings size={13} />
          </Button>
        </ShortcutTooltip>
      </div>
    </div>
  )
}
