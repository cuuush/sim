import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioBlob } from '../web/export.mjs';
import { packPaths, unpackPaths, snapshot, rasterKey } from '../web/paths.mjs';
import { W, festivalDefaults } from '../web/scene.mjs';
import { densityOf, matrix } from '../web/rf.mjs';

test('saved chat and propagation downloads retain numeric arrays and JSON field semantics', async () => {
  const margins = [Int8Array.from({ length: 65537 }, (_, i) => i), new Int8Array(0)];
  const health = {
    depth: Uint8Array.from({ length: 65537 }, (_, i) => i % 17),
    drops: Uint16Array.from({ length: 65537 }, (_, i) => i),
    network: [{ oldest: 3.125, radios: 500 }],
    areas: [[{ pending: 22 }]],
  };
  const log = { config: { probeText: '🌲 "load"\n' }, omitted: undefined, results: null };
  for (const traffic of [
    undefined,
    null,
    { load: { margins, messages: [], stations: new Float32Array([1, NaN]) } },
    { load: { margins, health } },
  ]) {
    const source = { ...log, traffic };
    const expected = JSON.stringify(source, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
    const file = scenarioBlob(source);
    assert.equal(file.type, 'application/json');
    assert.equal(await file.text(), expected);
  }
});

test('cached triangles and field share the input buffer, including an empty triangle', () => {
  for (const users of [1, 13, 800]) {
    const heat = new Float32Array(210 ** 2).fill(-115);
    const bytes = packPaths('fixture', new Float32Array(users ** 2), users, heat, 20, 0);
    const bundle = unpackPaths(bytes.buffer);
    assert.equal(bundle.loss.triangle.buffer, bytes.buffer);
    assert.equal(bundle.loss.triangle.length, (users * (users - 1)) / 2);
    assert.equal(bundle.heat.buffer, bytes.buffer);
    assert.deepEqual(bundle.heat, heat);
  }
});

test('editing one wearer retraces other links through both crowd footprints and retains shadow identity', () => {
  const c = { ...festivalDefaults, users: 5, beacons: 1 };
  const ground = new Float32Array(W * W);
  const trees = new Uint8Array(W * W);
  const people = new Float32Array([1000, 700, 1100, 700, 1000, 800, 1100, 800, 1050, 700]);
  const nodes = Array.from({ length: 5 }, (_, i) => ({
    x: people[2 * i],
    y: people[2 * i + 1],
    person: i,
    radioId: i,
  }));
  nodes.push({ x: 970, y: 960, beacon: true, radioId: 0 });
  const site = () => ({ ground, trees, density: densityOf(people), tag: [1, 2, 3] });
  const first = snapshot(site(), c, nodes);
  people[9] = nodes[4].y = 800;
  const next = snapshot(site(), c, nodes, first);
  assert.notEqual(first.loss[1], next.loss[1]);
  assert.notEqual(first.loss[2 * 6 + 3], next.loss[2 * 6 + 3]);
  assert.deepEqual(next.loss, matrix(site(), c, nodes));
  const smaller = [nodes[4], nodes[0], nodes[1], nodes[5]];
  const config = { ...c, users: 3, mast: 4 };
  const reduced = snapshot(site(), config, smaller, next);
  assert.deepEqual(reduced.loss, matrix(site(), config, smaller));
  assert.equal(rasterKey(reduced, config, 1), rasterKey(next, c, 0));
  assert.notEqual(rasterKey(reduced, config, 1), rasterKey(first, c, 0));
  assert.notEqual(rasterKey(reduced, config, 3), rasterKey(next, c, 5));
  assert.notEqual(rasterKey(reduced, { ...config, power: 18 }, 1), rasterKey(next, c, 0));
  const changed = { ...config, shadow: 3 };
  assert.deepEqual(snapshot(site(), changed, smaller, reduced).loss, matrix(site(), changed, smaller));
});

test('in-place or widespread changes to the crowd cannot reuse obsolete paths', () => {
  const c = { ...festivalDefaults, users: 3, beacons: 0 };
  const nodes = [
    { x: 1080, y: 720 },
    { x: 1180, y: 721 },
    { x: 1290, y: 730 },
  ];
  const site = {
    ground: new Float32Array(W * W),
    trees: new Uint8Array(W * W),
    density: new Float32Array(W * W),
    tag: [1, 2, 3],
  };
  const first = snapshot(site, c, nodes);
  site.density.fill(0.1);
  const next = snapshot(site, c, nodes, first);
  assert.notDeepEqual(first.loss, next.loss);
  assert.deepEqual(next.loss, matrix(site, c, nodes));
  const replacement = { ...site, density: new Float32Array(W * W) };
  assert.deepEqual(snapshot(replacement, c, nodes, next).loss, first.loss);
});
