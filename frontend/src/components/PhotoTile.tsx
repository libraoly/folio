import { FolderX } from "@lucide/solid";
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import { css } from "styled-system/css";
import type { AssetDTO } from "../api/folio";
import {
  buildThumbUrl,
  evictThumbDecoded,
  isThumbDecoded,
  markThumbDecoded,
} from "../grid/thumbCache";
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
  deferColdLoad?: boolean;
  onSelect: (id: number) => void;
}

const RAW_FORMATS = new Set(["cr3", "raf", "arw", "nef", "dng", "cr2", "raw"]);
const PLACEHOLDER_REVEAL_MS = 48;
const FADE_SETTLE_MS = 180;

type ThumbLoadState = "instant" | "pending" | "placeholder" | "fading" | "failed";

const tileButtonClass = css({
  position: "absolute",
  top: "0",
  left: "0",
  p: "0",
  bg: "transparent",
  borderRadius: "photo",
  border: "none",
  overflow: "hidden",
  contain: "strict",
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
});

const tileFrameClass = css({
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
});

const placeholderImgClass = css({
  position: "absolute",
  inset: "0",
  w: "full",
  h: "full",
  objectFit: "cover",
  pointerEvents: "none",
});

const thumbImgClass = css({
  position: "relative",
  display: "block",
  w: "full",
  h: "full",
  objectFit: "cover",
  opacity: 0,
  transform: "none",
  transitionProperty: "opacity, transform",
  transitionDuration: "instant",
  transitionTimingFunction: "out",
  pointerEvents: "none",
  "&[data-fade='true']": {
    transitionDuration: "popover",
  },
  "&[data-fade='true'][data-loaded='false']": {
    transform: "scale(1.015)",
  },
  "&[data-fade='true'][data-loaded='true']": {
    transform: "scale(1)",
  },
  "&[data-loaded='true']": {
    opacity: 1,
  },
  _motionReduce: {
    transitionProperty: "opacity",
    "&[data-fade='true'][data-loaded='false']": {
      transform: "none",
    },
    "&[data-fade='true'][data-loaded='true']": {
      transform: "none",
    },
  },
});

const selectionOverlayClass = css({
  position: "absolute",
  inset: "0",
  borderRadius: "photo",
  borderStyle: "solid",
  borderWidth: "selection",
  borderColor: "accent.default",
  pointerEvents: "none",
});

const topLeftTickClass = css({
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
});

const topRightTickClass = css({
  position: "absolute",
  top: "1.5",
  right: "1.5",
  w: "cornerTick",
  h: "cornerTick",
  borderTopWidth: "hairline",
  borderTopStyle: "solid",
  borderRightWidth: "hairline",
  borderRightStyle: "solid",
  borderColor: "accent.default",
  opacity: 0.88,
});

const bottomLeftTickClass = css({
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
});

const bottomRightTickClass = css({
  position: "absolute",
  bottom: "1.5",
  right: "1.5",
  w: "cornerTick",
  h: "cornerTick",
  borderBottomWidth: "hairline",
  borderBottomStyle: "solid",
  borderRightWidth: "hairline",
  borderRightStyle: "solid",
  borderColor: "accent.default",
  opacity: 0.88,
});

const missingBorderClass = css({
  position: "absolute",
  inset: "0",
  borderRadius: "photo",
  border: "warn",
  pointerEvents: "none",
});

const missingBadgeClass = css({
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
});

const formatBadgeClass = css({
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
  "[data-grid-surface='true'][data-scrolling='true'] &": {
    backdropFilter: "none",
  },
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
});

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

function resolveInitialState(src: string, deferColdLoad: boolean): ThumbLoadState {
  if (!src) {
    return "failed";
  }
  if (isThumbDecoded(src)) {
    return "instant";
  }
  return deferColdLoad ? "placeholder" : "pending";
}

