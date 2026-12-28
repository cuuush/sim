import test from 'node:test';
import assert from 'node:assert/strict';
import { People, facing, figureOpacity, figureSize, paintPopulation } from '../web/people.mjs';
import { CrowdRaster } from '../web/crowd-raster.mjs';
import { looks } from '../web/attendee-art.mjs';
import { interactiveDefaults as config } from '../web/scene.mjs';

const ctx = { save() {}, restore() {}, globalAlpha: 1 };
const scene = {
  people: new Float32Array([1220, 720, 1223, 730, 1200, 723]),
  nodes: [{ person: 0, carry: 1, fx: 1, fy: 0 }, { person: 1, carry: 2, fx: -1, fy: 0 }],
};

function render() {
  const figures = new People();
  const draws = [];
  figures.wardrobe = {
    paint(ctx, code, x, y, size) { draws.push({ code, x, y, size }); },
  };
  function frame(ids, zoom, selected) {
    draws.length = 0;
    figures.begin(ctx, zoom, 850.5, scene, config);
    for (const i of ids) {
      const x = scene.people[i * 2], y = scene.people[i * 2 + 1];
      figures.add(i, x - 1190, y, x, y);
    }
    figures.finish(selected);
    return draws.slice();
  }
  return { figures, frame, draws };
}

test('festival figures retain identity across detail levels and draw in depth order without moving any radio', () => {
  const { frame } = render();
  const before = structuredClone(scene);
  const close = frame([1, 2, 0], 140);
  const far = frame([2, 0, 1], 4);
  assert.deepEqual(close.map((p) => p.y), [720, 723, 730]);
  assert.deepEqual(close.map((p) => p.code), far.map((p) => p.code));
  assert.ok(close.every((p, i) => p.size > far[i].size && p.code < looks * 24));
  assert.notEqual(close[0].code % 4, 1); // backpack
  assert.equal(close[2].code % 4, 1); // pocket
  assert.deepEqual(frame([0, 1, 2], 140, 0).map((p) => p.y), [723, 730, 720]);
  assert.deepEqual(frame([1, 2], 140, 0), close.slice(1));
  assert.ok(figureSize(50, 2) < figureSize(50, 0));
  assert.deepEqual(scene, before);
});

test('walking direction, pose and identity survive a rewind and changing frame sizes', () => {
  const { figures, draws } = render();
  const sample = (fraction, count) => {
    figures.begin(ctx, 40, 852, scene, config, count);
    figures.add(0, 100, 200, 1220, 720, -4, 1, fraction);
    figures.finish();
    return draws.pop();
  };
  const a = sample(0.1, 3);
  const b = sample(0.4, 1);
  assert.equal(a.code % looks, b.code % looks);
  assert.equal(Math.floor(a.code / looks) % 6, facing(-4, 1));
  assert.ok(Math.floor(a.code / looks) >= 12);
  assert.equal(figures.next.length, 1);
  assert.deepEqual(sample(0.1, 3), a);
  figures.release();
  assert.equal(figures.scene, null);
  assert.deepEqual(sample(0.1, 3), a);
});

