import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { crossings } from '../web/contour.mjs';
import { coverageCounts, areasFor, relayAction, campForwarding, reachCard } from '../web/decisions.mjs';
import { hopColors } from '../web/hops.mjs';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { rasterKey, siteTag, snapshot } from '../web/paths.mjs';
import { scorePlan, planStudy, siteCandidate } from '../web/planning.mjs';
import { sweepTimes } from '../web/pulse.mjs';
import { densityOf, readSite } from '../web/rf.mjs';
import { festivalDefaults, LOW, HIGH, parked } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';

test('direct limit crosses interpolated signal samples including holes, threshold ties and saddles', () => {
  const trace = (grid, level = 0) => {
    const lines = [];
    crossings(grid, level, (...coords) => lines.push(coords));
    assert.ok(lines.flat().every(Number.isFinite));
    return lines;
  };
  assert.deepEqual(trace([-122, -130, -122, -130], -126), [[1, 0.5, 1, 1.5]]);
  assert.deepEqual(trace([0, 0, 0, 0]), []);
  assert.deepEqual(trace([0, -1, 0, -1]), [[0.5, 0.5, 0.5, 1.5]]);
  assert.deepEqual(trace([-1, 1, NaN, 1]), []);
  assert.equal(trace([1, 1, 1, 1, -1, 1, 1, 1, 1]).length, 4);
  assert.equal(trace([2, -1, -1, 2])[0][2], 1.5);
  assert.equal(trace([1, -2, -2, 1])[0][0], 0.5);
  assert.deepEqual(trace([1, -1, -1, 1]), [
    [1, 0.5, 1, 1.5],
    [0.5, 1, 1.5, 1],
  ]);
  assert.throws(() => trace([1, 2]), /square/);
});

test('outward highlight follows distance to usable samples without assigning an RF flight time', () => {
  const step = (HIGH - LOW) / 210;
  const origin = LOW + step / 2;
  const values = sweepTimes({ indices: [0, 1, 420, 10], power: [8, 3, 0, -10] }, origin, origin);
  assert.deepEqual([...values], [0, 0.5, 1, 5]);
});

test('beacon results identify the cancelling copy and count data transmissions independently of the route', () => {
  const nodes = ['A', 'B', 'Higher Love', 'Camp AC', 'Good Life', 'Maplewoods'].map((name, i) => ({
    name,
    beacon: i >= 2,
  }));
  const name = (i) => 'Radio ' + i;
  const trial = {
    forward: [
      { tx: 0 },
      { tx: 1 },
      { tx: -1, reason: 'suppressed', cancelledByTx: 1, parent: 0, via: 3 },
      { tx: 2 },
      { tx: -1, reason: 'hopLimit' },
      { tx: -1, reason: 'collision' },
    ],
    events: [
      { from: 0, wave: 0, t: 0, end: 0.2 },
      { from: 1, wave: 1, t: 0.35, end: 0.55 },
      { from: 3, wave: 2, t: 0.7, end: 0.9, received: [] },
      { from: 5, wave: 1, t: 1.1, end: 1.3, reply: true },
    ],
  };
  assert.equal(relayAction(trial, 2, name), 'Cancelled after hearing Radio 1 at 0.55 s');
  assert.equal(relayAction(trial, 3, name), 'Forwarded at 0.70 s · Hop 2');
  const report = campForwarding(trial, 0, nodes, name);
  assert.match(report, /1 of 4 forwarded/);
  assert.match(report, /no hops left/);
  assert.match(report, /Overlapping signals/);
  assert.doesNotMatch(campForwarding(trial, 2, nodes, name), /Higher Love/);
  assert.equal(campForwarding(trial, 0, nodes.slice(0, 2), name), '');
  assert.equal(campForwarding({ ...trial, events: [] }, 0, nodes, name), '');
  trial.events.push(
    { from: 3, wave: 1, t: 9, end: 9.2, reply: true },
    { from: 3, wave: 3, t: 6348, end: 6348.2 },
  );
  assert.equal(relayAction(trial, 3, name), 'Forwarded 2 times · 0.70–6348.00 s');
  assert.match(campForwarding(trial, 0, nodes, name), /1 of 4 forwarded/);
});

test('area summary filters to the intended recipients and distinguishes long routes from misses', () => {
  const nodes = ['A', 'A', 'B', 'B', 'C', 'B', 'D'].map((name) => ({ name }));
  const p = { source: 0, depth: [0, 1, 2, 3, 6, -1, 1] };
  assert.deepEqual(coverageCounts(p, 6, []).counts, [1, 1, 1, 0, 0, 1, 0, 0, 1]);
  const scope = [1, 5, 6];
  assert.deepEqual(coverageCounts(p, 6, scope), {
    ids: scope, hits: 2, total: 3, counts: [2, 0, 0, 0, 0, 0, 0, 0, 1],
  });
  assert.deepEqual(areasFor(p, 6, scope, nodes)[0], { name: 'B', ids: [5], direct: 0, misses: [5] });
  assert.equal(coverageCounts({ source: 6, depth: [1, 1, 1, 1, -1, -1, 0] }, 6, []).total, 6);
});

