import assert from 'node:assert/strict';
import test from 'node:test';
import { siteData } from '../scripts/radio_audit.mjs';
import { linkTime, movingLinks } from '../web/moving-links.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { generate, movement, webDefaults } from '../web/scene.mjs';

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
    const expected = matrix(scan.terrain, c, nodes);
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
