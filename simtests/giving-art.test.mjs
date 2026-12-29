import test from 'node:test';
import assert from 'node:assert/strict';
import { drawGivingGround } from '../web/giving-art.mjs';
import { drawLandmarks } from '../web/visitor-art.mjs';
import { givingTree, givingClearing } from '../web/entrance.mjs';
import { drawGuide, venueCamera } from '../web/venue-guide.mjs';

test('the Giving Tree shortcut includes the fence returns and names the willow on phone and desktop', () => {
  for (const [w, h, left, top, bottom] of [[320, 586, 0, 109, 248], [393, 852, 0, 109, 248], [1320, 890, 325, 70, 184]]) {
    const { cx, cy, zoom: z } = venueCamera('givingtree', w, h, { left, top, bottom });
    const sx = x => (x - cx) * z + w / 2, sy = y => (y - cy) * z + h / 2;
    for (let i = 0; i < givingClearing.length; i += 2) {
      const x = sx(givingClearing[i]), y = sy(givingClearing[i + 1]);
      assert.ok(left < x && x < w && top < y && y < h - bottom);
    }
    const labels = [];
    drawGuide({
      save() {}, restore() {}, strokeText() {}, fillText(label) { labels.push(label); },
      measureText(t) { return { width: t.length * 9 }; },
    }, { sx, sy, z, w, h, mobile: !left, festival: true, edition: true, showTrees: true, context: true });
    assert.ok(labels.includes('GIVING TREE'));
  }
});

test('the willow stays anchored across zooms with three cached paintings and no work offscreen', t => {
  const old = globalThis.document, path = globalThis.Path2D;
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
    if (path) globalThis.Path2D = path;
    else delete globalThis.Path2D;
  });
  let allocations = 0;
  globalThis.Path2D = class {
    moveTo() {} lineTo() {} arc() {} quadraticCurveTo() {} closePath() {}
  };
  globalThis.document = { createElement() {
    allocations++;
    return { getContext() {
      return {
        canvas: this, scale() {}, translate() {}, fillRect() {}, fill() {}, stroke() {},
        save() {}, restore() {}, rotate() {}, clip() {}, createRadialGradient: () => ({ addColorStop() {} }),
      };
    } };
  } };
  const { x, y } = givingTree;
  for (const z of [0.2, 0.6, 2, 7, 12, 80, 360]) {
    const viewport = { sx: u => (u-x)*z + 180, sy: v => (v-y)*z + 310, z, w: 360, h: 640 };
    const calls = [];
    const ctx = { drawImage(...args) { calls.push(args); } };
    drawLandmarks(ctx, viewport, false, false);
    drawLandmarks(ctx, { ...viewport, sx: () => -2000 }, false, true);
    assert.equal(calls.length, 0);
    drawGivingGround(ctx, viewport);
    drawLandmarks(ctx, viewport, false, true);
    assert.equal(calls.length, z > 1.2 ? 3 : 2);
    const [, l, top, width, height] = calls[1];
    assert.equal(l + width / 2, x);
    assert.equal(top + height * .85, y);
    assert.ok(width * z <= 296.01);
  }
  assert.equal(allocations, 3);
});
