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
  topInset?: number;
  onScrolledChange?: (scrolled: boolean) => void;
  onSelectAsset: (id: number | null) => void;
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
  let lastScrollTop = 0;
  let lastScrolled = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  const syncScrolledState = (nextTop: number) => {
    const nextScrolled = nextTop > 2;
    if (nextScrolled !== lastScrolled) {
      lastScrolled = nextScrolled;
      props.onScrolledChange?.(nextScrolled);
    }
  };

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
    const currentTop = scrollEl.scrollTop;
    lastScrollTop = currentTop;
    setScrollTop(currentTop);
    syncScrolledState(currentTop);
  };

  const handleScroll = () => {
    if (scrollEl) {
      const currentTop = scrollEl.scrollTop;
      if (layoutMode() !== "idle" && Math.abs(currentTop - lastScrollTop) > 2) {
        if (settleTimer !== undefined) {
          clearTimeout(settleTimer);
          settleTimer = undefined;
        }
        sidebarAnimating = false;
        setLayoutMode("idle");
      }
      lastScrollTop = currentTop;
      syncScrolledState(currentTop);
    }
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
          lastScrollTop = 0;
          setScrollTop(0);
          syncScrolledState(0);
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

    const ensureRowVisible = (targetId: number) => {
      if (!scrollEl) {
        return;
      }
      const targetRow = layout().rows.find((row) => row.items.some((item) => item.id === targetId));
      if (!targetRow) {
        return;
      }
      const topClearance = (props.topInset ?? 0) + 12;
      const bottomClearance = 12;
      const viewTop = scrollEl.scrollTop;
      const viewHeight = scrollEl.clientHeight;
      if (viewHeight <= 0) {
        return;
      }
      if (targetRow.top - topClearance < viewTop) {
        scrollEl.scrollTop = Math.max(0, targetRow.top - topClearance);
        lastScrollTop = scrollEl.scrollTop;
        setScrollTop(scrollEl.scrollTop);
        syncScrolledState(scrollEl.scrollTop);
      } else if (targetRow.top + targetRow.height + bottomClearance > viewTop + viewHeight) {
        scrollEl.scrollTop = targetRow.top + targetRow.height + bottomClearance - viewHeight;
        lastScrollTop = scrollEl.scrollTop;
        setScrollTop(scrollEl.scrollTop);
        syncScrolledState(scrollEl.scrollTop);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu']")) {
        return;
      }

      if (e.key === "Escape") {
        if (props.selectedAssetId !== null) {
          e.preventDefault();
          props.onSelectAsset(null);
        }
        return;
      }

      if (
        e.key !== "ArrowLeft" &&
        e.key !== "ArrowRight" &&
        e.key !== "ArrowUp" &&
        e.key !== "ArrowDown"
      ) {
        return;
      }

      const currentAssets = props.assets;
      if (currentAssets.length === 0) {
        return;
      }

      const currentId = props.selectedAssetId;
      let nextId: number | null = null;

      if (currentId === null) {
        nextId =
          e.key === "ArrowLeft" || e.key === "ArrowUp"
            ? currentAssets[currentAssets.length - 1].id
            : currentAssets[0].id;
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const currentIndex = currentAssets.findIndex((a) => a.id === currentId);
        if (currentIndex === -1) {
          nextId = currentAssets[0].id;
        } else {
          const delta = e.key === "ArrowRight" ? 1 : -1;
          const nextIndex = Math.max(0, Math.min(currentAssets.length - 1, currentIndex + delta));
          nextId = currentAssets[nextIndex].id;
        }
      } else {
        const rows = layout().rows;
        let currentRowIdx = -1;
        let currentCenter = 0;
        for (let r = 0; r < rows.length; r += 1) {
          const found = rows[r].items.find((item) => item.id === currentId);
          if (found) {
            currentRowIdx = r;
            currentCenter = found.left + found.width / 2;
            break;
          }
        }
        if (currentRowIdx === -1) {
          nextId = currentAssets[0].id;
        } else {
          const targetRowIdx = e.key === "ArrowDown" ? currentRowIdx + 1 : currentRowIdx - 1;
          if (targetRowIdx >= 0 && targetRowIdx < rows.length) {
            const candidateRow = rows[targetRowIdx].items;
            let best = candidateRow[0];
            let bestDist = Infinity;
            for (const cand of candidateRow) {
              const dist = Math.abs(cand.left + cand.width / 2 - currentCenter);
              if (dist < bestDist) {
                bestDist = dist;
                best = cand;
              }
            }
            if (best) {
              nextId = best.id;
            }
          }
        }
      }

      e.preventDefault();
      if (nextId !== null && nextId !== currentId) {
        props.onSelectAsset(nextId);
        ensureRowVisible(nextId);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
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
      paddingTop: 12 + (props.topInset ?? 0),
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
      onClick={(e) => {
        if (
          props.selectedAssetId !== null &&
          (e.target === e.currentTarget ||
            (e.target instanceof HTMLElement && e.target.dataset.gridSurface === "true"))
        ) {
          props.onSelectAsset(null);
        }
      }}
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
        data-grid-surface="true"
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
