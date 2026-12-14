import { createEffect, createMemo, createSignal, For, onSettled } from "solid-js";
import { css } from "styled-system/css";
import type { AssetDTO } from "../api/folio";
import { computeJustifiedLayout, getVisibleRowRange } from "../grid/justifiedLayout";
import { PhotoTile } from "./PhotoTile";

const SIDEBAR_WIDTH = 220;
const LAYOUT_SETTLE_MS = 260;

type LayoutTransitionMode = "idle" | "reflow" | "swap";

interface PositionedTile {
  id: number;
  asset: AssetDTO;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PhotoGridProps {
  assets: readonly AssetDTO[];
  targetRowHeight: number;
  selectedAssetId: number | null;
  showBadges: boolean;
  thumbEpoch: number;
  sidebarOpenOnDesktop: boolean;
  viewKey: string;
  onSelectAsset: (id: number) => void;
}

export function PhotoGrid(props: PhotoGridProps) {
  let scrollEl: HTMLDivElement | undefined;
  const [containerWidth, setContainerWidth] = createSignal(900);
  const [viewportHeight, setViewportHeight] = createSignal(720);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [layoutMode, setLayoutMode] = createSignal<LayoutTransitionMode>("idle");

  let rafPending = false;
  let sidebarAnimating = false;
  let lockedRootWidth = 0;
  let pendingViewSwap = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleIdleReset = () => {
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer);
    }
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      sidebarAnimating = false;
      setLayoutMode("idle");
      if (scrollEl && scrollEl.clientWidth > 0) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth));
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));
      }
    }, LAYOUT_SETTLE_MS);
  };

  const syncScrollMetrics = () => {
    rafPending = false;
    if (!scrollEl) {
      return;
    }
    setScrollTop(scrollEl.scrollTop);
  };

  const handleScroll = () => {
    if (rafPending) {
      return;
    }
    rafPending = true;
    requestAnimationFrame(syncScrollMetrics);
  };

  createEffect(
    () => props.sidebarOpenOnDesktop,
    (open) => {
      if (!scrollEl) {
        return;
      }
      const rootWidth =
        scrollEl.parentElement?.parentElement?.clientWidth || window.innerWidth || 0;
      if (rootWidth > 0) {
        const scrollbarWidth = Math.max(0, scrollEl.offsetWidth - scrollEl.clientWidth);
        const targetWidth = Math.max(
          320,
          Math.floor((open ? rootWidth - SIDEBAR_WIDTH : rootWidth) - scrollbarWidth),
        );
        lockedRootWidth = rootWidth;
        sidebarAnimating = true;
        setContainerWidth(targetWidth);
      }
      setLayoutMode("reflow");
      scheduleIdleReset();
    },
    { defer: true },
  );

  createEffect(
    () => props.viewKey,
    () => {
      pendingViewSwap = true;
    },
    { defer: true },
  );

  createEffect(
    () => props.assets,
    () => {
      if (scrollEl && scrollEl.clientWidth > 0 && !sidebarAnimating) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth));
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));
      }
      if (pendingViewSwap) {
        pendingViewSwap = false;
        if (scrollEl) {
          scrollEl.scrollTop = 0;
          setScrollTop(0);
        }
        setLayoutMode("swap");
        scheduleIdleReset();
      }
    },
    { defer: true },
  );

  onSettled(() => {
    if (!scrollEl) {
      return;
    }
    if (scrollEl.clientWidth > 0) {
      setContainerWidth(Math.max(320, scrollEl.clientWidth));
      setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const currentRootWidth =
          scrollEl?.parentElement?.parentElement?.clientWidth || window.innerWidth || 0;
        if (sidebarAnimating && Math.abs(currentRootWidth - lockedRootWidth) <= 1) {
          setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)));
          continue;
        }
        sidebarAnimating = false;
        setContainerWidth(Math.max(320, Math.floor(entry.contentRect.width)));
        setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)));
      }
    });
    observer.observe(scrollEl);
    return () => {
      observer.disconnect();
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
      }
    };
  });

  const layout = createMemo(() =>
    computeJustifiedLayout(props.assets, {
      containerWidth: containerWidth(),
      targetRowHeight: props.targetRowHeight,
      gap: 6,
      padding: 12,
    }),
  );

  const visibleTiles = createMemo<PositionedTile[]>(() => {
    const { rows } = layout();
    const range = getVisibleRowRange(rows, scrollTop(), viewportHeight(), 600);
    const out: PositionedTile[] = [];
    for (let r = range.start; r < range.end; r += 1) {
      const row = rows[r];
      for (const tile of row.items) {
        const asset = props.assets[tile.itemIndex];
        if (asset) {
          out.push({
            id: tile.id,
            asset,
            left: tile.left,
            top: row.top,
            width: tile.width,
            height: tile.height,
          });
        }
      }
    }
    return out;
  });

  return (
    <div
      ref={(el) => {
        scrollEl = el;
      }}
      onScroll={handleScroll}
      class={css({
        flex: "1",
        minW: "0",
        minH: "0",
        h: "full",
        overflowY: "auto",
        overflowX: "hidden",
        bg: "bg.canvas",
        position: "relative",
      })}
    >
      <div
        style={{ height: `${layout().totalHeight}px` }}
        class={css({
          position: "relative",
          w: "full",
        })}
      >
        <For each={visibleTiles()} keyed={(tile) => tile.id}>
          {(tile) => (
            <PhotoTile
              asset={tile().asset}
              left={tile().left}
              top={tile().top}
              width={tile().width}
              height={tile().height}
              animateReflow={layoutMode() !== "idle"}
              animateEnter={layoutMode() === "swap"}
              selected={props.selectedAssetId === tile().id}
              showBadges={props.showBadges}
              thumbEpoch={props.thumbEpoch}
              onSelect={props.onSelectAsset}
            />
          )}
        </For>
      </div>
    </div>
  );
}
