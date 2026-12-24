import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../web/scene.mjs';
import { simulate } from '../web/network.mjs';
import { broadcastPreview, chain } from '../web/preview.mjs';
import { decodedPath } from '../web/pulse.mjs';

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
  for (const event of trial.events) assert.equal(event.parent, preview.parent[event.from]);
  for (const id of [4, 2, 1]) {
    const { at } = trial.forward[id];
    assert.deepEqual(decodedPath(trial.forward, id, at - 0.001), []);
    const legs = decodedPath(trial.forward, id, at);
    assert.deepEqual([0, ...legs.reverse().map((l) => l.to)], chain(preview, id));
  }
});
