import test from 'node:test';
import assert from 'node:assert/strict';
import { footprint, PulseLayer, waveTile } from '../web/pulse.mjs';
import { TrafficLayer } from '../web/traffic-layer.mjs';

function drawField(tile, time, x, y, z, w, h) {
  const image = { data: new Uint8ClampedArray(4 * 210 * 210) };
  let uploads = 0, arcs = 0;
  const layer = Object.assign(Object.create(PulseLayer.prototype), {
    trial: { events: [{ from: 0, t: 0, end: 1, wave: 1 }] },
    fields: {},
    pass: 0,
    image,
    ctx: { putImageData() { uploads++; } },
    tile: () => tile,
  });
  layer.paint({
    drawImage() {}, save() {}, restore() {}, beginPath() {}, setLineDash() {}, moveTo() {}, stroke() {},
    arc() { arcs++; },
  }, [0], time, x, y, 1680 * z, w, h);
  return { data: image.data, uploads, arcs };
}

test('ordered wave samples keep every supported cell, shadow, strength, crest and sweep during camera movement', () => {
  const grid = Int8Array.from({ length: 900 }, (_, i) => i % 11 ? (i * 3) % 40 - 14 : -127);
  const points = [62, 72, 1300, 420, 961, 969, 1680, 1710];
  const values = [-21, 16, 25, -3];
  const sparse = waveTile(footprint(points, values, undefined, 0, grid), 971, 932);
  const ordered = waveTile(footprint(points, values, undefined, 0, grid, true), 971, 932);
  assert.equal(ordered.ordered, true);
  assert.equal(ordered.indices.length, sparse.indices.length);
  assert.deepEqual(ordered.coverage, sparse.coverage);
  assert.deepEqual(ordered.reach, sparse.reach);
  assert.equal(ordered.radius, sparse.radius);
  for (let i = 1; i < ordered.indices.length; i++) assert.ok(ordered.indices[i] > ordered.indices[i - 1]);
  for (const [cx, cy, z] of [[870, 897, 0.27], [900, 920, 2], [961, 969, 15], [1680, 1710, 32]]) {
    for (const t of [0.09, 0.62, 0.95]) {
      const viewport = [t, 195 - z * (cx - 60), 422 - z * (cy - 60), z, 390, 844];
      assert.deepEqual(drawField(ordered, ...viewport), drawField(sparse, ...viewport));
    }
  }
});

test('a crest from a distant radio still crosses the viewport and empty sweeps avoid an upload', () => {
  const tile = waveTile({ power: new Int8Array(210 * 210).fill(5) }, 100, 100);
  // Transmitter projects to (-100, 50), so a 140 px radius reaches the view.
  const draw = (r) => drawField(tile, r / tile.radius, -140, 10, 1, 100, 100);
  assert.equal(draw(20).uploads, 0);
  assert.equal(draw(20).arcs, 0);
  assert.ok(draw(140).arcs > 0);
  assert.equal(draw(240).arcs, 0);
  assert.equal(draw(240).uploads, 1);
});

test('a short relay edge stays outlined while the opposite sector is still sweeping', () => {
  const center = 100 * 210 + 105;
  const tile = waveTile({ indices: [center - 10, center + 90], power: [10, 10] }, 904, 864);
  // Pan a 100 px window between samples 80 units west and 720 east.
  // At intermediate phases the traveling crest is over empty terrain.
  const draw = (phase, dx) => drawField(tile, phase, 50 - 844 - dx, 50 - 804, 1, 100, 100);
  assert.equal(draw(0.05, -80).arcs, 0);
  for (const phase of [0.2, 0.5, 0.75, 0.95]) {
    assert.ok(draw(phase, -80).arcs > 0);
    assert.equal(draw(phase, 0).arcs, 0);
    assert.equal(draw(phase, 720).arcs, 0);
  }
  assert.ok(draw(1, 720).arcs > 0);
});

test('moving crowd reuse stops before a pixel of displacement, outside the crop, on rewind and at gesture end', () => {
  const a = Float32Array.of(900, 900, 890, 899);
  const b = Float32Array.of(900, 900, 914, 931); // 40 units per minute
  const layer = Object.assign(Object.create(TrafficLayer.prototype), { people: [a, b] });
  const frames = [], copies = [];
  const figures = {
    margin: 10,
    begin(ctx, z, height, scene, c, n, width) {
      this.lastBatch = { canvas: { width, height }, opacity: 1 };
      frames.push([]);
    },
    add(id, x, y, ax, ay) { frames.at(-1).push([id, ax, ay]); },
    finish() {},
  };
  const map = { figures, gesturing: true, cx: 900, cy: 900, zoom: 12, w: 400, h: 800 };
  const ctx = { save() {}, restore() {}, translate() {}, drawImage(...args) { copies.push(args); } };
  function draw(t) {
    layer.time = t;
    layer.crowd(ctx, (x) => 200 + (x - map.cx) * map.zoom, (y) => 400 + (y - map.cy) * map.zoom,
      map.zoom, 400, 800, map);
  }
  draw(0);
  map.cx++;
  draw(0.12); // fastest walker moved 0.96 px
  assert.equal(frames.length, 1);
  assert.equal(copies.length, 1);
  const [, left, top, width, height] = copies[0];
  assert.equal(left + width / 2, 188);
  assert.equal(top + height / 2, 400);
  draw(0.13);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[1][1], [1, 890 + (24 * 0.13) / 60, 899 + (32 * 0.13) / 60]);
  draw(0);
  assert.equal(frames.length, 3);
  map.cx += 6;
  draw(0.01);
  assert.equal(frames.length, 4);
  figures.lastBatch = null;
  draw(0.02);
  assert.equal(frames.length, 5);
  map.gesturing = false;
  draw(0.03);
  assert.equal(frames.length, 6);
});

test('stage-scale playback refreshes both crowd layers as people walk without a gesture', () => {
  const frames = [], copies = [], uploads = [];
  const layer = Object.assign(Object.create(TrafficLayer.prototype), {
    people: [Float32Array.of(900, 900), Float32Array.of(960, 900), Float32Array.of(960, 960)],
    grid: { canvas: {}, putImageData() { uploads.push(layer.time); } },
    im: { data: new Uint8ClampedArray(840 * 840 * 4) },
  });
  const figures = {
    margin: 8,
    begin(ctx, z, height, scene, c, n, width) {
      this.lastBatch = { canvas: { width, height }, opacity: 1 };
    },
    add(id, x, y, ax, ay) { frames.push([ax, ay]); },
    finish() {},
  };
  const map = { figures, gesturing: false, c: { crowdSeed: 1 }, cx: 930, cy: 900, zoom: 4, w: 400, h: 800 };
  const ctx = {
    save() {}, restore() {}, translate() {},
    drawImage(image) { if (image !== layer.grid.canvas) copies.push(layer.time); },
  };
  function draw(t) {
    layer.time = t;
    layer.crowd(ctx, x => 200 + (x - map.cx) * 4, y => 400 + (y - map.cy) * 4, 4, 400, 800, map);
  }
  // One map unit per second. Refresh after one cumulative CSS pixel.
  for (const t of [0, 0.1, 0.2, 0.25, 0.3, 1, 60, 61, 0]) draw(t);
  assert.deepEqual(copies, [0.1, 0.2, 0.3]);
  assert.deepEqual(uploads, [0, 0.25, 1, 60, 61, 0]);
  assert.deepEqual(frames, [[900, 900], [900.25, 900], [901, 900], [960, 900], [960, 901], [900, 900]]);
});
