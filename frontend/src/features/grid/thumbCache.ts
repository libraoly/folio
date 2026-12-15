import type { LayoutRow } from "./justifiedLayout";

export const MAX_DECODED_THUMBS = 256;
export const MAX_PREDECODE_CONCURRENCY = 4;
export const CANCEL_IMAGE_SRC =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export function abortImageLoad(img: HTMLImageElement | undefined): void {
  if (!img) {
    return;
  }
  img.onload = null;
  img.onerror = null;
  if (!img.complete || img.naturalWidth === 0) {
    img.src = CANCEL_IMAGE_SRC;
    img.removeAttribute?.("src");
  }
}

export interface ThumbCacheOptions {
  maxEntries?: number;
  maxConcurrency?: number;
  createImage?: () => HTMLImageElement | null;
}

export interface ThumbCache {
  isDecoded: (url: string) => boolean;
  markDecoded: (url: string) => void;
  evict: (url: string) => void;
  setPredecodeTargets: (urls: readonly string[]) => void;
  clear: () => void;
  size: () => number;
}

export function buildThumbUrl(thumbUrl: string, thumbEpoch: number): string {
  if (!thumbUrl) {
    return "";
  }
  return thumbEpoch > 0 ? `${thumbUrl}?v=${thumbEpoch}` : thumbUrl;
}

export function createThumbCache(options: ThumbCacheOptions = {}): ThumbCache {
  const maxEntries = Math.max(1, options.maxEntries ?? MAX_DECODED_THUMBS);
  const maxConcurrency = Math.max(1, options.maxConcurrency ?? MAX_PREDECODE_CONCURRENCY);
  const createImage =
    options.createImage ?? (() => (typeof Image !== "undefined" ? new Image() : null));

  const decodedPool = new Map<string, HTMLImageElement>();
  const inFlight = new Map<string, HTMLImageElement>();
  let pendingQueue: string[] = [];
  let generation = 0;

  const putDecoded = (url: string, img: HTMLImageElement) => {
    if (decodedPool.has(url)) {
      decodedPool.delete(url);
    } else if (decodedPool.size >= maxEntries) {
      const oldest = decodedPool.keys().next().value;
      if (oldest !== undefined) {
        decodedPool.delete(oldest);
      }
    }
    decodedPool.set(url, img);
  };

  const touchDecoded = (url: string): boolean => {
    const existing = decodedPool.get(url);
    if (!existing) {
      return false;
    }
    decodedPool.delete(url);
    decodedPool.set(url, existing);
    return true;
  };

  const pump = () => {
    while (inFlight.size < maxConcurrency && pendingQueue.length > 0) {
      const url = pendingQueue.shift();
      if (!url || decodedPool.has(url) || inFlight.has(url)) {
        continue;
      }

      const img = createImage();
      if (!img) {
        return;
      }

      const gen = generation;
      inFlight.set(url, img);

      const finish = (ok: boolean) => {
        const active = inFlight.get(url) === img;
        if (active) {
          inFlight.delete(url);
        }
        img.onload = null;
        img.onerror = null;
        if (active && ok && gen === generation && img.complete && img.naturalWidth > 0) {
          putDecoded(url, img);
        }
        if (gen === generation) {
          pump();
        }
      };

      img.decoding = "async";
      img.src = url;

      if (typeof img.decode === "function") {
        void img.decode().then(
          () => finish(true),
          () => finish(false),
        );
      } else if (img.complete) {
        finish(img.naturalWidth > 0);
      } else {
        img.onload = () => finish(true);
        img.onerror = () => finish(false);
      }
    }
  };

  return {
    isDecoded(url: string): boolean {
      if (!url) {
        return false;
      }
      return touchDecoded(url);
    },

    markDecoded(url: string): void {
      if (!url) {
        return;
      }
      if (touchDecoded(url)) {
        return;
      }
      const existing = inFlight.get(url);
      if (existing) {
        putDecoded(url, existing);
        return;
      }
      const pin = createImage();
      if (!pin) {
        return;
      }
      pin.decoding = "async";
      pin.src = url;
      putDecoded(url, pin);
    },

    evict(url: string): void {
      if (!url) {
        return;
      }
      decodedPool.delete(url);
      const img = inFlight.get(url);
      if (img) {
        inFlight.delete(url);
        abortImageLoad(img);
      }
      pendingQueue = pendingQueue.filter((item) => item !== url);
    },

    setPredecodeTargets(urls: readonly string[]): void {
      const wanted = new Set(urls);
      for (const [url, img] of inFlight) {
        if (!wanted.has(url)) {
          inFlight.delete(url);
          abortImageLoad(img);
        }
      }
      const seen = new Set<string>();
      const next: string[] = [];
      for (const url of urls) {
        if (!url || seen.has(url) || decodedPool.has(url) || inFlight.has(url)) {
          continue;
        }
        seen.add(url);
        next.push(url);
      }
      pendingQueue = next;
      pump();
    },

    clear(): void {
      generation += 1;
      pendingQueue = [];
      for (const img of inFlight.values()) {
        abortImageLoad(img);
      }
      inFlight.clear();
      decodedPool.clear();
    },

    size(): number {
      return decodedPool.size;
    },
  };
}

const defaultThumbCache = createThumbCache();

export function isThumbDecoded(url: string): boolean {
  return defaultThumbCache.isDecoded(url);
}

export function markThumbDecoded(url: string): void {
  defaultThumbCache.markDecoded(url);
}

export function evictThumbDecoded(url: string): void {
  defaultThumbCache.evict(url);
}

export function setPredecodeTargets(urls: readonly string[]): void {
  defaultThumbCache.setPredecodeTargets(urls);
}

export function clearThumbCache(): void {
  defaultThumbCache.clear();
}

export function collectPredecodeUrls(
  rows: readonly LayoutRow[],
  assets: readonly { thumbUrl: string }[],
  renderedRange: { start: number; end: number },
  preRange: { start: number; end: number },
  scrollDir: 1 | -1,
  thumbEpoch: number,
): string[] {
  const urls: string[] = [];

  const pushRow = (rowIndex: number) => {
    const row = rows[rowIndex];
    if (!row) {
      return;
    }
    for (const tile of row.items) {
      const asset = assets[tile.itemIndex];
      if (!asset) {
        continue;
      }
      const url = buildThumbUrl(asset.thumbUrl, thumbEpoch);
      if (url) {
        urls.push(url);
      }
    }
  };

  const pushForward = () => {
    const start = Math.max(preRange.start, renderedRange.end);
    for (let r = start; r < preRange.end; r += 1) {
      pushRow(r);
    }
  };

  const pushBackward = () => {
    const end = Math.min(preRange.end, renderedRange.start);
    for (let r = end - 1; r >= preRange.start; r -= 1) {
      pushRow(r);
    }
  };

  if (scrollDir >= 0) {
    pushForward();
    pushBackward();
  } else {
    pushBackward();
    pushForward();
  }

  return urls;
}
