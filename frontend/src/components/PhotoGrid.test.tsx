import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { AssetDTO } from "../api/folio";
import { patchAssetThumbhashes } from "../grid/assetMerge";
import { PhotoGrid } from "./PhotoGrid";

function makeAsset(id: number, width = 3000, height = 2000): AssetDTO {
  return {
    id,
    uuid: `asset-${id}`,
    rootId: 1,
    filename: `IMG_${id}.JPG`,
    relPath: `IMG_${id}.JPG`,
    format: "jpeg",
    width,
    height,
    capturedAt: 1700000000 + id,
    rating: 0,
    pickStatus: "none",
    status: "online",
    rev: 1,
    thumbhash: "",
    thumbUrl: `/thumbs/${id}.jpg`,
  };
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("PhotoGrid sidebar reflow and view swap transitions", () => {
  it("preserves tile DOM identity and enables reflow animation when sidebar toggles on desktop", () => {
    vi.useFakeTimers();

    const assets = [makeAsset(1), makeAsset(2), makeAsset(3)];
    const [sidebarOpen, setSidebarOpen] = createSignal(true);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={sidebarOpen()}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(rootEl, "clientWidth", { configurable: true, value: 1120 });
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 720 });

    const beforeTile = view.getByLabelText("IMG_1.JPG");
    expect(beforeTile.getAttribute("data-reflow")).toBe("false");
    expect(beforeTile.getAttribute("data-enter")).toBe("false");

    setSidebarOpen(false);
    flush();

    const afterTile = view.getByLabelText("IMG_1.JPG");
    expect(afterTile).toBe(beforeTile);
    expect(afterTile.getAttribute("data-reflow")).toBe("true");
    expect(afterTile.getAttribute("data-enter")).toBe("false");

    vi.advanceTimersByTime(260);
    flush();
    expect(afterTile.getAttribute("data-reflow")).toBe("false");
    expect(afterTile.getAttribute("data-enter")).toBe("false");
  });

  it("animates shared tile glide and new tile fade when switching sidebar views", () => {
    vi.useFakeTimers();

    const shared = makeAsset(10);
    const oldOnly = makeAsset(11);
    const newOnly = makeAsset(12);

    const [viewKey, setViewKey] = createSignal("lib-1:0");
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([shared, oldOnly]);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={viewKey()}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const sharedBefore = view.getByLabelText("IMG_10.JPG");
    expect(sharedBefore.getAttribute("data-reflow")).toBe("false");
    expect(sharedBefore.getAttribute("data-enter")).toBe("false");

    setViewKey("lib-1:2");
    setAssets([newOnly, shared]);
    flush();

    const sharedAfter = view.getByLabelText("IMG_10.JPG");
    const enteredTile = view.getByLabelText("IMG_12.JPG");
    expect(sharedAfter).toBe(sharedBefore);
    expect(sharedAfter.getAttribute("data-reflow")).toBe("true");
    expect(sharedAfter.getAttribute("data-enter")).toBe("true");
    expect(enteredTile.getAttribute("data-reflow")).toBe("true");
    expect(enteredTile.getAttribute("data-enter")).toBe("true");

    vi.advanceTimersByTime(260);
    flush();
    expect(sharedAfter.getAttribute("data-reflow")).toBe("false");
    expect(sharedAfter.getAttribute("data-enter")).toBe("false");
    expect(enteredTile.getAttribute("data-reflow")).toBe("false");
    expect(enteredTile.getAttribute("data-enter")).toBe("false");
  });

  it("deselects on blank canvas click or Escape and navigates with arrow keys", () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3), makeAsset(4)];
    const [selectedId, setSelectedId] = createSignal<number | null>(1);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={selectedId()}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={setSelectedId}
          />
        </div>
      </div>
    ));

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 720 });
    fireEvent(window, new Event("resize"));
    flush();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    flush();
    expect(selectedId()).toBe(2);

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    flush();
    expect(selectedId()).toBe(1);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    flush();
    expect(selectedId()).toBe(4);

    fireEvent.keyDown(window, { key: "ArrowUp" });
    flush();
    expect(selectedId()).toBe(1);

    fireEvent.keyDown(window, { key: "Escape" });
    flush();
    expect(selectedId()).toBeNull();

    fireEvent.click(view.getByLabelText("IMG_2.JPG"));
    flush();
    expect(selectedId()).toBe(2);

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement;
    fireEvent.click(surface);
    flush();
    expect(selectedId()).toBeNull();
  });

  it("offsets rows by topInset, clears top chrome on ArrowUp, and cancels reflow on user scroll", () => {
    vi.useFakeTimers();

    const assets = Array.from({ length: 12 }, (_, i) => makeAsset(i + 1));
    const [sidebarOpen, setSidebarOpen] = createSignal(true);
    const [viewKey, setViewKey] = createSignal("lib-1:0");
    const onScrolledChange = vi.fn();

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={220}
            selectedAssetId={4}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={sidebarOpen()}
            viewKey={viewKey()}
            topInset={44}
            onScrolledChange={onScrolledChange}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(rootEl, "clientWidth", { configurable: true, value: 1120 });
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    const firstTile = view.getByLabelText("IMG_1.JPG");
    expect(firstTile.style.transform).toContain("56px");

    scrollEl.scrollTop = 180;
    fireEvent.scroll(scrollEl);
    flush();
    expect(onScrolledChange).toHaveBeenLastCalledWith(true);

    // ArrowUp into row 0 must scroll enough to clear topInset (44) + 12 = 56
    fireEvent.keyDown(window, { key: "ArrowUp" });
    flush();
    expect(scrollEl.scrollTop).toBe(0);
    expect(onScrolledChange).toHaveBeenLastCalledWith(false);

    // Trigger sidebar reflow, then interrupt immediately with user scroll
    setSidebarOpen(false);
    flush();
    expect(firstTile.getAttribute("data-reflow")).toBe("true");

    scrollEl.scrollTop = 64;
    fireEvent.scroll(scrollEl);
    flush();
    expect(firstTile.getAttribute("data-reflow")).toBe("false");
    expect(onScrolledChange).toHaveBeenLastCalledWith(true);

    // View swap resets scrolled state to false
    setViewKey("lib-1:1");
    flush();
    // Next assets update triggers pendingViewSwap
    scrollEl.scrollTop = 0;
    fireEvent.scroll(scrollEl);
    flush();
    expect(onScrolledChange).toHaveBeenLastCalledWith(false);
  });

  it("patches thumbhash placeholder in place without remounting tile or resetting loaded image", () => {
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1), makeAsset(2)]);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const tile = view.getByLabelText("IMG_1.JPG");
    const mainImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    expect(mainImg).not.toBeNull();
    fireEvent.load(mainImg);
    flush();
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
    expect(tile.querySelectorAll("img")).toHaveLength(1);

    setAssets((prev) =>
      patchAssetThumbhashes(prev, [{ id: 1, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" }]),
    );
    flush();

    const tileAfter = view.getByLabelText("IMG_1.JPG");
    expect(tileAfter).toBe(tile);
    const imgs = tileAfter.querySelectorAll("img");
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute("aria-hidden")).toBe("true");
    expect(imgs[0].getAttribute("decoding")).toBe("sync");
    expect(imgs[0].getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(imgs[1]).toBe(mainImg);
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
  });
});
