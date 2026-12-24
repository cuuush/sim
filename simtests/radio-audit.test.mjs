import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData, trace, topLeft, edges } from '../scripts/radio_audit.mjs';
import { simulateOpaque } from '../scripts/radio_opaque.mjs';
import { simulate } from '../web/network.mjs';
import { matrix, modem, pathLoss, densityOf, freeSpace, wavelength } from '../web/rf.mjs';
import { probeSize, ackFrame } from '../web/frames.mjs';
import { festivalDefaults as c } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';

test('audit controls match unmodified radio matrix, including reverse entries and a sliced square', () => {
  const site = siteData();
  const { config, base, source, friend } = setup(c, 'back40', site);
  const terrain = { ...site, density: densityOf(base.people) };
  const nodes = [base.nodes[source], base.nodes[friend], base.nodes[101], ...base.nodes.slice(config.users)];
  const { matrix: cases } = trace(terrain, config, nodes);
  assert.deepEqual(cases.published, matrix(terrain, config, nodes));
  assert.deepEqual(topLeft(cases.published, nodes.length, 3), matrix(terrain, config, nodes.slice(0, 3)));
  const samples = [];
  const d = pathLoss(terrain, config, nodes[0], nodes[1], samples);
  assert.ok(Math.abs(d.loss - pathLoss(terrain, config, nodes[1], nodes[0])) < 1e-8);
  const g = edges(d, samples);
  assert.ok(g.angle > 0 && g.peak > 0 && g.single >= 0);
  assert.ok(
    Math.abs(d.loss - (d.fs + d.bounce + d.terrain + d.vehicle + d.forest + d.crowd + d.body - d.gain)) <
      1e-7,
  );
  assert.equal(probeSize(config, true), 75);
  assert.equal(ackFrame(), 39);
});

test('1 km free space, Fresnel radius and packet durations have independent numerical references', () => {
  assert.ok(Math.abs(freeSpace(1000) - 91.676205) < 1e-5);
  assert.ok(Math.abs(Math.sqrt(wavelength * 250) - 9.050442) < 1e-5);
  for (const [preset, scale] of [
    ['MediumFast', 1],
    ['MediumTurbo', 0.5],
  ]) {
    const r = modem({ ...c, preset });
    assert.ok(Math.abs(r.air(75) - 0.231936 * scale) < 1e-12);
    assert.ok(Math.abs(r.air(39) - 0.150016 * scale) < 1e-12);
  }
});

test('the experimental DM forwarding rule preserves the broadcast control and the destination on the last hop', () => {
  const config = { ...c, users: 4, beacons: 0, hops: 2, seed: 42 };
  const nodes = Array.from({ length: 4 }, (_, i) => ({ x: i + 500, y: 800 }));
  const loss = new Float32Array(16).fill(200);
  for (let i = 0; i < 3; i++) loss[i * 4 + i + 1] = loss[(i + 1) * 4 + i] = 110;
  const args = [config, [{ nodes, loss }], 0, 3];
  const run = (fn, dm) => fn(...args, dm, false, true);
  assert.deepEqual(run(simulate, false), run(simulateOpaque, false));
  const dm = run(simulateOpaque, true);
  assert.equal(dm.delivered, 8);
  for (const t of dm.trials)
    assert.deepEqual(
      t.route.map((x) => x.to),
      [1, 2, 3],
    );
});

test('a duplicate in a triangle cancels readable flooding but preserves a queued opaque DM', () => {
  const config = { ...c, users: 4, beacons: 0, hops: 2, seed: 42 };
  const nodes = Array.from({ length: 4 }, (_, i) => ({ x: i + 500, y: 800 }));
  const loss = new Float32Array(16).fill(200);
  for (const [i, j, attenuation] of [
    [0, 1, 95],
    [0, 2, 141],
    [1, 2, 90],
    [1, 3, 100],
  ])
    loss[i * 4 + j] = loss[j * 4 + i] = attenuation;
  const run = (fn) => fn(config, [{ nodes, loss }], 0, 3, true, false, true);
  const old = run(simulate),
    changed = run(simulateOpaque);
  const lost = old.trials.filter((t) => t.forward[1].reason === 'suppressed' && !t.route.length);
  assert.ok(lost.length > 0);
  assert.ok(changed.delivered > old.delivered);
});
