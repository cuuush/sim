import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legacyStructures, structures } from '../web/structures.mjs';
import { wheelBase } from '../web/entrance.mjs';
import { structureGrid, screening, partialLoss } from '../web/structure-loss.mjs';
import { LOW, W, M, webDefaults as c } from '../web/scene.mjs';
import { geometryTag, rasterKey } from '../web/paths.mjs';
import { index, pathLoss } from '../web/rf.mjs';

const empty = new Float32Array(W * W);
const plane = {
  ground: empty, density: empty, trees: empty, tag: [0, 0, 0],
  canopy: new Uint8Array(4 * W * W),
};
const off = { ...c, structures: false };
const endpoints = (s, h = 1.22) => [-1, 1].map((side) => {
  const a = s.angle * Math.PI / 180;
  const d = side * (s.depth / 2 + 1.6) / M;
  return { x: s.x - Math.sin(a) * d, y: s.y + Math.cos(a) * d, radioHeight: h };
});

test('all mapped 2026 structures are represented in the RF grid, including food equipment and trucks', () => {
  const grid = structureGrid(c.venue2026), old = structureGrid();
  assert.equal(legacyStructures.length, 247);
  assert.equal(grid.BYTES_PER_ELEMENT, 2);
  assert.equal(old.BYTES_PER_ELEMENT, 1);
  for (const [i, s] of legacyStructures.entries()) {
    const x = Math.floor(s.x - LOW), y = Math.floor(s.y - LOW);
    assert.equal(old[y * 2 * W + x], i + 1, s.name);
  }
  const counts = {};
  for (const [i, s] of structures.entries()) {
    const x = Math.floor(s.x - LOW), y = Math.floor(s.y - LOW);
    assert.equal(grid[y * 2 * W + x], i + 1, s.name);
    assert.ok(s.width > 0 && s.depth > 0 && s.height > 0 && screening[s.kind] > 0);
    counts[s.kind] = (counts[s.kind] ?? 0) + 1;
  }
  assert.deepEqual(counts, { building: 24, stage: 8, vendor: 106, food: 74, truck: 44, tent: 54 });
  const ranked = ['tent','vendor','food','stage','building','truck'].map((k) => partialLoss(12, k));
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i] > ranked[i-1]);
  assert.ok(ranked.at(-1) < 12);
});

test('adjacent shopfronts and backstage vehicles have disjoint interiors', () => {
  // A shared edge is fine. An overlap lets a later roof replace an earlier
  // one in the grid, potentially changing the loss on either side of it.
  function projectedRadius(s, axis) {
    const a = (s.angle - axis) * Math.PI / 180;
    return (s.width * Math.abs(Math.cos(a)) + s.depth * Math.abs(Math.sin(a))) / 2;
  }
  for (const [i, a] of structures.entries()) {
    for (const b of structures.slice(0, i)) {
      const separate = [a.angle, b.angle, a.angle + 90, b.angle + 90].some(axis => {
        const t = axis * Math.PI / 180;
        const d = (a.x - b.x) * Math.cos(t) + (a.y - b.y) * Math.sin(t);
        return M * Math.abs(d) + 1e-6 >= projectedRadius(a, axis) + projectedRadius(b, axis);
      });
      if (!separate) assert.fail(a.name + ' overlaps ' + b.name);
    }
  }
});

test('each vendor and food icon anchors eight adjacent RF screens along the mapped row', () => {
  const rows = new Set(structures.filter((s) => s.row).map((s) => s.row));
  const icons = new Set(), counts = {};
  for (const row of rows) {
    icons.add(row.guide + '/' + row.pixel.join(','));
    const key = row.guide + '-' + row.kind;
    counts[key] = (counts[key] || 0) + 1;
    const booths = structures.filter((s) => s.row === row);
    assert.equal(booths.length, 8);
    for (const [i, s] of booths.entries()) {
      assert.equal(s.booth, i + 1);
      assert.equal(s.width * 8, row.width);
      assert.equal(s.angle, row.angle);
      if (i) {
        const prev = booths[i - 1];
        assert.ok(Math.abs(Math.hypot(s.x - prev.x, s.y - prev.y) * M - s.width) < 1e-8);
      }
      const [a, b] = endpoints(s);
      const detail = pathLoss(plane, c, a, b, []);
      assert.equal(detail.dominant, s.name);
      assert.ok(detail.structure > 0);
    }
  }
  assert.equal(icons.size, 17);
  assert.deepEqual(counts, { 'camp-vendor': 3, 'camp-food': 3, 'venue-vendor': 5, 'venue-food': 6 });
});

test('crossing a roof produces one bounded reciprocal loss, with an elevated clear path above it', () => {
  for (const kind of Object.keys(screening)) {
    const s = structures.find((row) => row.kind === kind);
    const [a,b] = endpoints(s);
    const samples = [];
    const detail = pathLoss(plane, c, a,b, samples);
    assert.equal(detail.dominant,s.name);
    assert.ok(samples.some((p) => p.screen === s));
    assert.ok(detail.structure > 0 && detail.structure <= -10 * Math.log10(1 - screening[kind]));
    assert.ok(Math.abs(detail.loss - pathLoss(plane,off,a,b) - detail.structure) < 1e-8);
    assert.ok(Math.abs(pathLoss(plane,c,b,a) - detail.loss) < 1e-8);
    const [highA,highB] = endpoints(s,s.height+6);
    assert.equal(pathLoss(plane,c,highA,highB,[]).structure,0);
  }
});

test('the Ferris wheel has a low chassis and a separate service trailer, with clear air above', () => {
  const trailer = structures.find(s => s.name === 'Ferris wheel · service trailer');
  const chassis = pathLoss(plane, c, ...endpoints(wheelBase), []);
  const service = pathLoss(plane, c, ...endpoints(trailer), []);
  assert.equal(chassis.dominant, wheelBase.name);
  assert.equal(service.dominant, trailer.name);
  assert.ok(service.structure > chassis.structure && chassis.structure > 0);
  assert.equal(pathLoss(plane, c, ...endpoints(wheelBase, 3), []).structure, 0);
  assert.ok(Math.abs(chassis.loss - pathLoss(plane, off, ...endpoints(wheelBase)) - chassis.structure) < 1e-8);
});

test('blocking terrain is not charged again as a lower roof and changing layers invalidates both RF caches', () => {
  const s = structures.find((s) => s.kind === 'building');
  const [a,b] = endpoints(s);
  const ground = new Float32Array(empty);
  const cliff = { ...plane, ground };
  const distance = Math.hypot(a.x-b.x,a.y-b.y);
  ground[index(a.x + (b.x-a.x)*3/distance,a.y + (b.y-a.y)*3/distance)] = 100;
  const d = pathLoss(cliff,c,a,b,[]);
  assert.ok(d.terrain > 20);
  assert.ok(d.structure < 1);
  const scan = { terrain: plane,nodes:[a,b] };
  const fingerprint = (config) => geometryTag(plane,{...config, users:2},scan.nodes);
  assert.notEqual(fingerprint(c), fingerprint(off));
  assert.notEqual(rasterKey(scan,c,0), rasterKey(scan,off,0));
});
