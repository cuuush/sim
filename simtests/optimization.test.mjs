import assert from 'node:assert/strict';
import test from 'node:test';
import { grid, siteData } from '../scripts/radio_audit.mjs';
import { campAt } from '../web/camping.mjs';
import { simulate } from '../web/network.mjs';
import { optimizePlacement, placementCoverage } from '../web/optimization.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { scorePlan, siteCandidate } from '../web/planning.mjs';
import { densityOf, modem } from '../web/rf.mjs';
import { festivalDefaults, generate, movement, parked } from '../web/scene.mjs';

const site = siteData();
site.tag = siteTag(site);
const defaults = { ...festivalDefaults, mixedTraffic: true, broadcastAck: true };

test('two-way coverage uses the weaker transmitter and counts RF components through other beacons', () => {
  const c = { ...defaults, users: 3, beacons: 3, power: 15, beaconPower: 22 };
  const nodes = Array(6),
    loss = new Float64Array(36).fill(Infinity);
  const at = (a, b, power) => (loss[6 * a + b] = loss[6 * b + a] = power - modem(c).threshold);
  at(0, 3, 15);
  at(1, 3, 14);
  at(1, 4, 14);
  at(2, 5, 16);
  at(3, 4, 22);
  at(4, 5, 21);
  assert.deepEqual(placementCoverage(c, { nodes, loss }), { covered: 2, redundant: 1, connected: 3 });
  assert.deepEqual(placementCoverage({ ...c, power: 22, beaconPower: 15 }, { nodes, loss }), {
    covered: 3,
    redundant: 1,
    connected: 1,
  });
});

test('the festival search preserves the base map and its recommendation reproduces an independent broadcast', () => {
  const c = { ...defaults };
  const { nodes, people } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const cache = unpackPaths(grid('paths'));
  const scan = snapshot(terrain, c, nodes, null, cache);
  const initial = structuredClone(nodes);
  const losses = scan.loss.slice();
  const args = { c, source: 0, friend: -1, dm: false, isolated: true, audience: [], frame: 0 };
  const baseline = simulate(c, [scan], 0, -1, false, false, true);
  const rows = [...optimizePlacement(args, [scan], baseline)];
  const { result: r } = rows.at(-1);
  assert.equal(rows[0].progress, 0);
  assert.equal(rows.at(-1).progress, 1);
  assert.ok(rows.every((row, i) => row.status && (!i || row.progress >= rows[i - 1].progress)));
  assert.deepEqual(nodes, initial);
  assert.deepEqual(scan.loss, losses);
  assert.ok(r.improved);
  assert.ok(r.after.covered > r.before.covered);
  assert.ok(r.after.connected >= r.before.connected);
  assert.ok(r.after.hits >= r.before.hits);
  assert.equal(r.rejected, null);
  assert.equal(r.users, 500);
  assert.equal(r.placements.length, c.beacons);
  assert.equal(new Set(r.placements.map((p) => p.x + ',' + p.y)).size, c.beacons);
  for (const [i, p] of r.placements.entries()) {
    assert.equal(p.name, campAt(p.x, p.y));
    assert.ok(p.name && p.beacon);
    assert.equal(p.radioId, nodes[c.users + i].radioId);
    assert.equal(parked(site, p), false);
  }
  const rebuilt = snapshot(terrain, c, nodes.slice(0, c.users).concat(r.placements), null, cache);
  const replay = simulate(c, [rebuilt], 0, -1, false, false, true);
  const recipients = Array.from({ length: c.users - 1 }, (_, i) => i + 1);
  const { n, hits, total, airtime, confirmed } = scorePlan(replay, recipients);
  assert.deepEqual(r.after, { ...placementCoverage(c, rebuilt), trials: n, hits, total, airtime, confirmed });
});

