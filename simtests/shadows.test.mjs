import test from 'node:test';
import assert from 'node:assert/strict';
import { festivalDefaults as c, generate, movement, random, W } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { geometryTag, snapshot } from '../web/paths.mjs';
import { matrix, normalAt, pathLoss, shadowNormal, shadowSlots } from '../web/rf.mjs';

test('all published 500+5 pair draws survive resizing, with distinct slots for all new radios', () => {
  const base = generate(c);
  const larger = grow(base, c, null, 800);
  const slots = shadowSlots(base.nodes);
  const after = shadowSlots(larger.nodes);
  assert.equal(new Set(after).size, 805);
  assert.deepEqual(after.slice(0, 500).concat(after.slice(800)), slots);
  const rng = random(c.seed + 17031);
  for (let i = 1; i < slots.length; i++)
    for (let j = 0; j < i; j++) {
      const legacy = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
      assert.equal(shadowNormal(c.seed, slots[i], slots[j]), legacy);
      assert.equal(shadowNormal(c.seed, slots[j], slots[i]), legacy);
    }
  assert.notEqual(normalAt(c.seed, 100), normalAt(c.seed + 1, 100));
  assert.deepEqual(shadowSlots(movement(larger, { ...c, users: 800 }, 180).nodes), after);
});

test('nonconsecutive slider stops, edits and reordering keep each returning owner’s original slot', () => {
  const config = { ...c, attendees: 8000 };
  let base = generate(config);
  const seen = new Map();
  const inspect = () => {
    const slots = shadowSlots(base.nodes);
    assert.equal(new Set(slots).size, base.nodes.length);
    for (const [i, p] of base.nodes.entries()) {
      const key = p.beacon ? 'mast' + p.radioId : p.person;
      if (seen.has(key)) assert.equal(slots[i], seen.get(key));
      seen.set(key, slots[i]);
    }
    assert.equal(new Set(seen.values()).size, seen.size);
  };
  inspect();
  base.nodes[499].moved = true;
  for (const users of [800, 60, 615, 140, 645, 100, 500]) {
    base = grow(base, config, null, users);
    inspect();
    base.nodes.reverse();
    inspect();
  }
});

test('subsets, a proposed beacon, and an anonymous fixture retain disjoint radio identities', () => {
  const cards = [{ radioId: 502 }, { radioId: 0 }, {}];
  const masts = [
    { beacon: true, radioId: 1 },
    { beacon: true, radioId: 0 },
  ];
  const proposed = { beacon: true };
  assert.deepEqual(shadowSlots([...cards, ...masts, proposed]), [522, 0, 1, 501, 500, 502]);
  assert.deepEqual(shadowSlots([proposed, ...masts]), [502, 501, 500]);
  assert.deepEqual(shadowSlots([{ person: 5 }, { person: 4 }]), [5, 4]);
});

test('reordered pair budgets stay bit-identical and a changed identity invalidates cache reuse', () => {
  const terrain = {
    tag: [0, 0, 0],
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const config = { ...c, users: 3, beacons: 1 };
  const nodes = [501, 4, 138, 2].map((radioId, i) => ({ radioId, x: 220 + i, y: 350 + i, beacon: i === 3 }));
  const first = snapshot(terrain, config, nodes);
  const perm = [3, 1, 0, 2];
  const ordered = matrix(
    terrain,
    config,
    perm.map((i) => nodes[i]),
  );
  for (const [i, a] of perm.entries())
    for (const [j, b] of perm.entries()) assert.equal(ordered[i * 4 + j], first.loss[a * 4 + b]);
  const swapped = nodes.map((p) => ({ ...p }));
  swapped[1].radioId = 45;
  assert.notEqual(geometryTag(terrain, config, swapped), first.tag);
  const next = snapshot(terrain, config, swapped, first);
  assert.deepEqual(next.loss, matrix(terrain, config, swapped));
  assert.notEqual(next.loss[1], first.loss[1]);
  assert.equal(next.loss[2], first.loss[2]);
});

test('an edited, added or removed mast reuses only matching paths, even after an in-place drag', () => {
  const terrain = {
    tag: [0, 0, 0],
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
  };
  const config = { ...c, users: 3, beacons: 3 };
  const nodes = [...Array(6)].map((_, i) => ({
    radioId: i % 3,
    x: 200 + 7 * i,
    y: 300 + 9 * i,
    beacon: i >= 3,
  }));
  let before = snapshot(terrain, config, nodes);
  const check = (settings = config) => {
    const scan = snapshot(terrain, settings, nodes, before);
    assert.deepEqual(scan.loss, matrix(terrain, settings, nodes));
    before = scan;
  };
  nodes[4].x += 80;
  check();
  nodes[3].radioHeight = 5;
  check();
  check({ ...config, mast: 2.4 });
  check({ ...config, beaconGain: 0 });
  check();
  [nodes[3], nodes[4]] = [nodes[4], nodes[3]];
  check();
  const removed = nodes.pop();
  check({ ...config, beacons: 2 });
  nodes.push({ ...removed, x: 330 });
  check();
  nodes[5].radioId = 10;
  check();
});

test('optimized terrain-only and full-profile traces produce identical link terms', () => {
  const terrain = {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W).fill(6),
    density: new Float32Array(W * W).fill(0.35),
    cars: new Uint8Array(16 * W * W),
  };
  // Earlier terrain obstruction, then another ridge and intervening roofs.
  const from = { x: 100, y: 100, person: 8 };
  const to = { x: 200, y: 100, person: 5 };
  terrain.ground[20 * W + 28] = 4;
  terrain.ground[20 * W + 54] = 3;
  terrain.cars.fill(19, 80 * 4 * W + 120, 80 * 4 * W + 130);
  for (const [a, b] of [
    [from, to],
    [to, from],
  ]) {
    const quick = {},
      full = {},
      profile = [];
    const reference = pathLoss(terrain, c, a, b, profile, full);
    assert.ok(reference.blocked && reference.roofs > 0 && reference.forest > 0 && reference.crowd > 0);
    assert.equal(pathLoss(terrain, c, a, b, null, quick), reference.loss);
    assert.deepEqual(quick, full);
  }
});
