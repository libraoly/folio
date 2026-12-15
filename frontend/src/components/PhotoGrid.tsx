import { createEffect, createMemo, createSignal, For, onSettled, untrack } from "solid-js";
import { css } from "styled-system/css";
import type { AssetDTO } from "../api/folio";
import { computeJustifiedLayout, getVisibleRowRange } from "../grid/justifiedLayout";
import {
  buildThumbUrl,
  clearThumbCache,
  collectPredecodeUrls,
  isThumbDecoded,
  setPredecodeTargets,
} from "../grid/thumbCache";
import { PhotoTile } from "./PhotoTile";

const SIDEBAR_WIDTH = 220;
const LAYOUT_SETTLE_MS = 260;
const RENDER_OVERSCAN_IDLE_PX = 600;
const RENDER_OVERSCAN_TRAILING_PX = 300;
const RENDER_OVERSCAN_MEDIUM_PX = 1100;
const RENDER_OVERSCAN_FAST_LEADING_PX = 250;
const RENDER_OVERSCAN_FAST_TRAILING_PX = 150;
const MEDIUM_SCROLL_VELOCITY_PX_S = 800;
const FAST_SCROLL_ENTER_PX_S = 3500;
const FAST_SCROLL_EXIT_PX_S = 450;
const SCROLL_SETTLE_MS = 100;
const PREDECODE_AHEAD_PX = 1600;
const PREDECODE_BEHIND_PX = 800;

type LayoutTransitionMode = "idle" | "reflow" | "swap";

interface PositionedTile {
  id: number;
  rowIndex: number;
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
  retryFailedEpoch?: number;
  sidebarOpenOnDesktop: boolean;
  viewKey: string;
  topInset?: number;
  onScrolledChange?: (scrolled: boolean) => void;
  onSelectAsset: (id: number | null) => void;
}

const scrollContainerClass = css({
  flex: "1",
  minW: "0",
  minH: "0",
  h: "full",
  overflowY: "auto",
  overflowX: "hidden",
  bg: "bg.canvas",
  position: "relative",
});

const gridSurfaceClass = css({
  position: "relative",
  w: "full",
  contain: "layout style",
});

function rowRangeEquals(
  a: { start: number; end: number },
  b: { start: number; end: number },
): boolean {
  return a.start === b.start && a.end === b.end;
}

function sameLayoutGeometry(a: readonly AssetDTO[], b: readonly AssetDTO[]): boolean {
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].width !== b[i].width || a[i].height !== b[i].height) {
      return false;
    }
  }
  return true;
}

