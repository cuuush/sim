import assert from 'node:assert/strict';
import test from 'node:test';
import { Backdrop, backdropRect } from '../web/camera.mjs';
import { crossings } from '../web/contour.mjs';
import { colorSignal, CoveragePreview } from '../web/coverage-preview.mjs';

test('gesture tile stays aligned while pinching and rejects exposed edges', () => {
  const tile = { cx: 63, cy: 345, z: 2.5, width: 710, height: 1350 };
  const camera = { cx: 93, cy: 329, zoom: 3.7, w: 393, h: 852 };
  const [left, top, width, height] = backdropRect(tile, camera);
  const px = x => left + ((x - tile.cx) * tile.z / tile.width + .5) * width;
  const py = y => top + ((y - tile.cy) * tile.z / tile.height + .5) * height;
  assert.ok(Math.abs(px(79) - (camera.w / 2 + (79 - camera.cx) * camera.zoom)) < 1e-6);
  assert.ok(Math.abs(py(98) - (camera.h / 2 + (98 - camera.cy) * camera.zoom)) < 1e-6);
  for (const p of [{zoom: 5}, {zoom: .7}, {cx: 455}, {cy: 120}])
    assert.equal(backdropRect(tile, {...camera, ...p}), undefined);
});

test('gesture backing has bounded size and invalidates on layer change or release', t => {
  const old = globalThis.document;
  t.after(() => old ? globalThis.document = old : delete globalThis.document);
  const canvas = {getContext: () => ({setTransform() {}})};
  globalThis.document = {createElement: () => canvas};
  const map = {cx: 1, cy: 1, zoom: 1, w: 1300, h: 1800, layers: {}, c: {}, ctx: {drawImage() {}}};
  const layer = new Backdrop();
  let paints = 0;
  const paint = () => layer.paint(map, 'art', () => paints++);
  paint();
  assert.ok(canvas.width * canvas.height <= 786432);
  map.cx++;
  paint();
  assert.equal(paints, 1);
  map.layers.trees = true;
  paint();
  assert.equal(paints, 2);
  layer.release();
  assert.equal(canvas.width, 0);
  assert.equal(layer.tile, null);
});

test('only measured cells appear in a field preview, matching the final colors', () => {
  for (const reduced of [true, false]) {
    const preview = new CoveragePreview(9, -110, reduced);
    const colors = new Uint8ClampedArray(36);
    const expected = colors.slice();
    preview.append({ indices: [4, 3, 7], values: [-100, -130, -Infinity], completed: 3 }, 70);
    preview.pixels(colors, 90);
    assert.deepEqual(Array.from(colors.keys()).filter(i => colors[i]), [16, 17, 18, 19]);
    colorSignal(expected, 16, 10);
    assert.equal(colors[19] === expected[19], reduced);
    preview.append({ indices: [6], values: [-80], completed: 5 }, 110);
    assert.equal(preview.completed, 3);
    preview.append({ indices: [8], values: [-90], completed: 4 }, 150);
    colorSignal(expected, 32, 20);
    preview.pixels(colors, 320);
    assert.deepEqual(colors, expected);
    assert.equal(preview.recent.length, 0);
  }
});

test('the preview edge follows visible samples and settles on the final contour', () => {
  const trace = (grid, sweeping = true) => {
    const lines = [];
    crossings(grid, -110, (...line) => lines.push(line), sweeping);
    return lines;
  };
  const values = [-108, -116, -116, -116];
  const final = trace(values, false);
  assert.deepEqual(final, [[0.75, 0.5, 0.5, 0.75]]);
  for (const reduced of [false, true]) {
    const preview = new CoveragePreview(4, -110, reduced);
    const pixels = new Uint8ClampedArray(16);
    preview.append({ indices: [0, 1, 2, 3], values, completed: 4 }, 100);
    preview.pixels(pixels, 100);
    assert.deepEqual(trace(preview.visible), reduced ? final : [[1, 0.5, 0.5, 1]]);
    // Even the weak, transparent sample at the right moves the crossing.
    preview.pixels(pixels, 110);
    assert.equal(pixels[7], 0);
    assert.deepEqual(trace(preview.visible), reduced ? final : [[0.75, 0.5, 0.5, 1]]);
    preview.pixels(pixels, 140);
    assert.deepEqual(trace(preview.visible), final);
  }
  // Missing terrain stays a gap. Unrevealed corners cannot join islands.
  assert.deepEqual(trace([-108, -Infinity, NaN, -108]), []);
  assert.deepEqual(trace([-108, NaN, NaN, -108]), [[0.5, 1, 1, 0.5], [1.5, 1, 1, 1.5]]);
  assert.deepEqual(trace([NaN, -108, -108, NaN]), [[1, 0.5, 1.5, 1], [1, 1.5, 0.5, 1]]);
});
