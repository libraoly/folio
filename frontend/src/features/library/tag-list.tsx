import { ChevronDown, ChevronRight, Ellipsis, Pencil, Plus, Tag, Trash2 } from '@lucide/solid'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { navRow } from 'styled-system/recipes'
import { CommandMenuItem, resolveActiveLibraryUuid, useCommands } from '@/features/commands'
import { recordPaletteUsage } from '@/lib/command-usage'
import { useLibraryStore, useMessages, useWorkspaceStore, type TagDTO } from '@/stores'
import {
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

const TAG_COLLAPSE_LIMIT = 6

export function TagList() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const commands = useCommands()
  const m = useMessages()
  const [expanded, setExpanded] = createSignal(false)
  const [collapsed, setCollapsed] = createSignal(false)

  const visibleTags = createMemo(() => {
    const all = library.tags()
    if (expanded() || all.length <= TAG_COLLAPSE_LIMIT) {
      return all
    }
    const top = all.slice(0, TAG_COLLAPSE_LIMIT)
    const activeId = library.selectedTagId()
    if (activeId > 0 && !top.some((t) => t.id === activeId)) {
      const activeTag = all.find((t) => t.id === activeId)
      if (activeTag) {
        return [...top.slice(0, TAG_COLLAPSE_LIMIT - 1), activeTag]
      }
    }
    return top
  })

  const renderTagMenuItems = (tag: () => TagDTO) => (
    <>
      <CommandMenuItem id="tag.rename" payload={tag()} icon={<Pencil size={14} />} showShortcut={false} />
      <MenuSeparator />
      <CommandMenuItem id="tag.delete" payload={tag()} icon={<Trash2 size={14} />} showShortcut={false} />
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
          aria-label={m().sidebar.toggleSectionAria(m().sidebar.tags)}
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
          <span>{m().sidebar.tags}</span>
          <Show when={!collapsed()} fallback={<ChevronRight size={11} />}>
            <ChevronDown size={11} />
          </Show>
        </button>
        <Tooltip>
          <TooltipTrigger
            as={Button}
            variant="ghost"
            size="iconXs"
            aria-label={m().sidebar.createTag}
            disabled={!library.wailsConnected()}
            onClick={() => commands.execute('tag.create', undefined, 'sidebar')}
          >
            <Plus size={14} />
          </TooltipTrigger>
          <TooltipContent>{m().sidebar.createTag}</TooltipContent>
        </Tooltip>
      </div>

      <Show when={!collapsed()}>
        <Show
          when={library.tags().length > 0}
          fallback={<p class={css({ px: '2', py: '1', textStyle: 'meta', color: 'fg.muted' })}>{m().sidebar.noTags}</p>}
        >
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
            <For each={visibleTags()} keyed={(tag) => tag.id}>
              {(tag) => {
                const [menuOpen, setMenuOpen] = createSignal(false)
                const isActive = () => library.selectedTagId() === tag().id
                return (
                  <ContextMenu>
                    <ContextMenuTrigger
                      data-tag-row="true"
                      data-active={isActive() ? 'true' : 'false'}
                      data-menu-open={menuOpen() ? 'true' : 'false'}
                      class={cx(navRow(), css({ gap: '1.5' }))}
                    >
                      <Button
                        unstyled
                        data-active={isActive() ? 'true' : 'false'}
                        aria-current={isActive() ? 'page' : undefined}
                        title={tag().name}
                        onClick={() => {
                          recordPaletteUsage(resolveActiveLibraryUuid(library), `nav:tag:${tag().id}`, {
                            source: 'sidebar',
                            isPhotoContext: false,
                          })
                          library.selectTag(tag().id)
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
                        <Tag size={15} class={css({ flexShrink: 0 })} />
                        <span
                          class={css({
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            minW: '0',
                          })}
                        >
                          {tag().name}
                        </span>
                      </Button>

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
                            "[data-tag-row='true'][data-menu-open='true'] &": {
                              opacity: 0,
                            },
                            "[data-tag-row='true']:has(:focus-visible) &": {
                              opacity: 0,
                            },
                            _canHover: {
                              "[data-tag-row='true']:hover &": {
                                opacity: 0,
                              },
                            },
                          })}
                        >
                          {tag().assetCount}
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
                            "[data-tag-row='true'][data-menu-open='true'] &": {
                              opacity: 1,
                              pointerEvents: 'auto',
                            },
                            "[data-tag-row='true']:has(:focus-visible) &": {
                              opacity: 1,
                              pointerEvents: 'auto',
                            },
                            _canHover: {
                              "[data-tag-row='true']:hover &": {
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
                              aria-label={m().sidebar.actionsForTag(tag().name)}
                            >
                              <Ellipsis size={13} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>{renderTagMenuItems(tag)}</DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      </div>
                    </ContextMenuTrigger>

                    <ContextMenuContent>{renderTagMenuItems(tag)}</ContextMenuContent>
                  </ContextMenu>
                )
              }}
            </For>

            <Show when={library.tags().length > TAG_COLLAPSE_LIMIT}>
              <Button
                variant="ghost"
                size="sm"
                class={css({ justifyContent: 'flex-start', color: 'fg.muted' })}
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded() ? m().sidebar.showFewerTags : m().sidebar.showAllTags(library.tags().length)}
              </Button>
            </Show>
          </div>
        </Show>
      </Show>
    </section>
  )
}
