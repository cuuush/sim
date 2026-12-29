import assert from 'node:assert/strict';
import test from 'node:test';
import { relocate } from '../web/journeys.mjs';
import { distribution, distance, festivalScenarios, generate, movement, webDefaults } from '../web/scene.mjs';
import { isSetMotion, mapWearerAt, routeMinutes, wearerAt } from '../web/set-motion.mjs';
import { obstructed, walkable } from '../web/venue-crowd.mjs';
import { radioPositions, TrafficLayer } from '../web/traffic-layer.mjs';

const config = scene => ({ ...webDefaults, ...festivalScenarios[scene], scene, move: true });
function departures(counts, base, frame) {
  let i = 0;
  return counts.map(n => {
    let moved = 0;
    for (let j = 0; j < n; j++, i += 2)
      if (base.people[i] !== frame.people[i] || base.people[i + 1] !== frame.people[i + 1]) moved++;
    return moved;
  });
}

for (const scene of ['day', 'night']) {
  test(`${scene} departures use each audience as the denominator, with an isolated Sherwood pulse`, () => {
    const c = config(scene), base = generate(c);
    const counts = distribution(c, false);
    const expected = counts.map((n, i) => i < 7 ? Math.round(n * 0.05) : 0);
    const ending = { ...c, setMotion: 'change' };
    assert.equal(movement(base, c, 0), base);
    const during = movement(base, c, 600);
    assert.deepEqual(departures(counts, base, during), expected);
    const middle = departures(counts, base, movement(base, c, 300));
    for (let i = 0; i < 7; i++) {
      assert.ok(middle[i] > 0 && middle[i] < expected[i], 'Spread starts across the whole window');
    }
    const pulse = movement(base, ending, 600);
    expected[1] = Math.round(counts[1] * 0.4);
    assert.deepEqual(departures(counts, base, pulse), expected);
    assert.deepEqual(pulse.people.slice(0, 2 * counts[0]), during.people.slice(0, 2 * counts[0]));
    const after = 2 * (counts[0] + counts[1]);
    assert.deepEqual(pulse.people.slice(after), during.people.slice(after));
    // Triangular departure window peaking at 90 s, ending at minute five.
    const progress = t => departures(counts, base, movement(base, ending, t))[1] / expected[1];
    assert.ok(Math.abs(progress(90) - 0.30) < 0.07);
    assert.ok(Math.abs(progress(180) - 0.77) < 0.07);
    assert.equal(progress(300), 1);
    assert.deepEqual(movement(base, c, 600), during, 'Switching modes and seeking is deterministic');
  });
}

test('changing departure share extends the same cohort and never changes other existing plans', () => {
  const c = { ...config('day'), attendees: 10000, setMotion: 'change', setStage: 0 };
  const base = generate(c);
  const initial = movement(base, c, 300);
  const larger = movement(base, { ...c, departShare: 100 }, 300);
  const still = movement(base, { ...c, moveShare: 0, departShare: 0 }, 300);
  assert.deepEqual(still, base);
  assert.ok(larger.nodes.some((p, i) => p !== base.nodes[i] && initial.nodes[i] === base.nodes[i]));
  initial.nodes.forEach((p, i) => {
    if (p !== base.nodes[i]) assert.deepEqual(p, larger.nodes[i]);
  });
  const resized = { ...c, users: 800, seed: 613, beacons: 1, messagesPerHour: 3000 };
  assert.deepEqual(movement(generate(resized), resized, 300).people, initial.people);
  const ranch = { ...base, departingStage: 0 };
  assert.equal(isSetMotion(ranch, c), true);
  assert.deepEqual(movement(ranch, c, 300), movement(ranch, { ...c, setMotion: 'all' }, 300));
});

