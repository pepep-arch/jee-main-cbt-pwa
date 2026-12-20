/**
 * Pure JEE Main score-to-percentile & AIR range estimator.
 *
 * Calibrated against representative recent JEE Main Session trends
 * (approximate 300-mark scale, ~13.5 lakh unique candidates).
 * Clearly labelled as an estimate — actual NTA percentiles vary by shift difficulty.
 */

export interface PercentileEstimate {
  /** Estimated percentile in [0, 99.99] rounded to 2 decimal places */
  percentile: number;
  /** Formatted label e.g. "98.72 %ile" */
  percentileLabel: string;
  /** Lower bound (better) approximate AIR */
  rankLow: number;
  /** Upper bound (conservative) approximate AIR */
  rankHigh: number;
  /** Formatted rank range e.g. "~15,000 – 20,000" */
  rankLabel: string;
  /** Short target band descriptor */
  bandLabel: string;
  /** Score normalized onto the standard 300-mark JEE Main scale */
  scaledScore300: number;
  /** True when the source paper maxMarks differed from 300 and was scaled */
  isScaled: boolean;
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
  if (percentile >= 99.5) return 'Top 0.5% · Top NIT / IIIT CS';
  if (percentile >= 99.0) return 'Top 1% · Premier NITs & Adv. Safe';
  if (percentile >= 97.5) return 'Top 2.5% · Strong NIT Core';
  if (percentile >= 95.0) return 'Top 5% · Solid Adv. Qualifier';
  if (percentile >= 91.0) return 'Competitive · Adv. Cutoff Zone';
  if (percentile >= 80.0) return 'Building Momentum';
  return 'Foundation Stage';
}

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

  // Give a realistic uncertainty band reflecting shift-to-shift difficulty variance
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
