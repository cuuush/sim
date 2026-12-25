import test from 'node:test';
import assert from 'node:assert/strict';
import { roundedRect } from '../web/canvas.mjs';

test('native rounded rectangles use the original context and coordinates', () => {
  const ctx = {
    roundRect(...args) {
      assert.equal(this, ctx);
      assert.deepEqual(args, [3, 3, 90, 218, 21]);
    },
  };
  roundedRect(ctx, 3, 3, 90, 218, 21);
});

test('older canvas implementations append a closed rounded path with a bounded radius', () => {
  const calls = [];
  const ctx = {
    moveTo: (...args) => calls.push(['start', ...args]),
    arcTo: (...args) => calls.push(['arc', ...args]),
    closePath: () => calls.push(['close']),
  };
  roundedRect(ctx, 10, 20, 12, 8, 6);
  assert.deepEqual(calls, [
    ['start', 14, 20],
    ['arc', 22, 20, 22, 28, 4],
    ['arc', 22, 28, 10, 28, 4],
    ['arc', 10, 28, 10, 20, 4],
    ['arc', 10, 20, 22, 20, 4],
    ['close'],
  ]);
});
