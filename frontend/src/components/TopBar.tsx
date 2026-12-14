import * as Slider from "@kobalte/core/slider";
import { Moon, PanelLeft, RefreshCw, SlidersHorizontal, Sun } from "@lucide/solid";
import { Show } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";
import type { AppearanceMode } from "../design-system/TokenGallery";

interface TopBarProps {
  viewTitle: string;
  photoCount: number;
  scanning: boolean;
  hasRoots: boolean;
  wailsConnected: boolean;
  targetRowHeight: number;
  mode: AppearanceMode;
  showSidebarToggle: boolean;
  showTrafficLightInset: boolean;
  windowFocused: boolean;
  onToggleSidebar: () => void;
  onRescanAll: () => void;
  onChangeRowHeight: (height: number) => void;
  onToggleMode: () => void;
}

export function TopBar(props: TopBarProps) {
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
            class={css({
              w: "controlSm",
              h: "controlSm",
              borderRadius: "control",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: "fg.secondary",
              cursor: "pointer",
              flexShrink: 0,
              _canHover: { bg: "bg.fill", color: "fg.default" },
            })}
          >
            <PanelLeft size={15} />
          </button>

          <span
            aria-hidden="true"
            class={css({ h: "icon", borderLeft: "hairline", flexShrink: 0 })}
          />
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
              textStyle: "control",
              color: "fg.default",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            })}
          >
            {props.viewTitle}
          </span>
          <span class={css({ textStyle: "mono", color: "fg.muted", whiteSpace: "nowrap" })}>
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
                color: "fg.secondary",
                whiteSpace: "nowrap",
              })}
            >
              Indexing…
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
          <SlidersHorizontal size={13} class={css({ color: "fg.muted", flexShrink: 0 })} />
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
            class={css({
              position: "relative",
              display: "flex",
              alignItems: "center",
              w: "sliderWidth",
              h: "controlSm",
              userSelect: "none",
              touchAction: "none",
            })}
          >
            <Slider.Track
              class={css({
                position: "relative",
                display: "flex",
                alignItems: "center",
                w: "full",
                h: "sliderTrack",
                borderRadius: "full",
                bg: "bg.fill",
              })}
            >
              <Slider.Fill
                class={css({
                  position: "absolute",
                  top: "0",
                  h: "full",
                  borderRadius: "full",
                  bg: "fg.secondary",
                })}
              />
              <Slider.Thumb
                class={css({
                  display: "block",
                  w: "sliderThumb",
                  h: "sliderThumb",
                  borderRadius: "full",
                  bg: "fg.default",
                  border: "hairline",
                  cursor: "pointer",
                  _focusVisible: {
                    outlineStyle: "solid",
                    outlineWidth: "selection",
                    outlineColor: "accent.default",
                  },
                })}
              >
                <Slider.Input />
              </Slider.Thumb>
            </Slider.Track>
          </Slider.Root>
        </div>

        <button
          type="button"
          class={button({ variant: "ghost", size: "iconSm" })}
          disabled={!props.wailsConnected || !props.hasRoots || props.scanning}
          onClick={props.onRescanAll}
          aria-label="Rescan folders"
          title="Rescan folders"
        >
          <RefreshCw
            size={14}
            class={props.scanning ? css({ animation: "spin 1s linear infinite" }) : undefined}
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
