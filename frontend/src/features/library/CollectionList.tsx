import { Ellipsis, Layers, Pencil, Plus, RotateCcw, Trash2 } from '@lucide/solid'
import { createSignal, For, Show } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { navRow } from 'styled-system/recipes'
import { CommandMenuItem, resolveActiveLibraryUuid, useCommands } from '@/features/commands'
import { recordPaletteUsage } from '@/lib/commandUsage'
import { useLibraryStore, useWorkspaceStore, type CollectionDTO } from '@/stores'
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
} from '@/ui'

export function CollectionList() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const commands = useCommands()

  const renderCollectionMenuItems = (col: () => CollectionDTO) => (
    <>
      <CommandMenuItem id="collection.toggleTarget" payload={col()} icon={<Layers size={14} />} showShortcut={false} />
      <CommandMenuItem id="collection.edit" payload={col()} icon={<Pencil size={14} />} showShortcut={false} />
      <CommandMenuItem id="collection.resetCover" payload={col()} icon={<RotateCcw size={14} />} showShortcut={false} />
      <MenuSeparator />
      <CommandMenuItem id="collection.delete" payload={col()} icon={<Trash2 size={14} />} showShortcut={false} />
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
        <span
          class={css({
            textStyle: 'meta',
            fontWeight: 'medium',
            color: 'fg.muted',
          })}
        >
          Collections
        </span>
        <Button
          variant="ghost"
          size="iconXs"
          aria-label="New collection"
          title="New collection"
          disabled={!library.wailsConnected()}
          onClick={() => commands.execute('collection.create', undefined, 'sidebar')}
        >
          <Plus size={14} />
        </Button>
      </div>

      <Show
        when={library.collections().length > 0}
        fallback={<p class={css({ px: '2', py: '1', textStyle: 'meta', color: 'fg.muted' })}>No collections yet.</p>}
      >
        <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
          <For each={library.collections()} keyed={(col) => col.id}>
            {(col) => {
              const [menuOpen, setMenuOpen] = createSignal(false)
              const isActive = () => library.selectedCollectionId() === col().id
              const isTarget = () => library.targetCollectionId() === col().id
              return (
                <ContextMenu>
                  <ContextMenuTrigger
                    data-collection-row="true"
                    data-active={isActive() ? 'true' : 'false'}
                    data-menu-open={menuOpen() ? 'true' : 'false'}
                    class={cx(navRow(), css({ gap: '1.5' }))}
                  >
                    <Button
                      unstyled
                      data-active={isActive() ? 'true' : 'false'}
                      aria-current={isActive() ? 'page' : undefined}
                      title={col().title}
                      onClick={() => {
                        recordPaletteUsage(resolveActiveLibraryUuid(library), `nav:col:${col().id}`, {
                          source: 'sidebar',
                          isPhotoContext: false,
                        })
                        library.selectCollection(col().id)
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
                      <Layers size={15} class={css({ flexShrink: 0 })} />
                      <span
                        class={css({
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          minW: '0',
                        })}
                      >
                        {col().title}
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
                      <Show when={isTarget()}>
                        <Badge tone="accent" title="Quick-add target (B)">
                          B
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
                            "[data-collection-row='true'][data-menu-open='true'] &": {
                              opacity: 0,
                            },
                            "[data-collection-row='true']:focus-within &": {
                              opacity: 0,
                            },
                            _canHover: {
                              "[data-collection-row='true']:hover &": {
                                opacity: 0,
                              },
                            },
                          })}
                        >
                          {col().itemCount}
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
                            "[data-collection-row='true'][data-menu-open='true'] &": {
                              opacity: 1,
                              pointerEvents: 'auto',
                            },
                            "[data-collection-row='true']:focus-within &": {
                              opacity: 1,
                              pointerEvents: 'auto',
                            },
                            _canHover: {
                              "[data-collection-row='true']:hover &": {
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
                              aria-label={`Actions for collection ${col().title}`}
                            >
                              <Ellipsis size={13} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>{renderCollectionMenuItems(col)}</DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      </div>
                    </div>
                  </ContextMenuTrigger>

                  <ContextMenuContent>{renderCollectionMenuItems(col)}</ContextMenuContent>
                </ContextMenu>
              )
            }}
          </For>
        </div>
      </Show>
    </section>
  )
}
