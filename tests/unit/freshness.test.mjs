import test from 'node:test';
import assert from 'node:assert/strict';
import { ageInDays, freshness, validThresholds, agesFarApart } from '../../js/core/freshness.js';

test('default flags change exactly at 7, 31 and 46 days', () => {
  const key = (d) => freshness(d).key;
  assert.deepEqual([0, 6, 7, 30, 31, 45, 46, 200].map(key), ['resting', 'resting', 'green', 'green', 'yellow', 'yellow', 'red', 'red']);
});
test('edited thresholds are used', () => {
  const t = { green: 10, yellow: 20, red: 30 };
  assert.deepEqual([9, 10, 19, 20, 29, 30].map((d) => freshness(d, t).key), ['resting', 'green', 'green', 'yellow', 'yellow', 'red']);
});
test('missing and future dates get their own flag', () => {
  assert.equal(freshness(ageInDays('')).key, 'unknown');
  assert.equal(freshness(ageInDays('2026-02-31', new Date(2026, 5, 1))).key, 'unknown');
  assert.equal(freshness(ageInDays('2026-06-02', new Date(2026, 5, 1))).key, 'future');
});
test('age counts calendar days, not 24-hour blocks', () => {
  assert.equal(ageInDays('2026-06-01', new Date(2026, 5, 1, 23, 59)), 0);
  assert.equal(ageInDays('2026-06-01', new Date(2026, 5, 2, 0, 1)), 1);
  assert.equal(ageInDays('2026-12-25', new Date(2027, 0, 1, 8)), 7);
});
test('daylight-saving changes do not shift the count', () => {
  for (let i = 0; i < 366; i++) {
    const now = new Date(2026, 0, 1 + i, 0, 30);
    assert.equal(ageInDays('2026-01-01', now), i);
  }
});
test('thresholds must be whole, positive and increasing', () => {
  assert.ok(validThresholds({ green: 7, yellow: 31, red: 46 }));
  assert.ok(!validThresholds({ green: 7, yellow: 7, red: 46 }));
  assert.ok(!validThresholds({ green: 0, yellow: 31, red: 46 }));
  assert.ok(!validThresholds({ green: 7, yellow: NaN, red: 46 }));
});
test('bean ages far apart', () => {
  assert.ok(agesFarApart(10, 24));
  assert.ok(!agesFarApart(10, 20));
  assert.ok(agesFarApart(3, 9), 'resting vs ready');
  assert.ok(!agesFarApart(6, 8));
  assert.ok(!agesFarApart(null, 30));
});
