import test from 'node:test';
import assert from 'node:assert/strict';
import { logSurvival } from '../web/poisson.mjs';

test('background request intervals are stable for draws that reordered equal-time sends in Chromium', () => {
  assert.equal(logSurvival(100681984 / 2 ** 32), -0.023720982193648356);
  assert.equal(logSurvival(100404558 / 2 ** 32), -0.02365484057361958);
});

test('the arrival sampler stays accurate near zero and at the last possible 32-bit draw', () => {
  assert.equal(logSurvival(0), 0);
  for (let i = 1; i <= 32; i++) {
    for (const u of [2 ** -i, 1 - 2 ** -i]) {
      const expected = Math.log1p(-u);
      assert.ok(Math.abs(logSurvival(u) - expected) <= Math.abs(expected) * Number.EPSILON * 2);
    }
  }
});
