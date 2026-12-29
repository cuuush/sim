// Run from the simulator root. This sensitivity test changes only one term
// in a saved link budget at a time. No traffic or route changes are implied.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = pathToFileURL(process.cwd() + '/');
const { webDefaults, festivalScenarios, generate, random, W, LOW } = await import(new URL('web/scene.mjs', root));
const { pathLoss, shadowSlots, shadowNormal, txPower, densityOf, knife, wavelength } = await import(new URL('web/rf.mjs', root));
const { receivers } = await import(new URL('web/receivers.mjs', root));
const { siteData } = await import(new URL('scripts/radio_audit.mjs', root));
const { structureGrid, structureRegistry } = await import(new URL('web/structure-loss.mjs', root));
const site = siteData();
const blocks = structureGrid(true);
const inventory = structureRegistry(true);
const hits = new Uint32Array(inventory.length), cells = new Uint32Array(inventory.length);
for (let i = 0; i < blocks.length; i++) {
  const j = blocks[i] - 1;
  if (j < 0) continue;
  cells[j]++;
  if (site.canopy[i]) hits[j]++;
}
for (const kind of new Set(inventory.map(s => s.kind))) {
  const subset = inventory.flatMap((s, i) => s.kind === kind ? [i] : []);
  const sum = values => subset.reduce((n, i) => n + values[i], 0);
  console.log(kind, sum(hits), 'canopy cells in', sum(cells), 'footprint cells');
  if (kind === 'stage') for (const i of subset) console.log(' ', inventory[i].name, hits[i], cells[i]);
}

const interp = (x, y) => {
  const u = Math.min(W-1, Math.max(0, (x - LOW - 1)/2));
  const v = Math.min(W-1, Math.max(0, (y - LOW - 1)/2));
  const i = Math.min(W-2, Math.floor(u)), j = Math.min(W-2, Math.floor(v));
  const a = u - i, b = v - j, h = site.ground, k = W*j + i;
  return (1-b)*((1-a)*h[k] + a*h[k+1]) + b*((1-a)*h[k+W] + a*h[k+W+1]);
};

// Independent slope reconstruction using the published Bullington point
// construction in ITU-R P.526-16, excluding the extra empirical term.
function terrain(d, samples, a, b, smooth) {
  const h0 = smooth ? interp(a.x, a.y) + d.ha : d.za;
  const h1 = smooth ? interp(b.x, b.y) + d.hb : d.zb;
  const length = d.d;
  let st = -Infinity, sr = -Infinity, nu = -Infinity;
  for (const { u, earth } of samples) {
    const x = u * length, y = length - x;
    const z = smooth ? interp(a.x + u*(b.x-a.x), a.y + u*(b.y-a.y)) + x*y/(2*6371000*4/3) : earth;
    st = Math.max(st, (z - h0) / x);
    sr = Math.max(sr, (z - h1) / y);
    nu = Math.max(nu, (z - h0*(1-u) - h1*u)*Math.sqrt(2*length / (wavelength*x*y)));
  }
  if (st > (h1-h0)/length) {
    const x = (h1-h0+sr*length)/(st+sr);
    const height = h0 + st*x - (h0*(length-x) + h1*x)/length;
    nu = height * Math.sqrt(2*length/(wavelength*x*(length-x)));
  }
  const flat = knife(-Math.sqrt(8*d.ha*d.hb/(wavelength*length)));
  return Math.max(0, knife(nu)-flat);
}

for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move: false };
  const { people, nodes } = generate(c, site);
  const surface = { ...site, density: densityOf(people) };
  const { levels } = receivers(c, nodes), slots = shadowSlots(nodes);
  const rng = random(19101), selected = new Set();
  const group = {};
  const measure = (key, n) => (group[key] ??= []).push(n);
  let above = 0, eligible = 0, over1km = 0, maxDiff = 0, adjusted = 0;
  let raised = 0, lower = 0;
  while (selected.size < 10000) {
    const i = Math.floor(rng() * nodes.length), j = Math.floor(rng() * nodes.length);
    const key = Math.max(i,j)*nodes.length + Math.min(i,j);
    if (i === j || selected.has(key)) continue;
    selected.add(key);
    const a = nodes[i], b = nodes[j], p = [];
    const d = pathLoss(surface, c, a, b, p);
    const raw = terrain(d, p, a, b, false);
    const smooth = terrain(d, p, a, b, true);
    maxDiff = Math.max(maxDiff, Math.abs(raw - d.terrain));
    measure('terrain', d.terrain);
    measure('terrain change, interpolation only', Math.abs(smooth - raw));
    // A conditional upper bound on the effect of canopy over structures.
    // This is not evidence that any canopy cell is wrong.
    let stacked = 0;
    for (const q of p) {
      const x = Math.floor(a.x + (b.x-a.x)*q.u) - LOW;
      const y = Math.floor(a.y + (b.y-a.y)*q.u) - LOW;
      if (blocks[2*W*y+x] && q.top && q.path - q.earth < q.top) stacked += d.d/p.length;
    }
    const noOverlap = c.forest * 26.5 * (1 - Math.exp(-0.17*Math.max(0,d.canopy-stacked)/26.5));
    measure('canopy removal at structure samples only', Math.max(0,d.forest-noOverlap));
    if (d.d > 1000) over1km++;
    if (d.canReflect) eligible++;
    else measure('flat reference on ineligible geometry', d.bounce);
    const loss = d.loss + shadowNormal(c.seed, slots[i], slots[j]) * c.shadow;
    for (const [tx, rx] of [[a,j], [b,i]]) {
      const threshold = txPower(c, tx) - levels[rx];
      const audible = loss <= threshold;
      if (audible) above++;
      if (audible !== (loss + smooth - raw <= threshold)) adjusted++;
      if (!d.canReflect && audible !== (loss - d.bounce <= threshold)) {
        if (audible) lower++; else raised++;
      }
    }
  }
  assert.ok(maxDiff < 1e-7);
  console.log({scene, radios: nodes.length, selected: selected.size, over1km, maxDiff, eligible, above, adjusted, raised, lower});
  for (const [name, values] of Object.entries(group)) {
    values.sort((a,b) => a-b);
    console.log(name, 'median, p95, p99, max', [.5,.95,.99,1].map(q => values[Math.ceil(q*values.length)-1].toFixed(3)),
      'over 3 dB', values.filter(v=>v>3).length);
  }
}