export function PhotoGrid(props: PhotoGridProps) {
  let scrollEl: HTMLDivElement | undefined;
  const [containerWidth, setContainerWidth] = createSignal(900);
  const [viewportHeight, setViewportHeight] = createSignal(720);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [scrollDir, setScrollDir] = createSignal<1 | -1>(1);
  const [isScrolling, setIsScrolling] = createSignal(false);
  const [isFastScrolling, setIsFastScrolling] = createSignal(false);
  const [leadingOverscan, setLeadingOverscan] = createSignal(RENDER_OVERSCAN_IDLE_PX);
  const [layoutMode, setLayoutMode] = createSignal<LayoutTransitionMode>("idle");
  const [settledVersion, setSettledVersion] = createSignal(0);

  let sidebarAnimating = false;
  let lockedRootWidth = 0;
  let pendingViewSwap = false;
  let viewportPendingCached = false;
  const failedUrls = new Set<string>();
  let lastScrollTop = 0;
  let lastScrollTime = 0;
  let prevCommittedScrollTop = 0;
  let lastScrolled = false;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollSettleTimer: ReturnType<typeof setTimeout> | undefined;

  const sidebarOpen = createMemo(() => props.sidebarOpenOnDesktop);
  const currentViewKey = createMemo(() => props.viewKey);
  const currentAssets = createMemo(() => props.assets);
  const layoutAssets = createMemo(() => props.assets, { equals: sameLayoutGeometry });
  const currentThumbEpoch = createMemo(() => props.thumbEpoch);
  const currentRetryFailedEpoch = createMemo(() => props.retryFailedEpoch ?? 0);

  const syncScrolledState = (nextTop: number) => {
    const nextScrolled = nextTop > 2;
    if (nextScrolled !== lastScrolled) {
      lastScrolled = nextScrolled;
      props.onScrolledChange?.(nextScrolled);
    }
  };

  const resetScrollActivity = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer);
      scrollSettleTimer = undefined;
    }
    setIsScrolling(false);
    setIsFastScrolling(false);
    setLeadingOverscan(RENDER_OVERSCAN_IDLE_PX);
  };

  const scheduleScrollSettle = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer);
    }
    scrollSettleTimer = setTimeout(() => {
      scrollSettleTimer = undefined;
      resetScrollActivity();
    }, SCROLL_SETTLE_MS);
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

  const commitScrollTop = (nextTop: number) => {
    if (nextTop > prevCommittedScrollTop + 2) {
      setScrollDir(1);
    } else if (nextTop < prevCommittedScrollTop - 2) {
      setScrollDir(-1);
    }
    prevCommittedScrollTop = nextTop;
    lastScrollTop = nextTop;
    setScrollTop(nextTop);
    syncScrolledState(nextTop);
  };

  const handleScroll = () => {
    if (!scrollEl) {
      return;
    }
    const currentTop = scrollEl.scrollTop;
    const now = performance.now();
    const absDelta = Math.abs(currentTop - lastScrollTop);

    if (layoutMode() !== "idle" && absDelta > 2) {
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      sidebarAnimating = false;
      setLayoutMode("idle");
    }

    if (absDelta > 0) {
      const dt = lastScrollTime > 0 ? Math.min(100, Math.max(8, now - lastScrollTime)) : 100;
      const velocity = (absDelta / dt) * 1000;
      const vh = viewportHeight();
      const isJump = absDelta >= Math.max(480, vh * 0.9);

      setIsScrolling(true);
      if (velocity >= FAST_SCROLL_ENTER_PX_S || isJump) {
        setIsFastScrolling(true);
        setLeadingOverscan(RENDER_OVERSCAN_FAST_LEADING_PX);
      } else if (isFastScrolling() && velocity <= FAST_SCROLL_EXIT_PX_S && absDelta < 48) {
        setIsFastScrolling(false);
        setLeadingOverscan(
          velocity >= MEDIUM_SCROLL_VELOCITY_PX_S
            ? RENDER_OVERSCAN_MEDIUM_PX
            : RENDER_OVERSCAN_IDLE_PX,
        );
      } else if (!isFastScrolling() && velocity >= MEDIUM_SCROLL_VELOCITY_PX_S) {
        setLeadingOverscan(RENDER_OVERSCAN_MEDIUM_PX);
      }
      scheduleScrollSettle();
    }

    lastScrollTime = now;
    commitScrollTop(currentTop);
  };

  createEffect(
    () => sidebarOpen(),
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

  let lastViewKey = untrack(currentViewKey);
  createEffect(
    () => currentViewKey(),
    (nextKey) => {
      if (nextKey === lastViewKey) {
        return;
      }
      lastViewKey = nextKey;
      pendingViewSwap = true;
      setPredecodeTargets([]);
      failedUrls.clear();
    },
    { defer: true },
  );

  createEffect(
    () => currentAssets(),
    () => {
      if (scrollEl && scrollEl.clientWidth > 0 && !sidebarAnimating) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth));
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));
      }
      if (pendingViewSwap) {
        pendingViewSwap = false;
        resetScrollActivity();
        lastScrollTime = 0;
        if (scrollEl) {
          scrollEl.scrollTop = 0;
          prevCommittedScrollTop = 0;
          setScrollDir(1);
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
        commitScrollTop(scrollEl.scrollTop);
      } else if (targetRow.top + targetRow.height + bottomClearance > viewTop + viewHeight) {
        scrollEl.scrollTop = targetRow.top + targetRow.height + bottomClearance - viewHeight;
        commitScrollTop(scrollEl.scrollTop);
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
      setPredecodeTargets([]);
      window.removeEventListener("keydown", handleKeyDown);
      observer.disconnect();
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
      }
      if (scrollSettleTimer !== undefined) {
        clearTimeout(scrollSettleTimer);
      }
    };
  });

  createEffect(
    () => currentThumbEpoch(),
    () => {
      clearThumbCache();
      failedUrls.clear();
      setSettledVersion((v) => v + 1);
    },
    { defer: true },
  );

  createEffect(
    () => currentRetryFailedEpoch(),
    () => {
      failedUrls.clear();
      setSettledVersion((v) => v + 1);
    },
    { defer: true },
  );

  const layout = createMemo(() =>
    computeJustifiedLayout(layoutAssets(), {
      containerWidth: containerWidth(),
      targetRowHeight: props.targetRowHeight,
      gap: 6,
      padding: 12,
      paddingTop: 12 + (props.topInset ?? 0),
    }),
  );

  const positionedRowCache = createMemo(() => ({
    assets: currentAssets(),
    cache: Array.from<PositionedTile[] | undefined>({ length: layout().rows.length }),
  }));

  const getRowTiles = (rowIndex: number): PositionedTile[] => {
    const { assets, cache } = positionedRowCache();
    const cached = cache[rowIndex];
    if (cached) {
      return cached;
    }
    const row = layout().rows[rowIndex];
    const built: PositionedTile[] = [];
    if (row) {
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex];
        if (asset) {
          built.push({
            id: tile.id,
            rowIndex,
            asset,
            left: tile.left,
            top: row.top,
            width: tile.width,
            height: tile.height,
          });
        }
      }
    }
    cache[rowIndex] = built;
    return built;
  };

  const viewportRowRange = createMemo(
    () => getVisibleRowRange(layout().rows, scrollTop(), viewportHeight(), 0, 0),
    { equals: rowRangeEquals },
  );

  const viewportHasColdPending = createMemo(() => {
    settledVersion();
    if (isFastScrolling()) {
      viewportPendingCached = true;
      return true;
    }
    const vp = viewportRowRange();
    const rows = layout().rows;
    const assets = currentAssets();
    const epoch = currentThumbEpoch();
    for (let r = vp.start; r < vp.end; r += 1) {
      const row = rows[r];
      if (!row) {
        continue;
      }
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex];
        if (!asset) {
          continue;
        }
        const url = buildThumbUrl(asset.thumbUrl, epoch);
        if (!url) {
          continue;
        }
        if (!isThumbDecoded(url) && !failedUrls.has(url)) {
          viewportPendingCached = true;
          return true;
        }
      }
    }
    viewportPendingCached = false;
    return false;
  });

  const handleThumbSettled = (url: string, ok: boolean) => {
    if (!url) {
      return;
    }
    if (ok) {
      failedUrls.delete(url);
    } else {
      failedUrls.add(url);
    }
    if (viewportPendingCached) {
      setSettledVersion((v) => v + 1);
    }
  };

  const renderedRowRange = createMemo(
    () => {
      const dir = scrollDir();
      const lead = leadingOverscan();
      const trail = isFastScrolling()
        ? RENDER_OVERSCAN_FAST_TRAILING_PX
        : isScrolling()
          ? RENDER_OVERSCAN_TRAILING_PX
          : RENDER_OVERSCAN_IDLE_PX;
      const overscanTop = dir < 0 ? lead : trail;
      const overscanBottom = dir > 0 ? lead : trail;
      return getVisibleRowRange(
        layout().rows,
        scrollTop(),
        viewportHeight(),
        overscanTop,
        overscanBottom,
      );
    },
    { equals: rowRangeEquals },
  );

  const predecodeRowRange = createMemo(
    () => {
      const dir = scrollDir();
      const aheadTop = dir < 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX;
      const aheadBottom = dir > 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX;
      return getVisibleRowRange(
        layout().rows,
        scrollTop(),
        viewportHeight(),
        aheadTop,
        aheadBottom,
      );
    },
    { equals: rowRangeEquals },
  );

  const visibleTiles = createMemo<PositionedTile[]>(() => {
    const range = renderedRowRange();
    const out: PositionedTile[] = [];
    for (let r = range.start; r < range.end; r += 1) {
      const rowTiles = getRowTiles(r);
      for (let i = 0; i < rowTiles.length; i += 1) {
        out.push(rowTiles[i]);
      }
    }
    return out;
  });

  createEffect(
    () => ({
      rows: layout().rows,
      assets: currentAssets(),
      renderedRange: renderedRowRange(),
      preRange: predecodeRowRange(),
      dir: scrollDir(),
      epoch: currentThumbEpoch(),
      fast: isFastScrolling(),
      viewportPending: viewportHasColdPending(),
    }),
    ({ rows, assets, renderedRange, preRange, dir, epoch, fast, viewportPending }) => {
      if (fast || viewportPending) {
        setPredecodeTargets([]);
        return;
      }
      setPredecodeTargets(collectPredecodeUrls(rows, assets, renderedRange, preRange, dir, epoch));
    },
  );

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
      class={scrollContainerClass}
    >
      <div
        data-grid-surface="true"
        data-scrolling={isScrolling() ? "true" : "false"}
        style={{ height: `${layout().totalHeight}px` }}
        class={gridSurfaceClass}
      >
        <For each={visibleTiles()} keyed={(tile) => tile.asset.uuid}>
          {(tile) => {
            const isInViewport = createMemo(() => {
              const vp = viewportRowRange();
              const r = tile().rowIndex;
              return r >= vp.start && r < vp.end;
            });
            const deferColdLoad = createMemo(
              () => isFastScrolling() || (!isInViewport() && viewportHasColdPending()),
            );
            return (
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
                thumbEpoch={currentThumbEpoch()}
                deferColdLoad={deferColdLoad()}
                fastScrolling={isFastScrolling()}
                retryFailedEpoch={currentRetryFailedEpoch()}
                onThumbSettled={handleThumbSettled}
                onSelect={props.onSelectAsset}
              />
            );
          }}
        </For>
      </div>
    </div>
  );
}
