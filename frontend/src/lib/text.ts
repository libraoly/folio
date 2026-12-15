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
