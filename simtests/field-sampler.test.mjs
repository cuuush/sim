import { sensitivities } from '../web/receivers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampler } from '../web/field-sampler.mjs';
import { defaults, W } from '../web/scene.mjs';
import { field } from '../web/rf.mjs';
import { marginCode } from '../web/pulse.mjs';

const ground = new Float32Array(W * W);
const clear = { ground, trees: new Uint8Array(W * W), density: new Float32Array(W * W) };
const woods = {
  ground,
  trees: new Uint8Array(W * W).fill(14),
  density: new Float32Array(W * W).fill(0.1),
  cars: new Uint8Array(16 * W * W),
};
// Cover the first sample and all possible standing positions beside it.
for (let row = 48; row < 65; row++) woods.cars.fill(16, row * 4 * W + 48, row * 4 * W + 65);
const scans = [
  {
    terrain: clear,
    nodes: [
      { x: 900, y: 811 },
      { x: 600, y: 1010, beacon: true },
    ],
  },
  {
    terrain: woods,
    nodes: [
      { x: 970, y: 815 },
      { x: 600, y: 1010, beacon: true },
    ],
  },
];
const a = { from: 0, snapshot: 0 },
  b = { from: 0, snapshot: 1 },
  mast = { from: 1, snapshot: 0 };

// Force one row per slice so cancellation and preemption are deterministic
// regardless of machine speed. There should never be two pending timers.
function worker(t, oneRow = true, progressive = false) {
  let now = 0;
  const timers = new Set(),
    sent = [];
  t.mock.method(performance, 'now', () => (now += oneRow ? 20 : 0));
  t.mock.method(globalThis, 'setTimeout', (fn) => {
    assert.equal(timers.size, 0);
    timers.add(fn);
    return fn;
  });
  t.mock.method(globalThis, 'clearTimeout', (fn) => timers.delete(fn));
  function advance(count) {
    for (let i = 0; i < count; i++) {
      const [fn] = timers;
      assert.ok(timers.delete(fn), 'expected a pending sample');
      fn();
    }
  }
  const request = sampler(
    (msg) => sent.push(structuredClone(msg, { transfer: [msg.grid.buffer] })),
    progressive,
  );
  return { request, sent, timers, advance };
}

test('every relay gets a local field before any whole-site pass, with identical path values', (t) => {
  const { request, sent, advance, timers } = worker(t, true, true);
  request(scans, defaults, 13, [a, mast, b]);
  advance(3);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((row) => row.local));
  advance(90);
  assert.equal(sent.length, 6);
  for (let i = 0; i < 3; i++) {
    const patch = sent[i],
      full = sent[i + 3];
    assert.equal(patch.from, full.from);
    assert.equal(patch.snapshot, full.snapshot);
    assert.equal(patch.grid.filter((v) => v !== -127).length, 121);
    for (let j = 0; j < patch.grid.length; j++) {
      if (patch.grid[j] !== -127) assert.equal(patch.grid[j], full.grid[j]);
    }
  }
  assert.equal(timers.size, 0);
});

test('sampling follows priority, resumes saved rows and matches the canonical field at both waypoints', (t) => {
  const { request, sent, timers, advance } = worker(t);
  request(scans, defaults, 1, [a, mast, a]);
  advance(5);
  request(scans, defaults, 1, [b, b, a, mast]);
  advance(29);
  assert.equal(sent.length, 0);
  advance(1);
  assert.equal(sent[0].snapshot, 1);
  advance(25);
  assert.equal(sent.length, 2);
  advance(30);
  assert.equal(timers.size, 0);
  assert.equal(sent[0].grid[0], -127);
  const threshold = sensitivities(defaults).reference;
  for (const [i, { from, snapshot }] of [b, a, mast].entries()) {
    const { terrain, nodes } = scans[snapshot];
    const power = field(terrain, defaults, nodes[from], 30);
    const grid = Int8Array.from(power, (value) => marginCode(value - threshold));
    assert.deepEqual(sent[i], { id: 1, from, snapshot, grid });
  }
  request(scans, defaults, 1, [mast, a, b]);
  assert.equal(timers.size, 0);
});

test('seeking, cancellation and version changes drop stale jobs without leaking old samples', (t) => {
  const { request, timers, sent, advance } = worker(t);
  request(scans, defaults, 1, [a, b]);
  advance(7);
  request(scans, defaults, 1, [mast]);
  advance(1);
  request(null, null, 1, []);
  assert.equal(timers.size, 0);
  request(scans, defaults, 1, [b, a]);
  advance(35);
  const config = { ...defaults, extraNoise: 10 };
  request(scans, config, 2, [b]);
  advance(30);
  assert.equal(timers.size, 0);
  assert.deepEqual(
    sent.map(({ id, snapshot }) => [id, snapshot]),
    [
      [1, 1],
      [2, 1],
    ],
  );
  assert.notDeepEqual(sent[0].grid, sent[1].grid);
});

test('the last 64 completed grids stay suppressed in send order, matching the player cache', (t) => {
  const { request, sent, advance, timers } = worker(t, false);
  const nodes = Array.from({ length: 65 }, (_, i) => ({ x: 900 + i, y: 800 }));
  const list = nodes.map((_, from) => ({ from, snapshot: 0 }));
  const ask = (items) => request([{ terrain: clear, nodes }], defaults, 3, items);
  ask(list.slice(0, 64));
  advance(64);
  ask([list[0], list[64]]);
  advance(1);
  ask(list.slice(1));
  assert.equal(timers.size, 0);
  ask([list[0]]);
  advance(1);
  assert.deepEqual(
    sent.slice(63).map((msg) => msg.from),
    [63, 64, 0],
  );
});
