import { Flag, FolderX, Images, PanelLeft } from '@lucide/solid'
import { createEffect, createSignal, lazy, Loading, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { drawer, navRow } from 'styled-system/recipes'
import { CollectionFormDialog, DeleteCollectionDialog, type CollectionFormState } from '@/features/collections'
import {
  resolveActiveLibraryUuid,
  ShortcutTooltip,
  useHotkeyAria,
  useRegisterCommandDialogs,
} from '@/features/commands'
import { DeleteTagDialog, TagFormDialog, type TagFormState } from '@/features/tags'
import { recordPaletteUsage } from '@/lib/command-usage'
import { formatLocaleNumber } from '@/lib/i18n'
import {
  useAppLocale,
  useLibraryStore,
  useMessages,
  useWorkspaceStore,
  type CollectionDTO,
  type RootDTO,
  type TagDTO,
} from '@/stores'
import { Badge, Button, FolioMark } from '@/ui'
import { CollectionList } from './collection-list'
import { FolderList } from './folder-list'
import { LibrarySwitcher } from './library-switcher'
import { TagList } from './tag-list'

const RemoveRootDialog = lazy(() => import('./remove-root-dialog'), { export: 'RemoveRootDialog' })

export function Sidebar() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()
  const registerCommandDialogs = useRegisterCommandDialogs()
  const [confirmRoot, setConfirmRoot] = createSignal<RootDTO | null>(null)
  const [tagForm, setTagForm] = createSignal<TagFormState>(null)
  const [confirmDeleteTag, setConfirmDeleteTag] = createSignal<TagDTO | null>(null)
  const [collectionForm, setCollectionForm] = createSignal<CollectionFormState>(null)
  const [confirmDeleteCollection, setConfirmDeleteCollection] = createSignal<CollectionDTO | null>(null)
  const [peekOpen, setPeekOpen] = createSignal(false)
  let peekEnterTimer: number | undefined
  let peekLeaveTimer: number | undefined

  const clearPeekTimers = () => {
    if (peekEnterTimer !== undefined) {
      window.clearTimeout(peekEnterTimer)
      peekEnterTimer = undefined
    }
    if (peekLeaveTimer !== undefined) {
      window.clearTimeout(peekLeaveTimer)
      peekLeaveTimer = undefined
    }
  }

  onCleanup(clearPeekTimers)
  const [removeRootMounted, setRemoveRootMounted] = createSignal(false)
  const [tagFormMounted, setTagFormMounted] = createSignal(false)
  const [deleteTagMounted, setDeleteTagMounted] = createSignal(false)
  const [colFormMounted, setColFormMounted] = createSignal(false)
  const [deleteColMounted, setDeleteColMounted] = createSignal(false)
  createEffect(
    () => confirmRoot() !== null,
    (open) => {
      if (open) setRemoveRootMounted(true)
    },
  )
  createEffect(
    () => tagForm() !== null,
    (open) => {
      if (open) setTagFormMounted(true)
    },
  )
  createEffect(
    () => confirmDeleteTag() !== null,
    (open) => {
      if (open) setDeleteTagMounted(true)
    },
  )
  createEffect(
    () => collectionForm() !== null,
    (open) => {
      if (open) setColFormMounted(true)
    },
  )
  createEffect(
    () => confirmDeleteCollection() !== null,
    (open) => {
      if (open) setDeleteColMounted(true)
    },
  )
  const drawerStyles = drawer()
  const sidebarAria = useHotkeyAria(() => 'view.toggleSidebar')

  onSettled(() => {
    return registerCommandDialogs?.({
      requestRemoveRoot: (root) => setConfirmRoot(root),
      requestCreateTag: () => setTagForm({ mode: 'create' }),
      requestRenameTag: (tag) => setTagForm({ mode: 'rename', tag }),
      requestDeleteTag: (tag) => setConfirmDeleteTag(tag),
      requestCreateCollection: (opts) =>
        setCollectionForm({ mode: 'create', initialAssetIds: opts?.initialAssetIds, setAsTarget: opts?.setAsTarget }),
      requestEditCollection: (collection) => setCollectionForm({ mode: 'edit', collection }),
      requestDeleteCollection: (collection) => setConfirmDeleteCollection(collection),
    })
  })

  const isVisible = () => (workspace.isCompact() ? workspace.drawerOpen() : !workspace.sidebarCollapsed())
  const canAutoPeek = () =>
    !workspace.isCompact() &&
    workspace.sidebarCollapsed() &&
    workspace.windowFocused() &&
    !workspace.lightboxOpen() &&
    !workspace.compareOpen() &&
    !workspace.commandPaletteOpen() &&
    !workspace.settingsOpen() &&
    !workspace.exportDialogOpen()

  createEffect(
    () => canAutoPeek(),
    (allowed) => {
      if (!allowed) {
        clearPeekTimers()
        setPeekOpen(false)
      }
    },
  )

  const schedulePeekOpen = () => {
    if (!canAutoPeek()) {
      return
    }
    if (peekLeaveTimer !== undefined) {
      window.clearTimeout(peekLeaveTimer)
      peekLeaveTimer = undefined
    }
    if (peekOpen() || peekEnterTimer !== undefined) {
      return
    }
    peekEnterTimer = window.setTimeout(() => {
      peekEnterTimer = undefined
      if (canAutoPeek()) {
        setPeekOpen(true)
      }
    }, 120)
  }

  const schedulePeekClose = () => {
    if (peekEnterTimer !== undefined) {
      window.clearTimeout(peekEnterTimer)
      peekEnterTimer = undefined
    }
    if (!peekOpen() || peekLeaveTimer !== undefined) {
      return
    }
    peekLeaveTimer = window.setTimeout(() => {
      peekLeaveTimer = undefined
      setPeekOpen(false)
    }, 220)
  }

  const closeAutoPeek = () => {
    clearPeekTimers()
    setPeekOpen(false)
  }

  const isMissingActive = () =>
    library.selectedRootId() === 0 &&
    library.selectedTagId() === 0 &&
    library.selectedCollectionId() === 0 &&
    library.filter().status === 'missing'
  const isPicksActive = () => library.isPicksView?.() ?? false
  const isAllPhotosActive = () =>
    library.selectedRootId() === 0 &&
    library.selectedTagId() === 0 &&
    library.selectedCollectionId() === 0 &&
    !isMissingActive() &&
    !isPicksActive()
  const showMissingRow = () => library.totalMissing() > 0 || isMissingActive()

  return (
    <>
      <Show when={workspace.isCompact()}>
        <div
          aria-hidden={!workspace.drawerOpen() ? 'true' : undefined}
          data-open={workspace.drawerOpen() ? 'true' : 'false'}
          onClick={() => workspace.closeDrawer()}
          class={drawerStyles.backdrop}
        />
      </Show>

      <Show when={canAutoPeek()}>
        <div
          aria-hidden="true"
          data-sidebar-peek-edge="true"
          onPointerEnter={schedulePeekOpen}
          onPointerLeave={schedulePeekClose}
          class={css({
            position: 'fixed',
            top: 'topbar',
            bottom: '0',
            left: '0',
            w: 'peekEdge',
            zIndex: 'drawer',
            pointerEvents: 'auto',
          })}
        />
      </Show>

      <div
        data-open={isVisible() ? 'true' : 'false'}
        data-compact={workspace.isCompact() ? 'true' : 'false'}
        class={drawerStyles.shell}
      >
        <aside
          aria-label={m().sidebar.navAriaLabel}
          aria-hidden={!isVisible() && !peekOpen() ? 'true' : undefined}
          inert={!isVisible() && !peekOpen()}
          data-open={isVisible() ? 'true' : 'false'}
          data-peek={peekOpen() ? 'true' : 'false'}
          data-window-focused={workspace.windowFocused() ? 'true' : 'false'}
          data-compact={workspace.isCompact() ? 'true' : 'false'}
          data-theme-surface="true"
          onPointerEnter={schedulePeekOpen}
          onPointerLeave={schedulePeekClose}
          class={drawerStyles.panel}
        >
          <Show when={!peekOpen()}>
            <div
              data-sidebar-header="true"
              style={{ '--wails-draggable': 'drag' }}
              class={css({
                h: 'topbar',
                flexShrink: 0,
                px: '3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '2',
              })}
            >
              <Show
                when={workspace.showTrafficLightInset()}
                fallback={
                  <span
                    class={css({
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '1.5',
                      pl: '1',
                      textStyle: 'control',
                      fontWeight: 'semibold',
                      letterSpacing: 'title',
                      color: 'fg.default',
                    })}
                  >
                    <FolioMark size={14} />
                    <span>Folio</span>
                  </span>
                }
              >
                <div
                  data-traffic-lights-spacer="true"
                  class={css({ w: 'trafficLights', h: 'controlSm', flexShrink: 0 })}
                />
              </Show>

              <ShortcutTooltip label={m().sidebar.toggleSidebar} hotkeyId="view.toggleSidebar">
                <Button
                  variant="ghost"
                  size="iconSm"
                  style={{ '--wails-draggable': 'no-drag' }}
                  aria-label={m().sidebar.toggleSidebar}
                  aria-keyshortcuts={sidebarAria()}
                  onClick={() => (workspace.isCompact() ? workspace.closeDrawer() : workspace.toggleSidebarCollapse())}
                >
                  <PanelLeft size={15} />
                </Button>
              </ShortcutTooltip>
            </div>
          </Show>

          <div
            onClick={() => {
              if (peekOpen()) {
                closeAutoPeek()
              }
            }}
            class={css({
              flex: '1',
              minH: '0',
              overflowY: 'auto',
              px: '3',
              pt: '2',
              pb: '3',
              display: 'flex',
              flexDirection: 'column',
              gap: '4',
            })}
          >
            <section class={css({ display: 'flex', flexDirection: 'column', gap: '1' })}>
              <div
                class={css({
                  h: 'swatch',
                  pl: '2',
                  pr: '0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                })}
              >
                <span
                  class={css({
                    textStyle: 'meta',
                    fontWeight: 'medium',
                    color: 'fg.muted',
                  })}
                >
                  {m().sidebar.catalog}
                </span>
              </div>

              <Button
                unstyled
                class={navRow()}
                data-active={isAllPhotosActive() ? 'true' : 'false'}
                aria-current={isAllPhotosActive() ? 'page' : undefined}
                onClick={() => {
                  recordPaletteUsage(resolveActiveLibraryUuid(library), 'nav:all', {
                    source: 'sidebar',
                    isPhotoContext: false,
                  })
                  library.selectRoot(0)
                  workspace.closeDrawer()
                  closeAutoPeek()
                }}
              >
                <span class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
                  <Images size={15} class={css({ flexShrink: 0 })} />
                  <span
                    class={css({
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    })}
                  >
                    {m().views.allPhotos}
                  </span>
                </span>
                <span
                  class={css({
                    textStyle: 'mono',
                    fontVariantNumeric: 'tabular-nums',
                    color: 'fg.muted',
                    flexShrink: 0,
                  })}
                >
                  {formatLocaleNumber(library.totalOnline(), locale())}
                </span>
              </Button>

              <Button
                unstyled
                class={navRow()}
                data-active={isPicksActive() ? 'true' : 'false'}
                aria-current={isPicksActive() ? 'page' : undefined}
                onClick={() => {
                  library.selectPicks?.()
                  workspace.closeDrawer()
                  closeAutoPeek()
                }}
              >
                <span class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
                  <Flag size={15} class={css({ flexShrink: 0 })} />
                  <span
                    class={css({
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    })}
                  >
                    {m().views.picks}
                  </span>
                </span>
              </Button>

              <Show when={showMissingRow()}>
                <Button
                  unstyled
                  class={navRow()}
                  data-active={isMissingActive() ? 'true' : 'false'}
                  aria-current={isMissingActive() ? 'page' : undefined}
                  onClick={() => {
                    recordPaletteUsage(resolveActiveLibraryUuid(library), 'nav:missing', {
                      source: 'sidebar',
                      isPhotoContext: false,
                    })
                    library.selectMissing()
                    workspace.setFilterBarOpen(true)
                    workspace.closeDrawer()
                    closeAutoPeek()
                  }}
                >
                  <span class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
                    <FolderX size={15} class={css({ flexShrink: 0 })} />
                    <span
                      class={css({
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      })}
                    >
                      {m().views.missing}
                    </span>
                  </span>
                  <Badge tone="warn" pad="md" title={m().sidebar.missingFilesTitle(library.totalMissing())}>
                    {library.totalMissing()}
                  </Badge>
                </Button>
              </Show>
            </section>

            <CollectionList />

            <FolderList />

            <TagList />
          </div>

          <LibrarySwitcher />
        </aside>
      </div>

      <Show when={removeRootMounted()}>
        <Loading fallback={null}>
          <RemoveRootDialog root={confirmRoot()} onClose={() => setConfirmRoot(null)} />
        </Loading>
      </Show>
      <Show when={tagFormMounted()}>
        <Loading fallback={null}>
          <TagFormDialog state={tagForm()} onClose={() => setTagForm(null)} />
        </Loading>
      </Show>
      <Show when={deleteTagMounted()}>
        <Loading fallback={null}>
          <DeleteTagDialog tag={confirmDeleteTag()} onClose={() => setConfirmDeleteTag(null)} />
        </Loading>
      </Show>
      <Show when={colFormMounted()}>
        <Loading fallback={null}>
          <CollectionFormDialog state={collectionForm()} onClose={() => setCollectionForm(null)} />
        </Loading>
      </Show>
      <Show when={deleteColMounted()}>
        <Loading fallback={null}>
          <DeleteCollectionDialog
            collection={confirmDeleteCollection()}
            onClose={() => setConfirmDeleteCollection(null)}
          />
        </Loading>
      </Show>
    </>
  )
}
