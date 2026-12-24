import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { defaults, generate } from '../web/scene.mjs';
import { matrix, densityOf, field, readSite } from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths, geometryTag } from '../web/paths.mjs';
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
