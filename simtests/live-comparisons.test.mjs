import assert from 'node:assert/strict';
import test from 'node:test';
import { benchmarkAt, controlledStudy, quietTrial } from '../web/benchmark.mjs';
import { reachCard } from '../web/decisions.mjs';
import { inboundStudy } from '../web/inbound.mjs';
import { simulate } from '../web/network.mjs';
import { planStudy, scorePlan } from '../web/planning.mjs';
import { webDefaults } from '../web/scene.mjs';

// A sender loses one listener and gains another after each minute.
// The session began stationary. Walk was then started and paused.
const nodes = Array.from({ length: 4 }, (_, i) => ({ x: 200 + i, y: 200, name: 'Stage' }));
const route = [1, 2, 3].map(id => {
  const loss = new Float32Array(16).fill(190);
  loss[id] = loss[4 * id] = 80;
  return { nodes, loss };
});
const c = { ...webDefaults, users: 4, beacons: 0, probeAt: 777, messagesPerHour: 100 };
const options = { c, source: 0, friend: -1, dm: false, frame: 2, audience: [] };
const initial = [route[0]];
const loaded = (walk, walking) => ({
  trials: [{ at: 777, live: { walk, walking, routeEnd: 120 } }],
});

test('a replayed live message describes the last send, not a guarantee about a future one', () => {
  const preview = { source: 0, depth: [0, 1, -1, -1], trial: loaded(60, true).trials[0] };
  assert.match(reachCard(preview, c.users, []), /Preview · 1\/3/);
  assert.match(reachCard(preview, c.users, [], true), /Last · 1\/3/);
});

test('a quiet comparison follows the live walk clock even after four minutes and across pauses', () => {
  const frozen = quietTrial(options, initial, loaded(60, false), route);
  assert.ok(frozen.events.every(tx => tx.snapshot === 1));
  assert.equal(frozen.forward[2].receivedTx, 0);
  assert.equal(frozen.forward[1].receivedTx, -1);
  // The first transmission occurs after at least a channel scan. A walk
  // starting just before the frame boundary can therefore switch paths.
  const moving = quietTrial(options, initial, loaded(89.9999, true), route);
  assert.equal(moving.events[0].snapshot, 2);
  assert.equal(moving.forward[3].receivedTx, 0);
  const paused = quietTrial(options, initial, loaded(89.9999, false), route);
  assert.equal(paused.events[0].snapshot, 1);
  assert.equal(paused.forward[3].receivedTx, -1);
});

test('all comparison rows use a matching fresh run and the displayed waypoint', () => {
  const forecast = loaded(120, false);
  const { data, scans, baseline } = controlledStudy(options, initial, forecast, route);
  assert.equal(data.frame, 0);
  assert.equal(data.c.probeAt, benchmarkAt);
  assert.equal(scans.length, 1);
  assert.equal(scans[0], route[2]);
  assert.equal(baseline.trials.length, 1);
  const rows = [...planStudy(data, scans, baseline)];
  for (const { current, hops = c.hops, preset = c.preset, ...metrics } of rows) {
    const control = simulate({ ...c, preset, hops, probeAt: benchmarkAt }, [route[2]]);
    assert.deepEqual(metrics, scorePlan(control, [1, 2, 3]));
  }
  assert.equal(options.frame, 2);
  assert.equal(c.probeAt, 777);
  assert.equal(forecast.trials[0].live.walk, 120);
  assert.equal(controlledStudy(options, initial, baseline).baseline, baseline);
});

test('the reverse DM scan uses the live waypoint even if the initial map did not move', () => {
  const { data, scans } = controlledStudy({ ...options, inbound: true }, initial, loaded(120, false), route);
  const rows = [...inboundStudy(data, scans)].flatMap(row => row.results);
  assert.deepEqual(rows.filter(row => row.direct).map(row => row.sender), [3]);
});