test('real footways and floor approaches respect rotated structures and keep radios on their owners', () => {
  assert.equal(obstructed({ x: 1215, y: 312 }), false);
  assert.equal(obstructed({ x: 1271, y: 312 }), false);
  assert.equal(walkable(1215, 312, 1271, 312), false); // through Sherwood Court stage
  assert.equal(walkable(1215, 360, 1271, 360), false); // crosses the field-side stall row
  assert.equal(walkable(1215, 330, 1267, 330), true); // gap between the rail and first stall
  assert.equal(walkable(1215, 330, 1271, 330), false); // same path continued through the north fence
  const c = { ...config('night'), attendees: 10000, setMotion: 'change', departShare: 100, moveShare: 30 };
  const base = generate(c);
  let before = base;
  const targets = new Set();
  let changed = false;
  for (let t = 5; t <= 600; t += 5) {
    const frame = movement(base, c, t);
    for (let i = 0; i < frame.nodes.length; i++) {
      const p = frame.nodes[i];
      const at = wearerAt(base, c, i, t);
      assert.equal(p.x, at.x);
      assert.equal(p.y, at.y);
      if (p.beacon || p.group >= 7) {
        assert.equal(p, base.nodes[i]);
        continue;
      }
      if (p === base.nodes[i]) continue;
      if (p.group === 1 && p.name.startsWith('Walking')) targets.add(p.name);
      assert.ok(Math.abs(Math.hypot(p.fx, p.fy) - 1) < 1e-6);
      assert.equal(p.carry, base.nodes[i].carry);
      assert.equal(p.crewId, base.nodes[i].crewId);
      assert.equal(p.x, frame.people[p.person * 2]);
      assert.equal(p.y, frame.people[p.person * 2 + 1]);
      assert.ok(distance(before.nodes[i], p) <= 1.59 * 5 + 0.001);
      assert.equal(obstructed(p), false);
      const partial = wearerAt(base, c, i, t - 0.25);
      assert.ok(distance(partial, at) <= 1.59 * 0.25 + 0.001);
      if (distance(partial, at) > 0.1) changed = true;
    }
    before = frame;
  }
  assert.ok(changed);
  assert.ok(targets.size >= 4);
  const next = movement(base, c, 630);
  assert.ok(next.nodes.some((p,i) => distance(p, before.nodes[i]) > 0), 'Trips continue past minute ten');
  const arrival = routeMinutes(base, c) * 60;
  assert.deepEqual(movement(base, c, arrival), movement(base, c, arrival + 30), 'All walkers settle');
  const id = before.nodes.findIndex((p, i) => p !== base.nodes[i]);
  const owner = base.nodes[id];
  relocate(base, id, { x: 1199, y: 394 }, 'Pinned');
  const edited = movement(base, c, 300);
  assert.equal(edited.nodes[id], owner);
  assert.equal(wearerAt(base, c, id, 279.18), owner);
  assert.equal(edited.people[owner.person * 2], owner.x);
  assert.equal(edited.people[owner.person * 2 + 1], owner.y);
  assert.deepEqual(edited, movement(structuredClone(base), c, 300));
});

test('live map samples just the moving owners and holds corrected packet fields on the five-second RF clock', () => {
  const c = { ...config('night'), attendees: 10000, setMotion: 'change' };
  const base = generate(c);
  const frames = [base.nodes];
  const mapRoute = mapWearerAt(base, c);
  const load = { transmissions: [], margins: [] };
  // PulseLayer only allocates an empty scratch canvas on construction.
  const doc = globalThis.document;
  let layer;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => ({ createImageData: () => ({}) }) }) };
    layer = new TrafficLayer({ frames, load, wearerAt: mapRoute });
  } finally {
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
  assert.deepEqual(layer.movers, []);
  for (let minute = 1; minute <= 10; minute++) {
    const t = minute * 60;
    frames.push(structuredClone(movement(base, c, t).nodes));
    const xy = layer.sampleRadios(t, layer.xy);
    assert.deepEqual(xy, radioPositions(frames, t));
    assert.equal(layer.movers.length, frames[minute].filter((p, i) =>
      p.x !== frames[0][i].x || p.y !== frames[0][i].y).length);
    if (minute === 1) assert.ok(layer.movers.length > 0);
  }
  assert.ok(layer.movers.length > 0 && layer.movers.length < c.users);
  let beyondLinear = false;
  for (const t of [0, 89.125, 200, 373.5, 600, 99, 0]) {
    const xy = layer.sampleRadios(t, layer.xy);
    const linear = radioPositions(frames, t);
    for (let i = 0; i < base.nodes.length; i++) {
      const p = wearerAt(base, c, i, t);
      assert.equal(xy[i * 2], Math.fround(p.x));
      assert.equal(xy[i * 2 + 1], Math.fround(p.y));
      if (Math.abs(xy[i * 2] - linear[i * 2]) > 0.5) beyondLinear = true;
    }
  }
  assert.ok(beyondLinear);
  const from = layer.movers.find(i => distance(wearerAt(base, c, i, 260), frames[4][i]) > 1);
  const margins = new Int8Array(base.nodes.length).fill(-127);
  margins[0] = 10;
  load.transmissions.push({ from, snapshot: 4, walk: 260, margins }, { from, snapshot: 4, walk: 265, margins });
  const a = layer.tile(0);
  assert.equal(a.x, wearerAt(base, c, from, 260).x);
  assert.equal(a.y, wearerAt(base, c, from, 260).y);
  assert.ok(a.power.some(level => level === 10));
  assert.notEqual(layer.tile(1), a);
  frames.push(frames.at(-1));
  assert.equal(layer.tile(0), a);
  // The five-second bucket at a minute midpoint spans two density scans.
  load.transmissions.push({ from, snapshot: 4, walk: 270, margins }, { from, snapshot: 5, walk: 270, margins });
  assert.notEqual(layer.tile(2), layer.tile(3));
  assert.deepEqual(layer.xy, radioPositions(frames, 0));
});
