import test from 'node:test';
import assert from 'node:assert/strict';
import { M, W, webDefaults } from '../web/scene.mjs';
import { matrix, pathLoss, wavelength } from '../web/rf.mjs';
import { packPaths, rasterKey, snapshot, unpackPaths } from '../web/paths.mjs';
import { radioScreens, crossings, meshReflection, slabTransmission } from '../web/radio-screens.mjs';
import { gateFences, gatePosition } from '../web/entrance.mjs';
import { legacyStructures } from '../web/structures.mjs';
import { presetTents } from '../web/effortless.mjs';
import { obstructed, walkable } from '../web/venue-crowd.mjs';
import { fencePanels } from '../web/perimeter.mjs';
import { venueGates } from '../web/footways.mjs';

// Bare site isolates the extra screen loss from crowd, vegetation and hills.
const empty = new Float32Array(W * W);
const site = { ground: empty, trees: empty, density: empty, canopy: new Uint8Array(4 * W * W), tag: [0, 0, 0] };
const c = { ...webDefaults, users: 2, shadow: 0 };
const first = kind => radioScreens.find(s => s.rfClass === kind);
function pair(s, height, distance = s.depth / 2 + 1.2, offset = 0) {
  const a = s.angle * Math.PI / 180;
  return [-distance, distance].map(v => ({
    x: s.x + (offset * Math.cos(a) - v * Math.sin(a)) / M,
    y: s.y + (offset * Math.sin(a) + v * Math.cos(a)) / M,
    radioHeight: height,
  }));
}
const loss = (...args) => pathLoss(site, c, ...pair(...args), []).structure;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);

test('unconfirmed Sherwood rows and the retired south food site leave no walking or RF barriers', () => {
  for (const [x, y] of [[1163.7, 315], [1276, 476], [1099, 708]]) {
    assert.equal(obstructed({ x, y }), false);
    assert.ok(walkable(x, y - 4, x, y + 4));
    const link = pathLoss(site, c, { x, y: y - 4, radioHeight: 1.22 }, { x, y: y + 4, radioHeight: 1.22 }, []);
    assert.equal(link.footprints, 0);
    assert.equal(link.structure, 0);
  }
});

test('the slab and conductor estimates obey transparent and reflective limits', () => {
  near(slabTransmission(wavelength, 0, 2.3, 0.0005), 1);
  near(slabTransmission(wavelength, 0.1, 1, 0), 1);
  near(slabTransmission(wavelength, wavelength / 4, 4, 0), 1); // half-wave inside the slab
  near(slabTransmission(wavelength, wavelength / 8, 4, 0), 0.64); // quarter-wave minimum
  const mesh = meshReflection(wavelength, 0.05, 0.0025);
  assert.ok(mesh > 0 && mesh < 1);
  assert.ok(mesh > meshReflection(wavelength, 0.05, 0.001));
});

test('the optional forest boundary preserves gate openings and screens only crossing links', () => {
  const test = { ...c, forestFence: true };
  assert.equal(c.forestFence, false);
  for (const [x,y] of venueGates.slice(1)) {
    const hits = crossings(x - 11, y, 22, 0, true);
    assert.ok(!hits?.some(hit => hit.s.scrim));
  }
  for (const s of fencePanels) {
    const [a,b] = pair(s, 1.22, 8);
    const dx = b.x - a.x, dy = b.y - a.y;
    assert.ok(!crossings(a.x, a.y, dx, dy)?.some(hit => hit.s.scrim));
    const h = crossings(a.x, a.y, dx, dy, true).find(hit => hit.s === s);
    near(h.u, 0.5);
    const d = pathLoss(site, test, a, b, []);
    near(d.loss, pathLoss(site, test, b, a));
    assert.ok(d.structure >= pathLoss(site, c, a, b, []).structure);
  }
  const panel = fencePanels.at(-1), nodes = pair(panel, 1.22, 8);
  const current = snapshot(site, c, nodes);
  const fenced = snapshot(site, test, nodes, current);
  const delta = fenced.loss[1] - current.loss[1];
  assert.ok(delta > 3.9 && delta < 4);
  assert.notEqual(current.tag, fenced.tag);
  assert.notEqual(rasterKey(current, c, 0), rasterKey(fenced, test, 0));
  assert.deepEqual(snapshot(site, c, nodes, fenced).loss, current.loss);
  assert.equal(pathLoss(site, test, ...pair(panel, 3, 8), []).structure, 0);
  const dry = slabTransmission(wavelength, 0.130 / 950, 2.3, 0.0005);
  assert.ok(-10 * Math.log10(dry) < 0.001);
});

