import { Check, FolderX } from "@lucide/solid";
import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { css } from "styled-system/css";
import type { AssetDTO } from "../api/folio";
import { decodeThumbHashDataURL } from "../grid/thumbhash";

interface PhotoTileProps {
  asset: AssetDTO;
  left: number;
  top: number;
  width: number;
  height: number;
  animateReflow: boolean;
  animateEnter: boolean;
  selected: boolean;
  showBadges: boolean;
  thumbEpoch: number;
  onSelect: (id: number) => void;
}

const RAW_FORMATS = new Set(["cr3", "raf", "arw", "nef", "dng", "cr2", "raw"]);

function formatBadgeLabel(format: string): string {
  const lower = format.toLowerCase();
  if (lower === "jpeg") {
    return "JPG";
  }
  if (RAW_FORMATS.has(lower)) {
    return "RAW";
  }
  return lower.toUpperCase() || "IMG";
}

export function PhotoTile(props: PhotoTileProps) {
  const [imgLoaded, setImgLoaded] = createSignal(false);
  const [imgFailed, setImgFailed] = createSignal(false);

  const thumbSrc = createMemo(() =>
    props.thumbEpoch > 0 ? `${props.asset.thumbUrl}?v=${props.thumbEpoch}` : props.asset.thumbUrl,
  );
  const placeholderUrl = createMemo(() => decodeThumbHashDataURL(props.asset.thumbhash));
  const badgeLabel = createMemo(() => formatBadgeLabel(props.asset.format));
  const isRoutineJpg = () => badgeLabel() === "JPG";
  const isMissing = () => props.asset.status === "missing";
  const isRejected = () => props.asset.pickStatus === "reject";

  createEffect(
    () => thumbSrc(),
    () => {
      setImgLoaded(false);
      setImgFailed(false);
    },
    { defer: true },
  );

  return (
    <button
      type="button"
      data-selected={props.selected ? "true" : "false"}
      data-missing={isMissing() ? "true" : "false"}
      data-rejected={isRejected() ? "true" : "false"}
      data-reflow={props.animateReflow ? "true" : "false"}
      data-enter={props.animateEnter ? "true" : "false"}
      aria-label={props.asset.filename}
      aria-pressed={props.selected ? "true" : "false"}
      onClick={() => props.onSelect(props.asset.id)}
      style={{
        transform: `translate3d(${props.left}px, ${props.top}px, 0)`,
        width: `${props.width}px`,
        height: `${props.height}px`,
      }}
      class={css({
        position: "absolute",
        top: "0",
        left: "0",
        p: "0",
        bg: "transparent",
        borderRadius: "photo",
        border: "none",
        overflow: "hidden",
        cursor: "pointer",
        userSelect: "none",
        opacity: 1,
        "&[data-reflow='true']": {
          transitionProperty: "transform, width, height, opacity",
          transitionDuration: "panel",
          transitionTimingFunction: "drawer",
        },
        "&[data-enter='true']": {
          transitionProperty: "transform, width, height, opacity",
          transitionDuration: "panel",
          transitionTimingFunction: "drawer",
          _starting: {
            opacity: 0,
          },
        },
        "&[data-rejected='true']": {
          opacity: 0.42,
        },
        _focusVisible: {
          outlineStyle: "solid",
          outlineWidth: "selection",
          outlineColor: "accent.default",
        },
        _motionReduce: {
          "&[data-reflow='true']": {
            transitionDuration: "instant",
          },
          "&[data-enter='true']": {
            transitionProperty: "opacity",
            transitionDuration: "press",
            transitionTimingFunction: "out",
          },
        },
      })}
    >
      <div
        data-tile-frame="true"
        class={css({
          position: "relative",
          w: "full",
          h: "full",
          bg: "bg.raised",
          borderRadius: "photo",
          overflow: "hidden",
          transitionProperty: "transform",
          transitionDuration: "press",
          transitionTimingFunction: "out",
          "button:active &": {
            transform: "scale(0.985)",
          },
          _motionReduce: {
            transitionDuration: "instant",
            "button:active &": {
              transform: "none",
            },
          },
        })}
      >
        {/* ThumbHash crisp placeholder underneath full thumbnail */}
        <Show when={placeholderUrl()}>
          {(url) => (
            <img
              src={url()}
              alt=""
              aria-hidden="true"
              decoding="sync"
              class={css({
                position: "absolute",
                inset: "0",
                w: "full",
                h: "full",
                objectFit: "cover",
                pointerEvents: "none",
              })}
            />
          )}
        </Show>

        <Show when={!imgFailed() && thumbSrc()}>
          <img
            ref={(el) => {
              if (el.complete && el.naturalWidth > 0) {
                setImgLoaded(true);
              }
            }}
            src={thumbSrc()}
            alt={props.asset.filename}
            loading="lazy"
            decoding="async"
            data-loaded={imgLoaded() ? "true" : "false"}
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgFailed(true)}
            class={css({
              position: "relative",
              display: "block",
              w: "full",
              h: "full",
              objectFit: "cover",
              opacity: 0,
              transform: "scale(1.015)",
              transitionProperty: "opacity, transform",
              transitionDuration: "popover",
              transitionTimingFunction: "out",
              pointerEvents: "none",
              "&[data-loaded='true']": {
                opacity: 1,
                transform: "scale(1)",
              },
              _motionReduce: {
                transitionProperty: "opacity",
                transform: "none",
                "&[data-loaded='true']": {
                  transform: "none",
                },
              },
            })}
          />
        </Show>

        {/* Single-selected 2px inner accent outline with optical viewfinder corner ticks */}
        <Show when={props.selected}>
          <div
            aria-hidden="true"
            class={css({
              position: "absolute",
              inset: "0",
              borderRadius: "photo",
              borderStyle: "solid",
              borderWidth: "selection",
              borderColor: "accent.default",
              pointerEvents: "none",
            })}
          >
            <span
              class={css({
                position: "absolute",
                top: "1.5",
                left: "1.5",
                w: "cornerTick",
                h: "cornerTick",
                borderTopWidth: "hairline",
                borderTopStyle: "solid",
                borderLeftWidth: "hairline",
                borderLeftStyle: "solid",
                borderColor: "accent.default",
                opacity: 0.88,
              })}
            />
            <span
              class={css({
                position: "absolute",
                bottom: "1.5",
                left: "1.5",
                w: "cornerTick",
                h: "cornerTick",
                borderBottomWidth: "hairline",
                borderBottomStyle: "solid",
                borderLeftWidth: "hairline",
                borderLeftStyle: "solid",
                borderColor: "accent.default",
                opacity: 0.88,
              })}
            />
          </div>
        </Show>

        {/* Pointer-only hover check cue */}
        <span
          aria-hidden="true"
          data-selected={props.selected ? "true" : "false"}
          class={css({
            position: "absolute",
            top: "1.5",
            right: "1.5",
            w: "tileCheck",
            h: "tileCheck",
            borderRadius: "full",
            bg: "bg.badge",
            color: "fg.badge",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: 0,
            transitionProperty: "opacity",
            transitionDuration: "instant",
            pointerEvents: "none",
            "&[data-selected='true']": {
              bg: "accent.default",
              color: "fg.onAccent",
              opacity: 1,
            },
            _canHover: {
              "button:hover &": {
                opacity: 1,
              },
            },
          })}
        >
          <Check size={12} />
        </span>

        {/* Missing file indicator */}
        <Show when={isMissing()}>
          <>
            <div
              aria-hidden="true"
              class={css({
                position: "absolute",
                inset: "0",
                borderRadius: "photo",
                border: "warn",
                pointerEvents: "none",
              })}
            />
            <span
              class={css({
                position: "absolute",
                top: "1.5",
                left: "1.5",
                px: "1.5",
                py: "0.5",
                borderRadius: "badge",
                bg: "bg.badge",
                color: "status.warn",
                textStyle: "badge",
                display: "inline-flex",
                alignItems: "center",
                gap: "1",
                pointerEvents: "none",
              })}
              title="Original file missing on disk"
            >
              <FolderX size={12} />
              <span>Missing</span>
            </span>
          </>
        </Show>

        {/* Resting format corner badge toggled in 0ms via J */}
        <Show when={props.showBadges}>
          <span
            data-routine={isRoutineJpg() ? "true" : "false"}
            class={css({
              position: "absolute",
              bottom: "1.5",
              right: "1.5",
              px: "1.5",
              py: "0.5",
              borderRadius: "badge",
              bg: "bg.badge",
              backdropFilter: "auto",
              backdropBlur: "badge",
              color: "fg.badge",
              textStyle: "badge",
              letterSpacing: "kicker",
              pointerEvents: "none",
              opacity: 1,
              transitionProperty: "opacity",
              transitionDuration: "press",
              transitionTimingFunction: "out",
              _reducedTransparency: {
                bg: "bg.float",
                backdropBlur: "none",
              },
              "&[data-routine='true']": {
                opacity: 0.72,
                _canHover: {
                  "button:hover &": {
                    opacity: 1,
                  },
                },
              },
            })}
          >
            {badgeLabel()}
          </span>
        </Show>
      </div>
    </button>
  );
}
