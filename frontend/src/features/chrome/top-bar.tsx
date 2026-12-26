import { Moon, PanelLeft, PanelRight, RefreshCw, Share, SlidersHorizontal, Sun } from '@lucide/solid'
import { createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { ShortcutTooltip, useHotkeyAria } from '@/features/commands'
import { SearchInput } from '@/features/filter'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button } from '@/ui'
import { ActivityControl } from './activity-control'

export function TopBar() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const sidebarAria = useHotkeyAria(() => 'view.toggleSidebar')
  const filterAria = useHotkeyAria(() => 'filter.toggleBar')
  const inspectorAria = useHotkeyAria(() => 'view.toggleInspector')
  const exportAria = useHotkeyAria(() => 'export.open')

  const hasExportableOnline = createMemo(() => library.assets().some((a) => a.status === 'online'))

  const handleOpenExport = () => {
    const selectedIds = Array.from(workspace.selectedAssetIds())
    const activeCol = library.activeCollection()
    if (activeCol) {
      workspace.openExportDialog({
        kind: 'collection',
        collectionId: activeCol.id,
        selectedAssetIds: selectedIds,
      })
      return
    }
    if (selectedIds.length > 0) {
      workspace.openExportDialog({ kind: 'selection', assetIds: selectedIds })
      return
    }
    workspace.openExportDialog({
      kind: 'view',
      assetIds: library.assets().map((a) => a.id),
    })
  }

  const isScrolled = createMemo(
    () => library.assets().length > 0 && workspace.gridScrolled() && !workspace.filterBarOpen(),
  )

  return (
    <header
      style={{ '--wails-draggable': 'drag' }}
      data-window-focused={workspace.windowFocused() ? 'true' : 'false'}
      data-scrolled={isScrolled() ? 'true' : 'false'}
      data-theme-surface="true"
      class={css({
        position: 'relative',
        w: 'full',
        h: 'topbar',
        flexShrink: 0,
        bg: 'bg.chrome',
        backdropFilter: 'auto',
        backdropBlur: 'chrome',
        backdropSaturate: '140%',
        borderBottomWidth: 'hairline',
        borderBottomStyle: 'solid',
        borderBottomColor: 'transparent',
        px: '3',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '3',
        zIndex: 'sticky',
        pointerEvents: 'auto',
        userSelect: 'none',
        transitionProperty: 'border-color, background-color',
        transitionDuration: 'popover',
        transitionTimingFunction: 'out',
        "&[data-scrolled='true']": {
          borderBottomColor: 'border.hairline',
        },
        _reducedTransparency: {
          bg: 'bg.surface',
          backdropBlur: 'none',
        },
        '& > *': {
          transitionProperty: 'opacity',
          transitionDuration: 'press',
          transitionTimingFunction: 'out',
        },
        "&[data-window-focused='false'] > *": {
          opacity: 0.6,
        },
        _motionReduce: {
          transitionDuration: 'instant',
          '& > *': {
            transitionDuration: 'instant',
          },
        },
      })}
    >
      <div
        class={css({
          display: 'flex',
          alignItems: 'center',
          gap: '2',
          minW: '0',
        })}
      >
        <Show when={workspace.showTopBarSidebarToggle()}>
          <div
            class={css({
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2',
              flexShrink: 0,
              opacity: 1,
              transitionProperty: 'opacity',
              transitionDuration: 'popover',
              transitionTimingFunction: 'out',
              _starting: {
                opacity: 0,
              },
            })}
          >
            <Show when={workspace.showTrafficLightInset()}>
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
                onClick={() => workspace.toggleSidebar()}
              >
                <PanelLeft size={15} />
              </Button>
            </ShortcutTooltip>

            <span aria-hidden="true" class={css({ h: 'icon', borderLeft: 'hairline', flexShrink: 0 })} />
          </div>
        </Show>

        <div
          class={css({
            display: 'flex',
            alignItems: 'center',
            gap: '2',
            minW: '0',
          })}
        >
          <span
            class={css({
              textStyle: 'body',
              fontWeight: 'semibold',
              color: 'fg.default',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            })}
          >
            {library.currentViewTitle()}
          </span>
          <span
            class={css({
              textStyle: 'mono',
              color: 'fg.muted',
              whiteSpace: 'nowrap',
            })}
          >
            <Show
              when={library.hasActiveFilters() && library.baseViewTotalCount() > 0}
              fallback={library.assets().length}
            >
              {library.assets().length} / {library.baseViewTotalCount()}
            </Show>
          </span>
        </div>
      </div>

      <div
        style={{ '--wails-draggable': 'no-drag' }}
        class={css({
          display: 'flex',
          alignItems: 'center',
          gap: '2',
          flexShrink: 0,
        })}
      >
        <Show when={library.hasRoots() || library.assets().length > 0}>
          <SearchInput />
          <ShortcutTooltip label={m().topBar.toggleFilterBar} hotkeyId="filter.toggleBar">
            <Button
              variant="ghost"
              size={library.activeFacetCount() > 0 ? 'sm' : 'iconSm'}
              aria-label={m().topBar.toggleFilterBar}
              aria-pressed={workspace.filterBarOpen() ? 'true' : 'false'}
              aria-keyshortcuts={filterAria()}
              data-active={library.activeFacetCount() > 0 ? 'true' : 'false'}
              class={css({ gap: '1' })}
              onClick={() => workspace.toggleFilterBar()}
            >
              <SlidersHorizontal size={14} />
              <Show when={library.activeFacetCount() > 0}>
                <span class={css({ textStyle: 'badge', fontFamily: 'mono', color: 'accent.default' })}>
                  {library.activeFacetCount()}
                </span>
              </Show>
            </Button>
          </ShortcutTooltip>
        </Show>
        <ActivityControl />
        <Button
          variant="ghost"
          size="iconSm"
          disabled={!library.wailsConnected() || !library.hasRoots() || library.isScanning()}
          aria-busy={library.isScanning() ? 'true' : undefined}
          data-scanning={library.isScanning() ? 'true' : 'false'}
          onClick={() => {
            if (!library.isScanning()) {
              library.rescan([])
            }
          }}
          aria-label={m().topBar.rescanFolders}
          title={library.isScanning() ? m().topBar.scanningFolders : m().topBar.rescanFolders}
        >
          <RefreshCw size={14} />
        </Button>

        <Button
          variant="ghost"
          size="iconSm"
          onClick={() => workspace.toggleMode()}
          aria-label={m().topBar.toggleThemeAria}
          title={workspace.mode() === 'dark' ? m().topBar.switchToLight : m().topBar.switchToDark}
        >
          <span
            class={css({
              position: 'relative',
              w: 'icon',
              h: 'icon',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            <span
              aria-hidden={workspace.mode() === 'dark' ? undefined : 'true'}
              data-active={workspace.mode() === 'dark' ? 'true' : 'false'}
              class={css({
                position: 'absolute',
                inset: '0',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: 0,
                transform: 'scale(0.82)',
                filter: 'auto',
                blur: 'icon',
                transitionProperty: 'opacity, transform, filter',
                transitionDuration: 'popover',
                transitionTimingFunction: 'out',
                "&[data-active='true']": {
                  opacity: 1,
                  transform: 'scale(1)',
                  blur: 'none',
                },
                _motionReduce: {
                  transitionProperty: 'opacity',
                  transform: 'none',
                  blur: 'none',
                  "&[data-active='true']": {
                    transform: 'none',
                  },
                },
              })}
            >
              <Sun size={14} />
            </span>
            <span
              aria-hidden={workspace.mode() === 'light' ? undefined : 'true'}
              data-active={workspace.mode() === 'light' ? 'true' : 'false'}
              class={css({
                position: 'absolute',
                inset: '0',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: 0,
                transform: 'scale(0.82)',
                filter: 'auto',
                blur: 'icon',
                transitionProperty: 'opacity, transform, filter',
                transitionDuration: 'popover',
                transitionTimingFunction: 'out',
                "&[data-active='true']": {
                  opacity: 1,
                  transform: 'scale(1)',
                  blur: 'none',
                },
                _motionReduce: {
                  transitionProperty: 'opacity',
                  transform: 'none',
                  blur: 'none',
                  "&[data-active='true']": {
                    transform: 'none',
                  },
                },
              })}
            >
              <Moon size={14} />
            </span>
          </span>
        </Button>

        <ShortcutTooltip label={m().topBar.toggleInspector} hotkeyId="view.toggleInspector">
          <Button
            variant="ghost"
            size="iconSm"
            disabled={library.assets().length === 0}
            aria-label={m().topBar.toggleInspector}
            aria-pressed={workspace.browseInspectorOpen() ? 'true' : 'false'}
            aria-keyshortcuts={inspectorAria()}
            onClick={() => workspace.toggleBrowseInspector()}
          >
            <PanelRight size={14} />
          </Button>
        </ShortcutTooltip>

        <Show when={library.hasRoots() || library.assets().length > 0}>
          <ShortcutTooltip label={m().topBar.exportPhotos} hotkeyId="export.open">
            <Button
              variant={workspace.isMultiSelect() ? 'secondary' : 'primary'}
              size={workspace.isCompact() ? 'iconSm' : 'sm'}
              disabled={!library.wailsConnected() || !hasExportableOnline()}
              aria-label={m().topBar.exportPhotos}
              aria-keyshortcuts={exportAria()}
              onClick={handleOpenExport}
            >
              <Share size={13} />
              <Show when={!workspace.isCompact()}>
                <span>{m().common.export}</span>
              </Show>
            </Button>
          </ShortcutTooltip>
        </Show>
      </div>
    </header>
  )
}
