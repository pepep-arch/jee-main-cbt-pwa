import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateJeeMainPercentile,
  lookupPercentileFromPaperData,
  normalizePaperPercentileData,
} from './percentile';

test('estimateJeeMainPercentile returns null for invalid maxMarks or NaN score', () => {
  assert.equal(estimateJeeMainPercentile(120, 0), null);
  assert.equal(estimateJeeMainPercentile(120, -100), null);
  assert.equal(estimateJeeMainPercentile(Number.NaN, 300), null);
});

test('estimateJeeMainPercentile increases monotonically across score bands', () => {
  const scores = [-10, 0, 40, 80, 120, 160, 200, 240, 280, 300];
  let prevPct = -1;
  for (const s of scores) {
    const est = estimateJeeMainPercentile(s, 300);
    assert.ok(est, `Expected estimate for score ${s}`);
    assert.ok(est.percentile >= prevPct, `Percentile should not decrease at ${s}`);
    assert.ok(est.rankLow <= est.rankHigh, `rankLow should be <= rankHigh at ${s}`);
    assert.equal(est.isScaled, false);
    prevPct = est.percentile;
  }
});

test('estimateJeeMainPercentile scales non-300 papers accurately', () => {
  const halfMock = estimateJeeMainPercentile(100, 150);
  const fullMock = estimateJeeMainPercentile(200, 300);
  assert.ok(halfMock && fullMock);
  assert.equal(halfMock.isScaled, true);
  assert.equal(halfMock.scaledScore300, 200);
  assert.equal(halfMock.percentile, fullMock.percentile);
});

test('estimateJeeMainPercentile clamps out-of-range scores cleanly', () => {
  const high = estimateJeeMainPercentile(350, 300);
  assert.ok(high);
  assert.equal(high.percentile, 99.99);
  assert.ok(high.rankLow >= 1);

  const low = estimateJeeMainPercentile(-100, 300);
  assert.ok(low);
  assert.ok(low.percentile >= 0.1 && low.percentile <= 5);
});

test('normalizePaperPercentileData parses array, map, and wrapper object with optional rank', () => {
  // Array format with explicit rank
  const fromArray = normalizePaperPercentileData([
    { marks: 100, percentile: 90, rank: 100000 },
    { score: 200, pct: 99, rank: 10000 },
  ]);
  assert.ok(fromArray);
  assert.equal(fromArray.points[0].marks, 200);
  const midArr = lookupPercentileFromPaperData(150, fromArray);
  assert.ok(midArr);
  assert.equal(midArr.percentile, 94.5);
  assert.ok(midArr.rankLabel && midArr.rankLabel.includes('55,000'));

  // Key-value map format without rank or totalCandidates -> rankLabel stays null
  const fromMap = normalizePaperPercentileData({ '180': 98.5, '220': 99.5 });
  assert.ok(fromMap);
  const midMap = lookupPercentileFromPaperData(200, fromMap);
  assert.ok(midMap);
  assert.equal(midMap.percentile, 99);
  assert.equal(midMap.rankLabel, null);

  // Wrapper object with metadata + rankLow/rankHigh
  const fromWrapper = normalizePaperPercentileData({
    label: 'JEE Main 2025 Jan S1',
    totalCandidates: 1200000,
    table: [
      { marks: 200, percentile: 99.2, rankLow: 9000, rankHigh: 11000 },
      { marks: 100, percentile: 92.0, rankLow: 90000, rankHigh: 100000 },
    ],
  });
  assert.ok(fromWrapper);
  const exact = lookupPercentileFromPaperData(200, fromWrapper);
  assert.ok(exact);
  assert.equal(exact.sourceLabel, 'JEE Main 2025 Jan S1');
  assert.equal(exact.percentile, 99.2);
  assert.ok(exact.rankLabel && exact.rankLabel.includes('9,000'));
});

test('lookupPercentileFromPaperData returns null when paper JSON omits percentile data', () => {
  assert.equal(normalizePaperPercentileData(undefined), undefined);
  assert.equal(normalizePaperPercentileData([]), undefined);
  assert.equal(normalizePaperPercentileData({ foo: 'bar' }), undefined);
  assert.equal(lookupPercentileFromPaperData(180, undefined), null);
  assert.equal(lookupPercentileFromPaperData(180, null), null);
});
