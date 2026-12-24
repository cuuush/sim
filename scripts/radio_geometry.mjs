// Offline ground-contact, reciprocity and fleet growth tests. No UI dependencies.
// node scripts/radio_geometry.mjs > out/radio-geometry.json
import assert from 'node:assert/strict';
import { edges, grid, siteData } from './radio_audit.mjs';
import { grow } from '../web/growth.mjs';
import { setup } from '../web/journeys.mjs';
import { snapshot, unpackPaths, siteTag } from '../web/paths.mjs';
import { freeSpace, index, modem, pathLoss, densityOf, reflection, wavelength, txPower } from '../web/rf.mjs';
import { festivalDefaults as c, generate, random } from '../web/scene.mjs';
import { siteCandidate } from '../web/planning.mjs';

const site = siteData();
site.tag = siteTag(site);
const night = generate(c, site);
const trip = setup(c, 'back40', site);
const median = (values) => {
  const ordered = values.slice().sort((a, b) => a - b);
  const mid = (ordered.length - 1) / 2;
  return (ordered[Math.floor(mid)] + ordered[Math.ceil(mid)]) / 2;
};

function contacts({ config, base, source }) {
  const terrain = { ...site, density: densityOf(base.people) };
  const pairs = [];
  for (let i = 0; i < config.users; i++) {
    if (i !== source) pairs.push([source, i]);
    const j = (37 * i + 11) % config.users;
    if (i !== j) pairs.push([i, j]);
  }
  let allowed = 0,
    above1 = 0,
    maxReciprocityDb = 0,
    highest = null;
  for (const [i, j] of pairs) {
    const a = base.nodes[i],
      b = base.nodes[j];
    const d = pathLoss(terrain, config, a, b, []);
    const reverse = pathLoss(terrain, config, b, a);
    maxReciprocityDb = Math.max(maxReciprocityDb, Math.abs(d.loss - reverse));
    if (!d.canReflect) continue;
    allowed++;
    const u = d.ha / (d.ha + d.hb);
    const x = a.x + u * (b.x - a.x),
      y = a.y + u * (b.y - a.y);
    const reference = (d.za - d.ha) * (1 - u) + (d.zb - d.hb) * u;
    const ground = site.ground[index(x, y)] + ((d.d * d.d) / (2 * (4 / 3) * 6371000)) * u * (1 - u);
    const gapM = reference - ground;
    above1 += Number(gapM > 1);
    if (!highest || gapM > highest.gapM)
      highest = { from: i + 1, to: j + 1, fromArea: a.name, toArea: b.name, gapM };
  }
  return { checked: pairs.length, maxReciprocityDb, allowed, above1, highest };
}

function crowd() {
  const rng = random(721),
    terrain = { ...site, density: densityOf(night.people) };
  const losses = [],
    body = [],
    seen = new Set();
  while (losses.length < 1000) {
    const i = Math.floor(rng() * c.users),
      j = Math.floor(rng() * c.users);
    if (i === j || seen.has(i * c.users + j)) continue;
    seen.add(i * c.users + j);
    const d = pathLoss(terrain, c, night.nodes[i], night.nodes[j], []);
    losses.push(d.crowd);
    body.push(d.body);
  }
  return {
    links: losses.length,
    medianDb: median(losses),
    medianWearDb: median(body),
    over20Db: losses.filter((v) => v > 20).length,
    over23Db: losses.filter((v) => v > 23).length,
  };
}
function direct(a, b) {
  const samples = [];
  const d = pathLoss({ ...site, density: densityOf(trip.base.people) }, trip.config, a, b, samples);
  const g = edges(d, samples);
  return {
    ...d,
    angleDegrees: (g.angle * 180) / Math.PI,
    virtualRiseM: g.peak,
    singleRoofDb: g.single,
    medianMarginDb: d.rssi - modem(trip.config).threshold,
  };
}
function growth() {
  const more = { ...c, users: 800 };
  const grown = grow(night, c, site, more.users);
  assert.equal(grown.people, night.people);
  const terrain = { ...site, density: densityOf(night.people) };
  function scan(config, nodes, key) {
    const data = unpackPaths(grid(key));
    const s = snapshot(terrain, config, nodes, null, data);
    assert.equal(s.tag, data.tag);
    return s.loss;
  }
  const first = scan(c, night.nodes, 'paths'),
    last = scan(more, grown.nodes, 'growth-0');
  const threshold = modem(c).threshold;
  const audits = [];
  const all = [];
  for (let b = 0; b < c.beacons; b++) {
    const tag = c.users + b,
      shifted = more.users + b;
    const mast = night.nodes[tag];
    assert.equal(grown.nodes[shifted], mast);
    const deltas = [];
    let old = 0,
      newCount = 0,
      changed = 0,
      upChanged = 0;
    for (let i = 0; i < c.users; i++) {
      assert.equal(night.nodes[i], grown.nodes[i]);
      const a = first[night.nodes.length * tag + i],
        d = last[grown.nodes.length * shifted + i];
      const oldOk = txPower(c, mast) - a >= threshold,
        newOk = txPower(c, mast) - d >= threshold;
      old += +oldOk;
      newCount += +newOk;
      changed += +(oldOk !== newOk);
      const power = txPower(c, night.nodes[i]);
      upChanged += +(power - a >= threshold !== power - d >= threshold);
      deltas.push(Math.abs(a - d));
    }
    all.push(...deltas);
    audits.push({
      beacon: b + 1,
      area: mast.name,
      old,
      newCount,
      changed,
      upChanged,
      medianAbsChangeDb: median(deltas),
    });
  }
  const total = (key) => audits.reduce((s, x) => s + x[key], 0);
  return {
    retainedPairs: all.length,
    changedLoss: all.filter((x) => x > 0).length,
    medianAbsChangeDb: median(all),
    changedDown: total('changed'),
    changedUp: total('upChanged'),
    audits,
  };
}
const from = trip.base.nodes[trip.source],
  to = trip.base.nodes[trip.friend];
const candidate = siteCandidate(site, { x: 1455, y: 1230 });
const data = {
  seed: c.seed,
  reference1km: {
    wavelengthM: wavelength,
    freeSpaceDb: freeSpace(1000),
    midpointRadiusM: Math.sqrt(250 * wavelength),
    travelUs: (1000 / 299792458) * 1e6,
    smoothGroundDb: reflection(1000, 1.22, 1.22),
  },
  nightContacts: contacts({ config: c, base: night, source: c.users + 2 }),
  campContacts: contacts(trip),
  nightCrowd: crowd(),
  direct: direct(from, to),
  from3m: direct({ ...candidate, radioHeight: 3 }, to),
  from5m: direct({ ...candidate, radioHeight: 5 }, to),
  growth: growth(),
};
console.log(
  JSON.stringify(data, (k, v) => (typeof v === 'number' && Math.abs(v) > 1e-9 ? +v.toFixed(6) : v), 2),
);
