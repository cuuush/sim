import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData } from '../scripts/radio_audit.mjs';
import { relocate } from '../web/journeys.mjs';
import { openNetwork, simulate } from '../web/network.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { distribution, festivalScenarios, generate, interactiveDefaults, movement } from '../web/scene.mjs';
import { checkIns } from '../web/traffic-mix.mjs';

const config = (scene) => ({
  ...interactiveDefaults, ...festivalScenarios[scene], ...checkIns, scene, move: true, turnover: true,
});

for (const scene of ['day', 'night']) {
  test(`staggered ${scene} departures sample people once, with no jumps on replay`, () => {
    const c = config(scene);
    const base = generate(c);
    const original = base.people.slice();
    const atStages = distribution(c, false).slice(0, 7).reduce((a, b) => a + b, 0);
    const left = new Set();
    assert.equal(movement(base, c, 0), base);
    const four = movement(base, c, 240);
    for (const t of [60, 240, 600, 900, 1800]) {
      const { nodes, people } = movement(base, c, t);
      let departures = 0;
      for (let k = 0; k < people.length; k += 2) {
        if (people[k] !== original[k] || people[k + 1] !== original[k + 1]) {
          assert.ok(k / 2 < atStages);
          departures++;
        }
      }
      // The 4- and 10-minute views see prefixes of one 15-minute decision
      // window. No new decisions are sampled on the way to a destination.
      const expected = 0.2 * Math.min(1, t / 900);
      assert.ok(Math.abs(departures / atStages - expected) < 0.01);
      const previous = left.size;
      for (const [id, node] of nodes.entries()) {
        const before = base.nodes[id];
        if (before.beacon || before.group >= 7) assert.equal(node, before);
        if (before.beacon) continue;
        assert.equal(Math.fround(node.x), people[2 * node.person]);
        assert.equal(Math.fround(node.y), people[2 * node.person + 1]);
        if (node === before) assert.ok(!left.has(id));
        else left.add(id);
      }
      if (t === 1800) assert.equal(left.size, previous);
    }
    assert.ok(left.size > 0 && left.size < c.users / 4);
    assert.deepEqual(movement(base, c, 240), four);
    assert.deepEqual(base.people, original);
  });
}

test('handheld sampling and edits preserve the staggered crowd and Ranch exit keeps its full audience', () => {
  const c = config('night');
  const base = generate(c);
  const partial = movement(base, c, 600);
  const larger = { ...c, users: 800, seed: 8245, burst: 25 };
  assert.deepEqual(movement(generate(larger), larger, 600).people, partial.people);
  const leaving = partial.nodes.findIndex((p, i) => p !== base.nodes[i]);
  assert.ok(leaving >= 0);
  const pinned = base.nodes[leaving];
  relocate(base, leaving, { x: pinned.x, y: pinned.y }, 'Pinned');
  const edited = movement(base, c, 600);
  assert.equal(edited.nodes[leaving], pinned);
  assert.equal(edited.people[2 * pinned.person], Math.fround(pinned.x));
  assert.equal(edited.people[2 * pinned.person + 1], Math.fround(pinned.y));
  const ranch = { ...base, departingStage: 0 };
  assert.deepEqual(movement(ranch, c, 240), movement(ranch, { ...c, turnover: false }, 240));
});

test('partial motion changes physical links and Smart GPS with matched text demand in Timed and Live', () => {
  const c = {
    ...config('night'), users: 44, attendees: 5000, beacons: 2, squadShare: 100, forestPositions: false,
    omitProbes: true, loadMinutes: 10, collectText: true,
  };
  const site = siteData();
  const base = generate(c, site);
  const frames = (cfg) => Array.from({ length: cfg.move ? 11 : 1 }, (_, i) => {
    const { nodes, people } = movement(base, cfg, i * 60);
    const terrain = { ...site, density: densityOf(people) };
    return { nodes, terrain, loss: matrix(terrain, cfg, nodes) };
  });
  const timed = (cfg, scans = frames(cfg)) => simulate(cfg, scans, 0, -1, false, true);
  const scans = frames(c);
  scans[0].movementBase = base;
  // Even a path between two stationary radios can change as the crowd
  // density along it evolves.
  const n = base.nodes.length;
  const fixed = id => scans[10].nodes[id] === base.nodes[id];
  assert.ok(scans[10].loss.some((db, k) =>
    fixed(k % n) && fixed(Math.floor(k / n)) && db !== scans[0].loss[k]));
  const partial = timed(c, scans);
  const still = timed({ ...c, move: false, turnover: false });
  const full = timed({ ...c, turnover: false });
  const offers = (run) => run.load.messages.map(({ born, kind, from, to, bytes, recipientIds }) =>
    [born, kind, from, to, bytes, recipientIds]);
  assert.ok(offers(still).length);
  assert.deepEqual(offers(still), offers(partial));
  assert.deepEqual(offers(full), offers(partial));
  // This small matched layout has enough capacity for movement-triggered
  // position traffic. The ordering need not hold on a saturated channel.
  assert.ok(still.positionStartsInWindow < partial.positionStartsInWindow);
  assert.ok(partial.positionStartsInWindow < full.positionStartsInWindow);
  for (const cfg of [c, { ...c, loadMinutes: 4, burst: 25, burstWindow: 60 }]) {
    const waypoints = scans.slice(0, cfg.loadMinutes + 1);
    const reference = cfg === c ? partial : timed(cfg, waypoints);
    const live = openNetwork(cfg, waypoints);
    const rows = Array.from({ length: cfg.loadMinutes }, () => live.advance(60)).flat();
    assert.deepEqual(rows.map(r => r.row.tx), reference.load.series.map(r => r.tx));
    const later = live.advance(60).flatMap(r => r.transmissions);
    assert.ok(later.length > 0 && later.every(t => t.snapshot === cfg.loadMinutes));
  }
});
