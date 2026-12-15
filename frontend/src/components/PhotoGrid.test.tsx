import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { AssetDTO } from "../api/folio";
import { patchAssetThumbhashes } from "../grid/assetMerge";
import { clearThumbCache, markThumbDecoded } from "../grid/thumbCache";
import { PhotoGrid } from "./PhotoGrid";
import { PhotoTile } from "./PhotoTile";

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
  clearThumbCache();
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

  it("fast-loads without mounting thumbhash or fading and preserves loaded image on thumbhash patch", () => {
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
    expect(mainImg.getAttribute("loading")).toBe("eager");
    expect(mainImg.getAttribute("data-loaded")).toBe("false");
    expect(mainImg.getAttribute("data-fade")).toBe("false");
    expect(tile.querySelectorAll("img")).toHaveLength(1);

    fireEvent.load(mainImg);
    flush();
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
    expect(mainImg.getAttribute("data-fade")).toBe("false");
    expect(mainImg.getAttribute("decoding")).toBe("sync");
    expect(tile.querySelectorAll("img")).toHaveLength(1);

    setAssets((prev) =>
      patchAssetThumbhashes(prev, [{ id: 1, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" }]),
    );
    flush();

    const tileAfter = view.getByLabelText("IMG_1.JPG");
    expect(tileAfter).toBe(tile);
    const imgs = tileAfter.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toBe(mainImg);
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
  });

  it("mounts cached thumbnails directly as loaded without thumbhash or fade", () => {
    const asset = {
      ...makeAsset(1),
      thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==",
    };
    const [viewKey, setViewKey] = createSignal("lib-1:0");
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([asset]);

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

    const firstImg = view
      .getByLabelText("IMG_1.JPG")
      .querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    fireEvent.load(firstImg);
    flush();

    // Unmount tile on view switch, then switch back to trigger remount.
    setViewKey("lib-1:1");
    setAssets([makeAsset(2)]);
    flush();
    expect(view.queryByLabelText("IMG_1.JPG")).toBeNull();

    setViewKey("lib-1:0");
    setAssets([asset]);
    flush();

    const remountedTile = view.getByLabelText("IMG_1.JPG");
    const imgs = remountedTile.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("data-loaded")).toBe("true");
    expect(imgs[0].getAttribute("data-fade")).toBe("false");
    expect(imgs[0].getAttribute("decoding")).toBe("sync");
  });

  it("reveals thumbhash after grace period, patches in place, and crossfades smoothly", () => {
    vi.useFakeTimers();

    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([makeAsset(1)]);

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

    vi.advanceTimersByTime(48);
    flush();
    expect(mainImg.getAttribute("data-fade")).toBe("true");
    expect(mainImg.getAttribute("data-loaded")).toBe("false");

    setAssets((prev) =>
      patchAssetThumbhashes(prev, [{ id: 1, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" }]),
    );
    flush();

    expect(view.getByLabelText("IMG_1.JPG")).toBe(tile);
    const placeholderImgs = tile.querySelectorAll("img");
    expect(placeholderImgs).toHaveLength(2);
    expect(placeholderImgs[0].getAttribute("aria-hidden")).toBe("true");
    expect(placeholderImgs[0].getAttribute("decoding")).toBe("sync");
    expect(placeholderImgs[0].getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(placeholderImgs[1]).toBe(mainImg);

    fireEvent.load(mainImg);
    flush();
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
    expect(mainImg.getAttribute("data-fade")).toBe("true");
    expect(tile.querySelectorAll("img")).toHaveLength(2);

    vi.advanceTimersByTime(180);
    flush();
    expect(mainImg.getAttribute("data-loaded")).toBe("true");
    expect(mainImg.getAttribute("data-fade")).toBe("false");
    expect(tile.querySelectorAll("img")).toHaveLength(1);
  });

  it("evicts failed thumbnails with thumbhash fallback and resets cache on thumbEpoch bump", () => {
    const asset = {
      ...makeAsset(1),
      thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==",
    };
    const [thumbEpoch, setThumbEpoch] = createSignal(0);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={[asset]}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={thumbEpoch()}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const tile = view.getByLabelText("IMG_1.JPG");
    const mainImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    fireEvent.load(mainImg);
    flush();
    expect(mainImg.getAttribute("data-loaded")).toBe("true");

    fireEvent.error(mainImg);
    flush();
    expect(tile.querySelector("img[alt='IMG_1.JPG']")).toBeNull();
    const fallbackImgs = tile.querySelectorAll("img");
    expect(fallbackImgs).toHaveLength(1);
    expect(fallbackImgs[0].getAttribute("aria-hidden")).toBe("true");

    setThumbEpoch(1);
    flush();
    const reloadedImg = tile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    expect(reloadedImg).not.toBeNull();
    expect(reloadedImg.getAttribute("src")).toBe("/thumbs/1.jpg?v=1");
    expect(reloadedImg.getAttribute("data-loaded")).toBe("false");
  });

  it("uses inverted-U overscan and defers cold loads on fast scroll, then settles", () => {
    vi.useFakeTimers();

    // 120 assets (~40 rows of 3 at 900px width, ~206px row height -> ~8240px total height).
    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==",
    }));

    const view = render(() => (
      <div style={{ width: "1120px", height: "420px" }}>
        <div style={{ width: "900px", height: "420px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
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

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement;
    expect(surface.getAttribute("data-scrolling")).toBe("false");

    const maxTileTop = () => {
      const els = Array.from(surface.querySelectorAll("button[aria-label]")) as HTMLButtonElement[];
      return els.reduce((acc, el) => {
        const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/);
        return m ? Math.max(acc, Number(m[1])) : acc;
      }, 0);
    };

    // Medium scroll (150px / 100ms = 1500 px/s) expands leading overscan to 1100px while keeping main <img>.
    scrollEl.scrollTop = 150;
    fireEvent.scroll(scrollEl);
    flush();
    expect(surface.getAttribute("data-scrolling")).toBe("true");
    expect(maxTileTop()).toBeGreaterThan(1200);
    const mediumTile = view.getByLabelText("IMG_1.JPG");
    expect(mediumTile.querySelector("img[alt='IMG_1.JPG']")).not.toBeNull();

    // Ultra-fast jump contracts DOM window tightly around viewport and shows ThumbHash while deferring cold <img>.
    scrollEl.scrollTop = 3000;
    fireEvent.scroll(scrollEl);
    flush();

    expect(surface.getAttribute("data-scrolling")).toBe("true");
    expect(maxTileTop()).toBeLessThan(3900);

    const tiles = Array.from(surface.querySelectorAll("button[aria-label]")) as HTMLButtonElement[];
    const inViewportTile = tiles.find((el) => {
      const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/);
      const y = m ? Number(m[1]) : 0;
      return y >= 3000 && y <= 3420;
    });
    expect(inViewportTile).toBeDefined();
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).toBeNull();
    const placeholder = inViewportTile?.querySelector("img[aria-hidden='true']");
    expect(placeholder).not.toBeNull();
    expect(placeholder?.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
    expect(inViewportTile?.querySelectorAll("svg")).toHaveLength(0);
    const tileFrame = inViewportTile?.querySelector("[data-tile-frame='true']") as HTMLDivElement;
    expect(tileFrame.style.backgroundColor).toBe("");

    // After 100ms scroll settle, data-scrolling clears and in-viewport tiles mount cold <img> and badge.
    vi.advanceTimersByTime(100);
    flush();

    expect(surface.getAttribute("data-scrolling")).toBe("false");
    expect(inViewportTile?.querySelector("img[alt^='IMG_']")).not.toBeNull();
    expect(inViewportTile?.textContent).toContain("JPG");
  });

  it("omits tile check indicator SVG on hover or selection in S1", () => {
    const [selectedId, setSelectedId] = createSignal<number | null>(null);
    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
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

    const tile = view.getByLabelText("IMG_1.JPG");
    expect(tile.querySelector("svg")).toBeNull();

    fireEvent.pointerEnter(tile, { pointerType: "mouse" });
    flush();
    expect(tile.querySelector("svg")).toBeNull();

    setSelectedId(1);
    flush();
    expect(tile.querySelector("svg")).toBeNull();
  });

  it("keeps cached thumbnails visible during fast scroll without falling back to thumbhash", () => {
    vi.useFakeTimers();

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==",
    }));

    // Pre-populate decoded pool for asset #60 (around y ~ 4000px).
    markThumbDecoded("/thumbs/60.jpg");

    const view = render(() => (
      <div style={{ width: "1120px", height: "420px" }}>
        <div style={{ width: "900px", height: "420px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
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

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    scrollEl.scrollTop = 3600;
    fireEvent.scroll(scrollEl);
    flush();

    const cachedTile = view.getByLabelText("IMG_60.JPG");
    const imgs = cachedTile.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("alt")).toBe("IMG_60.JPG");
    expect(imgs[0].getAttribute("data-loaded")).toBe("true");
    expect(imgs[0].getAttribute("decoding")).toBe("sync");
  });

  it("renders all four optical corner ticks only on the selected tile", () => {
    const [selectedId, setSelectedId] = createSignal<number | null>(1);
    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={[makeAsset(1), makeAsset(2)]}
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

    const selectedTile = view.getByLabelText("IMG_1.JPG");
    const unselectedTile = view.getByLabelText("IMG_2.JPG");

    const overlay = selectedTile.querySelector("[data-selection-overlay='true']");
    expect(overlay).not.toBeNull();
    const ticks = Array.from(overlay!.querySelectorAll("[data-corner-tick]")).map((el) =>
      el.getAttribute("data-corner-tick"),
    );
    expect(ticks).toEqual(["top-left", "top-right", "bottom-left", "bottom-right"]);
    expect(unselectedTile.querySelector("[data-selection-overlay='true']")).toBeNull();
  });

  it("prioritizes in-viewport cold loads after fast scroll stop before activating overscan tiles", () => {
    vi.useFakeTimers();

    const assets = Array.from({ length: 120 }, (_, i) => ({
      ...makeAsset(i + 1),
      thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==",
    }));

    const view = render(() => (
      <div style={{ width: "1120px", height: "420px" }}>
        <div style={{ width: "900px", height: "420px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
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

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    scrollEl.scrollTop = 3000;
    fireEvent.scroll(scrollEl);
    flush();

    vi.advanceTimersByTime(100);
    flush();

    const surface = scrollEl.querySelector("[data-grid-surface='true']") as HTMLDivElement;
    const tiles = Array.from(surface.querySelectorAll("button[aria-label]")) as HTMLButtonElement[];
    const tileY = (el: HTMLButtonElement) => {
      const m = el.style.transform.match(/translate(?:3d)?\([^,]+,\s*([-\d.]+)px/);
      return m ? Number(m[1]) : 0;
    };

    const viewportTiles = tiles.filter((el) => {
      const y = tileY(el);
      const h = Number.parseFloat(el.style.height) || 0;
      return y + h >= 3000 && y <= 3720;
    });
    const overscanTiles = tiles.filter((el) => {
      const y = tileY(el);
      const h = Number.parseFloat(el.style.height) || 0;
      return y + h < 3000 || y > 3720;
    });

    expect(viewportTiles.length).toBeGreaterThan(0);
    expect(overscanTiles.length).toBeGreaterThan(0);

    for (const el of viewportTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).not.toBeNull();
    }
    for (const el of overscanTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).toBeNull();
    }

    for (const el of viewportTiles) {
      const img = el.querySelector("img[alt^='IMG_']") as HTMLImageElement;
      fireEvent.load(img);
    }
    flush();

    for (const el of overscanTiles) {
      expect(el.querySelector("img[alt^='IMG_']")).not.toBeNull();
    }
  });

  it("aborts pending cold image loads when tiles unmount during scroll", () => {
    const assets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1));

    const view = render(() => (
      <div style={{ width: "1120px", height: "420px" }}>
        <div style={{ width: "900px", height: "420px" }}>
          <PhotoGrid
            assets={assets}
            targetRowHeight={200}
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

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    const firstImg = view
      .getByLabelText("IMG_1.JPG")
      .querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    expect(firstImg.getAttribute("src")).toBe("/thumbs/1.jpg");

    scrollEl.scrollTop = 4500;
    fireEvent.scroll(scrollEl);
    flush();

    expect(view.queryByLabelText("IMG_1.JPG")).toBeNull();
    expect(firstImg.getAttribute("src")).toBeNull();
  });

  it("mounts fresh tile DOM nodes when switching libraries with overlapping numeric IDs", () => {
    const [viewKey, setViewKey] = createSignal("lib-1:0");
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([
      { ...makeAsset(1), uuid: "lib1-uuid-1", thumbUrl: "/thumbs/lib1/1/1/grid" },
    ]);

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

    const beforeTile = view.getByLabelText("IMG_1.JPG");

    setViewKey("lib-2:0");
    setAssets([{ ...makeAsset(1), uuid: "lib2-uuid-1", thumbUrl: "/thumbs/lib2/1/1/grid" }]);
    flush();

    const afterTile = view.getByLabelText("IMG_1.JPG");
    expect(afterTile).not.toBe(beforeTile);
    const img = afterTile.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/thumbs/lib2/1/1/grid");
  });

  it("retries failed tiles on retryFailedEpoch and missing-to-online transition without clearing healthy tiles", () => {
    const [retryEpoch, setRetryEpoch] = createSignal(0);
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>([
      makeAsset(1),
      { ...makeAsset(2), status: "missing" },
      makeAsset(3),
    ]);

    const view = render(() => (
      <div style={{ width: "1120px", height: "720px" }}>
        <div style={{ width: "900px", height: "720px" }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={220}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            retryFailedEpoch={retryEpoch()}
            sidebarOpenOnDesktop={true}
            viewKey="lib-1:0"
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const img1 = view
      .getByLabelText("IMG_1.JPG")
      .querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    const img2 = view
      .getByLabelText("IMG_2.JPG")
      .querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement;
    const img3 = view
      .getByLabelText("IMG_3.JPG")
      .querySelector("img[alt='IMG_3.JPG']") as HTMLImageElement;

    fireEvent.load(img3);
    fireEvent.error(img1);
    fireEvent.error(img2);
    flush();

    expect(view.getByLabelText("IMG_1.JPG").querySelector("img[alt='IMG_1.JPG']")).toBeNull();
    expect(view.getByLabelText("IMG_2.JPG").querySelector("img[alt='IMG_2.JPG']")).toBeNull();

    // Missing -> online transition retries IMG_2 without touching IMG_1 or healthy IMG_3.
    setAssets((prev) => prev.map((a) => (a.id === 2 ? { ...a, status: "online" } : a)));
    flush();

    const retriedImg2 = view
      .getByLabelText("IMG_2.JPG")
      .querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement;
    expect(retriedImg2).not.toBeNull();
    expect(retriedImg2.getAttribute("src")).toBe("/thumbs/2.jpg?r=1");
    expect(img3.getAttribute("src")).toBe("/thumbs/3.jpg");
    expect(img3.getAttribute("data-loaded")).toBe("true");

    // retryFailedEpoch bump retries remaining failed IMG_1 without touching healthy IMG_3.
    setRetryEpoch(1);
    flush();

    const retriedImg1 = view
      .getByLabelText("IMG_1.JPG")
      .querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    expect(retriedImg1).not.toBeNull();
    expect(retriedImg1.getAttribute("src")).toBe("/thumbs/1.jpg?r=1");
    expect(img3.getAttribute("src")).toBe("/thumbs/3.jpg");
    expect(img3.getAttribute("data-loaded")).toBe("true");
  });

  it("preserves scrollTop when appState updates leave viewKey unchanged before thumbhash patches, while still resetting on real view changes", () => {
    vi.useFakeTimers();

    const initialAssets = Array.from({ length: 120 }, (_, i) => makeAsset(i + 1));
    const [appState, setAppState] = createSignal({ libraryUuid: "lib-1", prewarmCompleted: 0 });
    const [assets, setAssets] = createSignal<readonly AssetDTO[]>(initialAssets);
    const onScrolledChange = vi.fn();

    const view = render(() => (
      <div style={{ width: "1120px", height: "420px" }}>
        <div style={{ width: "900px", height: "420px" }}>
          <PhotoGrid
            assets={assets()}
            targetRowHeight={200}
            selectedAssetId={null}
            showBadges={true}
            thumbEpoch={0}
            sidebarOpenOnDesktop={true}
            viewKey={`${appState().libraryUuid}:0`}
            onScrolledChange={onScrolledChange}
            onSelectAsset={vi.fn()}
          />
        </div>
      </div>
    ));

    const rootEl = view.container.firstElementChild as HTMLDivElement;
    const gridOuter = rootEl.firstElementChild as HTMLDivElement;
    const scrollEl = gridOuter.firstElementChild as HTMLDivElement;
    Object.defineProperty(scrollEl, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "offsetWidth", { configurable: true, value: 900 });
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 420 });
    fireEvent(window, new Event("resize"));
    flush();

    scrollEl.scrollTop = 2400;
    fireEvent.scroll(scrollEl);
    flush();
    vi.advanceTimersByTime(100);
    flush();
    expect(onScrolledChange).toHaveBeenLastCalledWith(true);

    // Mimic onPrewarmChanged replacing appState without changing library UUID or selectedRootId.
    setAppState({ libraryUuid: "lib-1", prewarmCompleted: 1 });
    flush();

    // Followed by folio:thumbhashes-updated patching assets in the current view.
    setAssets((prev) =>
      patchAssetThumbhashes(prev, [{ id: 45, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" }]),
    );
    flush();

    expect(scrollEl.scrollTop).toBe(2400);
    expect(onScrolledChange).toHaveBeenLastCalledWith(true);
    const midTile = view.getByLabelText("IMG_45.JPG");
    expect(midTile.getAttribute("data-enter")).toBe("false");
    expect(midTile.getAttribute("data-reflow")).toBe("false");

    // Switching to another library still resets scrollTop to 0 and triggers swap entrance.
    setAppState({ libraryUuid: "lib-2", prewarmCompleted: 1 });
    setAssets([
      { ...makeAsset(200), uuid: "lib2-uuid-200", thumbUrl: "/thumbs/lib2/200.jpg" },
      ...initialAssets.slice(0, 5),
    ]);
    flush();

    expect(scrollEl.scrollTop).toBe(0);
    expect(onScrolledChange).toHaveBeenLastCalledWith(false);
    expect(view.getByLabelText("IMG_200.JPG").getAttribute("data-enter")).toBe("true");
  });

  it("does not retry failed online tiles, reset placeholder timers, or cancel settle fade timers on thumbhash or defer updates", () => {
    vi.useFakeTimers();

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

    const tile1 = view.getByLabelText("IMG_1.JPG");
    const img1 = tile1.querySelector("img[alt='IMG_1.JPG']") as HTMLImageElement;
    fireEvent.error(img1);
    flush();
    expect(tile1.querySelector("img[alt='IMG_1.JPG']")).toBeNull();

    vi.advanceTimersByTime(20);
    flush();

    setAssets((prev) =>
      patchAssetThumbhashes(prev, [
        { id: 1, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" },
        { id: 2, thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" },
      ]),
    );
    flush();

    // Failed online tile 1 stays failed; pending tile 2 preserves its remaining 28ms grace timer.
    expect(tile1.querySelector("img[alt='IMG_1.JPG']")).toBeNull();
    vi.advanceTimersByTime(28);
    flush();

    const tile2 = view.getByLabelText("IMG_2.JPG");
    const img2 = tile2.querySelector("img[alt='IMG_2.JPG']") as HTMLImageElement;
    expect(img2.getAttribute("data-fade")).toBe("true");
    expect(tile2.querySelectorAll("img")).toHaveLength(2);
    cleanup();

    const [defer, setDefer] = createSignal(false);
    const tileView = render(() => (
      <PhotoTile
        asset={{ ...makeAsset(3), thumbhash: "1QcSHQRnh493V4dIh4eHh1h4eA==" }}
        left={0}
        top={0}
        width={200}
        height={150}
        animateReflow={false}
        animateEnter={false}
        selected={false}
        showBadges={false}
        thumbEpoch={0}
        deferColdLoad={defer()}
        onSelect={vi.fn()}
      />
    ));

    vi.advanceTimersByTime(48);
    flush();
    const fadeImg = tileView
      .getByLabelText("IMG_3.JPG")
      .querySelector("img[alt='IMG_3.JPG']") as HTMLImageElement;
    fireEvent.load(fadeImg);
    flush();
    expect(fadeImg.getAttribute("data-fade")).toBe("true");
    expect(tileView.getByLabelText("IMG_3.JPG").querySelectorAll("img")).toHaveLength(2);

    // Toggling deferColdLoad mid-fade must not cancel the 180ms settleFadeTimer.
    setDefer(true);
    flush();
    vi.advanceTimersByTime(180);
    flush();

    expect(fadeImg.getAttribute("data-fade")).toBe("false");
    expect(tileView.getByLabelText("IMG_3.JPG").querySelectorAll("img")).toHaveLength(1);
  });
});
