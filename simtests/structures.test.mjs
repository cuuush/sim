import { test } from 'node:test';
import assert from 'node:assert/strict';
import { structures } from '../web/structures.mjs';
import { structureGrid, screening, partialLoss } from '../web/structure-loss.mjs';
import { LOW, W, M, interactiveDefaults as c } from '../web/scene.mjs';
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
  const grid = structureGrid();
  const counts = {};
  for (const [i, s] of structures.entries()) {
    const x = Math.floor(s.x - LOW), y = Math.floor(s.y - LOW);
    assert.equal(grid[y * 2 * W + x], i + 1, s.name);
    assert.ok(s.width > 0 && s.depth > 0 && s.height > 0 && screening[s.kind] > 0);
    counts[s.kind] = (counts[s.kind] ?? 0) + 1;
  }
  assert.deepEqual(counts, { building: 21, stage: 8, vendor: 34, food: 13, truck: 16, tent: 38 });
  const ranked = ['tent','vendor','food','stage','building','truck'].map((k) => partialLoss(12, k));
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i] > ranked[i-1]);
  assert.ok(ranked.at(-1) < 12);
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
