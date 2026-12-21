import type { PaperPercentileData, PercentileAnchorPoint } from '../types/exam';

/**
 * Pure marks-vs-percentile normalization & lookup helpers.
 *
 * UI strictly renders percentiles ONLY when the imported paper JSON supplies
 * percentile data (array, key-value map, or wrapper object with metadata).
 */

export interface PercentileEstimate {
  /** Percentile in [0, 100] rounded to 2 decimal places */
  percentile: number;
  /** Formatted label e.g. "98.72 %ile" */
  percentileLabel: string;
  /** Optional lower bound (better) rank when rank/totalCandidates data is supplied */
  rankLow: number;
  /** Optional upper bound (conservative) rank when rank/totalCandidates data is supplied */
  rankHigh: number;
  /** Formatted rank label (e.g. "~15,000 – 20,000"), or empty string when unavailable */
  rankLabel: string;
  /** Short target band descriptor */
  bandLabel: string;
  /** Score normalized onto the standard 300-mark scale (legacy helper) */
  scaledScore300: number;
  /** True when the legacy helper scaled a non-300 paper */
  isScaled: boolean;
  /** Optional source shift/paper label supplied by the JSON */
  sourceLabel?: string;
}

export interface PaperPercentileResult {
  percentile: number;
  percentileLabel: string;
  rankLabel: string | null;
  sourceLabel: string | null;
  bandLabel: string;
}

const TOTAL_CANDIDATES = 1_350_000;

/** Representative [scoreOutOf300, percentile] anchor points (descending score). */
const SCORE_PERCENTILE_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [300, 100.0],
  [280, 99.98],
  [260, 99.92],
  [240, 99.78],
  [220, 99.55],
  [200, 99.2],
  [180, 98.7],
  [160, 97.9],
  [140, 96.7],
  [120, 94.8],
  [100, 91.8],
  [80, 87.0],
  [60, 78.5],
  [40, 65.0],
  [20, 45.0],
  [0, 15.0],
  [-30, 1.0],
];

function roundRankNice(rank: number): number {
  if (rank <= 100) return Math.max(1, Math.round(rank / 10) * 10);
  if (rank <= 1_000) return Math.round(rank / 50) * 50;
  if (rank <= 10_000) return Math.round(rank / 250) * 250;
  if (rank <= 100_000) return Math.round(rank / 1_000) * 1_000;
  return Math.round(rank / 5_000) * 5_000;
}

function getBandLabel(percentile: number): string {
  if (percentile >= 99.5) return 'Top 0.5%';
  if (percentile >= 99.0) return 'Top 1%';
  if (percentile >= 97.5) return 'Top 2.5%';
  if (percentile >= 95.0) return 'Top 5%';
  if (percentile >= 91.0) return 'Top 10%';
  if (percentile >= 80.0) return 'Building Momentum';
  return 'From Paper Data';
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/,/g, '').replace(/%$/, '');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parsePointsArray(rawList: unknown[]): PercentileAnchorPoint[] {
  const byMarks = new Map<number, PercentileAnchorPoint>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const marks = toFiniteNumber(obj.marks ?? obj.score ?? obj.minMarks);
    const pct = toFiniteNumber(obj.percentile ?? obj.pct ?? obj.value);
    if (marks === null || pct === null) continue;
    if (pct < 0 || pct > 100) continue;

    const rank = toFiniteNumber(obj.rank ?? obj.air);
    const rankLow = toFiniteNumber(obj.rankLow ?? obj.minRank);
    const rankHigh = toFiniteNumber(obj.rankHigh ?? obj.maxRank);

    const point: PercentileAnchorPoint = {
      marks,
      percentile: Number(pct.toFixed(4)),
      ...(rank !== null && rank >= 1 ? { rank: Math.round(rank) } : {}),
      ...(rankLow !== null && rankLow >= 1 ? { rankLow: Math.round(rankLow) } : {}),
      ...(rankHigh !== null && rankHigh >= 1 ? { rankHigh: Math.round(rankHigh) } : {}),
    };
    byMarks.set(marks, point);
  }
  return Array.from(byMarks.values()).sort((a, b) => b.marks - a.marks);
}

