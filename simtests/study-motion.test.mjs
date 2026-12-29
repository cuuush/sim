import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData } from '../scripts/radio_audit.mjs';
import { movingLinks } from '../web/moving-links.mjs';
import { simulate } from '../web/network.mjs';
import { optimizePlacement, placementCoverage } from '../web/optimization.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { planStudy, scorePlan, siteCandidate } from '../web/planning.mjs';
import { densityOf, matrix, radioAtPose } from '../web/rf.mjs';
import { generate, movement, webDefaults } from '../web/scene.mjs';
import { adjustLinks, outcome, raiseRadios, sensitivity } from '../web/sensitivity.mjs';

const site = siteData();
site.tag = siteTag(site);
// Reduced power exposes differences between the actual walker and the nearest
// minute pose. Put the original beacon far from the venue to allow improvement.
const c = {
  ...webDefaults, users: 22, beacons: 1, attendees: 3000, power: 8, beaconPower: 8,
  move: true, setMotion: 'change', departShare: 100, moveShare: 100, probeAt: 150,
};
const base = generate(c, site);
Object.assign(base.nodes[c.users], siteCandidate(site, { x: 185, y: 837 }));
const frames = Array.from({ length: 6 }, (_, i) => {
  const { nodes, people } = movement(base, c, 60 * i);
  return snapshot({ ...site, density: densityOf(people) }, c, nodes);
});
frames[0].movementBase = base;
const now = movement(base, c, c.probeAt).nodes;
const source = now.findIndex((p, i) => p.x !== frames[3].nodes[i].x);
const targets = Array.from({ length: c.users }, (_, i) => i).filter(i => i !== source);
const args = { c, source, friend: -1, dm: false, isolated: false, audience: [], frame: 3 };
const run = (settings, scans) => simulate(settings, scans, source, -1, false, false, false);
const baseline = run(c, frames);
// The 4-minute experiment plus its 60 s drain must not eagerly trace the rest of a long walk.
const tail = {
  get nodes() { assert.fail('loaded an unused waypoint'); },
  get terrain() { assert.fail('loaded unused terrain'); },
  get loss() { assert.fail('traced unused paths'); },
};
const scans = frames.concat(Array(30).fill(tail));

function retrace(settings, update = nodes => nodes, cars = site.cars) {
  const paths = frames.map(frame => {
    const nodes = update(frame.nodes);
    const terrain = { ...frame.terrain, cars };
    return { nodes, terrain, loss: matrix(terrain, settings, nodes) };
  });
  paths[0].movementBase = { ...base, nodes: paths[0].nodes };
  return paths;
}

test('new and relocated beacons replay the same timed walk with their actual geometry', () => {
  assert.ok(source >= 0);
  const candidate = siteCandidate(site, { x: 1455, y: 1230 });
  const rows = [...planStudy({ ...args, candidate }, scans, baseline)];
  assert.equal(rows.length, 4);
  for (const { radioHeight, ...row } of rows.slice(1)) {
    const settings = { ...c, beacons: 2 };
    const paths = retrace(settings, nodes => nodes.concat({ ...candidate, radioId: 1, radioHeight }));
    assert.deepEqual(row, scorePlan(run(settings, paths), targets));
  }
  const { result } = [...optimizePlacement(args, scans, baseline)].at(-1);
  assert.ok(result.improved);
  const paths = retrace(c, nodes => nodes.slice(0, c.users).concat(result.placements));
  const { n, hits, total, airtime, confirmed } = scorePlan(run(c, paths), targets);
  assert.deepEqual(result.after, {
    ...placementCoverage(c, paths[3]), trials: n, hits, total, airtime, confirmed,
  });
  assert.equal(base.nodes.length, c.users + 1);
  assert.equal(frames[0].movementBase, base);
});

test('sensitivity changes both the cached and the in-motion RF model without moving the baseline', () => {
  const rows = [...sensitivity(args, scans, baseline)].filter(row => row.label);
  const verify = (label, paths, settings, expected) => {
    const result = rows.find(row => row.label === label);
    assert.deepEqual(result, { label, ...outcome(run(settings, expected), targets) });
    const links = movingLinks(settings, paths[0].movementBase);
    const n = base.nodes.length;
    for (const t of [150, 180]) {
      const nodes = movement(expected[0].movementBase, settings, t).nodes;
      const poses = nodes.map((p, i) => radioAtPose(expected[3].nodes[i], p));
      const reference = matrix(expected[3].terrain, settings, poses);
      for (let i = 0; i < n; i++) {
        const { loss, dynamic } = links(i, t, paths[3]);
        assert.equal(dynamic, t === 150);
        for (let j = 0; j < n; j++)
          if (i !== j) assert.ok(Math.abs(loss[j] - reference[i * n + j]) < 2e-5, label);
      }
    }
  };
  const lift = nodes => nodes.map((p, i) => i === source ? { ...p, radioHeight: 2.1 } : p);
  verify('Sender at 2.1 m', raiseRadios(scans, c, [source]), c, retrace(c, lift));
  const wear = c.wear === 3 ? 5.5 : 3;
  const crowdCap = c.crowdCap === 20 ? 30 : 20;
  for (const [label, change, settings] of [
    ['Wearer · ' + wear + ' dB', { wear }, { ...c, wear }],
    ['Crowd cap · ' + crowdCap + ' dB', { crowdCap }, { ...c, crowdCap }],
    ['Tree loss −25%', { trees: 0.75 }, { ...c, forest: c.forest * 0.75 }],
  ]) verify(label, adjustLinks(scans, c, change), settings, retrace(settings));
  const noCars = new Uint8Array(site.cars.length);
  verify('No vehicle roofs', adjustLinks(scans, c, { roofs: false }), c, retrace(c, undefined, noCars));
  assert.deepEqual(run(c, frames).reach, baseline.reach);
});
