import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData } from '../scripts/radio_audit.mjs';
import { listeners } from '../web/monitors.mjs';
import { linkTime, movingLinks } from '../web/moving-links.mjs';
import { densityOf, matrix, pathLoss, radioAtPose } from '../web/rf.mjs';
import { distance, generate, movement, webDefaults } from '../web/scene.mjs';

const c = { ...webDefaults, move: true, users: 42, beacons: 3, attendees: 3000,
  setMotion: 'change', setStage: 1, departShare: 80, moveShare: 30 };
const site = siteData();
const base = generate(c, site);
const n = base.nodes.length;
function snapshot(seconds) {
  const { nodes, people } = movement(base, c, seconds);
  const terrain = { ...site, density: densityOf(people) };
  return { nodes, terrain, loss: matrix(terrain, c, nodes) };
}

test('routed RF rows agree bit for bit with a full matrix at the five-second poses', () => {
  const links = movingLinks(c, base);
  const early = snapshot(240), late = snapshot(300);
  // Two events rounding to the same walker pose can straddle the boundary
  // between different crowd-density grids. Also test a seek backwards.
  for (const [seconds, scan, time] of [[269, early, 270], [271, late, 270], [266, early, 265]]) {
    assert.equal(linkTime(seconds), time);
    const { nodes } = movement(base, c, time);
    const expected = matrix(scan.terrain, c, nodes.map((p, i) => radioAtPose(scan.nodes[i], p)));
    const original = scan.loss.slice();
    assert.notDeepEqual(expected, original);
    for (let i = n - 1; i >= 0; i--) {
      const row = links(i, seconds, scan);
      assert.equal(row.dynamic, true);
      assert.deepEqual(row.loss, expected.subarray(i * n, i * n + n));
      assert.equal(row.loss.length, n);
      assert.equal(row.loss, links(i, seconds + 0.25, scan).loss);
    }
    assert.deepEqual(scan.loss, original, 'Static paths survive the update');
  }
});

test('walking radios remove just their own snapshot kernels, including far from both endpoints', () => {
  // Both owners have moved 30 m away from the locations in the crowd
  // snapshot. Bystanders remain close to each new radio position.
  const a = { x: 1000, y: 800 }, b = { x: 1060, y: 800 };
  const bystanders = [1000, 800, 1060, 800, 1021, 800, 1030, 801];
  const terrain = (xy) => ({ ...site, density: densityOf(Float32Array.from(xy)) });
  const snapshot = terrain([1020, 800, 1040, 800, ...bystanders]);
  const tx = radioAtPose({ x: 1020, y: 800, person: 0 }, a);
  const rx = radioAtPose({ x: 1040, y: 800, person: 1 }, b);
  // Reference does not use carrier subtraction at all.
  const expected = pathLoss(terrain(bystanders), c, a, b, []);
  assert.ok(expected.crowd > 0);
  for (const [p, q] of [[tx, rx], [rx, tx]]) {
    const trace = pathLoss(snapshot, c, p, q, []);
    assert.ok(Math.abs(trace.crowd - expected.crowd) < 1e-6);
    assert.ok(Math.abs(pathLoss(snapshot, c, p, q) - expected.loss) < 1e-6);
  }
  // A virtual receiver on the field has no carrier. Remove only the sender.
  const field = pathLoss(terrain([1040, 800, ...bystanders]), c, a, b);
  assert.ok(Math.abs(pathLoss(snapshot, c, tx, b) - field) < 1e-6);
});

test('passive listeners use the crowd and the moving sender from the same 15 s interval', () => {
  const at = (seconds) => {
    const { nodes, people } = movement(base, c, seconds);
    return { nodes, terrain: { ...site, density: densityOf(people) } };
  };
  const scans = Array.from({ length: 6 }, (_, i) => at(i * 60));
  scans[0].movementBase = base;
  const mid = at(270);
  const sender = mid.nodes.findIndex((p, i) => distance(p, scans[5].nodes[i]) > 13);
  assert.ok(sender >= 0);
  const reference = listeners(c, [mid], -125).levels(0, sender);
  assert.notDeepEqual(reference, listeners(c, [scans[5]], -125).levels(0, sender));
  // Exercise both the newly generated frame and its restored density patch.
  const first = listeners(c, scans, -125);
  first.levels(5, sender === 0 ? 1 : 0, 270);
  const live = [{ ...scans[0] }, ...scans.slice(1)];
  for (const meter of [listeners(c, scans, -125), listeners(c, live, -125, t => t, true)])
    assert.deepEqual(meter.levels(5, sender, 270), reference);
});

test('held and minute-aligned poses share the original matrix, with no stale sender cache', () => {
  const links = movingLinks(c, base);
  for (const seconds of [0, 240, 600]) {
    const scan = snapshot(seconds);
    const row = links(2, seconds, scan);
    assert.equal(row.dynamic, false);
    assert.equal(row.loss.buffer, scan.loss.buffer);
    assert.deepEqual(row.loss, scan.loss.subarray(2 * n, 3 * n));
    if (seconds !== 240) continue;
    const offset = links(2, seconds + 6, scan);
    const saved = offset.loss.slice();
    assert.equal(offset.dynamic, true);
    assert.equal(links(2, seconds, scan).dynamic, false);
    assert.deepEqual(offset.loss, saved, 'A transmission started in the previous bucket keeps its losses');
  }
});

test('heading alone invalidates both directions of a backpack link', () => {
  const links = movingLinks(c, base);
  const scan = snapshot(240);
  const original = scan.loss;
  const i = scan.nodes.findIndex(p => p.carry === 0 && p.fx != null);
  assert.ok(i >= 0);
  const p = scan.nodes[i];
  scan.nodes = scan.nodes.slice();
  scan.nodes[i] = { ...p, fx: -p.fx, fy: -p.fy };
  scan.loss = matrix(scan.terrain, c, scan.nodes);
  assert.notDeepEqual(scan.loss, original);
  for (const sender of [n - 1, i]) {
    const row = links(sender, 240, scan);
    assert.equal(row.dynamic, true);
    assert.deepEqual(row.loss, original.subarray(sender * n, (sender + 1) * n));
  }
});
