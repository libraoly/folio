import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderPlus,
  HardDrive,
  Images,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from '@lucide/solid'
import { createSignal, For, Show } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { navRow } from 'styled-system/recipes'
import { CommandMenuItem, resolveActiveLibraryUuid } from '@/features/commands'
import { recordPaletteUsage } from '@/lib/command-usage'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useMessages, useWorkspaceStore, type RootDTO } from '@/stores'
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuSeparator,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/ui'

export function FolderList() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const [collapsed, setCollapsed] = createSignal(false)
  const showAddSpinner = () => library.addingRoot() && (library.hasRoots() || library.assets().length > 0)

  const renderRootMenuItems = (root: () => RootDTO) => (
    <>
      <CommandMenuItem id="folder.rescan" payload={root()} icon={<RefreshCw size={14} />} showShortcut={false} />
      <CommandMenuItem id="folder.prewarm" payload={root()} icon={<Images size={14} />} showShortcut={false} />
      <CommandMenuItem id="folder.relocate" payload={root()} icon={<HardDrive size={14} />} showShortcut={false} />
      <MenuSeparator />
      <CommandMenuItem id="folder.remove" payload={root()} icon={<Trash2 size={14} />} showShortcut={false} />
    </>
  )

  return (
    <section class={css({ display: 'flex', flexDirection: 'column', gap: '1', minW: '0' })}>
      <div
        class={css({
          h: 'swatch',
          pl: '2',
          pr: '0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '2',
        })}
      >
        <button
          type="button"
          aria-expanded={!collapsed() ? 'true' : 'false'}
          aria-label={m().sidebar.toggleSectionAria(m().sidebar.folders)}
          onClick={() => setCollapsed((prev) => !prev)}
          class={css({
            display: 'inline-flex',
            alignItems: 'center',
            gap: '1',
            bg: 'transparent',
            border: 'none',
            p: '0',
            cursor: 'pointer',
            textStyle: 'meta',
            fontWeight: 'medium',
            color: 'fg.muted',
            _hover: { color: 'fg.secondary' },
            _focusVisible: {
              outlineStyle: 'solid',
              outlineWidth: 'selection',
              outlineColor: 'accent.default',
              borderRadius: 'badge',
            },
          })}
        >
          <span>{m().sidebar.folders}</span>
          <Show when={!collapsed()} fallback={<ChevronRight size={11} />}>
            <ChevronDown size={11} />
          </Show>
        </button>
        <Tooltip>
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="iconXs"
            aria-label={m().sidebar.addPhotoFolder}
            aria-busy={showAddSpinner() ? 'true' : undefined}
            disabled={!library.wailsConnected() || library.busy() || library.addingRoot()}
            onClick={() => library.addRoot()}
          >
            <Show when={showAddSpinner()} fallback={<FolderPlus size={14} />}>
              <LoaderCircle
                size={14}
                aria-hidden="true"
                data-add-folder-spinner="true"
                class={css({
                  animation: 'spin',
                  _motionReduce: { animation: 'none' },
                })}
              />
            </Show>
          </TooltipTrigger>
          <TooltipContent>
            {library.addingRoot() ? m().sidebar.openingFolderPicker : m().sidebar.addPhotoFolder}
          </TooltipContent>
        </Tooltip>
      </div>

      <Show when={!collapsed()}>
        <Show
          when={library.activeRoots().length > 0}
          fallback={
            <p class={css({ px: '2', py: '1', textStyle: 'meta', color: 'fg.muted' })}>{m().sidebar.noFoldersLinked}</p>
          }
        >
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
            <For each={library.activeRoots()} keyed={(root) => root.id}>
              {(root) => {
                const [menuOpen, setMenuOpen] = createSignal(false)
                const isOffline = () => root().status === 'offline'
                const isActive = () => library.selectedRootId() === root().id && library.selectedTagId() === 0
                return (
                  <ContextMenu>
                    <ContextMenuTrigger
                      data-folder-row="true"
                      data-active={isActive() ? 'true' : 'false'}
                      data-menu-open={menuOpen() ? 'true' : 'false'}
                      class={cx(navRow({ tone: isOffline() ? 'offline' : 'default' }), css({ gap: '1.5' }))}
                    >
                      <Button
                        unstyled
                        data-active={isActive() ? 'true' : 'false'}
                        aria-current={isActive() ? 'page' : undefined}
                        data-offline={isOffline() ? 'true' : 'false'}
                        title={root().absPath}
                        onClick={() => {
                          recordPaletteUsage(resolveActiveLibraryUuid(library), `nav:root:${root().id}`, {
                            source: 'sidebar',
                            isPhotoContext: false,
                          })
                          library.selectRoot(root().id)
                          workspace.closeDrawer()
                        }}
                        class={css({
                          flex: '1',
                          minW: '0',
                          h: 'full',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '2',
                          bg: 'transparent',
                          border: 'none',
                          p: '0',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          fontSize: 'inherit',
                          lineHeight: 'inherit',
                          fontWeight: 'inherit',
                          color: 'inherit',
                          textAlign: 'left',
                          borderRadius: 'control',
                          _focusVisible: {
                            outlineStyle: 'solid',
                            outlineWidth: 'selection',
                            outlineColor: 'accent.default',
                            outlineOffset: '0.5',
                          },
                        })}
                      >
                        <Show when={isOffline()} fallback={<Folder size={15} class={css({ flexShrink: 0 })} />}>
                          <HardDrive size={15} class={css({ flexShrink: 0 })} />
                        </Show>
                        <span
                          class={css({
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            minW: '0',
                          })}
                        >
                          {middleTruncate(root().label || root().absPath, 18)}
                        </span>
                      </Button>

                      <div
                        class={css({
                          display: 'flex',
                          alignItems: 'center',
                          gap: '1',
                          flexShrink: 0,
                        })}
                      >
                        <Show when={isOffline()}>
                          <Badge>{m().sidebar.offline}</Badge>
                        </Show>
                        <Show when={root().missingCount > 0}>
                          <Badge tone="warn" title={m().sidebar.missingInFolderTitle(root().missingCount)}>
                            {root().missingCount}
                          </Badge>
                        </Show>

                        <div
                          class={css({
                            position: 'relative',
                            minW: 'swatch',
                            h: 'swatch',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            flexShrink: 0,
                          })}
                        >
                          <span
                            class={css({
                              textStyle: 'mono',
                              color: 'fg.muted',
                              opacity: 1,
                              transitionProperty: 'opacity',
                              transitionDuration: 'instant',
                              "[data-folder-row='true'][data-menu-open='true'] &": {
                                opacity: 0,
                              },
                              "[data-folder-row='true']:has(:focus-visible) &": {
                                opacity: 0,
                              },
                              _canHover: {
                                "[data-folder-row='true']:hover &": {
                                  opacity: 0,
                                },
                              },
                            })}
                          >
                            {root().onlineCount}
                          </span>

                          <span
                            class={css({
                              position: 'absolute',
                              inset: '0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'flex-end',
                              opacity: 0,
                              pointerEvents: 'none',
                              transitionProperty: 'opacity',
                              transitionDuration: 'instant',
                              "[data-folder-row='true'][data-menu-open='true'] &": {
                                opacity: 1,
                                pointerEvents: 'auto',
                              },
                              "[data-folder-row='true']:has(:focus-visible) &": {
                                opacity: 1,
                                pointerEvents: 'auto',
                              },
                              _canHover: {
                                "[data-folder-row='true']:hover &": {
                                  opacity: 1,
                                  pointerEvents: 'auto',
                                },
                              },
                            })}
                          >
                            <DropdownMenu open={menuOpen()} onOpenChange={setMenuOpen}>
                              <DropdownMenuTrigger
                                as={Button}
                                variant="ghost"
                                size="iconXs"
                                aria-label={m().sidebar.actionsForFolder(root().label)}
                              >
                                <Ellipsis size={13} />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent>{renderRootMenuItems(root)}</DropdownMenuContent>
                            </DropdownMenu>
                          </span>
                        </div>
                      </div>
                    </ContextMenuTrigger>

                    <ContextMenuContent>{renderRootMenuItems(root)}</ContextMenuContent>
                  </ContextMenu>
                )
              }}
            </For>
          </div>
        </Show>
      </Show>
    </section>
  )
}
