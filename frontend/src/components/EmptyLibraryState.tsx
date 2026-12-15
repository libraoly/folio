import { LoaderCircle } from "@lucide/solid";
import { Show } from "solid-js";
import { css } from "styled-system/css";
import { button } from "styled-system/recipes";

interface EmptyLibraryStateProps {
  libraryName: string;
  wailsConnected: boolean;
  busy: boolean;
  addingRoot?: boolean;
  topInset?: number;
  onAddFolder: () => void;
}

export function EmptyLibraryState(props: EmptyLibraryStateProps) {
  return (
    <div
      data-theme-surface="true"
      style={props.topInset ? { "padding-top": `${props.topInset}px` } : undefined}
      class={css({
        flex: "1",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: "6",
        bg: "bg.canvas",
      })}
    >
      <div
        class={css({
          w: "full",
          maxW: "modalSm",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: "4",
        })}
      >
        <svg
          viewBox="0 0 220 140"
          fill="none"
          aria-hidden="true"
          class={css({
            w: "emptyStageW",
            h: "emptyStageH",
            color: "fg.muted",
            animation: "stageLead",
            _motionReduce: {
              animation: "stageFadeReduced",
            },
          })}
        >
          {/* Outer viewfinder crop marks */}
          <path
            d="M14 26V14H26M194 14H206V26M206 114V126H194M26 126H14V114"
            stroke="currentColor"
            stroke-width="1.25"
            stroke-linecap="square"
          />
          {/* Contact sheet frame border */}
          <rect
            x="24"
            y="24"
            width="172"
            height="92"
            rx="2"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          {/* Three balanced contact sheet image plates */}
          <rect
            x="33"
            y="33"
            width="62"
            height="42"
            rx="2"
            fill="var(--colors-bg-fill)"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          <rect
            x="101"
            y="33"
            width="36"
            height="42"
            rx="2"
            fill="var(--colors-bg-fill)"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          <rect
            x="143"
            y="33"
            width="44"
            height="42"
            rx="2"
            fill="var(--colors-bg-fill)"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          <rect
            x="33"
            y="81"
            width="48"
            height="26"
            rx="2"
            fill="var(--colors-bg-fill)"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          <rect
            x="87"
            y="81"
            width="100"
            height="26"
            rx="2"
            fill="var(--colors-bg-fill)"
            stroke="var(--colors-border-hairline)"
            stroke-width="1"
          />
          {/* Center optical registration crosshair */}
          <path d="M110 66V74M106 70H114" stroke="currentColor" stroke-width="1" opacity="0.7" />
          {/* Vermilion darkroom safelight focal dot */}
          <circle cx="179" cy="41" r="2.5" fill="var(--colors-accent-default)" />
        </svg>

        <div
          class={css({
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "2",
            animation: "stageSupport",
            _motionReduce: {
              animation: "stageFadeReduced",
            },
          })}
        >
          <h1 class={css({ textStyle: "title", color: "fg.default" })}>
            Open your first contact sheet
          </h1>
          <p class={css({ textStyle: "body", color: "fg.secondary" })}>
            Folio indexes JPEG, 16-bit PNG, HEIC, TIFF, and RAW files in place for “
            {props.libraryName || "Default Library"}” without moving or modifying your originals.
          </p>
          {!props.wailsConnected && (
            <p class={css({ textStyle: "meta", color: "status.warn" })}>
              Desktop backend unavailable outside the Folio app window.
            </p>
          )}
        </div>

        <div
          class={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pt: "1",
            animation: "stageAction",
            _motionReduce: {
              animation: "stageFadeReduced",
            },
          })}
        >
          <button
            type="button"
            class={button({ variant: "primary", size: "md" })}
            onClick={props.onAddFolder}
            aria-busy={props.addingRoot ? "true" : undefined}
            disabled={props.busy || Boolean(props.addingRoot) || !props.wailsConnected}
          >
            <Show when={props.addingRoot} fallback="Add Photo Folder…">
              <LoaderCircle
                size={14}
                aria-hidden="true"
                data-add-folder-spinner="true"
                class={css({
                  animation: "spin",
                  _motionReduce: { animation: "none" },
                })}
              />
              Opening Folder Picker…
            </Show>
          </button>
        </div>

        <p
          class={css({
            textStyle: "mono",
            color: "fg.muted",
            animation: "stageDecor",
            _motionReduce: {
              animation: "stageFadeReduced",
            },
          })}
        >
          Read-only index · ⌘\ sidebar · [ ] density
        </p>
      </div>
    </div>
  );
}
