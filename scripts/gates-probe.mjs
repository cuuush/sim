// Run in the simulator repository root. No cached path data or packet simulation.
import assert from 'node:assert/strict';
import { webDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { siteData } from './radio_audit.mjs';
import { densityOf, pathLoss } from '../web/rf.mjs';
import { entries } from '../web/footways.mjs';
const site = siteData();
const receiver = (x, y) => ({ x, y, radioHeight: 1.22 });
const round = n => Math.round(n * 100) / 100;

// Compare the effective path length, the short-path rate, and the global
// multiplier independently. None of these changes is a wet-weather model.
const empty = new Float32Array(site.ground.length);
const dB = (length, slope) => 26.5 * (1 - Math.exp(-slope * length / 26.5));
const routes = [
  [[1185, 518], [1199, 690]],
  [[1181, 484], [1190, 734]],
  [[1240, 576], [1297, 658]],
];
for (const [a, b] of routes) {
  const p = pathLoss({ ...site, density: empty }, webDefaults, receiver(...a), receiver(...b), []);
  const L = p.canopy;
  assert.ok(Math.abs(p.forest - dB(L, 0.17)) < 1e-8);
  console.log('trees', {
    a, b, length: round(p.d), exposure: round(L), base: round(p.forest),
    halfDepth: round(dB(L / 2, 0.17)), gammaPlus20: round(dB(L, 0.17 * 1.2)),
    fullMultiplier120: round(p.forest * 1.2),
  });
}

// At each time compare all people in each gate rectangle to the initial state.
// A flat count alone could conceal arrivals balanced by departures.
function gateCounter(g) {
  const sin = Math.sin(g.angle), cos = Math.cos(g.angle), half = g.lanes * g.pitch / 2;
  const start = new Set(), changed = new Set(), counts = [];
  return {
    sample(people, original) {
      const present = new Set();
      for (let j = 0; j < people.length; j += 2) {
        const dx = people[j] - g.x, dy = people[j + 1] - g.y;
        const u = -dx * cos - dy * sin, v = -dx * sin + dy * cos;
        if (u < 0 || u > g.length || Math.abs(v) > half) continue;
        present.add(j);
        if (!counts.length) start.add(j);
        if (!start.has(j) || people[j] !== original[j] || people[j + 1] !== original[j + 1]) changed.add(j);
      }
      for (const j of start) if (!present.has(j)) changed.add(j);
      counts.push(present.size);
    },
    summary: () => [Math.min(...counts), Math.max(...counts), changed.size],
  };
}

// East-west links 12 m long at selected path junctions, including one on the
// Tripolee approach. Anonymous endpoints isolate ambient pedestrian loss.
const centres = [
  [1181, 484], [1221, 479], [1129, 492], [1185, 518], [1240, 576],
  [1199, 690], [1190, 734], [1086, 837], [994, 923],
];
const lines = centres.map(([x, y]) => [receiver(x - 4, y), receiver(x + 4, y)]);

for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move: true,
    setMotion: 'change', setStage: 1, moveShare: 5, departShare: 40 };
  const base = generate(c, site);
  const queues = entries.map(gateCounter), loss = lines.map(() => []);
  for (let t = 0; t <= 600; t += 5) {
    const { people } = movement(base, c, t);
    for (const g of queues) g.sample(people, base.people);
    const terrain = { ...site, density: densityOf(people) };
    for (const [i, [a, b]] of lines.entries()) loss[i].push(pathLoss(terrain, c, a, b, []).crowd);
  }
  console.log(scene, 'gates min/max/changed', queues.map(g => g.summary()));
  const nearest60 = [], nearest15 = [], linear60 = [];
  for (const [i, row] of loss.entries()) {
    const diff = row.map((v, k) => Math.abs(v - row[Math.round(k / 12) * 12]));
    nearest60.push(...diff);
    for (const [k, v] of row.entries()) {
      nearest15.push(Math.abs(v - row[Math.round(k / 3) * 3]));
      const left = Math.floor(k / 12) * 12, right = Math.ceil(k / 12) * 12;
      const fraction = (k - left) / 12;
      linear60.push(Math.abs(v - (1 - fraction) * row[left] - fraction * row[right]));
    }
    const peak = Math.max(...diff);
    console.log(centres[i].join(','), 'max dB difference', round(peak), 'time', 5 * diff.indexOf(peak));
  }
  for (const [mode, arr] of Object.entries({ nearest60, nearest15, linear60 })) {
    arr.sort((a, b) => a - b);
    console.log(mode, 'absolute dB difference, n, median, p95, max', arr.length,
      [0.5, 0.95, 1].map(q => round(arr[Math.ceil(arr.length * q) - 1])));
  }
}
