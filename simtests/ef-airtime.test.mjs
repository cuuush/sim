import test from 'node:test';
import assert from 'node:assert/strict';
import { broadcastStudy } from '../scripts/ef_airtime.mjs';
import { interactiveDefaults } from '../web/scene.mjs';
import { auditLoad, simulate } from '../web/network.mjs';
import { positionClock } from '../web/position.mjs';

const cfg = { ...interactiveDefaults, users: 12, beacons: 1 };
const byte = id => id % 255 + 1;

function queued({ id = 1, to = -1, opaque = true, retry = false, minQueue = 1, singleAtQueue = 0 } = {}) {
  const study = broadcastStudy(cfg, { minQueue, singleAtQueue });
  const p = { from: 0, limit: 3, to };
  const queue = [{ p, wave: 2, opaque }];
  study.queued(queue, queue[0], id, 2, byte, retry);
  const hear = (from, wave = 2) => study.repeat(queue, p, id, from, wave, byte, true);
  return { study, queue, hear };
}

test('only two additional distinct adequate forwards can suppress an enrolled opaque broadcast', () => {
  const { hear, study } = queued();
  for (const id of [255, 256, 257, 3, 3, 258]) assert.equal(hear(id), false);
  assert.equal(hear(4, 3), false); // fewer hops left
  assert.equal(hear(5, 1), true);
  assert.equal(study.stats.suppressed, 1);
  for (const options of [{ to: 9 }, { opaque: false }, { retry: true }, { id: cfg.users }]) {
    const other = queued(options);
    for (const id of [3, 4, 5]) assert.equal(other.hear(id), false);
  }
});

test('an origin retry disarms the pending entry and a guard checks current occupancy', () => {
  const retry = queued();
  for (const [from, wave] of [[3, 2], [0, 0], [4, 2], [5, 2]]) assert.equal(retry.hear(from, wave), false);
  const { hear, queue } = queued({ minQueue: 4 });
  assert.equal(hear(3), false);
  assert.equal(hear(4), false);
  queue.push({}, {}, {});
  assert.equal(hear(3), false);
  assert.equal(hear(4), true);
  assert.throws(() => broadcastStudy(cfg, { minQueue: 17 }), /depth/);
});

test('a hidden group member can lose its sole bridge, even after two good final-hop repeats', () => {
  // 0 sends to 4. Radios 0–3 can all hear each other, but only 3 reaches 4.
  const c = {
    ...cfg, users: 5, beacons: 0, hops: 1, seed: 5, attendees: 20, gpsSeconds: 0,
    forestPositions: false, privatePositionShare: 0, messagesPerHour: 0,
    probeAt: 5, probeGroup: [4], collectText: true, broadcastAck: false,
  };
  const nodes = Array.from({ length: 5 }, (_, i) => ({
    x: 500 + i, y: 500, group: 0, person: i, beacon: false, nodeNum: 100 + i,
  }));
  const loss = Float32Array.from({ length: 25 }, (_, k) => {
    const i = k % 5, j = Math.floor(k / 5);
    return i === j || ((i === 4 || j === 4) && i + j !== 7) ? Infinity : 95;
  });
  const scans = [{ nodes, loss }];
  const result = experiment => auditLoad(c, scans, { experiment }, 0).trials[0];
  const baseline = result();
  const early = { cancelOpaque: true };
  const oneCopy = auditLoad(c, scans, early, 0).trials[0];
  assert.deepEqual(oneCopy.events.map(e => e.from), [0, 2]);
  assert.equal(early.cancelled, 2);
  assert.equal(oneCopy.messageHits, 0);
  const experiment = broadcastStudy(c);
  const cut = result(experiment);
  const guarded = result(broadcastStudy(c, { minQueue: 4 }));
  assert.equal(baseline.messageHits, 1);
  assert.deepEqual(baseline.events.map(e => e.from), [0, 2, 1, 3]);
  assert.equal(cut.messageHits, 0);
  assert.equal(experiment.stats.lastHop, 1);
  assert.deepEqual(cut.events.map(e => e.from), [0, 2, 1]);
  assert.equal(guarded.messageHits, 1);
  assert.equal(result(broadcastStudy(c, { minQueue: 2, singleAtQueue: 8 })).messageHits, 1);
  const optIn = simulate({ ...c, efExperiment: true }, scans, 0, -1, false, true).trials[0];
  assert.deepEqual(optIn.events.map(e => e.from), cut.events.map(e => e.from));
  assert.equal(optIn.messageHits, 0);
  const stock = enabled => simulate({ ...c, firmware: 'stock', efExperiment: enabled }, scans, 0, -1, false, true);
  assert.deepEqual(stock(true).trials, stock(false).trials);
  // Even attaching the experimental object to a saved configuration cannot
  // activate it through the simulator's public entry point.
  assert.equal(simulate({ ...c, experiment }, scans, 0, -1, false, true).trials[0].messageHits, 1);
});

test('deferring a fresh location fix leaves the latest sample available to the normal poll', () => {
  const calls = [];
  const clock = positionClock({ ...cfg, forestPositions: false }, {
    squad: true, scale: 1, initial: { x: 500, y: 500 }, primaryPhase: 0, copyPhase: 0,
    send(t, kind) { calls.push([t, kind, clock.point.x]); return true; }, gate() {},
  });
  clock.fix(300, { x: 800, y: 500 }, true);
  clock.tick(305, 15);
  clock.fix(310, { x: 900, y: 500 }, true);
  assert.deepEqual(calls, []);
  clock.tick(315, 14.999);
  assert.deepEqual(calls, [[315, 'privateFix', 900]]);
});

test('the one-repeat experiment needs a fresh adequate witness and local pressure at receipt', () => {
  const loaded = (depth, singleAtQueue = 8) => {
    const run = queued({ minQueue: 2, singleAtQueue });
    while (run.queue.length < depth) run.queue.push({});
    return run;
  };
  const alone = loaded(1);
  assert.equal(alone.hear(3), false);
  assert.equal(alone.hear(4), false);
  const waiting = loaded(7);
  assert.equal(waiting.hear(3), false);
  waiting.queue.push({});
  assert.equal(waiting.hear(258), false); // same low byte as 3
  assert.equal(waiting.hear(4), true);
  assert.equal(waiting.study.stats.single ?? 0, 0);
  const pressure = loaded(8);
  assert.equal(pressure.hear(2), false);
  assert.equal(pressure.hear(4, 3), false);
  assert.equal(pressure.hear(4, 2), true);
  assert.equal(pressure.study.stats.single, 1);
  const disabled = loaded(16, 0);
  assert.equal(disabled.hear(3), false);
  assert.equal(disabled.hear(4), true);
  for (const n of [-1, 1, 7.5, 17]) assert.throws(() => loaded(1, n), /threshold/);
});
