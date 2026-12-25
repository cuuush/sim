import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { LOW, W, festivalDefaults as settings } from '../web/scene.mjs';
import { pathLoss } from '../web/rf.mjs';
import { canopyStats, shadeCanopy } from '../web/trees.mjs';

const N = W * 2;
const empty = () => ({ canopy: new Uint8Array(N * N) });

test('15 m crown cover weights partially intersected cells and averages heights over crowns only', () => {
  const site = empty();
  // One whole cell, half a cell and one corner with a quarter of its area in the box.
  site.canopy[10 * N + 10] = 18;
  site.canopy[10 * N + 15] = 12;
  site.canopy[5 * N + 5] = 8;
  site.canopy[4 * N + 5] = 30; // Entirely outside.
  assert.deepEqual(canopyStats(site, LOW + 10.5, LOW + 10.5), { cover: 1.75 / 100, height: 26 / 1.75 });
  assert.deepEqual(canopyStats(site, LOW + 120, LOW + 100), { cover: 0, height: 0 });
});

test('edge of the lidar survey clips the denominator and never wraps into an adjacent row', () => {
  const site = empty();
  site.canopy[0] = 12;
  site.canopy[N - 1] = 20;
  assert.deepEqual(canopyStats(site, LOW, LOW), { cover: 1 / 25, height: 12 });
  const coarse = { trees: new Uint8Array(W * W) };
  coarse.trees[10 * W + 10] = 14;
  assert.deepEqual(canopyStats(coarse, LOW + 21, LOW + 21), { cover: 1 / 25, height: 14 });
});

test('the display leaves open cells transparent and uses mapped density and height without an edge stroke', async () => {
  const site = empty();
  site.canopy[0] = 15;
  for (let row = 0; row < 100; row++) {
    site.canopy.fill(5, row * N + 100, row * N + 150);
    site.canopy.fill(25, row * N + 150, row * N + 200);
  }
  const before = site.canopy.slice();
  const pixels = new Uint8ClampedArray(4 * N * N);
  await shadeCanopy(site, pixels);
  assert.deepEqual(site.canopy, before);
  const alpha = (x, y) => pixels[4 * (y * N + x) + 3];
  assert.equal(alpha(99, 50), 0);
  assert.ok(alpha(0, 0) < alpha(100, 50));
  assert.ok(alpha(100, 50) < alpha(125, 50));
  assert.equal(alpha(125, 50), alpha(175, 50));
  assert.ok(pixels[4 * (50 * N + 125) + 1] < pixels[4 * (50 * N + 175) + 1]);
  for (const [x, y] of [
    [0, 0],
    [100, 50],
    [103, 50],
    [128, 99],
    [198, 1],
  ]) {
    const { cover } = canopyStats(site, LOW + x + 0.5, LOW + y + 0.5);
    assert.ok(Math.abs(alpha(x, y) - (124 + 103 * cover)) <= 0.5);
  }
});

test('the registered display grid distinguishes Sherwood from open water', () => {
  const site = { canopy: gunzipSync(readFileSync(new URL('../web/data/canopy.bin.gz', import.meta.url))) };
  const forest = canopyStats(site, 1240, 572);
  assert.ok(forest.cover > 0.8 && forest.height > 12);
  assert.deepEqual(canopyStats(site, 1310, 950), { cover: 0, height: 0 });
});

test('the small display buffer preserves crown shading across every strip boundary', async () => {
  const side = 143;
  const site = { canopy: new Uint8Array(side * side) };
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (x < side - y || x > side - 32) site.canopy[y * side + x] = (13 * y + x) % 30;
    }
  }
  const expected = new Uint8ClampedArray(side * side * 4);
  await shadeCanopy(site, expected);
  const result = new Uint8ClampedArray(expected.length);
  const strip = new Uint8ClampedArray(64 * side * 4);
  const writes = [];
  await shadeCanopy(site, strip, (first, rows) => {
    writes.push([first, rows]);
    result.set(strip.subarray(0, rows * side * 4), first * side * 4);
  });
  assert.deepEqual(writes, [
    [0, 64],
    [64, 64],
    [128, 15],
  ]);
  assert.deepEqual(result, expected);
});

test('a 915 MHz path integrates gaps and clears low crowns without a stand-wide penalty', () => {
  const site = { ...empty(), ground: new Float32Array(W * W), density: new Float32Array(W * W) };
  const a = { x: LOW + 10, y: LOW + 20.5, beacon: true },
    b = { ...a, x: LOW + 30 };
  const path = (mast) => pathLoss(site, { ...settings, mast }, a, b, []);
  const clear = path(3);
  for (let i = 0; i < 10; i++) site.canopy[20 * N + 10 + 2 * i] = 5;
  const broken = path(3);
  for (let i = 0; i < 10; i++) site.canopy[20 * N + 11 + 2 * i] = 12;
  const continuous = path(3);
  assert.equal(clear.canopy, 0);
  assert.equal(broken.canopy, 15);
  assert.equal(continuous.canopy, 30);
  assert.ok(clear.forest < broken.forest && broken.forest < continuous.forest);
  assert.equal(path(8).canopy, 15);
  assert.equal(path(13).forest, 0);
});
