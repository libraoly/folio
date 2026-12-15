import { describe, expect, it } from "vite-plus/test";
import type { LayoutRow } from "./justifiedLayout";
import { buildThumbUrl, collectPredecodeUrls, createThumbCache } from "./thumbCache";

interface FakeImageControl {
  img: HTMLImageElement;
  resolve: (width?: number) => void;
  reject: (err?: unknown) => void;
}

function makeFakeImageFactory(autoComplete = true) {
  const created: FakeImageControl[] = [];
  const createImage = () => {
    let complete = false;
    let naturalWidth = 0;
    let srcValue = "";
    let resolveDecode!: () => void;
    let rejectDecode!: (err?: unknown) => void;

    const decodePromise = new Promise<void>((res, rej) => {
      resolveDecode = res;
      rejectDecode = rej;
    });

    const img = {
      decoding: "async",
      get complete() {
        return complete;
      },
      get naturalWidth() {
        return naturalWidth;
      },
      get src() {
        return srcValue;
      },
      set src(next: string) {
        srcValue = next;
        if (autoComplete && next) {
          complete = true;
          naturalWidth = 800;
        }
      },
      onload: null,
      onerror: null,
      decode: () => decodePromise,
    } as unknown as HTMLImageElement;

    created.push({
      img,
      resolve: (width = 800) => {
        complete = true;
        naturalWidth = width;
        resolveDecode();
      },
      reject: (err = new Error("decode failed")) => {
        complete = true;
        naturalWidth = 0;
        rejectDecode(err);
      },
    });
    return img;
  };

  return { created, createImage };
}

function flushPromises() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe("thumbCache", () => {
  it("builds versioned thumb URLs based on thumbEpoch", () => {
    expect(buildThumbUrl("", 0)).toBe("");
    expect(buildThumbUrl("", 2)).toBe("");
    expect(buildThumbUrl("/thumbs/1.jpg", 0)).toBe("/thumbs/1.jpg");
    expect(buildThumbUrl("/thumbs/1.jpg", 3)).toBe("/thumbs/1.jpg?v=3");
  });

  it("evicts least recently used entries and updates recency on hit", () => {
    const { createImage } = makeFakeImageFactory();
    const cache = createThumbCache({ maxEntries: 2, createImage });

    cache.markDecoded("/thumbs/1.jpg");
    cache.markDecoded("/thumbs/2.jpg");
    expect(cache.size()).toBe(2);

    // Touch /thumbs/1.jpg so /thumbs/2.jpg becomes the oldest entry.
    expect(cache.isDecoded("/thumbs/1.jpg")).toBe(true);

    cache.markDecoded("/thumbs/3.jpg");
    expect(cache.size()).toBe(2);
    expect(cache.isDecoded("/thumbs/1.jpg")).toBe(true);
    expect(cache.isDecoded("/thumbs/2.jpg")).toBe(false);
    expect(cache.isDecoded("/thumbs/3.jpg")).toBe(true);

    cache.evict("/thumbs/1.jpg");
    expect(cache.isDecoded("/thumbs/1.jpg")).toBe(false);
    expect(cache.size()).toBe(1);
  });

  it("limits predecode concurrency, replaces pending queue, and skips broken images", async () => {
    const { created, createImage } = makeFakeImageFactory(false);
    const cache = createThumbCache({ maxEntries: 10, maxConcurrency: 2, createImage });

    cache.setPredecodeTargets(["/thumbs/1.jpg", "/thumbs/2.jpg", "/thumbs/3.jpg", "/thumbs/4.jpg"]);
    expect(created).toHaveLength(2);
    expect(created[0].img.src).toBe("/thumbs/1.jpg");
    expect(created[1].img.src).toBe("/thumbs/2.jpg");

    // Replace queued tail while 1 and 2 are in flight.
    cache.setPredecodeTargets(["/thumbs/1.jpg", "/thumbs/5.jpg"]);

    // Reject #1 and resolve #2 with naturalWidth = 0 (like happy-dom stub); neither should enter pool.
    created[0].reject();
    created[1].resolve(0);
    await flushPromises();

    expect(cache.isDecoded("/thumbs/1.jpg")).toBe(false);
    expect(cache.isDecoded("/thumbs/2.jpg")).toBe(false);
    expect(created).toHaveLength(3);
    expect(created[2].img.src).toBe("/thumbs/5.jpg");

    created[2].resolve(800);
    await flushPromises();
    expect(cache.isDecoded("/thumbs/5.jpg")).toBe(true);
  });

  it("ignores stale in-flight decodes settled after clear()", async () => {
    const { created, createImage } = makeFakeImageFactory(false);
    const cache = createThumbCache({ maxEntries: 10, maxConcurrency: 2, createImage });

    cache.setPredecodeTargets(["/thumbs/1.jpg"]);
    expect(created).toHaveLength(1);

    cache.clear();
    created[0].resolve(800);
    await flushPromises();

    expect(cache.isDecoded("/thumbs/1.jpg")).toBe(false);
    expect(cache.size()).toBe(0);
  });
});

describe("collectPredecodeUrls", () => {
  const rows: LayoutRow[] = [0, 1, 2, 3, 4, 5].map((index) => ({
    index,
    top: index * 100,
    height: 90,
    items: [{ itemIndex: index, id: index + 1, left: 0, width: 120, height: 90 }],
  }));
  const assets = rows.map((_, i) => ({
    thumbUrl: i === 4 ? "" : `/thumbs/${i + 1}.jpg`,
  }));

  it("orders ahead rows nearest-to-viewport first when scrolling down", () => {
    const urls = collectPredecodeUrls(
      rows,
      assets,
      { start: 2, end: 3 },
      { start: 0, end: 6 },
      1,
      2,
    );
    expect(urls).toEqual([
      "/thumbs/4.jpg?v=2",
      // index 4 has empty thumbUrl and is skipped
      "/thumbs/6.jpg?v=2",
      "/thumbs/2.jpg?v=2",
      "/thumbs/1.jpg?v=2",
    ]);
  });

  it("orders above rows nearest-to-viewport first when scrolling up", () => {
    const urls = collectPredecodeUrls(
      rows,
      assets,
      { start: 2, end: 3 },
      { start: 0, end: 6 },
      -1,
      0,
    );
    expect(urls).toEqual(["/thumbs/2.jpg", "/thumbs/1.jpg", "/thumbs/4.jpg", "/thumbs/6.jpg"]);
  });
});
