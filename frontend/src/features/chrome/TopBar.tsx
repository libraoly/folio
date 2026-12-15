import { Moon, PanelLeft, RefreshCw, Sun, X } from "@lucide/solid";
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import { css, cx } from "styled-system/css";
import { button } from "styled-system/recipes";
import { prefersReducedMotion } from "@/lib/media";
import { useLibraryStore, useWorkspaceStore } from "@/stores";
import { Button } from "@/ui";

const SCAN_CHROME_DELAY_MS = 180;

export function TopBar() {
  const library = useLibraryStore();
  const workspace = useWorkspaceStore();

  const [spinning, setSpinning] = createSignal(
    untrack(() => library.isScanning() && !prefersReducedMotion()),
  );
  const [scanIndicatorReady, setScanIndicatorReady] = createSignal(false);

  const isScanning = createMemo(() => library.isScanning());
  const scanChromeTrigger = createMemo(
    () => ({ scanning: library.isScanning(), total: library.scanProgress().total }),
    {
      equals: (a, b) => a.scanning === b.scanning && a.total === b.total,
    },
  );
  const isScrolled = createMemo(() => library.assets().length > 0 && workspace.gridScrolled());

  createEffect(
    () => isScanning(),
    (scanning) => {
      if (scanning) {
        if (!prefersReducedMotion()) {
          setSpinning(true);
        }
        return;
      }
      if (prefersReducedMotion()) {
        setSpinning(false);
      }
    },
  );

  createEffect(
    () => scanChromeTrigger(),
    ({ scanning, total }) => {
      if (!scanning) {
        setScanIndicatorReady(false);
        return;
      }
      if (total > 0) {
        setScanIndicatorReady(true);
        return;
      }
      const timer = setTimeout(() => {
        setScanIndicatorReady(true);
      }, SCAN_CHROME_DELAY_MS);
      return () => clearTimeout(timer);
    },
  );

  const showScanChrome = () =>
    library.isScanning() && (library.scanProgress().total > 0 || scanIndicatorReady());

  const scanRatio = () => {
    const total = library.scanProgress().total;
    if (total <= 0) {
      return 0;
    }
    return Math.min(1, Math.max(0.04, library.scanProgress().scanned / total));
  };

  return (
    <header
      style={{ "--wails-draggable": "drag" }}
      data-window-focused={workspace.windowFocused() ? "true" : "false"}
      data-scrolled={isScrolled() ? "true" : "false"}
      data-theme-surface="true"
      class={css({
        position: "relative",
        w: "full",
        h: "topbar",
        flexShrink: 0,
        bg: "bg.chrome",
        backdropFilter: "auto",
        backdropBlur: "chrome",
        backdropSaturate: "140%",
        borderBottomWidth: "hairline",
        borderBottomStyle: "solid",
        borderBottomColor: "transparent",
        px: "3",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
        zIndex: "sticky",
        pointerEvents: "auto",
        userSelect: "none",
        transitionProperty: "border-color, background-color",
        transitionDuration: "popover",
        transitionTimingFunction: "out",
        "&[data-scrolled='true']": {
          borderBottomColor: "border.hairline",
        },
        _reducedTransparency: {
          bg: "bg.surface",
          backdropBlur: "none",
        },
        "& > *": {
          transitionProperty: "opacity",
          transitionDuration: "press",
          transitionTimingFunction: "out",
        },
        "&[data-window-focused='false'] > *": {
          opacity: 0.6,
        },
      })}
    >
      <div
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "2",
          minW: "0",
        })}
      >
        <Show when={workspace.showTopBarSidebarToggle()}>
          <div
            class={css({
              display: "inline-flex",
              alignItems: "center",
              gap: "2",
              flexShrink: 0,
              opacity: 1,
              transitionProperty: "opacity",
              transitionDuration: "popover",
              transitionTimingFunction: "out",
              _starting: {
                opacity: 0,
              },
            })}
          >
            <Show when={workspace.showTrafficLightInset()}>
              <div
                data-traffic-lights-spacer="true"
                class={css({ w: "trafficLights", h: "controlSm", flexShrink: 0 })}
              />
            </Show>

            <Button
              variant="ghost"
              size="iconSm"
              style={{ "--wails-draggable": "no-drag" }}
              aria-label="Toggle sidebar"
              title="Toggle sidebar (⌘\)"
              onClick={() => workspace.toggleSidebar()}
            >
              <PanelLeft size={15} />
            </Button>

            <span
              aria-hidden="true"
              class={css({ h: "icon", borderLeft: "hairline", flexShrink: 0 })}
            />
          </div>
        </Show>

        <div
          class={css({
            display: "flex",
            alignItems: "center",
            gap: "2",
            minW: "0",
          })}
        >
          <span
            class={css({
              textStyle: "body",
              fontWeight: "semibold",
              color: "fg.default",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            })}
          >
            {library.currentViewTitle()}
          </span>
          <span
            class={css({
              textStyle: "mono",
              color: "fg.muted",
              whiteSpace: "nowrap",
            })}
          >
            {library.assets().length}
          </span>
          <Show when={showScanChrome()}>
            <span
              class={css({
                display: "inline-flex",
                alignItems: "center",
                gap: "1.5",
                px: "1.5",
                py: "0.5",
                borderRadius: "badge",
                bg: "bg.fill",
                textStyle: "mono",
                color: "fg.secondary",
                whiteSpace: "nowrap",
              })}
            >
              <span
                aria-hidden="true"
                class={css({
                  w: "dotSm",
                  h: "dotSm",
                  borderRadius: "full",
                  bg: "accent.default",
                  flexShrink: 0,
                  animation: "pulseQuiet",
                  _motionReduce: {
                    animation: "none",
                  },
                })}
              />
              <span>
                {library.scanProgress().total > 0
                  ? `Scanning ${library.scanProgress().scanned}/${library.scanProgress().total}`
                  : "Scanning…"}
              </span>
            </span>
          </Show>
          <Show when={library.prewarm().active}>
            <span
              style={{ "--wails-draggable": "no-drag" }}
              class={css({
                display: "inline-flex",
                alignItems: "center",
                gap: "1",
                pl: "1.5",
                pr: "1",
                py: "0.5",
                borderRadius: "badge",
                bg: "bg.fill",
                textStyle: "mono",
                color: "fg.secondary",
                whiteSpace: "nowrap",
              })}
            >
              <span>{`Thumbnails ${library.prewarm().completed}/${library.prewarm().total}`}</span>
              <button
                type="button"
                aria-label="Cancel thumbnail generation"
                title="Cancel thumbnail generation"
                onClick={() => library.cancelPrewarm()}
                class={css({
                  w: "icon",
                  h: "icon",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: "badge",
                  border: "none",
                  bg: "transparent",
                  color: "fg.muted",
                  cursor: "pointer",
                  p: "0",
                  transitionProperty: "background-color, color",
                  transitionDuration: "instant",
                  _hover: {
                    bg: "bg.raised",
                    color: "fg.default",
                  },
                  _focusVisible: {
                    outlineStyle: "solid",
                    outlineWidth: "selection",
                    outlineColor: "accent.default",
                  },
                })}
              >
                <X size={11} />
              </button>
            </span>
          </Show>
        </div>
      </div>

      <div
        style={{ "--wails-draggable": "no-drag" }}
        class={css({
          display: "flex",
          alignItems: "center",
          gap: "2",
          flexShrink: 0,
        })}
      >
        <button
          type="button"
          class={cx(
            button({ variant: "ghost", size: "iconSm" }),
            css({
              "&[data-scanning='true']": {
                color: "fg.default",
                cursor: "progress",
              },
            }),
          )}
          disabled={!library.wailsConnected() || !library.hasRoots()}
          aria-busy={library.isScanning() ? "true" : undefined}
          data-scanning={library.isScanning() ? "true" : "false"}
          onClick={() => {
            if (!library.isScanning()) {
              if (!prefersReducedMotion()) {
                setSpinning(true);
              }
              library.rescan([]);
            }
          }}
          aria-label="Rescan folders"
          title={library.isScanning() ? "Scanning folders…" : "Rescan folders"}
        >
          <span
            data-rescan-spinner="true"
            data-spinning={spinning() ? "true" : "false"}
            onAnimationIteration={() => {
              if (!library.isScanning()) {
                setSpinning(false);
              }
            }}
            onAnimationCancel={() => {
              if (!library.isScanning()) {
                setSpinning(false);
              }
            }}
            class={css({
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              "&[data-spinning='true']": {
                animation: "spin",
                _motionReduce: { animation: "none" },
              },
            })}
          >
            <RefreshCw size={14} />
          </span>
        </button>

        <Button
          variant="ghost"
          size="iconSm"
          onClick={() => workspace.toggleMode()}
          aria-label="Toggle Darkroom / Paper Light theme"
          title={workspace.mode() === "dark" ? "Switch to Paper Light" : "Switch to Darkroom"}
        >
          <span
            class={css({
              position: "relative",
              w: "icon",
              h: "icon",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            })}
          >
            <span
              aria-hidden={workspace.mode() === "dark" ? undefined : "true"}
              data-active={workspace.mode() === "dark" ? "true" : "false"}
              class={css({
                position: "absolute",
                inset: "0",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: 0,
                transform: "scale(0.82)",
                filter: "auto",
                blur: "icon",
                transitionProperty: "opacity, transform, filter",
                transitionDuration: "popover",
                transitionTimingFunction: "out",
                "&[data-active='true']": {
                  opacity: 1,
                  transform: "scale(1)",
                  blur: "none",
                },
                _motionReduce: {
                  transitionProperty: "opacity",
                  transform: "none",
                  blur: "none",
                  "&[data-active='true']": {
                    transform: "none",
                  },
                },
              })}
            >
              <Sun size={14} />
            </span>
            <span
              aria-hidden={workspace.mode() === "light" ? undefined : "true"}
              data-active={workspace.mode() === "light" ? "true" : "false"}
              class={css({
                position: "absolute",
                inset: "0",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: 0,
                transform: "scale(0.82)",
                filter: "auto",
                blur: "icon",
                transitionProperty: "opacity, transform, filter",
                transitionDuration: "popover",
                transitionTimingFunction: "out",
                "&[data-active='true']": {
                  opacity: 1,
                  transform: "scale(1)",
                  blur: "none",
                },
                _motionReduce: {
                  transitionProperty: "opacity",
                  transform: "none",
                  blur: "none",
                  "&[data-active='true']": {
                    transform: "none",
                  },
                },
              })}
            >
              <Moon size={14} />
            </span>
          </span>
        </Button>
      </div>

      <Show when={showScanChrome()}>
        <div
          aria-hidden="true"
          data-scan-progress-bar="true"
          class={css({
            position: "absolute",
            left: "0",
            right: "0",
            bottom: "0",
            h: "scanBarH",
            overflow: "hidden",
            pointerEvents: "none",
          })}
        >
          <Show
            when={library.scanProgress().total > 0}
            fallback={
              <div
                class={css({
                  w: "scanSweepW",
                  h: "full",
                  bg: "accent.default",
                  animation: "scanSweep",
                  _motionReduce: {
                    animation: "none",
                    w: "full",
                    opacity: 0.45,
                  },
                })}
              />
            }
          >
            <div
              style={{ transform: `scaleX(${scanRatio()})` }}
              class={css({
                w: "full",
                h: "full",
                bg: "accent.default",
                transformOrigin: "left",
                transitionProperty: "transform",
                transitionDuration: "popover",
                transitionTimingFunction: "out",
                _motionReduce: {
                  transitionDuration: "instant",
                },
              })}
            />
          </Show>
        </div>
      </Show>
    </header>
  );
}
