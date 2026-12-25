// Offline model sensitivities on the *published* Back 40 trip. No change to
// web defaults. Run from the repository root with Node 20+.
//   node scripts/radio_audit.mjs > out/radio-audit.csv
// Optional numeric arguments run individual radio-layout seeds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { setup } from '../web/journeys.mjs';
import { simulate } from '../web/network.mjs';
import { siteCandidate, scorePlan } from '../web/planning.mjs';
import {
  crowdLoss,
  densityOf,
  readSite,
  modem,
  pathLoss,
  knife,
  wavelength,
  txPower,
  shadowSlots,
  shadowNormal,
} from '../web/rf.mjs';
import { festivalDefaults, random } from '../web/scene.mjs';
import { vehicles } from '../web/vehicles.mjs';

export function grid(name) {
  const b = gunzipSync(readFileSync(new URL('../web/data/' + name + '.bin.gz', import.meta.url)));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
export function siteData() {
  const site = readSite(grid('site'), grid('canopy'));
  site.cars = vehicles(festivalDefaults.occupancy, festivalDefaults.crowdSeed, false).heights;
  return site;
}

// Recover the two virtual-horizon slopes from the actual profile samples.
// Their angular separation is a warning for the small-angle approximation.
// For a roof sensitivity retain the terrain baseline, but compare it to
// just the strongest sampled roof rather than a pair of roof horizons.
export function edges(d, samples) {
  let left = 0,
    right = 0,
    roofV = -Infinity;
  for (const p of samples) {
    const excess = p.earth + p.car - p.ray;
    left = Math.max(left, excess / p.u);
    right = Math.max(right, excess / (1 - p.u));
    if (p.car) roofV = Math.max(roofV, (Math.SQRT2 * excess) / p.r);
  }
  const diff = d.zb - d.za;
  const angle = Math.atan((diff + left) / d.d) - Math.atan((diff - right) / d.d);
  const flat = knife(-Math.sqrt((8 * d.ha * d.hb) / (wavelength * d.d)));
  const single = Math.max(0, knife(roofV) - flat - d.terrain);
  const peak = left > 0 ? (left * right) / (left + right) : 0;
  return { angle, peak, single };
}
const normal = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const variants = [
  'published',
  'ambientPlus6',
  'trees075',
  'trees125',
  'wearer3',
  'halfGroundBlocked',
  'strongestRoof',
  'sharedShadow',
  'crowd20',
  'crowd30',
  'isolated',
  'mutedExtra',
  'turbo2',
];
// Same pair order as matrix(). Build numerical brackets in one pass.
// x_ij is pair-normal. (x_ij / sqrt(2) + (z_i + z_j) / 2) has unit variance,
// giving correlation 0.25 to pairs sharing one endpoint. Unfitted stress test.
export function trace(terrain, c, nodes) {
  const n = nodes.length;
  const slots = shadowSlots(nodes),
    terminal = random(c.seed + 829371);
  const z = nodes.map(() => normal(terminal));
  const columns = [
    'published',
    'trees075',
    'trees125',
    'wearer3',
    'halfGroundBlocked',
    'strongestRoof',
    'sharedShadow',
    'crowd20',
    'crowd30',
  ];
  const matrix = Object.fromEntries(columns.map((key) => [key, new Float32Array(n * n).fill(Infinity)]));
  const low = { ...c, crowdCap: 20 },
    high = { ...c, crowdCap: 30 };
  const flags = new Uint8Array(n * n);
  for (let i = 1; i < n; i++)
    for (let j = 0; j < i; j++) {
      const samples = [],
        t = {};
      const d =
        slots[i] > slots[j]
          ? pathLoss(terrain, c, nodes[i], nodes[j], samples, t)
          : pathLoss(terrain, c, nodes[j], nodes[i], samples, t);
      const g = edges(d, samples),
        pair = shadowNormal(c.seed, slots[i], slots[j]);
      const L = d.loss + c.shadow * pair;
      const values = [
        L,
        L - 0.25 * d.forest,
        L + 0.25 * d.forest,
        L + (3 - c.wear) * t.facing,
        L - (d.blocked ? 0.5 * Math.max(0, d.bounce) : 0),
        L - d.vehicle + g.single,
        d.loss + c.shadow * (pair * Math.SQRT1_2 + 0.5 * (z[i] + z[j])),
        L - d.crowd + crowdLoss(low, t.people),
        L - d.crowd + crowdLoss(high, t.people),
      ];
      const k = i * n + j;
      flags[k] =
        Number(!d.canReflect) |
        (2 * Number(d.blocked)) |
        (4 * Number(g.angle > 0.2)) |
        (8 * Number(d.vehicle > 0)) |
        (16 * Number(g.peak > 10)) |
        (32 * Number(!d.canReflect && d.bounce >= 10)) |
        (64 * Number(d.vehicle - g.single >= 6));
      for (let col = 0; col < columns.length; col++) {
        const v = values[col];
        assert.ok(Number.isFinite(v));
        matrix[columns[col]][k] = matrix[columns[col]][j * n + i] = v;
      }
    }
  return { matrix, flags, nodes };
}

export function topLeft(matrix, size, n) {
  if (n === size) return matrix;
  const out = new Float32Array(n * n);
  for (let i = 0; i < n; i++) out.set(matrix.subarray(i * size, i * size + n), i * n);
  return out;
}

export function runCase(c, source, friend, traceData, withExtra, key) {
  const { matrix, flags, nodes: all } = traceData;
  const n = all.length - Number(!withExtra),
    nodes = all.slice(0, n);
  const settings = {
    ...c,
    beacons: n - c.users,
    extraNoise: c.extraNoise + Number(key === 'ambientPlus6') * 6,
  };
  if (key === 'turbo2') Object.assign(settings, { preset: 'MediumTurbo', hops: 2 });
  if (key === 'mutedExtra') settings.offlineBeacons = [all.length - 1];
  const threshold = modem(settings).threshold;
  const loss = topLeft(matrix[key] ?? matrix.published, all.length, n);
  const margin = (i, j) => txPower(settings, nodes[i]) - loss[i * n + j] - threshold;
  const r = simulate(settings, [{ nodes, loss }], source, friend, true, false, key === 'isolated');
  const score = scorePlan(r, [friend]);
  const extra = all.length - 1;
  const via = (path) => path.some((leg) => leg.from === extra);
  const round = (v) => +v.toFixed(4);
  let usable = 0,
    changed = 0,
    blocked = 0,
    steep = 0,
    roofs = 0,
    high = 0,
    noBounce = 0,
    penalty = 0,
    singleGap = 0;
  const original = modem(c).threshold;
  for (let i = 1; i < n; i++)
    for (let j = 0; j < i; j++) {
      const k = i * all.length + j,
        v = flags[k];
      noBounce += v & 1;
      blocked += (v >> 1) & 1;
      steep += (v >> 2) & 1;
      roofs += (v >> 3) & 1;
      high += (v >> 4) & 1;
      penalty += (v >> 5) & 1;
      singleGap += (v >> 6) & 1;
      for (const id of [i, j]) {
        const before = txPower(c, nodes[id]) - matrix.published[k] >= original;
        const after = txPower(settings, nodes[id]) - loss[i * n + j] >= threshold;
        usable += Number(after);
        changed += Number(before !== after);
      }
    }
  return {
    seed: c.seed,
    model: key,
    extra_m: withExtra ? 3 : 0,
    paths: (n * (n - 1)) / 2,
    no_clear_bounce: noBounce,
    blocked,
    angle_over_02: steep,
    vehicle_loss: roofs,
    virtual_rise_gt_10m: high,
    no_clear_bounce_penalty_ge10db: penalty,
    roof_gap_6db: singleGap,
    directed_usable: usable,
    changed_status: changed,
    direct_margin_db: round(margin(source, friend)),
    sender_to_extra_db: withExtra ? round(margin(source, extra)) : '',
    extra_to_friend_db: withExtra ? round(margin(extra, friend)) : '',
    friend_to_extra_db: withExtra ? round(margin(friend, extra)) : '',
    sends: score.n,
    heard: score.hits,
    ack: score.confirmed,
    via_extra: r.trials.filter((t) => via(t.route)).length,
    ack_via_extra: r.trials.filter((t) => via(t.reply)).length,
    tx_sec_per_send: round(score.airtime),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = siteData();
  const candidate = siteCandidate(site, { x: 1455, y: 1230 });
  assert.equal(candidate.name, 'Back 40');
  const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
  let header;
  for (const seed of seeds) {
    const { config: c, base, source, friend } = setup({ ...festivalDefaults, seed }, 'back40', site);
    assert.equal(base.nodes[source].name, 'Back 40');
    assert.equal(base.nodes[friend].name, 'Kilowatt');
    const terrain = { ...site, density: densityOf(base.people) };
    const data = trace(terrain, c, base.nodes.concat({ ...candidate, radioHeight: 3 }));
    for (const model of variants)
      for (const more of [false, true]) {
        if ((model === 'mutedExtra' && !more) || (model === 'turbo2' && more)) continue;
        const row = runCase(c, source, friend, data, more, model);
        if (!header) {
          header = Object.keys(row);
          console.log(header.join(','));
        }
        console.log(header.map((k) => row[k]).join(','));
      }
  }
}
