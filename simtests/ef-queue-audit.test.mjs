import assert from 'node:assert/strict';
import test from 'node:test';
import { firmwareConfig } from '../web/firmware.mjs';
import { simulate } from '../web/network.mjs';
import { interactiveDefaults } from '../web/scene.mjs';

// 0 sends a DM, 1 replies, and 0 acknowledges that reply. Radio 2 is
// another listener with the same low address byte as 1. The receipt is
// addressed by full node number and request ID, never by a relay byte.
function exchange(firmware, hidden) {
  const c = {
    ...firmwareConfig(interactiveDefaults, firmware),
    users: 3, beacons: 0, seed: 42, hops: 3, probeAt: 5,
  };
  const nodes = [100, 101, 357].map((nodeNum, person) => ({
    nodeNum, person, x: 500 + person, y: 500, group: 0,
  }));
  const loss = new Float32Array(9).fill(95);
  loss[0] = loss[4] = loss[8] = Infinity;
  if (hidden) loss[2] = loss[6] = Infinity;
  return simulate(c, [{ nodes, loss }], 0, 1, true, true, true);
}

for (const firmware of ['ef27', 'stock']) {
  test(firmware + ' zero-hop receipt withdraws an overheard ACK still queued at a neighbor', () => {
    const { load, trials: [trial] } = exchange(firmware, false);
    assert.deepEqual(load.transmissions.map((e) => [e.kind, e.from, e.wave]), [
      ['probe', 0, 0], ['reply', 1, 0], ['receipt', 0, 0],
    ]);
    assert.equal(trial.forward[2].reason, 'answered');
    assert.equal(trial.backward[2].reason, 'answered');
    assert.equal(trial.backward[2].tx, -1);
    assert.equal(trial.queueStats.waiting, 0);
  });

  test(firmware + ' a relay outside receipt range still forwards the ACK', () => {
    const { load, trials: [trial] } = exchange(firmware, true);
    assert.deepEqual(load.transmissions.map((e) => [e.kind, e.from, e.wave]), [
      ['probe', 0, 0], ['reply', 1, 0], ['receipt', 0, 0], ['reply', 2, 1],
    ]);
    assert.equal(trial.backward[2].reason, 'forwarded');
    assert.equal(trial.queueStats.waiting, 0);
  });
}
