// Run node scripts/camps-obstructions.mjs from the repository root.
// Quiet direct-path diagnostics. No change to the map or the RF model.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { camps, webDefaults, generate, festivalScenarios, M, W, parked } from '../web/scene.mjs';
import { structures } from '../web/structures.mjs';
import { pathLoss, densityOf, shadowNormal, shadowSlots } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';

const site = siteData();
const lanes = { ...site, density: new Float32Array(W * W) };
const bare = { ...lanes, ignoreRoofs: true }; // Keep the same sampling grid.
const [, west, top, , bottom] = camps.find(s => s[0] === 'Camp Bass');
const pitchPair = 2 * 35 * 0.3048 + 5.5;
const probes = [];
// Four centerlines, start 15 m into the field, advance by 1 m.
for (let lane = 0; lane < 4; lane++) {
  for (let n = 0; n < 120; n++) {
    const x = west + (15 + n) / M;
    const y = (top + bottom) / 2 + (lane - 2.5) * pitchPair / M;
    const a = { x, y, radioHeight: 1.22 };
    function extra(dx, dy, radioHeight = 1.22) {
      const b = { x: x + dx / M, y: y + dy / M, radioHeight };
      assert(!parked(lanes, a) && !parked(lanes, b));
      return pathLoss(lanes, webDefaults, a, b) - pathLoss(bare, webDefaults, a, b);
    }
    const d = 2 * pitchPair;
    const across = extra(0, d), shifted = extra(3, d);
    probes.push({ along: extra(d, 0), across, raised: extra(0, d, 3), shifted, swing: Math.abs(shifted - across) });
  }
}
for (const field of Object.keys(probes[0])) {
  const values = probes.map(row => row[field]).sort((a, b) => a - b);
  console.log(field, { count: values.length, zero: values.filter(x => Math.abs(x) < 1e-6).length,
    medianDb: (values[239] + values[240]) / 2, atLeast6: values.filter(x => x >= 6).length });
}

const stages = structures.filter(s => ['Ranch Arena', 'Sherwood Court', 'Tripolee'].includes(s.name));
const trucks = structures.filter(s => s.kind === 'truck');
assert.equal(stages.length, 3);
console.log('Service vehicles', trucks.length);
// Exact 2-D line clip in local axes, including Tripolee's reversed front.
// For wing = ±1, test an illustrative 5 × 1 m strip beside the stage lip.
function crosses(a, b, s, wing = 0) {
  const angle = (s.angle + (s.name === 'Tripolee' ? 180 : 0)) * Math.PI / 180;
  const c = Math.cos(angle), t = Math.sin(angle);
  let enter = 0, exit = 1;
  const axes = [
    [c, t, wing ? 5 : s.width, wing * (s.width / 2 + 2.5)],
    [-t, c, wing ? 1 : s.depth, wing ? s.depth / 2 - 0.5 : 0],
  ];
  for (const [x, y, extent, center] of axes) {
    const p = M * ((a.x - s.x) * x + (a.y - s.y) * y) - center;
    const v = M * ((b.x - a.x) * x + (b.y - a.y) * y);
    if (Math.abs(v) < 1e-10) {
      if (Math.abs(p) > extent / 2) return false;
      continue;
    }
    const from = (-extent / 2 - p) / v, to = (extent / 2 - p) / v;
    enter = Math.max(enter, Math.min(from, to));
    exit = Math.min(exit, Math.max(from, to));
    if (enter >= exit) return false;
  }
  return true;
}
for (const scene of ['day', 'night']) {
  const totals = { uplinks: 0, heard: 0, heardNoCars: 0, anyCamp: 0, anyCampNoCars: 0,
    wing: 0, wingAudible: 0, wingSoleAccess: 0, trucks: 0, missed: 0, extra: 0 };
  for (let seed = 42; seed <= 46; seed++) {
    const c = { ...webDefaults, ...festivalScenarios[scene], scene, seed };
    const { nodes, people } = generate(c, site);
    const terrain = { ...site, density: densityOf(people) };
    const other = { ...terrain, ignoreRoofs: true };
    const { levels } = receivers(c, nodes), slots = shadowSlots(nodes);
    for (let i = 0; i < c.users; i++) {
      let audible = 0, viaWing = 0, noCars = 0;
      for (let j = c.users; j < nodes.length; j++) {
        // Use the matrix's trace direction. The receiving device is the camp client.
        const a = nodes[j], b = nodes[i], obstacles = [];
        const loss = pathLoss(terrain, c, a, b, null, null, obstacles);
        const shadow = shadowNormal(c.seed, slots[i], slots[j]) * c.shadow;
        const heard = c.power - Math.fround(loss + shadow) >= levels[j];
        const clear = c.power - Math.fround(pathLoss(other, c, a, b) + shadow) >= levels[j];
        totals.uplinks++;
        totals.heard += heard;
        totals.heardNoCars += clear;
        audible += heard;
        noCars += clear;
        const wing = stages.some(s => crosses(a, b, s, 1) || crosses(a, b, s, -1)) &&
          !stages.some(s => crosses(a, b, s));
        totals.wing += wing;
        totals.wingAudible += heard && wing;
        viaWing += heard && wing;
        const exact = trucks.some(s => crosses(a, b, s));
        const reported = obstacles.some(q => q.screen.kind === 'truck');
        totals.trucks += exact;
        totals.missed += exact && !reported;
        totals.extra += !exact && reported;
      }
      totals.anyCamp += audible > 0;
      totals.anyCampNoCars += noCars > 0;
      totals.wingSoleAccess += audible > 0 && audible === viaWing;
    }
  }
  assert.equal(totals.missed, 0);
  assert.equal(totals.extra, 0);
  assert(totals.trucks > 0 && totals.trucks < totals.uplinks);
  console.log(scene, totals);
}