test('a bounded stage image reuses the same world anchors and invalidates after changes', () => {
  const { figures, draws } = render();
  const original = globalThis.document;
  const target = { ...ctx, setTransform() {}, clearRect() {} };
  const copies = [];
  const image = { getContext: () => target };
  const map = {
    ctx: { drawImage: (_, ...geometry) => copies.push(geometry) },
    scene, c: config, cx: 1220, cy: 720, zoom: 10, w: 390, h: 844, ratio: 2,
    peopleTiles: new Map([[19 + 32 * 11, [0, 2, 4]]]),
  };
  try {
    globalThis.document = { createElement: () => image };
    figures.stationary(map);
    assert.equal(draws.length, 3);
    assert.ok(image.width * image.height * 4 <= 6 * 1024 * 1024);
    map.cx += 2;
    map.zoom = 10.5;
    figures.stationary(map);
    assert.equal(draws.length, 3);
    const [left, top, width, height] = copies.at(-1);
    assert.equal(left + width / 2, 195 - 21);
    assert.equal(top + height / 2, 422);
    map.scene = structuredClone(scene);
    figures.stationary(map);
    assert.equal(draws.length, 6);
    map.cx += 100;
    figures.stationary(map);
    assert.equal(draws.length, 6);
    assert.equal(figures.tile.cx, map.cx);
    figures.release();
    assert.equal(image.width, 0);
    assert.equal(figures.tile, null);
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

test('the crowd fades continuously between overview and individual symbols', () => {
  assert.equal(figureOpacity(0.3), 0);
  assert.equal(figureOpacity(3.125), 0.5);
  assert.equal(figureOpacity(5), 1);
  assert.equal(figureOpacity(32), 1);
  for (let z = 1; z < 10; z += 0.05) {
    const change = figureOpacity(z) - figureOpacity(z - 0.05);
    assert.ok(change >= 0 && change < 0.02);
  }
});

test('an overview tracks real people through movement, preserves audience colors and clears old positions', () => {
  const size = 840, grid = { data: new Uint8ClampedArray(size * size * 4) };
  const g = {
    createImageData(width, height) {
      assert.equal(width, size);
      assert.equal(height, size);
      return grid;
    },
    putImageData(image, x, y) {
      assert.equal(image, grid);
      assert.equal(x, 0);
      assert.equal(y, 0);
    },
  };
  const pixel = (x, y) => {
    const k = 4 * (x + y * size);
    return [...grid.data.subarray(k, k + 4)];
  };
  // At 3 metres/pixel the first two share a pixel and the third is
  // crossing the floor. Sampling beyond the edge must not wrap a row.
  const start = Float32Array.of(64, 64, 65, 65, 80, 80, 1740, 60);
  const end = Float32Array.of(64, 64, 65, 65, 100, 80, 1740, 60);
  const before = start.slice();
  const opts = { seed: 42, colorAt: i => i < 4 ? 0x85e9d6 : null };
  paintPopulation(g, start, size, opts);
  const shirt = pixel(10, 10), cluster = pixel(2, 2);
  assert.deepEqual(cluster.slice(0, 3), [0x85, 0xe9, 0xd6]);
  assert.ok(cluster[3] > shirt[3] && shirt[3] > 0);
  assert.equal(pixel(0, 1)[3], 0);
  paintPopulation(g, start, size, { ...opts, next: end, fraction: 0.5, buffer: grid });
  assert.deepEqual(pixel(2, 2), cluster);
  assert.deepEqual(pixel(15, 10), shirt);
  assert.equal(pixel(10, 10)[3], 0);
  assert.equal(pixel(20, 10)[3], 0);
  assert.deepEqual(start, before);
});

test('the compact layer crops at every screen edge and respects direction, pose and transparent pixels', () => {
  const raster = Object.create(CrowdRaster.prototype);
  const cell = 8, stride = cell * looks;
  const pixels = new Uint32Array(stride * 6 * cell);
  raster.levels = { [cell]: pixels };
  raster.data = { width: 6, height: 6 };
  raster.buffer = new Uint32Array(36);
  const layer = [...raster.buffer];
  // The fifth costume facing left in two different poses.
  const code = 4 + 3 * looks, start = 3 * cell * stride + 4 * cell;
  for (let row = 0; row < cell; row++) pixels.fill(1, start + row * stride, start + row * stride + cell);
  pixels[start + 4 * stride + 4] = 0;
  for (const [x, y] of [[0, 0], [6, 6], [0, 6], [6, 0]]) {
    raster.paint(null, code + (x ? 12 * looks : 0), x, y, cell);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++)
      if (i >= x - 4 && i < x + 4 && j >= y - 4 && j < y + 4 && (i !== x || j !== y)) layer[6 * j + i] = 1;
    assert.deepEqual([...raster.buffer], layer);
  }
  raster.paint(null, 0, 3, 3, cell);
  assert.deepEqual([...raster.buffer], layer);
  assert.equal(raster.start(2000, 1000), false);
  assert.equal(raster.buffer, null);
});

test('one load across releases, compact artwork still works when the close-up image fails', async () => {
  const original = globalThis.Image;
  const requests = [], draws = [];
  try {
    globalThis.Image = class {
      set src(url) {
        requests.push(url);
        if (url.endsWith('/crowd.webp')) {
          this.naturalWidth = looks * 20;
          this.naturalHeight = 120;
          this.onload();
        } else this.onerror();
      }
    };
    const people = new People();
    let paints = 0;
    const redraw = () => paints++;
    await Promise.all([people.load(redraw), people.load(redraw)]);
    people.release();
    await people.load(redraw);
    assert.equal(paints, 1);
    assert.equal(requests.length, 2);
    people.wardrobe.paint({ drawImage: (...args) => draws.push(args) }, looks * 15 + 2, 80, 65, 100);
    assert.deepEqual(draws[0].slice(1), [40, 60, 20, 20, 30, 15, 100, 100]);
  } finally {
    if (original === undefined) delete globalThis.Image;
    else globalThis.Image = original;
  }
});