function parsePointsMap(rawObj: Record<string, unknown>): PercentileAnchorPoint[] {
  const byMarks = new Map<number, PercentileAnchorPoint>();
  for (const [key, val] of Object.entries(rawObj)) {
    const marks = toFiniteNumber(key);
    if (marks === null) continue;
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      const pct = toFiniteNumber(obj.percentile ?? obj.pct ?? obj.value);
      if (pct === null || pct < 0 || pct > 100) continue;
      const rank = toFiniteNumber(obj.rank ?? obj.air);
      const rankLow = toFiniteNumber(obj.rankLow ?? obj.minRank);
      const rankHigh = toFiniteNumber(obj.rankHigh ?? obj.maxRank);
      byMarks.set(marks, {
        marks,
        percentile: Number(pct.toFixed(4)),
        ...(rank !== null && rank >= 1 ? { rank: Math.round(rank) } : {}),
        ...(rankLow !== null && rankLow >= 1 ? { rankLow: Math.round(rankLow) } : {}),
        ...(rankHigh !== null && rankHigh >= 1 ? { rankHigh: Math.round(rankHigh) } : {}),
      });
    } else {
      const pct = toFiniteNumber(val);
      if (pct === null || pct < 0 || pct > 100) continue;
      byMarks.set(marks, { marks, percentile: Number(pct.toFixed(4)) });
    }
  }
  return Array.from(byMarks.values()).sort((a, b) => b.marks - a.marks);
}

/**
 * Normalizes optional marks-vs-percentile data from a raw test paper JSON.
 * Accepts:
 *  1. Array of `{ marks | score, percentile | pct, rank?, rankLow?, rankHigh? }`
 *  2. Key-value map `{ "200": 99.4, "180": 98.7 }` (or values as `{ percentile, rank? }`)
 *  3. Wrapper object `{ label?, totalCandidates?, table | points | entries | map | data }`
 */
export function normalizePaperPercentileData(raw: unknown): PaperPercentileData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  if (Array.isArray(raw)) {
    const points = parsePointsArray(raw);
    return points.length > 0 ? { points } : undefined;
  }

  const obj = raw as Record<string, unknown>;
  const rawLabel =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 120)
      : typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 120)
        : undefined;
  const rawTotal = toFiniteNumber(obj.totalCandidates ?? obj.candidates);
  const totalCandidates =
    rawTotal !== null && rawTotal >= 100 ? Math.round(rawTotal) : undefined;

  // Wrapper object holding an array or nested map
  const nestedArray = obj.table ?? obj.points ?? obj.entries ?? (Array.isArray(obj.data) ? obj.data : undefined);
  if (Array.isArray(nestedArray)) {
    const points = parsePointsArray(nestedArray);
    if (points.length === 0) return undefined;
    return {
      ...(rawLabel ? { label: rawLabel } : {}),
      ...(totalCandidates ? { totalCandidates } : {}),
      points,
    };
  }

  const nestedMap =
    (obj.map && typeof obj.map === 'object' && !Array.isArray(obj.map) ? obj.map : undefined) ??
    (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data) ? obj.data : undefined);
  if (nestedMap) {
    const points = parsePointsMap(nestedMap as Record<string, unknown>);
    if (points.length === 0) return undefined;
    return {
      ...(rawLabel ? { label: rawLabel } : {}),
      ...(totalCandidates ? { totalCandidates } : {}),
      points,
    };
  }

  // Plain numeric-key map `{ "200": 99.4, ... }`
  const mapPoints = parsePointsMap(obj);
  if (mapPoints.length > 0) {
    return {
      ...(rawLabel ? { label: rawLabel } : {}),
      ...(totalCandidates ? { totalCandidates } : {}),
      points: mapPoints,
    };
  }

  return undefined;
}

function formatRankNumber(n: number): string {
  return Math.max(1, Math.round(n)).toLocaleString('en-IN');
}

function resolveRankRangeLabel(
  lowPt: PercentileAnchorPoint,
  highPt: PercentileAnchorPoint,
  t: number,
  percentile: number,
  totalCandidates?: number
): string | null {
  // Explicit rankLow / rankHigh range on both endpoints
  if (
    typeof lowPt.rankLow === 'number' &&
    typeof lowPt.rankHigh === 'number' &&
    typeof highPt.rankLow === 'number' &&
    typeof highPt.rankHigh === 'number'
  ) {
    const rLow = roundRankNice(lowPt.rankLow + t * (highPt.rankLow - lowPt.rankLow));
    const rHigh = Math.max(rLow, roundRankNice(lowPt.rankHigh + t * (highPt.rankHigh - lowPt.rankHigh)));
    return rLow === rHigh
      ? `~${formatRankNumber(rLow)}`
      : `~${formatRankNumber(rLow)} – ${formatRankNumber(rHigh)}`;
  }

  // Explicit single rank on both endpoints
  if (typeof lowPt.rank === 'number' && typeof highPt.rank === 'number') {
    const exact = Math.max(1, lowPt.rank + t * (highPt.rank - lowPt.rank));
    return `~${formatRankNumber(roundRankNice(exact))}`;
  }

  // Single exact-point match with explicit rank/range
  if (lowPt === highPt) {
    if (typeof lowPt.rankLow === 'number' && typeof lowPt.rankHigh === 'number') {
      return lowPt.rankLow === lowPt.rankHigh
        ? `~${formatRankNumber(lowPt.rankLow)}`
        : `~${formatRankNumber(lowPt.rankLow)} – ${formatRankNumber(lowPt.rankHigh)}`;
    }
    if (typeof lowPt.rank === 'number') {
      return `~${formatRankNumber(lowPt.rank)}`;
    }
  }

  // Derive rank only when paper JSON explicitly supplied totalCandidates
  if (typeof totalCandidates === 'number' && totalCandidates >= 100) {
    const exactRank = Math.max(1, ((100 - percentile) / 100) * totalCandidates);
    return `~${formatRankNumber(roundRankNice(exactRank))}`;
  }

  return null;
}

