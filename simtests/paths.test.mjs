import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { festivalDefaults as defaults, generate, movement } from '../web/scene.mjs';
import { matrix, densityOf, field, readSite } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths, geometryTag } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { vehicles } from '../web/vehicles.mjs';

function read(name) {
  const data = gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url)));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
}

test('cached paths equal a fresh trace with different camp radios and invalidate on a changed path', () => {
  const c = { ...defaults, beacons: 8, beaconSeed: 79 };
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const { people, nodes } = generate(c, site);
  site.density = densityOf(people);
  const bundle = unpackPaths(read('paths'));
  const first = snapshot(site, c, nodes, null, bundle);
  assert.equal(first.tag, bundle.tag, 'rebuild the paths bundle after changing geometry');
  assert.deepEqual(first.loss, matrix(site, c, nodes));
  assert.deepEqual(bundle.heat, field(site, c, nodes[0]));
  assert.equal(bundle.power, c.power);
  const fewer = nodes.slice(0, c.users + 1);
  const next = snapshot(site, { ...c, beacons: 1 }, fewer, first);
  for (let i = 0; i < fewer.length; i++)
    for (let j = 0; j < fewer.length; j++)
      assert.equal(next.loss[i * fewer.length + j], first.loss[i * nodes.length + j]);
  const tag = () => geometryTag(site, c, nodes);
  c.wear += 1;
  assert.notEqual(tag(), first.tag);
  c.wear -= 1;
  nodes[100].x += 1;
  assert.notEqual(tag(), first.tag);
  nodes[100].x -= 1;
  site.density[100] += 1;
  assert.notEqual(tag(), first.tag);
  assert.equal(unpackPaths(new ArrayBuffer(14)), null);
});

test('cached movement reproduces the timestamped seven-stage simultaneous text study', () => {
  const c = { ...defaults, move: true, burst: 25, burstWindow: 0, omitProbes: true };
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const base = generate(c, site);
  const scans = Array.from({ length: 5 }, (_, minute) => {
    const bundle = unpackPaths(read(minute ? 'walk-' + minute : 'paths'));
    const { nodes, people } = movement(base, c, 60 * minute);
    const terrain = { ...site, density: densityOf(people) };
    assert.equal(geometryTag(terrain, c, nodes), bundle.tag);
    return snapshot(terrain, c, nodes, null, bundle);
  });
  const rows = readFileSync(new URL('../out/venues.csv', import.meta.url), 'utf8')
    .trim()
    .split('\n');
  const keys = rows.shift().split(',');
  const data = rows.find((line) => line.startsWith([c.seed, 'surge', c.preset, ''].join(','))).split(',');
  const saved = (key) => Number(data[keys.indexOf(key)]);
  const r = simulate(c, scans, 0, -1, false, true);
  assert.equal(r.load.monitors.length, 9);
  for (const point of r.load.monitors) {
    const key = point.name.toLowerCase().replaceAll(' ', '_');
    const peak = Math.max(...point.busy);
    assert.equal(point.busy.indexOf(peak) + 1, saved(key + '_peak_end_s'));
    assert.ok(Math.abs(peak - saved(key + '_peak_pct')) < 0.00051);
  }
  const surge = r.load.messages.filter((p) => p.burst);
  assert.equal(surge.length, 125);
  for (const d of [1, 60]) {
    assert.equal(
      surge.filter((p) => p.start !== null && p.start < 120 + d).length,
      saved('surge_starts_' + d + 's'),
    );
  }
  assert.equal(r.gated, saved('position_held'));
  assert.equal(r.attempts, saved('tx'));
});
