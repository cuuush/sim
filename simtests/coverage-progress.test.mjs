import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, LOW, HIGH, W } from '../web/scene.mjs';
import { densityOf, field, readSite } from '../web/rf.mjs';
import { vehicles } from '../web/vehicles.mjs';

const side = 210;
const center = (i) => LOW + ((i + 0.5) * (HIGH - LOW)) / side;

// Exercise real worker messages, including transfer and cancellation between
// time slices. A new ID can mean a new sender or the same unchanged RF field.
test('progressive coverage sends measured samples outward and retains the complete field for reuse', async (t) => {
  const c = { ...defaults, users: 2, beacons: 0, attendees: 2, occupancy: 0 };
  const nodes = [
    { person: 0, x: 430.25, y: 1080 },
    { person: 1, x: 1091.5, y: 800.25 },
  ];
  const people = Float32Array.from(nodes.flatMap((p) => [p.x, p.y]));
  const buffer = new ArrayBuffer(W * W * 3), fine = new ArrayBuffer(W * W * 4);
  const site = readSite(buffer, fine);
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.density = densityOf(people);
  const original = globalThis.self;
  t.after(() => {
    if (original === undefined) delete globalThis.self;
    else globalThis.self = original;
  });
  const sent = [], timers = [];
  globalThis.self = {
    postMessage(msg, transfer) {
      sent.push(structuredClone(msg, { transfer }));
    },
  };
  await import('../web/engine.mjs?coverage-progress');
  t.mock.method(globalThis, 'setTimeout', (cb) => timers.push(cb));
  function select(id, source, extra = {}) {
    const data = { c, id, source, isolated: true, frame: 0, friend: -1, key: 1, ...extra };
    self.onmessage({ data: structuredClone(data) });
    assert.ok(sent.at(-1).quiet, sent.at(-1).error);
  }
  function firstPatch() {
    while (timers.length && !sent.at(-1).heatProgress) timers.shift()();
    const patch = sent.at(-1).heatProgress;
    assert.ok(patch && patch.completed > 0 && patch.completed < patch.total);
    return patch;
  }
  select(1, 0, { buffer, fine, base: { nodes, people } });
  firstPatch();
  // A new sender cancels all upcoming slices from sender 0.
  const cutoff = sent.length;
  select(2, 1);
  const prefix = firstPatch();
  assert.ok(sent.slice(cutoff).every((m) => m.id === 2));
  const start = sent.length;
  select(3, 1);
  const repeated = firstPatch();
  assert.deepEqual(repeated.indices.slice(0, prefix.completed), prefix.indices);
  assert.deepEqual(repeated.values.slice(0, prefix.completed), prefix.values);
  while (timers.length) timers.shift()();
  const restored = new Float32Array(side * side);
  const seen = new Set();
  let radius = -1;
  for (const { id, heatProgress: p } of sent.slice(start)) {
    assert.equal(id, 3);
    if (!p) continue;
    assert.ok(p.indices instanceof Uint16Array && p.values instanceof Float32Array);
    assert.equal(p.indices.length, p.values.length);
    assert.equal(p.total, restored.length);
    for (const [i, k] of p.indices.entries()) {
      const x = center(k % side), y = center(Math.floor(k / side));
      const distance = Math.sqrt((x - nodes[1].x) ** 2 + (y - nodes[1].y) ** 2);
      assert.ok(k < restored.length && distance >= radius);
      radius = distance;
      seen.add(k);
      restored[k] = p.values[i];
    }
    assert.equal(radius, p.radius);
    assert.equal(seen.size, p.completed);
  }
  assert.equal(seen.size, restored.length);
  assert.deepEqual(sent.at(-1).heatReady, restored);
  // Check dispersed cells against the original RF path solver independently.
  const expected = new Float32Array(restored.length);
  for (let k = 0; k < expected.length; k += 97) {
    const row = Math.floor(k / side), col = k % side;
    field(site, c, nodes[1], side, expected, row, row + 1, col, col + 1);
    assert.equal(restored[k], expected[k]);
  }
  select(4, 1);
  assert.deepEqual(sent.at(-1).heat, restored);
  assert.equal(timers.length, 0);
});
