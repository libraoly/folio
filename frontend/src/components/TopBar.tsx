import * as Slider from "@kobalte/core/slider";
import { Image, Moon, PanelLeft, RefreshCw, Sun, X } from "@lucide/solid";
import { Show } from "solid-js";
import { css, cx } from "styled-system/css";
import { button, slider } from "styled-system/recipes";
import type { PrewarmProgressDTO, ScanProgressDTO } from "../api/folio";
import type { AppearanceMode } from "../design-system/TokenGallery";

interface TopBarProps {
  viewTitle: string;
  photoCount: number;
  scanning: boolean;
  scanProgress: ScanProgressDTO;
  prewarm: PrewarmProgressDTO;
  hasRoots: boolean;
  wailsConnected: boolean;
  targetRowHeight: number;
  mode: AppearanceMode;
  showSidebarToggle: boolean;
  showTrafficLightInset: boolean;
  windowFocused: boolean;
  onToggleSidebar: () => void;
  onRescanAll: () => void;
  onCancelPrewarm: () => void;
  onChangeRowHeight: (height: number) => void;
  onToggleMode: () => void;
}

export function TopBar(props: TopBarProps) {
  const sliderStyles = slider();
  return (
    <header
      style={{ "--wails-draggable": "drag" }}
      data-window-focused={props.windowFocused ? "true" : "false"}
      class={css({
        h: "topbar",
        flexShrink: 0,
        bg: "bg.surface",
        borderBottom: "hairline",
        px: "3",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "3",
        zIndex: "sticky",
        userSelect: "none",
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
              textStyle: "meta",
              fontVariantNumeric: "tabular-nums",
              color: "fg.muted",
              whiteSpace: "nowrap",
            })}
          >
            {props.photoCount}
          </span>
          <Show when={props.scanning}>
            <span
              class={css({
                display: "inline-flex",
                alignItems: "center",
                gap: "1",
                px: "1.5",
                py: "0.5",
                borderRadius: "badge",
                bg: "bg.fill",
                textStyle: "badge",
                fontVariantNumeric: "tabular-nums",
                color: "fg.secondary",
                whiteSpace: "nowrap",
              })}
            >
              {props.scanProgress.total > 0
                ? `Scanning ${props.scanProgress.scanned}/${props.scanProgress.total}`
                : "Scanning…"}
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
                textStyle: "badge",
                fontVariantNumeric: "tabular-nums",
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
        <div
          class={css({
            display: { base: "flex", _compactSidebar: "none" },
            alignItems: "center",
            gap: "2",
            px: "2",
          })}
          title={`Row height ${props.targetRowHeight}px`}
        >
          <Image size={12} aria-hidden="true" class={css({ color: "fg.muted", flexShrink: 0 })} />
          <Slider.Root
            value={[props.targetRowHeight]}
            onChange={(values) => {
              if (values.length > 0) {
                props.onChangeRowHeight(values[0]);
              }
            }}
            minValue={140}
            maxValue={360}
            step={10}
            aria-label="Grid thumbnail size"
            class={sliderStyles.root}
          >
            <Slider.Track class={sliderStyles.track}>
              <Slider.Fill class={sliderStyles.range} />
              <Slider.Thumb class={sliderStyles.thumb}>
                <Slider.Input />
              </Slider.Thumb>
            </Slider.Track>
          </Slider.Root>
          <Image size={15} aria-hidden="true" class={css({ color: "fg.muted", flexShrink: 0 })} />
        </div>

        <span
          aria-hidden="true"
          class={css({
            display: { base: "block", _compactSidebar: "none" },
            h: "icon",
            borderLeft: "hairline",
            flexShrink: 0,
          })}
        />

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
              props.onRescanAll();
            }
          }}
          aria-label="Rescan folders"
          title={props.scanning ? "Scanning folders…" : "Rescan folders"}
        >
          <RefreshCw
            size={14}
            class={
              props.scanning
                ? css({ animation: "spin", _motionReduce: { animation: "none" } })
                : undefined
            }
          />
        </button>

        <button
          type="button"
          class={button({ variant: "ghost", size: "iconSm" })}
          onClick={props.onToggleMode}
          aria-label="Toggle Darkroom / Paper Light theme"
          title={props.mode === "dark" ? "Switch to Paper Light" : "Switch to Darkroom"}
        >
          <Show when={props.mode === "dark"} fallback={<Moon size={14} />}>
            <Sun size={14} />
          </Show>
        </button>
      </div>
    </header>
  );
}
