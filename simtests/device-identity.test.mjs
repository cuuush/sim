import test from 'node:test';
import assert from 'node:assert/strict';
import { festivalScenarios, generate, movement, webDefaults } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { redistribute } from '../web/scenarios.mjs';
import { assignHardware, cardModels, fleet } from '../web/energy.mjs';
import { receivers, sensitivities } from '../web/receivers.mjs';
import { simulate } from '../web/network.mjs';
import { pulseFields } from '../web/pulse.mjs';

const c = { ...webDefaults, attendees: 10000, move: false, seed: 42 };

test('the initial mix reproduces the prior seeded assignment, including half-card rounding', () => {
  for (const users of [10, 17, 101, 250, 500, 501, 1000]) {
    const nodes = Array.from({ length: users }, () => ({}));
    assignHardware(nodes, users, c.seed);
    for (let x1Share = 0; x1Share <= 100; x1Share++) {
      const config = { ...c, users, x1Share };
      assert.deepEqual(cardModels(config, nodes), cardModels(config));
    }
  }
});

test('growing, shrinking and recasting a resized fleet keep the same radios on the same card', () => {
  const base = generate(c);
  const original = receivers(c, base.nodes);
  assert.equal(original.count, 250);
  assert.deepEqual(original.levels, receivers(c).levels);
  const models = new Map();
  let previous = base;
  for (const users of [500, 501, 800, 250, 300, 499, 500, 800]) {
    const config = { ...c, users };
    const current = grow(previous, config, null, users);
    const later = movement(current, { ...config, move: true, setMotion: 'change' }, 300);
    const other = redistribute(current, { ...config, ...festivalScenarios.day, scene: 'day' }, null, [0, 1]);
    const actual = receivers(config, current.nodes);
    assert.deepEqual(receivers(config, later.nodes).levels, actual.levels);
    assert.deepEqual(receivers(config, other.nodes).levels, actual.levels);
    for (const [i, p] of current.nodes.entries()) {
      if (p.beacon) {
        assert.equal(actual.model(i), 'Camp');
        assert.equal(p.deviceRank, undefined);
      } else if (models.has(p.radioId)) {
        assert.equal(actual.model(i), models.get(p.radioId));
      } else models.set(p.radioId, actual.model(i));
    }
    assert.equal(fleet(config, new Float64Array(users), 240, actual.isX1).newCount, actual.count);
    previous = current;
  }
});

test('battery, receiver thresholds and the map use the realized subset even if all retained radios are X1s', () => {
  const cfg = { ...c, users: 10, beacons: 0, hops: 0, probeAt: 10 };
  const base = generate({ ...c, beacons: 0 });
  const allX1 = base.nodes.filter(p => p.deviceRank <= 0.5).slice(0, cfg.users);
  const { nodes } = grow(base, c, null, cfg.users, allX1);
  const hardware = receivers(cfg, nodes);
  const spec = sensitivities(cfg, undefined, nodes);
  assert.equal(spec.count, cfg.users);
  assert.equal(spec.reference, hardware.x1);
  assert.equal(spec.label, 'X1');
  const loss = new Float32Array(nodes.length ** 2).fill(cfg.power + 127);
  const scans = [{ nodes, loss }];
  const r = simulate(cfg, scans, 0, -1, false, false, true);
  assert.equal(r.newCount, cfg.users);
  assert.equal(r.oldCount, 0);
  assert.equal(r.oldLife, null);
  assert.equal(r.trials[0].messageHits, cfg.users - 1);
  const pulse = pulseFields(cfg, scans, r.trials[0], [-127], 0, 0);
  assert.ok(pulse.margins[0].every(v => v > 0));
  assert.ok(pulse.raster[0] > 0);
  assert.equal(receivers({ ...cfg, x1Share: 0 }, nodes).count, 0);
  assert.equal(receivers({ ...cfg, x1Share: 100 }, nodes).count, cfg.users);
});