export function PhotoTile(props: PhotoTileProps) {
  const thumbSrc = createMemo(() => buildThumbUrl(props.asset.thumbUrl, props.thumbEpoch));
  const [loadState, setLoadState] = createSignal<ThumbLoadState>(
    untrack(() => resolveInitialState(thumbSrc(), Boolean(props.deferColdLoad))),
  );

  const isImgLoaded = () => loadState() === "instant" || loadState() === "fading";
  const isImgFailed = () => loadState() === "failed";
  const shouldFade = () => loadState() === "placeholder" || loadState() === "fading";
  const showPlaceholder = () =>
    loadState() === "placeholder" || loadState() === "fading" || loadState() === "failed";
  const shouldRenderImg = () =>
    Boolean(!isImgFailed() && thumbSrc() && (isImgLoaded() || !props.deferColdLoad));

  const placeholderUrl = createMemo(() =>
    showPlaceholder() ? decodeThumbHashDataURL(props.asset.thumbhash) : null,
  );
  const badgeLabel = createMemo(() => formatBadgeLabel(props.asset.format));
  const isRoutineJpg = () => badgeLabel() === "JPG";
  const isMissing = () => props.asset.status === "missing";
  const isRejected = () => props.asset.pickStatus === "reject";

  let imgEl: HTMLImageElement | undefined;
  let placeholderTimer: ReturnType<typeof setTimeout> | undefined;
  let settleFadeTimer: ReturnType<typeof setTimeout> | undefined;

  const clearTimers = () => {
    if (placeholderTimer !== undefined) {
      clearTimeout(placeholderTimer);
      placeholderTimer = undefined;
    }
    if (settleFadeTimer !== undefined) {
      clearTimeout(settleFadeTimer);
      settleFadeTimer = undefined;
    }
  };

  createEffect(
    () => ({ src: thumbSrc(), defer: Boolean(props.deferColdLoad) }),
    ({ src, defer }, prev) => {
      clearTimers();
      if (!src) {
        setLoadState("failed");
        return clearTimers;
      }
      if (prev !== undefined && prev.src !== src) {
        setLoadState(resolveInitialState(src, defer));
      }
      const currentState = untrack(loadState);
      if (defer && currentState === "pending") {
        setLoadState("placeholder");
        return clearTimers;
      }
      if (defer && currentState !== "instant" && currentState !== "fading") {
        return clearTimers;
      }
      if (!defer && currentState !== "instant" && isThumbDecoded(src)) {
        setLoadState("instant");
        return clearTimers;
      }
      if (
        currentState !== "instant" &&
        imgEl &&
        imgEl.getAttribute("src") === src &&
        imgEl.complete &&
        imgEl.naturalWidth > 0
      ) {
        markThumbDecoded(src);
        setLoadState("instant");
        return clearTimers;
      }
      if (currentState === "pending") {
        placeholderTimer = setTimeout(() => {
          placeholderTimer = undefined;
          if (untrack(loadState) === "pending") {
            setLoadState("placeholder");
          }
        }, PLACEHOLDER_REVEAL_MS);
      }
      return clearTimers;
    },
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
        transform: props.animateReflow
          ? `translate3d(${props.left}px, ${props.top}px, 0)`
          : `translate(${props.left}px, ${props.top}px)`,
        width: `${props.width}px`,
        height: `${props.height}px`,
      }}
      class={tileButtonClass}
    >
      <div data-tile-frame="true" class={tileFrameClass}>
        {/* ThumbHash crisp placeholder underneath full thumbnail */}
        <Show when={placeholderUrl()}>
          {(url) => (
            <img
              src={url()}
              alt=""
              aria-hidden="true"
              decoding="sync"
              class={placeholderImgClass}
            />
          )}
        </Show>

        <Show when={shouldRenderImg()}>
          <img
            ref={(el) => {
              imgEl = el;
            }}
            src={thumbSrc()}
            alt={props.asset.filename}
            loading="eager"
            decoding={loadState() === "instant" ? "sync" : "async"}
            data-loaded={isImgLoaded() ? "true" : "false"}
            data-fade={shouldFade() ? "true" : "false"}
            onLoad={(e) => {
              const src = thumbSrc();
              if (e.currentTarget.getAttribute("src") !== src) {
                return;
              }
              clearTimers();
              markThumbDecoded(src);
              const current = untrack(loadState);
              if (current === "placeholder") {
                setLoadState("fading");
                settleFadeTimer = setTimeout(() => {
                  settleFadeTimer = undefined;
                  if (untrack(loadState) === "fading") {
                    setLoadState("instant");
                  }
                }, FADE_SETTLE_MS);
              } else if (current !== "instant") {
                setLoadState("instant");
              }
            }}
            onError={(e) => {
              const src = thumbSrc();
              if (e.currentTarget.getAttribute("src") !== src) {
                return;
              }
              clearTimers();
              imgEl = undefined;
              evictThumbDecoded(src);
              setLoadState("failed");
            }}
            class={thumbImgClass}
          />
        </Show>

        {/* Single-selected 2px inner accent outline with optical viewfinder corner ticks */}
        <Show when={props.selected}>
          <div aria-hidden="true" data-selection-overlay="true" class={selectionOverlayClass}>
            <span data-corner-tick="top-left" class={topLeftTickClass} />
            <span data-corner-tick="top-right" class={topRightTickClass} />
            <span data-corner-tick="bottom-left" class={bottomLeftTickClass} />
            <span data-corner-tick="bottom-right" class={bottomRightTickClass} />
          </div>
        </Show>

        {/* Missing file indicator */}
        <Show when={isMissing() && !props.deferColdLoad}>
          <>
            <div aria-hidden="true" class={missingBorderClass} />
            <span class={missingBadgeClass} title="Original file missing on disk">
              <FolderX size={12} />
              <span>Missing</span>
            </span>
          </>
        </Show>

        {/* Resting format corner badge toggled in 0ms via J */}
        <Show when={props.showBadges && !props.deferColdLoad}>
          <span data-routine={isRoutineJpg() ? "true" : "false"} class={formatBadgeClass}>
            {badgeLabel()}
          </span>
        </Show>
      </div>
    </button>
  );
}