test('moving crowds score the chosen frame but the DM, background traffic and ACK use all waypoints', () => {
  const c = {
    ...defaults,
    users: 28,
    attendees: 10000,
    beacons: 2,
    preset: 'MediumTurbo',
    move: true,
    probeAt: 150,
  };
  const base = generate(c, site);
  base.nodes[c.users].radioHeight = 2.25;
  const scans = Array.from({ length: 5 }, (_, i) => {
    const { nodes, people } = movement(base, c, 60 * i);
    return snapshot({ ...site, density: densityOf(people) }, c, nodes);
  });
  const args = { c, source: c.users, friend: 0, dm: true, isolated: false, audience: [0], frame: 3 };
  const r = [...optimizePlacement(args, scans)].at(-1).result;
  assert.equal(r.frame, 3);
  assert.equal(r.before.covered, placementCoverage(c, scans[3]).covered);
  assert.notEqual(r.before.covered, placementCoverage(c, scans[0]).covered);
  assert.ok(r.improved);
  assert.equal(r.after.trials, 1);
  assert.equal(r.after.total, 1);
  assert.equal(r.placements[0].radioHeight, 2.25);
  assert.equal(r.placements[1].radioHeight, undefined);
  const next = scans.map((s) => snapshot(s.terrain, c, s.nodes.slice(0, c.users).concat(r.placements)));
  const check = simulate(c, next, c.users, 0, true);
  assert.equal(r.after.covered, placementCoverage(c, next[3]).covered);
  assert.equal(r.after.hits, check.reach[0]);
  assert.equal(r.after.confirmed, check.confirmed);
  assert.equal(r.after.airtime, scorePlan(check, [0]).airtime);
});

test('the planner keeps a lone camper in contact when stronger layouts lose their DM', () => {
  const c = {
    ...festivalDefaults,
    seed: 43, // This layout isolates the camper after the floor redistribution.
    users: 20,
    beacons: 1,
    power: 12,
    beaconPower: 12,
    preset: 'ShortFast',
    relay: 0,
  };
  const { nodes, people } = generate(c, site);
  const distant = siteCandidate(site, { x: 185, y: 837 });
  Object.assign(nodes[0], { x: distant.x, y: distant.y, name: distant.name });
  people.set([distant.x, distant.y], nodes[0].person * 2);
  Object.assign(nodes[c.users], distant);
  const scans = [snapshot({ ...site, density: densityOf(people) }, c, nodes)];
  const args = { c, source: c.users, friend: 0, dm: true, isolated: true, audience: [0] };
  const r = [...optimizePlacement(args, scans)].at(-1).result;
  assert.equal(r.improved, false);
  assert.deepEqual(r.after, r.before);
  assert.deepEqual(r.placements, [nodes[c.users]]);
  assert.ok(r.rejected.covered > r.before.covered);
  assert.ok(r.rejected.hits < r.before.hits);
  assert.throws(() => [...optimizePlacement({ ...args, c: { ...c, beacons: 0 } }, scans)], /beacon/);
});

test('the worker cancels a search between batches without publishing stale placements', async (t) => {
  const previous = globalThis.self;
  t.after(() => {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  });
  const sent = [],
    timers = [];
  globalThis.self = { postMessage: (message) => sent.push(message) };
  await import('../web/engine.mjs?placement');
  t.mock.method(globalThis, 'setTimeout', (callback) => timers.push(callback));
  const c = { ...defaults, users: 16, attendees: 2500, beacons: 1 };
  const args = { id: 1, c, key: 1, source: 0, friend: -1, dm: false, frame: 0, isolated: true, audience: [] };
  const dispatch = (overrides) => self.onmessage({ data: { ...args, ...overrides } });
  dispatch({ base: generate(c, site), buffer: grid('site'), fine: grid('canopy') });
  assert.ok(sent[0].quiet, sent[0].error);
  // The first timeout is the unrelated raster job. It can stay idle.
  timers.length = 0;
  dispatch({ check: 1, optimize: true });
  assert.equal(sent.at(-1).row.progress, 0);
  dispatch({ cancelCheck: true });
  while (timers.length) timers.shift()();
  assert.equal(sent.length, 2);
  dispatch({ check: 2, optimize: true });
  while (timers.length) timers.shift()();
  assert.equal(sent.at(-1).done, true);
  assert.equal(sent.at(-2).check, 2);
  assert.equal(sent.at(-2).row.result.before.trials, 8);
  assert.equal(sent.at(-2).row.result.placements.length, 1);
});