test('the coverage pie matches map colors for every allowed hop and separates unresolved recipients', () => {
  const preview = { source: 0, depth: [0, 1, 2, 3, 4, 5, 6, 7, 8, -1] };
  for (const [i, color] of hopColors.entries()) {
    const one = reachCard(preview, 10, [i + 1]);
    assert.ok(one.includes(color + ' 0% 100%'));
    assert.doesNotMatch(one, /missed/);
  }
  assert.match(reachCard(preview, 10, []), /1 missed/);
  preview.trial = { truncated: true };
  assert.match(reachCard(preview, 10, [9]), /#9bacb7 0% 100%.*1 unresolved/);
});

test('air per send includes overlapping forwards and ACKs, counting each transmitted frame once', () => {
  const scores = scorePlan(
    {
      trials: [
        {
          events: [
            { t: 0, end: 1 },
            { t: 0.5, end: 1.5 },
            { reply: true, t: 2, end: 2.5 },
          ],
        },
        { events: [] },
      ],
      reach: [2, 0, 1],
      confirmed: 1,
    },
    [0, 2],
  );
  assert.deepEqual(scores, { hits: 3, total: 4, percent: 75, airtime: 1.25, confirmed: 1, n: 2 });
});

const grid = (name) =>
  gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url))).buffer;
const site = readSite(grid('site'), grid('canopy'));
site.cars = vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights;
site.tag = siteTag(site);

test('camp heights are local and affect both link directions and field caching', () => {
  assert.equal(siteCandidate(site, { x: 1172, y: 749 }), null);
  const p = siteCandidate(site, { x: 1455, y: 1230 });
  assert.equal(p.name, 'Back 40');
  assert.equal(parked(site, p), false);
  const c = { ...festivalDefaults, users: 2, beacons: 1 };
  const nodes = [{ x: 1433, y: 1239 }, { x: 853, y: 1098 }, p];
  const terrain = { ...site, density: new Float32Array(site.ground.length) };
  const a = snapshot(terrain, c, nodes);
  const b = snapshot(terrain, c, [...nodes.slice(0, 2), { ...p, radioHeight: 5 }], a);
  assert.equal(a.loss[1], b.loss[1]);
  assert.notEqual(a.loss[2], b.loss[2]);
  assert.equal(b.loss[2], b.loss[6]);
  assert.notEqual(rasterKey(a, c, 2), rasterKey(b, c, 2));
  assert.equal(rasterKey(a, c, 0), rasterKey(b, c, 0));
});

test('matched comparisons reproduce an independent run at an added site without editing the base map', () => {
  const {
    config: c,
    base,
    source,
    friend,
    dm,
  } = setup({ ...festivalDefaults, users: 25, attendees: 10000 }, 'back40', site);
  const terrain = { ...site, density: densityOf(base.people) };
  const scans = [snapshot(terrain, c, base.nodes)];
  const args = { c, source, friend, dm, isolated: false, audience: [friend] };
  const original = structuredClone(base.nodes);
  const baseline = simulate(c, scans, source, friend, dm, true);
  const rows = [...planStudy(args, scans, baseline)];
  assert.equal(rows.length, 4);
  assert.equal(rows[0].n, 8);
  assert.equal(rows[0].hits, baseline.reach[friend]);
  assert.equal(rows[0].confirmed, baseline.confirmed);
  assert.deepEqual(rows[3], {
    preset: 'MediumTurbo',
    hops: 2,
    ...scorePlan(simulate({ ...c, preset: 'MediumTurbo', hops: 2 }, scans, source, friend, dm), [friend]),
  });
  const candidate = siteCandidate(site, { x: 1455, y: 1230 });
  const heights = [...planStudy({ ...args, candidate }, scans, baseline)];
  assert.deepEqual(
    heights.slice(1).map((r) => r.radioHeight),
    [2.4, 3, 5],
  );
  const newC = { ...c, beacons: c.beacons + 1 };
  const newNodes = base.nodes.concat({ ...candidate, radioHeight: 2.4 });
  const changed = simulate(newC, [snapshot(terrain, newC, newNodes)], source, friend, dm);
  assert.deepEqual(heights[1], { radioHeight: 2.4, ...scorePlan(changed, [friend]) });
  assert.deepEqual(base.nodes, original);
  assert.throws(
    () => [...planStudy({ ...args, candidate: { ...candidate, x: 1172, y: 749 } }, scans, baseline)],
    /campground/,
  );
});
