export interface LayoutInputItem {
  id: number;
  width: number;
  height: number;
}

export interface LayoutTile {
  itemIndex: number;
  id: number;
  left: number;
  width: number;
  height: number;
}

export interface LayoutRow {
  index: number;
  top: number;
  height: number;
  items: LayoutTile[];
}

export interface JustifiedLayoutOptions {
  containerWidth: number;
  targetRowHeight: number;
  gap?: number;
  padding?: number;
  paddingTop?: number;
}

export interface JustifiedLayoutResult {
  rows: LayoutRow[];
  totalHeight: number;
}

const DEFAULT_ASPECT = 4 / 3;
const MIN_ASPECT = 0.35;
const MAX_ASPECT = 3.5;

function normalizedAspect(item: LayoutInputItem): number {
  if (item.width <= 0 || item.height <= 0) {
    return DEFAULT_ASPECT;
  }
  const raw = item.width / item.height;
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, raw));
}

export function computeJustifiedLayout(
  items: readonly LayoutInputItem[],
  options: JustifiedLayoutOptions,
): JustifiedLayoutResult {
  const padding = options.padding ?? 12;
  const paddingTop = options.paddingTop ?? padding;
  const gap = options.gap ?? 6;
  const innerWidth = Math.max(120, options.containerWidth - padding * 2);
  const targetH = Math.max(80, options.targetRowHeight);

  if (items.length === 0) {
    return { rows: [], totalHeight: paddingTop + padding };
  }

  const rows: LayoutRow[] = [];
  let cursorY = paddingTop;
  let pending: Array<{ itemIndex: number; id: number; aspect: number }> = [];
  let aspectSum = 0;

  const commitRow = (justify: boolean) => {
    if (pending.length === 0) {
      return;
    }

    const totalGaps = gap * (pending.length - 1);
    const naturalWidth = aspectSum * targetH + totalGaps;
    const availableForPhotos = Math.max(40, innerWidth - totalGaps);

    let rowHeight: number;
    if (justify || naturalWidth > innerWidth) {
      rowHeight = Math.round(availableForPhotos / aspectSum);
      rowHeight = Math.max(40, rowHeight);
    } else {
      const prevRowHeight = rows.length > 0 ? rows[rows.length - 1].height : targetH;
      rowHeight = Math.round(Math.min(targetH, prevRowHeight));
    }

    const tiles: LayoutTile[] = [];
    let cursorX = padding;
    const justifyRightEdge = justify || naturalWidth > innerWidth;

    for (let i = 0; i < pending.length; i += 1) {
      const entry = pending[i];
      const isLast = i === pending.length - 1;
      let tileWidth = Math.max(1, Math.round(entry.aspect * rowHeight));
      if (isLast && justifyRightEdge) {
        const remaining = padding + innerWidth - cursorX;
        if (remaining > 0) {
          tileWidth = remaining;
        }
      }

      tiles.push({
        itemIndex: entry.itemIndex,
        id: entry.id,
        left: cursorX,
        width: tileWidth,
        height: rowHeight,
      });
      cursorX += tileWidth + gap;
    }

    rows.push({
      index: rows.length,
      top: cursorY,
      height: rowHeight,
      items: tiles,
    });
    cursorY += rowHeight + gap;
    pending = [];
    aspectSum = 0;
  };

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const aspect = normalizedAspect(item);
    const nextAspectSum = aspectSum + aspect;
    const nextNaturalWidth = nextAspectSum * targetH + gap * pending.length;

    if (pending.length > 0 && nextNaturalWidth > innerWidth) {
      const prevGapTotal = gap * (pending.length - 1);
      const prevNaturalWidth = aspectSum * targetH + prevGapTotal;
      const errBefore = Math.abs(innerWidth - prevNaturalWidth);
      const errWith = Math.abs(nextNaturalWidth - innerWidth);

      // Pull this photo into the current row when doing so lands closer to targetRowHeight.
      if (errWith < errBefore) {
        pending.push({ itemIndex: i, id: item.id, aspect });
        aspectSum = nextAspectSum;
        commitRow(true);
        continue;
      }

      commitRow(true);
      pending.push({ itemIndex: i, id: item.id, aspect });
      aspectSum = aspect;
    } else {
      pending.push({ itemIndex: i, id: item.id, aspect });
      aspectSum = nextAspectSum;
    }
  }

  commitRow(false);

  const totalHeight = Math.max(paddingTop + padding, cursorY - gap + padding);
  return { rows, totalHeight };
}

export function getVisibleRowRange(
  rows: readonly LayoutRow[],
  scrollTop: number,
  viewportHeight: number,
  overscanTopPx = 600,
  overscanBottomPx = overscanTopPx,
): { start: number; end: number } {
  if (rows.length === 0 || viewportHeight <= 0) {
    return { start: 0, end: 0 };
  }

  const minTop = Math.max(0, scrollTop - overscanTopPx);
  const maxBottom = scrollTop + viewportHeight + overscanBottomPx;

  let lo = 0;
  let hi = rows.length - 1;
  let start = rows.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid];
    if (row.top + row.height >= minTop) {
      start = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  if (start >= rows.length) {
    return { start: 0, end: 0 };
  }

  lo = start;
  hi = rows.length - 1;
  let end = start;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid];
    if (row.top <= maxBottom) {
      end = mid + 1;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return { start, end };
}

export function charDisplayWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  return cp >= 0x1100 ? 2 : 1;
}

export function stringDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += charDisplayWidth(ch);
  }
  return width;
}

export function middleTruncate(text: string, maxUnits: number): string {
  if (maxUnits < 5 || text.length <= Math.floor(maxUnits / 2)) {
    return text;
  }
  const chars = Array.from(text);
  let totalWidth = 0;
  for (const ch of chars) {
    totalWidth += charDisplayWidth(ch);
  }
  if (totalWidth <= maxUnits) {
    return text;
  }

  const budget = maxUnits - 1;
  const frontBudget = Math.ceil(budget * 0.55);
  let frontWidth = 0;
  let frontEnd = 0;
  while (frontEnd < chars.length) {
    const w = charDisplayWidth(chars[frontEnd]);
    if (frontWidth + w > frontBudget && frontEnd > 0) {
      break;
    }
    if (frontWidth + w > budget) {
      break;
    }
    frontWidth += w;
    frontEnd += 1;
  }

  const backBudget = budget - frontWidth;
  let backWidth = 0;
  let backStart = chars.length;
  while (backStart > frontEnd) {
    const w = charDisplayWidth(chars[backStart - 1]);
    if (backWidth + w > backBudget) {
      break;
    }
    backWidth += w;
    backStart -= 1;
  }

  return `${chars.slice(0, frontEnd).join("")}…${chars.slice(backStart).join("")}`;
}
