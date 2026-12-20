import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateJeeMainPercentile } from './percentile';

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