/**
 * Looks up percentile (and optional rank) strictly from a paper's embedded JSON table.
 * Returns null whenever the paper JSON did not supply percentile data.
 */
export function lookupPercentileFromPaperData(
  score: number,
  data?: PaperPercentileData | null
): PaperPercentileResult | null {
  if (!Number.isFinite(score) || !data || !Array.isArray(data.points) || data.points.length === 0) {
    return null;
  }

  const pts = data.points; // descending by marks
  let highPt = pts[0];
  let lowPt = pts[pts.length - 1];
  let t = 0;

  if (score >= highPt.marks) {
    lowPt = highPt;
    t = 0;
  } else if (score <= lowPt.marks) {
    highPt = lowPt;
    t = 0;
  } else {
    for (let i = 0; i < pts.length - 1; i++) {
      const hi = pts[i];
      const lo = pts[i + 1];
      if (score <= hi.marks && score >= lo.marks) {
        highPt = hi;
        lowPt = lo;
        t = hi.marks === lo.marks ? 0 : (score - lo.marks) / (hi.marks - lo.marks);
        break;
      }
    }
  }

  const rawPct = lowPt.percentile + t * (highPt.percentile - lowPt.percentile);
  const percentile = Number(Math.max(0, Math.min(100, rawPct)).toFixed(2));
  const rankLabel = resolveRankRangeLabel(lowPt, highPt, t, percentile, data.totalCandidates);

  return {
    percentile,
    percentileLabel: `${percentile.toFixed(2)} %ile`,
    rankLabel,
    sourceLabel: data.label ?? null,
    bandLabel: getBandLabel(percentile),
  };
}

/**
 * Legacy generic estimator retained for standalone calculations/tests.
 * UI views strictly call `lookupPercentileFromPaperData` so percentiles appear
 * only when the imported paper JSON includes percentile data.
 */
export function estimateJeeMainPercentile(
  score: number,
  maxMarks: number
): PercentileEstimate | null {
  if (!Number.isFinite(score) || !Number.isFinite(maxMarks) || maxMarks <= 0) {
    return null;
  }

  const isScaled = Math.round(maxMarks) !== 300;
  const scaledScore300 = Math.max(-30, Math.min(300, (score / maxMarks) * 300));

  let rawPercentile = 15.0;
  for (let i = 0; i < SCORE_PERCENTILE_ANCHORS.length - 1; i++) {
    const [hiScore, hiPct] = SCORE_PERCENTILE_ANCHORS[i];
    const [loScore, loPct] = SCORE_PERCENTILE_ANCHORS[i + 1];
    if (scaledScore300 <= hiScore && scaledScore300 >= loScore) {
      const t = hiScore === loScore ? 0 : (scaledScore300 - loScore) / (hiScore - loScore);
      rawPercentile = loPct + t * (hiPct - loPct);
      break;
    }
  }

  const percentile = Number(Math.max(0.1, Math.min(99.99, rawPercentile)).toFixed(2));
  const exactRank = Math.max(1, ((100 - percentile) / 100) * TOTAL_CANDIDATES);

  const spreadFactor = percentile >= 99.5 ? 0.3 : percentile >= 97 ? 0.22 : 0.16;
  const rawLow = Math.max(1, exactRank * (1 - spreadFactor));
  const rawHigh = Math.min(TOTAL_CANDIDATES, Math.max(rawLow + 20, exactRank * (1 + spreadFactor)));

  const rankLow = roundRankNice(rawLow);
  const rankHigh = Math.max(rankLow, roundRankNice(rawHigh));

  const formatNum = (n: number) => n.toLocaleString('en-IN');

  return {
    percentile,
    percentileLabel: `${percentile.toFixed(2)} %ile`,
    rankLow,
    rankHigh,
    rankLabel: rankLow === rankHigh ? `~${formatNum(rankLow)}` : `~${formatNum(rankLow)} – ${formatNum(rankHigh)}`,
    bandLabel: getBandLabel(percentile),
    scaledScore300: Math.round(scaledScore300),
    isScaled,
  };
}
