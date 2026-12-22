import { Moon, PanelLeft, PanelRight, RefreshCw, SlidersHorizontal, Sun } from '@lucide/solid'
import { createEffect, createMemo, createSignal, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { SearchInput } from '@/features/filter'
import { prefersReducedMotion } from '@/lib/media'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Button } from '@/ui'
import { ActivityControl } from './ActivityControl'

export function TopBar() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()

  const [spinning, setSpinning] = createSignal(untrack(() => library.isScanning() && !prefersReducedMotion()))

  const isScrolled = createMemo(
    () => library.assets().length > 0 && workspace.gridScrolled() && !workspace.filterBarOpen(),
  )

  createEffect(
    () => library.isScanning(),
    (scanning) => {
      if (scanning) {
        if (!prefersReducedMotion()) {
          setSpinning(true)
        }
        return
      }
      if (prefersReducedMotion()) {
        setSpinning(false)
      }
    },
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

            <Button
              variant="ghost"
              size="iconSm"
              style={{ '--wails-draggable': 'no-drag' }}
              aria-label="Toggle sidebar"
              title="Toggle sidebar (⌘\)"
              onClick={() => workspace.toggleSidebar()}
            >
              <PanelLeft size={15} />
            </Button>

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
          <Button
            variant="ghost"
            size={library.activeFacetCount() > 0 ? 'sm' : 'iconSm'}
            aria-label="Toggle filter bar"
            aria-pressed={workspace.filterBarOpen() ? 'true' : 'false'}
            data-active={library.activeFacetCount() > 0 ? 'true' : 'false'}
            title="Toggle filter bar (F)"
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
        </Show>
        <ActivityControl />
        <Button
          variant="ghost"
          size="iconSm"
          class={css({
            "&[data-scanning='true']": {
              color: 'fg.default',
              cursor: 'progress',
            },
          })}
          disabled={!library.wailsConnected() || !library.hasRoots()}
          aria-busy={library.isScanning() ? 'true' : undefined}
          data-scanning={library.isScanning() ? 'true' : 'false'}
          onClick={() => {
            if (!library.isScanning()) {
              if (!prefersReducedMotion()) {
                setSpinning(true)
              }
              library.rescan([])
            }
          }}
          aria-label="Rescan folders"
          title={library.isScanning() ? 'Scanning folders…' : 'Rescan folders'}
        >
          <span
            data-rescan-spinner="true"
            data-spinning={spinning() ? 'true' : 'false'}
            onAnimationIteration={() => {
              if (!library.isScanning()) {
                setSpinning(false)
              }
            }}
            onAnimationCancel={() => {
              if (!library.isScanning()) {
                setSpinning(false)
              }
            }}
            class={css({
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              "&[data-spinning='true']": {
                animation: 'spin',
                _motionReduce: { animation: 'none' },
              },
            })}
          >
            <RefreshCw size={14} />
          </span>
        </Button>

        <Button
          variant="ghost"
          size="iconSm"
          onClick={() => workspace.toggleMode()}
          aria-label="Toggle Darkroom / Paper Light theme"
          title={workspace.mode() === 'dark' ? 'Switch to Paper Light' : 'Switch to Darkroom'}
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

        <Button
          variant="ghost"
          size="iconSm"
          disabled={library.assets().length === 0}
          aria-label="Toggle inspector"
          aria-pressed={workspace.browseInspectorOpen() ? 'true' : 'false'}
          title="Toggle inspector (I)"
          onClick={() => workspace.toggleBrowseInspector()}
        >
          <PanelRight size={14} />
        </Button>
      </div>
    </header>
  )
}
