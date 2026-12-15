import { Moon, PanelLeft, RefreshCw, Sun, X } from "@lucide/solid";
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import { css, cx } from "styled-system/css";
import { button } from "styled-system/recipes";
import type { PrewarmProgressDTO, ScanProgressDTO } from "../api/folio";
import type { AppearanceMode } from "../design-system/TokenGallery";

const SCAN_CHROME_DELAY_MS = 180;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface TopBarProps {
  viewTitle: string;
  photoCount: number;
  scanning: boolean;
  scanProgress: ScanProgressDTO;
  prewarm: PrewarmProgressDTO;
  hasRoots: boolean;
  wailsConnected: boolean;
  mode: AppearanceMode;
  scrolled?: boolean;
  showSidebarToggle: boolean;
  showTrafficLightInset: boolean;
  windowFocused: boolean;
  onToggleSidebar: () => void;
  onRescanAll: () => void;
  onCancelPrewarm: () => void;
  onToggleMode: () => void;
}

export function TopBar(props: TopBarProps) {
  const [spinning, setSpinning] = createSignal(
    untrack(() => props.scanning && !prefersReducedMotion()),
  );
  const [scanIndicatorReady, setScanIndicatorReady] = createSignal(false);

  const isScanning = createMemo(() => props.scanning);
  const scanChromeTrigger = createMemo(
    () => ({ scanning: props.scanning, total: props.scanProgress.total }),
    {
      equals: (a, b) => a.scanning === b.scanning && a.total === b.total,
    },
  );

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
    props.scanning && (props.scanProgress.total > 0 || scanIndicatorReady());

  const scanRatio = () => {
    const total = props.scanProgress.total;
    if (total <= 0) {
      return 0;
    }
    return Math.min(1, Math.max(0.04, props.scanProgress.scanned / total));
  };

  return (
    <header
      style={{ "--wails-draggable": "drag" }}
      data-window-focused={props.windowFocused ? "true" : "false"}
      data-scrolled={props.scrolled ? "true" : "false"}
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
        <Show when={props.showSidebarToggle}>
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
            <Show when={props.showTrafficLightInset}>
              <div
                data-traffic-lights-spacer="true"
                class={css({ w: "trafficLights", h: "controlSm", flexShrink: 0 })}
              />
            </Show>

            <button
              type="button"
              style={{ "--wails-draggable": "no-drag" }}
              aria-label="Toggle sidebar"
              title="Toggle sidebar (⌘\)"
              onClick={props.onToggleSidebar}
              class={button({ variant: "ghost", size: "iconSm" })}
            >
              <PanelLeft size={15} />
            </button>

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
            {props.viewTitle}
          </span>
          <span
            class={css({
              textStyle: "mono",
              color: "fg.muted",
              whiteSpace: "nowrap",
            })}
          >
            {props.photoCount}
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
                {props.scanProgress.total > 0
                  ? `Scanning ${props.scanProgress.scanned}/${props.scanProgress.total}`
                  : "Scanning…"}
              </span>
            </span>
          </Show>
          <Show when={props.prewarm.active}>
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
              <span>{`Thumbnails ${props.prewarm.completed}/${props.prewarm.total}`}</span>
              <button
                type="button"
                aria-label="Cancel thumbnail generation"
                title="Cancel thumbnail generation"
                onClick={props.onCancelPrewarm}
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
          disabled={!props.wailsConnected || !props.hasRoots}
          aria-busy={props.scanning ? "true" : undefined}
          data-scanning={props.scanning ? "true" : "false"}
          onClick={() => {
            if (!props.scanning) {
              if (!prefersReducedMotion()) {
                setSpinning(true);
              }
              props.onRescanAll();
            }
          }}
          aria-label="Rescan folders"
          title={props.scanning ? "Scanning folders…" : "Rescan folders"}
        >
          <span
            data-rescan-spinner="true"
            data-spinning={spinning() ? "true" : "false"}
            onAnimationIteration={() => {
              if (!props.scanning) {
                setSpinning(false);
              }
            }}
            onAnimationCancel={() => {
              if (!props.scanning) {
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

        <button
          type="button"
          class={button({ variant: "ghost", size: "iconSm" })}
          onClick={props.onToggleMode}
          aria-label="Toggle Darkroom / Paper Light theme"
          title={props.mode === "dark" ? "Switch to Paper Light" : "Switch to Darkroom"}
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
              aria-hidden={props.mode === "dark" ? undefined : "true"}
              data-active={props.mode === "dark" ? "true" : "false"}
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
              aria-hidden={props.mode === "light" ? undefined : "true"}
              data-active={props.mode === "light" ? "true" : "false"}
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
        </button>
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
            when={props.scanProgress.total > 0}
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
