import test from 'node:test';
import assert from 'node:assert/strict';
import { WaveWindow } from '../web/wave-window.mjs';
import { PulseLayer, transmitterColors, atTime, footprint, waveTile } from '../web/pulse.mjs';

const events = [
  { from: 0, snapshot: 0, t: 0, end: 0.2 },
  { from: 1, snapshot: 0, t: 0.3, end: 0.5, wave: 1 },
  { from: 2, snapshot: 0, t: 0.3, end: 0.5, wave: 1 },
  { from: 0, snapshot: 0, t: 1, end: 1.2, retry: true },
  { from: 1, snapshot: 1, t: 36, end: 36.2, reply: true },
];
const trial = { events, snapshot: 0, end: 36.2 };
const populated = (value) => new Int8Array(900).fill(value);

test('the look-ahead queue handles simultaneous relays, ACKs and backwards seeks without altering airtime', () => {
  const sent = [];
  const window = new WaveWindow((list) => sent.push(list));
  window.seek(0.1, events, true);
  assert.deepEqual(sent[0], [
    { from: 1, snapshot: 0 },
    { from: 2, snapshot: 0 },
  ]);
  window.seek(0.11, events, true);
  assert.equal(sent.length, 1);
  window.seek(35, events);
  assert.deepEqual(sent.at(-1), [{ from: 1, snapshot: 1 }]);
  window.seek(0.4, events);
  assert.deepEqual(
    sent.at(-1).map((e) => e.from),
    [1, 2, 0],
  );
  const grid = populated(30);
  window.save({ ...events[1], grid });
  assert.equal(window.get(events[1]), grid);
  assert.equal(window.get(events[4]), undefined);
  window.reset();
  assert.deepEqual(sent.at(-1), []);
  assert.equal(window.get(events[1]), undefined);
  for (let i = 0; i < 70; i++) window.save({ from: i, snapshot: 0, grid });
  assert.equal(window.grids.size, 64);
  assert.equal(window.get(events[0]), undefined);
  assert.deepEqual(atTime(trial, 0.3).active, [1, 2]);
  assert.deepEqual(atTime(trial, 0.5).active, []);
  assert.equal(atTime({ ...trial, truncated: true, observationEnd: 170 }, 37).done, false);
});

test('interpolation preserves blocked sectors and empty samples; it never changes a receiver margin', () => {
  const g = populated(-127);
  const x = 14,
    y = 12;
  g[x + 30 * y] = 8;
  g[x + 30 * y + 1] = -10;
  const values = new Int8Array([-127, -8]);
  const tile = footprint([60, 60, 62, 60], values, undefined, 0, g);
  const origin = 7 * x + 3 + 210 * (7 * y + 3);
  assert.equal(tile.power[tile.indices.indexOf(origin)], 8);
  assert.equal(tile.indices.indexOf(origin + 7), -1);
  assert.equal(tile.indices.indexOf(origin + 29), -1);
  assert.deepEqual([...values], [-127, -8]);
});

test('the moving crest and fading edge respect holes, unsampled gaps and the current sweep radius', () => {
  // Two covered islands due east, separated by a large shadow. The full
  // raster marks that shadow weak. The sparse relay tile has no samples there.
  const near = 100 * 210 + 10,
    far = near + 90;
  const grid = new Int8Array(210 * 210).fill(-1);
  grid[near] = grid[far] = 10;
  const sparse = { indices: [near, far], power: [10, 10], alpha: [255, 255] };
  const arcs = [];
  const ctx = {
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    drawImage() {},
    stroke() {},
    arc(x, y, radius) {
      arcs.push(radius);
    },
  };
  for (const samples of [{ power: grid }, sparse]) {
    const tile = waveTile(samples, 64, 864);
    const layer = Object.assign(Object.create(PulseLayer.prototype), {
      trial: { events: [{ from: 0, t: 0, end: 1 }] },
      fields: {},
      pass: 0,
      colors: transmitterColors(events),
      image: { data: new Uint8ClampedArray(210 * 210 * 4) },
      ctx: { putImageData() {} },
      tile: () => tile,
    });
    const sweep = (t) => {
      arcs.length = 0;
      layer.paint(ctx, t < 1 ? [0] : [], t, 0, 0, 1680, 1680, 1680, t < 1 ? [] : [{ index: 0, level: 1 }]);
      return [...arcs];
    };
    assert.ok(sweep(0.1).includes(80));
    assert.deepEqual(sweep(0.5), []);
    assert.deepEqual(sweep(0.9), []);
    assert.ok(sweep(1).includes(800));
  }
});

test('each active radio paints strength and an outline in its own color, including overlapping relays and a retry', () => {
  const colors = transmitterColors(events);
  assert.equal(new Set([...colors.values()].map((v) => v.hex)).size, 3);
  const grids = new WaveWindow(() => {});
  const xy = new Float32Array([900, 900, 540, 900, 1260, 900]);
  const image = { data: new Uint8ClampedArray(210 * 210 * 4) };
  const fields = { positions: [xy, xy], margins: events.map(() => new Int8Array([12, 8, 2])) };
  const layer = Object.assign(Object.create(PulseLayer.prototype), {
    colors,
    fields,
    trial,
    grids,
    image,
    tiles: new Map(),
    tileBytes: 0,
    pass: 0,
    ctx: { putImageData() {} },
  });
  const outlines = [];
  const ctx = {
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    arc() {},
    moveTo() {},
    drawImage() {},
    stroke() {
      outlines.push(this.strokeStyle.slice(0, 7));
    },
  };
  function paint(t) {
    outlines.length = 0;
    layer.paint(ctx, atTime(trial, t).active, t, 0, 0, 420);
    return image.data.filter((v, i) => i % 4 === 3 && v > 0).length;
  }
  const fallback = paint(0.4);
  for (const e of events) grids.save({ ...e, grid: populated(12) });
  const early = paint(0.34);
  assert.ok(early > fallback);
  assert.ok(paint(0.42) > early);
  assert.deepEqual([...new Set(outlines)], [colors.get(1).hex, colors.get(2).hex]);
  for (const [time, id] of [
    [0.1, 0],
    [1.1, 0],
    [36.1, 1],
  ]) {
    assert.ok(paint(time) > 0);
    assert.deepEqual([...new Set(outlines)], [colors.get(id).hex]);
  }
  layer.paint(ctx, [], 0.6, 0, 0, 420);
  assert.deepEqual(atTime(trial, 0.6).active, []);
  // A spent signal can leave a visible trace without making a radio
  // transmit for longer or crediting another decode.
  const trail = (level) => {
    outlines.length = 0;
    layer.paint(ctx, [], 0.6, 0, 0, 420, 420, 420, [{ index: 1, level }]);
    return image.data.reduce((sum, v, i) => sum + (i % 4 === 3 ? v : 0), 0);
  };
  layer.overview = { highlight: -1 };
  const bright = trail(1);
  assert.ok(bright > 0 && outlines.length);
  const fading = trail(0.35);
  assert.ok(fading > 0 && fading < bright);
  layer.overview.highlight = 2;
  assert.equal(trail(1), 0);
  assert.deepEqual(outlines, []);
  layer.overview.highlight = 1;
  assert.equal(trail(1), bright);
  assert.deepEqual(atTime(trial, 0.6).active, []);
});