test('every physical screen intersects a centre chord in either direction, regardless of raster alignment', () => {
  for (const s of radioScreens) {
    const [a, b] = pair(s, 1.22);
    for (const [from, to] of [[a, b], [b, a]]) {
      const hit = crossings(from.x, from.y, to.x - from.x, to.y - from.y)?.find(hit => hit.s === s);
      assert.ok(hit, s.name);
      near(hit.u, 0.5);
      near(hit.height, s.height);
    }
    const details = pathLoss(site, c, a, b, []);
    near(details.loss, pathLoss(site, c, b, a));
    near(details.loss - pathLoss(site, { ...c, structures: false }, a, b), details.structure);
  }
});

test('5 cm queue rails survive off-centre crossings and leave the gaps and overhead path clear', () => {
  const a = gatePosition(-13, -0.71), b = gatePosition(-13, 0.49);
  // Only one 1.5 m raster sample would fall on this 1.2 m link. Its
  // midpoint lies 11 cm from a divider whose half-width is just 2.5 cm.
  const detail = pathLoss(site, c, a, b, []);
  assert.equal(detail.footprints, 1);
  assert.equal(detail.dominant, gateFences[10].name);
  assert.ok(detail.structure > 0);
  assert.equal(pathLoss(site, c, a, gatePosition(-8, -0.71), []).structure, 0);
  assert.equal(loss(gateFences[10], 4, 0.71), 0);
  const wing = loss(gateFences.at(-1), 1.22);
  assert.ok(wing > detail.structure);
  const obstacles = [], profile = [];
  const across = pathLoss(site, c, gatePosition(-20, -15.7), gatePosition(-20, 15.7), profile, null, obstacles);
  assert.equal(across.footprints, 21);
  assert.equal(obstacles.length, across.footprints);
  near(Math.max(...obstacles.map(o => o.excess)), across.structure);
  assert.ok(profile.some(p => p.screen === gateFences[10]));
  assert.ok(across.structure > 0 && across.structure < wing);
});

test('the fly narrows above ground and front-of-house equipment screens more than open fabric', () => {
  const fly = presetTents[0];
  assert.ok(loss(fly, 1.22, 2) > loss(fly, 1.22, 2, fly.width / 4));
  assert.equal(loss(fly, 1.22, 2, fly.width / 2 + 0.1), 0);
  assert.equal(loss(fly, 4, 2), 0);
  const foh = radioScreens.filter(s => s.rfClass === 'foh');
  assert.equal(foh.length, 3);
  for (const s of foh) {
    assert.ok(loss(s, 1.22) > loss(first('openCanopy'), 1.22));
    assert.ok(loss(s, 1.22) > loss(s, 3));
    assert.equal(loss(s, 9), 0);
  }
  const arch = first('arch');
  assert.ok(loss(arch, 1.22) < loss(arch, arch.height - 1));
  assert.equal(loss(arch, arch.height + 4), 0);
  const profile = [];
  pathLoss(site, c, ...pair(arch, 1.22), profile);
  const beam = profile.find(p => p.screen === arch);
  assert.ok(beam.screenBottom > 1.22 && beam.screenHeight > beam.screenBottom);
});

test('the link inspector, propagation matrix and restored path cache resolve the same screen', () => {
  const nodes = pair(first('foh'), 1.22);
  const details = pathLoss(site, c, ...nodes, []);
  const current = snapshot(site, c, nodes);
  assert.equal(current.loss[1], Math.fround(details.loss));
  assert.equal(current.loss[2], current.loss[1]);
  const asset = unpackPaths(packPaths(current.tag, current.loss, 2, new Float32Array(210 ** 2), c.power, 0).buffer);
  assert.deepEqual(snapshot(site, c, nodes, null, asset).loss, current.loss);
  for (const overrides of [{ structures: false }, { venue2026: false }]) {
    const archived = { ...c, ...overrides };
    const retraced = snapshot(site, archived, nodes, current, asset);
    assert.notEqual(current.tag, retraced.tag);
    assert.notEqual(rasterKey(current, c, 0), rasterKey(retraced, archived, 0));
    assert.deepEqual(retraced.loss, matrix(site, archived, nodes));
    assert.ok(retraced.loss[1] < current.loss[1]);
  }
  const roof = legacyStructures.find(s => s.name === 'Main Street · Brainery');
  const legacy = pathLoss(site, { ...c, venue2026: false }, ...pair(roof, 1.22), []);
  assert.equal(legacy.dominant, roof.name);
  assert.notEqual(pathLoss(site, c, ...pair(roof, 1.22), []).dominant, roof.name);
});
