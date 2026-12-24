export interface MatchRange {
  start: number
  end: number
}

export interface TextMatchResult {
  score: number
  ranges: MatchRange[]
}

export interface CommandSearchCandidate {
  title: string
  subtitle?: string
  keywords?: readonly string[]
  categoryLabel?: string
}

export interface CommandSearchMatch {
  score: number
  titleRanges: MatchRange[]
}

const WORD_BOUNDARY_CHARS = new Set([' ', '-', '_', '/', '.', ':', '·', '(', ')', '“', '”'])

function mergeRanges(ranges: MatchRange[]): MatchRange[] {
  if (ranges.length <= 1) {
    return ranges
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: MatchRange[] = [sorted[0]]
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1]
    const cur = sorted[i]
    if (cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end)
    } else {
      merged.push({ ...cur })
    }
  }
  return merged
}

function isWordBoundary(text: string, idx: number): boolean {
  if (idx <= 0) {
    return true
  }
  return WORD_BOUNDARY_CHARS.has(text[idx - 1])
}

function matchSingleToken(token: string, target: string): TextMatchResult | null {
  if (!token) {
    return { score: 0, ranges: [] }
  }
  const lowerTarget = target.toLowerCase()
  const lowerToken = token.toLowerCase()

  if (lowerTarget === lowerToken) {
    return { score: 120, ranges: [{ start: 0, end: target.length }] }
  }

  const exactIdx = lowerTarget.indexOf(lowerToken)
  if (exactIdx !== -1) {
    let score = 65
    if (exactIdx === 0) {
      score = 100
    } else if (isWordBoundary(target, exactIdx)) {
      score = 86
    }
    return {
      score,
      ranges: [{ start: exactIdx, end: exactIdx + lowerToken.length }],
    }
  }

  // Subsequence fuzzy match (prefer ASCII/longer queries where gaps stay tight).
  const ranges: MatchRange[] = []
  let tIdx = 0
  let qIdx = 0
  let consecutive = 0
  let boundaryHits = 0
  let firstMatchIdx = -1

  while (tIdx < lowerTarget.length && qIdx < lowerToken.length) {
    if (lowerTarget[tIdx] === lowerToken[qIdx]) {
      if (firstMatchIdx === -1) {
        firstMatchIdx = tIdx
      }
      if (isWordBoundary(target, tIdx)) {
        boundaryHits += 1
      }
      const prev = ranges[ranges.length - 1]
      if (prev && prev.end === tIdx) {
        prev.end = tIdx + 1
        consecutive += 1
      } else {
        ranges.push({ start: tIdx, end: tIdx + 1 })
      }
      qIdx += 1
    }
    tIdx += 1
  }

  if (qIdx < lowerToken.length) {
    return null
  }

  const span = ranges[ranges.length - 1].end - firstMatchIdx
  const compactness = lowerToken.length / Math.max(1, span)
  const score = Math.round(25 + consecutive * 6 + boundaryHits * 8 + compactness * 18)
  return { score, ranges }
}

export function matchCommandText(query: string, target: string): TextMatchResult | null {
  const tokens = query
    .trim()
    .split(/[\s\u3000]+/)
    .filter(Boolean)
  if (tokens.length === 0) {
    return { score: 1, ranges: [] }
  }
  let totalScore = 0
  const allRanges: MatchRange[] = []
  for (const token of tokens) {
    const res = matchSingleToken(token, target)
    if (!res) {
      return null
    }
    totalScore += res.score
    for (const r of res.ranges) {
      allRanges.push(r)
    }
  }
  return {
    score: totalScore / tokens.length,
    ranges: mergeRanges(allRanges),
  }
}

export function scoreCommandItem(query: string, candidate: CommandSearchCandidate): CommandSearchMatch | null {
  const tokens = query
    .trim()
    .split(/[\s\u3000]+/)
    .filter(Boolean)
  if (tokens.length === 0) {
    return { score: 1, titleRanges: [] }
  }

  let totalScore = 0
  const titleRanges: MatchRange[] = []

  for (const token of tokens) {
    const titleHit = matchSingleToken(token, candidate.title)
    if (titleHit) {
      totalScore += titleHit.score * 2
      for (const r of titleHit.ranges) {
        titleRanges.push(r)
      }
      continue
    }

    const subtitleHit = candidate.subtitle ? matchSingleToken(token, candidate.subtitle) : null
    if (subtitleHit) {
      totalScore += subtitleHit.score * 1.15
      continue
    }

    let bestKwScore = 0
    if (candidate.keywords) {
      for (const kw of candidate.keywords) {
        const kwHit = matchSingleToken(token, kw)
        if (kwHit && kwHit.score > bestKwScore) {
          bestKwScore = kwHit.score
        }
      }
    }
    const catHit = candidate.categoryLabel ? matchSingleToken(token, candidate.categoryLabel) : null
    const auxScore = Math.max(bestKwScore, catHit ? catHit.score * 0.85 : 0)
    if (auxScore <= 0) {
      return null
    }
    totalScore += auxScore
  }

  return {
    score: totalScore / tokens.length,
    titleRanges: mergeRanges(titleRanges),
  }
}

export function splitHighlightSegments(
  text: string,
  ranges: readonly MatchRange[],
): Array<{ text: string; hit: boolean }> {
  if (!text) {
    return []
  }
  if (ranges.length === 0) {
    return [{ text, hit: false }]
  }
  const segments: Array<{ text: string; hit: boolean }> = []
  let cursor = 0
  for (const r of ranges) {
    const start = Math.max(cursor, Math.min(text.length, r.start))
    const end = Math.max(start, Math.min(text.length, r.end))
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), hit: false })
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), hit: true })
    }
    cursor = end
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), hit: false })
  }
  return segments
}
