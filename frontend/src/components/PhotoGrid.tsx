import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { css } from "styled-system/css";
import type { AssetDTO } from "../api/folio";
import { computeJustifiedLayout, getVisibleRowRange } from "../grid/justifiedLayout";
import { PhotoTile } from "./PhotoTile";

interface PhotoGridProps {
  assets: readonly AssetDTO[];
  targetRowHeight: number;
  selectedAssetId: number | null;
  showBadges: boolean;
  thumbEpoch: number;
  onSelectAsset: (id: number) => void;
}

export function PhotoGrid(props: PhotoGridProps) {
  let scrollEl: HTMLDivElement | undefined;
  const [containerWidth, setContainerWidth] = createSignal(900);
  const [viewportHeight, setViewportHeight] = createSignal(720);
  const [scrollTop, setScrollTop] = createSignal(0);

  let rafPending = false;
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
    () => props.assets.length,
    () => {
      if (scrollEl) {
        setContainerWidth(Math.max(320, scrollEl.clientWidth || 900));
        setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));
      }
    },
    { defer: true },
  );

  onSettled(() => {
    if (!scrollEl) {
      return;
    }
    setContainerWidth(Math.max(320, scrollEl.clientWidth || 900));
    setViewportHeight(Math.max(200, scrollEl.clientHeight || 720));

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(Math.max(320, Math.floor(entry.contentRect.width)));
        setViewportHeight(Math.max(200, Math.floor(entry.contentRect.height)));
      }
    });
    observer.observe(scrollEl);
    return () => observer.disconnect();
  });

  const layout = createMemo(() =>
    computeJustifiedLayout(props.assets, {
      containerWidth: containerWidth(),
      targetRowHeight: props.targetRowHeight,
      gap: 6,
      padding: 12,
    }),
  );

  const visibleRows = createMemo(() => {
    const { rows } = layout();
    const range = getVisibleRowRange(rows, scrollTop(), viewportHeight(), 600);
    return rows.slice(range.start, range.end);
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
        <For each={visibleRows()}>
          {(row) => (
            <div
              style={{
                transform: `translate3d(0, ${row.top}px, 0)`,
                height: `${row.height}px`,
              }}
              class={css({
                position: "absolute",
                top: "0",
                left: "0",
                right: "0",
              })}
            >
              <For each={row.items}>
                {(tile) => (
                  <Show when={props.assets[tile.itemIndex]}>
                    {(asset) => (
                      <PhotoTile
                        asset={asset()}
                        left={tile.left}
                        width={tile.width}
                        height={tile.height}
                        selected={props.selectedAssetId === tile.id}
                        showBadges={props.showBadges}
                        thumbEpoch={props.thumbEpoch}
                        onSelect={props.onSelectAsset}
                      />
                    )}
                  </Show>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
