import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { loadMonitor } from '../web/load.mjs';
import { listeners } from '../web/monitors.mjs';
import { simulate } from '../web/network.mjs';
import { densityOf, modem, normalAt, pathLoss, shadowSlots } from '../web/rf.mjs';
import { festivalDefaults, generate, movement, stages } from '../web/scene.mjs';

const c = { ...festivalDefaults, move: true, preset: 'MediumFast' };
const site = siteData(),
  base = generate(c, site);
function frame(t) {
  const { nodes, people } = movement(base, c, t);
  return { nodes, terrain: { ...site, density: densityOf(people) } };
}

test('a moving Observatory link uses the frame start and rechecks sensitivity on modem changes', () => {
  const from = 69;
  const a = frame(0),
    b = frame(60),
    mid = frame(30),
    late = frame(45);
  // Independently trace the same card to the Observatory. It is too weak at 30 s
  // and clears only MediumFast at both 45 and 60 s.
  const shadow = c.shadow * normalAt(c.seed + 108009, shadowSlots(a.nodes)[from] * 4 + 1);
  const level = ({ nodes, terrain }) => c.power - pathLoss(terrain, c, nodes[from], stages[4]) - shadow;
  const turbo = { ...c, preset: 'MediumTurbo' };
  assert.ok(level(mid) < modem(c).threshold);
  for (const f of [late, b]) assert.ok(level(f) >= modem(c).threshold && level(f) < modem(turbo).threshold);
  const scans = [{ ...a, movementBase: base }, b];
  for (const [radio, audible] of [
    [c, true],
    [turbo, false],
    [c, true],
  ]) {
    const gauges = listeners(radio, scans, modem(radio).threshold);
    const i = gauges.points.findIndex((p) => p.name === 'The Observatory');
    assert.equal(gauges.heard(1, from, 30)[i], false);
    assert.equal(gauges.heard(1, from, 37.49)[i], false);
    assert.equal(gauges.heard(1, from, 37.5)[i], audible);
    assert.equal(gauges.heard(1, from, 60)[i], audible);
    const load = loadMonitor(c.users, 61, gauges);
    load.start(30, 30.3, 0, 30, from, 'text', 1);
    load.start(45, 45.3, 0, 45, from, 'text', 1);
    const { busy } = load.finish().monitors[i];
    assert.equal(busy[30], 0);
    assert.equal(busy[45], audible ? 0.5 : 0);
  }
});

test('listener refinement leaves transmission and reception timing on the minute matrices intact', () => {
  const config = { ...c, users: 3, beacons: 0, hops: 1 };
  const select = (nodes) => [nodes[4], nodes[9], nodes[16]];
  const subset = { ...base, nodes: select(base.nodes) };
  const scans = [0, 60, 120, 180, 240].map((t) => {
    const { nodes, terrain } = frame(t);
    return { nodes: select(nodes), terrain, loss: new Float32Array(9).fill(100) };
  });
  const run = (frames) => simulate(config, frames, 0, -1, false, true, true);
  const original = run(scans);
  const refined = run([{ ...scans[0], movementBase: subset }, ...scans.slice(1)]);
  assert.deepEqual(refined.load.transmissions, original.load.transmissions);
  assert.deepEqual(refined.trials, original.trials);
  assert.notDeepEqual(refined.load.monitors, original.load.monitors);
});

test('new senders after a preset change match fresh moving crowd and heading traces', () => {
  const scans = [{ ...frame(0), movementBase: base }, frame(60)];
  const times = [15, 30, 45];
  const cold = listeners(c, scans, modem(c).threshold);
  for (const t of times) cold.heard(Math.round(t / 60), 0, t);
  const radio = { ...c, preset: 'MediumTurbo' };
  const fresh = (time) => listeners(radio, [frame(time)], modem(radio).threshold);
  const warm = listeners(radio, scans, modem(radio).threshold);
  for (const t of times) {
    const exact = fresh(t);
    for (const from of [1, 4, 16, 87, 149, 289, 372, 458, 501]) {
      assert.deepEqual(warm.heard(Math.round(t / 60), from, t), exact.heard(0, from));
    }
  }
});

test('recycled airtime bins preserve overlap, warm-up and in-flight tails across whole minutes', () => {
  const live = loadMonitor(1, 240, { points: [{ name: 'Venue' }], heard: () => [true] });
  const reference = loadMonitor(1, 240);
  let end = -60;
  for (let i = 0; i < 600; i++) {
    const t = -60 + i / 2,
      finish = t + (i % 17 ? 0.25 : 2.75);
    live.start(t, finish, 0, t, 0, 'text', 0);
    if (finish <= end) continue;
    for (const m of [live, reference]) m.occupancy(0, Math.max(t, end), finish);
    end = finish;
  }
  const actual = live.finish(),
    expected = reference.finish();
  assert.equal(actual.initial.busy, expected.initial.busy);
  assert.deepEqual(
    actual.series.map((row) => row.busy),
    expected.series.map((row) => row.busy),
  );
  assert.deepEqual(
    actual.monitors[0].busy,
    Float32Array.from(expected.series, (row) => row.busy),
  );
});
