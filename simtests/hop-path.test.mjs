import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../web/scene.mjs';
import { simulate } from '../web/network.mjs';
import { broadcastPreview, chain, firstPath } from '../web/preview.mjs';
import { deliveryBreakdown } from '../web/delivery.mjs';
import { decodedPath, pulseFields } from '../web/pulse.mjs';
import { replayPlan } from '../web/replay.mjs';

test('strong RF coverage under overlapping transmissions never creates a false delivery', () => {
  const c = { ...defaults, users: 4, beacons: 0, hops: 1, traffic: 0, seed: 12, x1Share: 0 };
  const nodes = Array.from({ length: 4 }, (_, i) => ({ x: 500 + i, y: 990 }));
  const loss = Float32Array.from([
    Infinity,
    190,
    145,
    145,
    190,
    Infinity,
    100,
    100,
    145,
    100,
    Infinity,
    190,
    145,
    100,
    190,
    Infinity,
  ]);
  const scans = [{ nodes, loss }];
  const trial = simulate(c, scans, 0, 1, false, true).trials[0];
  const { margins } = pulseFields(c, scans, trial, null, 0, 0);
  assert.ok(margins[1][1] > 0 && margins[2][1] > 0);
  assert.equal(trial.forward[1].reason, 'collision');
  assert.deepEqual(chain(broadcastPreview(trial, 0, c.users), 1), []);
  assert.deepEqual(decodedPath(trial, 1, trial.end), []);
  assert.deepEqual(deliveryBreakdown(trial, [1], 0, nodes).misses, [1]);
  const plan = replayPlan({ trial, users: c.users, audience: [1], source: 0 });
  assert.equal(plan.at(trial.end).received, 0);
  assert.deepEqual(plan.missedIds, [1]);
});

test('a quiet broadcast and its timed map path follow the same first decode through a camp beacon', () => {
  const c = { ...defaults, users: 4, beacons: 1, seed: 12, hops: 2, traffic: 0, x1Share: 0 };
  const n = c.users + c.beacons;
  const nodes = Array.from({ length: n }, (_, i) => ({ x: 560 + 5 * i, y: 970, beacon: i >= c.users }));
  const loss = new Float32Array(n * n).fill(200);
  for (let i = 0; i < n; i++) loss[i * n + i] = Infinity;
  for (const [i, j] of [
    [0, 4],
    [4, 2],
    [2, 1],
  ])
    loss[i * n + j] = loss[j * n + i] = 100;
  const trial = simulate(c, [{ nodes, loss }], 0, -1, false, false, true).trials[0];
  const preview = broadcastPreview(trial, 0, c.users);
  assert.deepEqual([...preview.depth], [0, 3, 2, -1, 1]);
  assert.deepEqual(chain(preview, 1), [0, 4, 2, 1]);
  assert.deepEqual(chain(preview, 3), []);
  assert.equal(preview.reached, 2);
  assert.deepEqual(chain(preview, 0), [0]);
  for (const id of [4, 2, 1]) {
    const { at } = trial.forward[id];
    assert.deepEqual(decodedPath(trial, id, at - 0.001), []);
    const legs = decodedPath(trial, id, at);
    assert.deepEqual([0, ...legs.map((l) => l.to)], chain(preview, id));
  }
});

test('preview, delivery and replay follow the actual copy through camp after a different first decode', () => {
  // Radio 4 first hears an exhausted packet via radios 1 and 2. Only the
  // later copy via camp radio 5 can be forwarded to the recipient, radio 3.
  const c = { ...defaults, users: 5, beacons: 1, beaconPower: 20, seed: 42, hops: 2, traffic: 0 };
  const nodes = Array.from({ length: 6 }, (_, i) => ({ x: i + 600, y: 990, beacon: i === 5 }));
  const loss = new Float32Array(36).fill(190);
  for (let k = 0; k < 6; k++) loss[k * 7] = Infinity;
  for (const [i, j, d] of [
    [0, 1, 145],
    [1, 2, 145],
    [2, 4, 145],
    [0, 5, 90],
    [5, 4, 100],
    [4, 3, 100],
  ]) {
    loss[i * 6 + j] = loss[j * 6 + i] = d;
  }
  const run = (config, dm = false) =>
    simulate({ ...c, ...config }, [{ nodes, loss }], 0, dm ? 3 : -1, dm, false, true).trials[0];

  for (const t of [run({ probeGroup: [3] }), run({}, true)]) {
    const preview = broadcastPreview(t, 0, c.users);
    assert.deepEqual(chain(preview, 4), [0, 1, 2, 4]);
    assert.deepEqual(chain(preview, 3), [0, 5, 4, 3]);
    assert.equal(preview.depth[4], 3);
    assert.equal(preview.depth[3], 3);
    assert.deepEqual(firstPath(t, 3), chain(preview, 3));
    assert.deepEqual(deliveryBreakdown(t, [3], 0, nodes).viaCamp, [3]);
    assert.deepEqual(deliveryBreakdown(t, [4], 0, nodes).viaCamp, []);
    const at = t.forward[3].at;
    assert.deepEqual(
      decodedPath(t, 3, at).map((leg) => leg.from),
      [0, 5, 4],
    );
    assert.deepEqual(decodedPath(t, 3, at - 0.001), []);
    assert.deepEqual(decodedPath(t, 0, at, true), []);
    assert.deepEqual(decodedPath(t, 0, t.end, true), t.reply);
    assert.deepEqual(firstPath(t, 0, true), t.backward ? [3, 4, 5, 0] : []);
  }
  const broadcast = run({});
  assert.equal(broadcast.forward[4].reason, 'hopLimit');
  assert.deepEqual(chain(broadcastPreview(broadcast, 0, c.users), 3), []);
  assert.deepEqual(decodedPath(broadcast, 3, broadcast.end), []);
  assert.deepEqual(deliveryBreakdown(broadcast, [3], 0, nodes).misses, [3]);
});
