import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { festivalDefaults as defaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { matrix, densityOf, field, readSite, pathLoss, shadowSlots, shadowNormal } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths, geometryTag } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { setup } from '../web/journeys.mjs';
import { grow } from '../web/growth.mjs';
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
  scans[0].movementBase = base;
  const rows = readFileSync(new URL('../out/receivers/festival-traffic-42.csv', import.meta.url), 'utf8')
    .trim()
    .split('\n');
  const keys = rows.shift().split(',');
  const data = rows
    .find((line) => line.startsWith([c.seed, 'surge', c.preset, 500, 3, 0, ''].join(',')))
    .split(',');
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

test('growing a custom fleet reuses matching owners only and never copies the old pole rows', () => {
  const c = { ...defaults, users: 30, beacons: 3 };
  const next = { ...c, users: 40 };
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const base = generate(c, site);
  site.density = densityOf(base.people);
  const first = snapshot(site, c, base.nodes);
  const { nodes } = grow(base, c, site, next.users);
  const failOnRebuild = () => assert.fail('matching handheld block should be reused');
  const result = snapshot(site, next, nodes, first, null, failOnRebuild);
  assert.deepEqual(result.loss, matrix(site, next, nodes));
  const changed = { ...next, wear: 1 };
  assert.deepEqual(snapshot(site, changed, nodes, first).loss, matrix(site, changed, nodes));
});

test('the 500 to 800 slider shortcut has a matching full path cache for every minute', () => {
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const c = { ...defaults, users: 800, move: true };
  const base = grow(generate(defaults, site), defaults, site, c.users);
  for (let i = 0; i <= 4; i++) {
    const { nodes, people } = movement(base, c, 60 * i);
    const terrain = { ...site, density: densityOf(people) };
    assert.equal(geometryTag(terrain, c, nodes), unpackPaths(read('growth-' + i)).tag);
  }
});

test('both 1,000-card growth histories match the correct owners at all five waypoints', () => {
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
  site.tag = siteTag(site);
  for (const from of [500, 800]) {
    const prior = { ...defaults, users: from, beacons: 0 };
    const start = generate({ ...defaults, beacons: 0 }, site);
    const before = from === 500 ? start : grow(start, defaults, site, from);
    const c = { ...prior, users: 1000 };
    const after = grow(before, prior, site, c.users);
    for (let t = 0; t <= 4; t++) {
      const { nodes, people } = movement(after, c, t * 60);
      const terrain = { ...site, density: densityOf(people) };
      const cache = unpackPaths(read(from === 800 ? 'growth-' + t : t ? 'walk-' + t : 'paths'));
      const old = snapshot(terrain, prior, movement(before, prior, t * 60).nodes, null, cache);
      assert.equal(old.tag, cache.tag);
      const extra = read('extend-' + from + '-' + t);
      assert.equal(unpackPaths(extra), null, 'a suffix cannot be used as a full matrix');
      const length = new DataView(extra).getUint32(0, true);
      const header = JSON.parse(new TextDecoder().decode(new Uint8Array(extra, 4, length)));
      assert.deepEqual(header, { tag: geometryTag(terrain, c, nodes), from, users: 1000 });
      const scan = snapshot(terrain, c, nodes, old, null, null, extra);
      const slots = shadowSlots(nodes);
      for (let i = from; i < c.users; i++) {
        // Independently retrace across old and new receivers and verify both directions.
        const j = i === from ? 0 : (i * 7919 + t * 1303) % (i - 1);
        const loss =
          pathLoss(terrain, c, nodes[i], nodes[j]) + c.shadow * shadowNormal(c.seed, slots[i], slots[j]);
        assert.equal(scan.loss[i * 1000 + j], Math.fround(loss));
        assert.equal(scan.loss[i * 1000 + j], scan.loss[j * 1000 + i]);
      }
    }
  }
});

test('afternoon and Back 40 shortcuts cache the correct transmitter and never reuse a different geometry', () => {
  const site = readSite(read('site'), read('canopy'));
  site.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const day = { ...defaults, ...festivalScenarios.day, scene: 'day' };
  const examples = [
    ['afternoon', { config: day, base: generate(day, site), source: 0 }],
    ['back40', setup(defaults, 'back40', site)],
  ];
  for (const [name, { config, base, source }] of examples) {
    const bundle = unpackPaths(read(name));
    const terrain = { ...site, density: densityOf(base.people) };
    assert.equal(geometryTag(terrain, config, base.nodes), bundle.tag);
    assert.equal(bundle.heatSource, source);
    assert.equal(bundle.power, config.power);
    const band = new Float32Array(bundle.heat.length);
    field(terrain, config, base.nodes[source], 210, band, 106, 107);
    assert.deepEqual(bundle.heat.slice(210 * 106, 210 * 107), band.slice(210 * 106, 210 * 107));
    const moved = structuredClone(base.nodes);
    moved[source].x += 1;
    assert.notEqual(geometryTag(terrain, config, moved), bundle.tag);
  }
});
