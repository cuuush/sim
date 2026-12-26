import test from 'node:test';
import assert from 'node:assert/strict';
import { festivalDefaults, movement, stages, W } from '../web/scene.mjs';
import { densityOf, readSite, txPower } from '../web/rf.mjs';
import { geometryTag, packPaths, siteTag } from '../web/paths.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { pulsePositions } from '../web/pulse.mjs';

test('late broadcast and DM copies replay the same walking RF cache as Live and Timed', async (t) => {
  // A late request and a slow radio reliably leave real packets pending
  // across the 4:30 boundary, where paths switch from minute 4 to 5.
  const c = {
    ...festivalDefaults, seed: 1, users: 4, attendees: 4, beacons: 0, occupancy: 0,
    stage: 100, camp: 0, split: [100, 0, 0, 0, 0, 0, 0], move: true,
    traffic: 30, hops: 1, preset: 'LongSlow', probeAt: 239.95,
    gpsSeconds: 0, x1Share: 0, broadcastAck: true,
  };
  const nodes = Array.from({length: 4}, (_, i) => ({
    x: stages[0].x + i, y: stages[0].y, group: 0, person: i,
  }));
  const base = { nodes, people: Float32Array.from(nodes.flatMap(({x, y}) => [x, y])) };
  const buffer = new ArrayBuffer(W * W * 3), fine = new ArrayBuffer(W * W * 4);
  const site = readSite(buffer, fine);
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const frames = Array.from({ length: 11 }, (_, i) => movement(base, c, i * 60));
  const [paths, ...walkCache] = frames.map((pose, minute) => {
    // Give each signed test matrix an identifiable link budget.
    const loss = Float32Array.from({ length: 16 }, (_, i) => i % 5 ? 100 + minute : Infinity);
    site.density = densityOf(pose.people);
    return packPaths(geometryTag(site, c, pose.nodes), loss, c.users,
      new Float32Array(210 ** 2).fill(minute), txPower(c, pose.nodes[0]), 0).buffer;
  });
  const previous = globalThis.self;
  t.after(() => {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  });
  const messages = [];
  globalThis.self = {
    postMessage(message, transfer) {
      messages.push(structuredClone(message, { transfer }));
    },
  };
  await import('../web/engine.mjs?moving-worker');
  const request = (id, patch) => {
    messages.length = 0;
    self.onmessage({data: {id, key: 1, c, source: 0, friend: -1, frame: 4, ...patch}});
    const response = messages.at(-1);
    assert.equal(response.error, undefined);
    return response;
  };
  const first = request(1, { base, buffer, fine, paths, walkCache });
  assert.equal(messages.filter(m => m.step).length, 11);
  assert.equal(first.heat[0], 4);
  const marginChecks = [];
  for (const dm of [false, true]) {
    const id = dm ? 2 : 1;
    const packet = dm ? request(id, {friend: 1, dm}) : first;
    assert.equal(packet.result.load.series.length, 240);
    const trial = packet.result.trials[0];
    assert.ok(trial.events.some(e => e.snapshot > 4));
    const { fields } = request(id, { pulse: true, trial: 0 });
    for (const [i, e] of trial.events.entries()) {
      assert.equal(e.snapshot, Math.round((trial.at + e.t) / 60));
      assert.deepEqual(fields.positions[e.snapshot], pulsePositions(frames[e.snapshot].nodes));
      marginChecks.push([e.snapshot, e.from, fields.margins[i]]);
    }
  }
  for (const continuous of [true, false]) {
    const { traffic, motion } = request(continuous ? 3 : 4, {live: true, continuous, frame: 10});
    assert.equal(messages.length, 1, 'switching mode reused all path matrices');
    assert.equal(motion.length, 10);
    assert.deepEqual(motion.at(-1).nodes, frames[10].nodes);
    if (!continuous) assert.equal(traffic.load.series.length, 600);
    for (const [i, from, expected] of marginChecks)
      assert.deepEqual(traffic.load.margins[i].slice(4 * from, 4 * from + 4), expected);
  }
  const short = request(5, {c: {...c, burst: 25}, frame: 10, live: true});
  assert.deepEqual(short.direct, first.direct);
  assert.equal(short.traffic.load.series.length, 240);
  assert.equal(short.traffic.load.margins.length, 5);
  assert.equal(short.motion.length, 4);
  const again = request(6, {frame: 10});
  assert.equal(again.heat[0], 10);
  assert.deepEqual(messages.filter(m => m.step).map(m => m.step), [6, 7, 8, 9, 10, 11]);
});
