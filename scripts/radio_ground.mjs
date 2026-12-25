// Offline sensitivity, matched to d39fe16. Run from a Checkout root with Node 20+:
//   node scripts/radio_ground.mjs > out/radio-ground.json
// Uses the sim package for geometry, non-ground terms, stored paired shadow and
// packet timing. Ground coefficient and coherent complex addition are independent.
// ITU-R P.527-6 Table 2, eqs (8)-(13), (58)-(70):
// https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.527-6-202109-I!!PDF-E.pdf#page=21
// ITU-R P.530-19 eqs (127),(129)-(131),(136)-(137):
// https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.530-19-202509-I!!PDF-E.pdf#page=47
// Isolates dielectric and roughness effects under the same flat-plane two-ray
// reference. Not a full P.530 model. No measured ground moisture, antenna
// pattern, local field data, finite patch, diffuse scatter or divergence model.
import assert from 'node:assert/strict';
import { grid as read, siteData } from './radio_audit.mjs';
import { generate, festivalDefaults as defaults, distance, LOW, W } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import {
  modem,
  reflection as published,
  densityOf,
  antennaHeight,
  txPower,
  pathLoss,
  index,
} from '../web/rf.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { simulate } from '../web/network.mjs';
import { siteCandidate, scorePlan } from '../web/planning.mjs';
const f = 0.915,
  lambda = 299792458 / (f * 1e9);
const round = (v) => +v.toFixed(5);
const distns = (values) => {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return [0.05, 0.5, 0.95, 1].map((q) => round(sorted[Math.floor(q * (sorted.length - 1))]));
};
// beta' and beta'' use percentages, mv fractional water volume. P.527-6
// Table 2 sandy loam as an example, not an assertion about the site.
function earth(mv, T = 23) {
  const rhoS = 2.66,
    rhoB = 1.6006,
    sand = 51.52,
    clay = 13.42,
    alpha = 0.65;
  assert(mv > 0 && mv < 1 - rhoB / rhoS);
  const t = 300 / (T + 273.15) - 1,
    es = 77.66 + 103.3 * t,
    e1 = 0.0671 * es,
    eInf = 3.52 - 7.52 * t;
  const f1 = 20.2 - 146.4 * t + 316 * t * t,
    u = f / f1,
    v = u / 39.8;
  const sigma1 = 0.0467 + 0.2204 * rhoB - 0.004111 * sand - 0.006614 * clay;
  const sigma2 = -1.645 + 1.939 * rhoB - 0.0225622 * sand + 0.01594 * clay;
  const r = f / 1.35,
    x = (sigma1 - sigma2) / (1 + r * r);
  const scale = ((18 / f) * (rhoS - rhoB)) / (rhoS * mv);
  const p1 = (es - e1) / (1 + u * u),
    p2 = (e1 - eInf) / (1 + v * v);
  const wr = p1 + p2 + eInf + scale * r * x,
    wi = u * p1 + v * p2 + scale * (sigma2 + x);
  const mineral = (1.01 + 0.44 * rhoS) ** 2 - 0.062;
  const betaR = 1.2748 - 0.00519 * sand - 0.00152 * clay,
    betaI = 1.33797 - 0.00603 * sand - 0.00166 * clay;
  const er = (1 + (rhoB / rhoS) * (mineral ** alpha - 1) + mv ** betaR * wr ** alpha - mv) ** (1 / alpha);
  const ei = (mv ** betaI * wi ** alpha) ** (1 / alpha);
  return [er, -ei];
}
// exp(+j omega t) sign convention. Compute normalized vertical admittance
// sqrt(epsilon - cos^2(grazing))/epsilon as a complex quantity, then Fresnel
// Gamma, then add direct and reflected phasors. A rationalized path difference
// avoids loss of precision at large d. Roughness multiplies only reflected field.
function coherent(d, h1, h2, { epsilon: [a, b], sigmaH = 0, pol = 'V' }) {
  const r = Math.sqrt(d * d + (h1 - h2) ** 2),
    s = Math.sqrt(d * d + (h1 + h2) ** 2);
  const q = (h1 + h2) / s,
    arg = a - (1 - q * q),
    A = Math.sqrt((Math.hypot(arg, b) + arg) / 2),
    B = b / (2 * A);
  const sr = pol === 'V' ? (A * a + B * b) / (a * a + b * b) : A;
  const si = pol === 'V' ? (B * a - A * b) / (a * a + b * b) : B;
  const denominator = (q + sr) ** 2 + si * si;
  const re = (q * q - sr * sr - si * si) / denominator,
    im = (-2 * q * si) / denominator;
  const z = ((40 * Math.PI * f * sigmaH * q) / 3) ** 2 / 2;
  const rough = Math.sqrt((1 + z) / (1 + 2.35 * z + 2 * Math.PI * z * z));
  const phase = (((2 * Math.PI) / lambda) * 4 * h1 * h2) / (r + s);
  const scale = (r / s) * rough;
  const real = 1 + scale * (re * Math.cos(phase) + im * Math.sin(phase));
  const imag = scale * (im * Math.cos(phase) - re * Math.sin(phase));
  return -20 * Math.log10(Math.hypot(real, imag));
}
const variants = {
  real15: { epsilon: [15, 0] },
  loam10: { epsilon: earth(0.1) },
  loam30: { epsilon: earth(0.3) },
  loam30rough10cm: { epsilon: earth(0.3), sigmaH: 0.1 },
  horizontal15: { epsilon: [15, 0], pol: 'H' },
};
const keys = Object.keys(variants);
const test = { trials: 0, maxAbsDiff_dB: 0 };
for (const h1 of [0.5, 1.22, 2.4, 3, 5, 10])
  for (const h2 of [0.5, 1.22, 2.4, 3, 5, 10]) {
    assert(Math.abs(coherent((h1 + h2) * Math.sqrt(15), h1, h2, variants.real15)) < 1e-12);
    for (let i = 0; i < 400; i++) {
      const d = 3600 ** (i / 399);
      const current = published(d, h1, h2),
        reference = coherent(d, h1, h2, variants.real15);
      assert(Math.abs(reference - coherent(d, h2, h1, variants.real15)) < 1e-11);
      test.maxAbsDiff_dB = Math.max(test.maxAbsDiff_dB, Math.abs(reference - current));
      test.trials++;
    }
  }
assert(test.maxAbsDiff_dB < 1e-6);
const examples = [];
for (const h1 of [1.22, 3, 5])
  for (const distance of [10, 30, 100, 300, 1000, 2000]) {
    const row = { h1, h2: 1.22, distance };
    for (const key of keys) row[key] = round(coherent(distance, h1, row.h2, variants[key]));
    examples.push(row);
  }
const site = siteData();
site.tag = siteTag(site);
// Test whether the nominal specular point actually has surface support.
// This check is diagnostic. The empirical 15 cm screening tolerance is taken
// from the existing display rule. Support does not prove a reflected path.
function contact(site, c, a, b) {
  const samples = [];
  const x = pathLoss(site, c, a, b, samples);
  const u = x.ha / (x.ha + x.hb),
    xx = a.x + u * (b.x - a.x),
    yy = a.y + u * (b.y - a.y);
  const curv = ((x.d * x.d) / (2 * (4 / 3) * 6371000)) * u * (1 - u);
  const support = site.ground[index(xx, yy)] + curv;
  const expected = (x.za - x.ha) * (1 - u) + (x.zb - x.hb) * u;
  const gap = expected - support;
  const car = site.cars[Math.floor(2 * (yy - LOW)) * 4 * W + Math.floor(2 * (xx - LOW))];
  const clears =
    !x.blocked &&
    samples.every((p) => p.ray - p.earth - p.car + 0.15 >= 2 * Math.min((1 - p.u) * x.ha, p.u * x.hb));
  return {
    blocked: x.blocked,
    clears,
    supported: clears && !car && Math.abs(gap) <= 0.15,
    floating: clears && gap > 1,
    gap,
    loss: x.bounce,
  };
}
const samples = [];
for (const kind of ['night', 'back40']) {
  const {
    base,
    config: c,
    source,
    friend,
  } = kind === 'night' ? { base: generate(defaults, site), config: defaults } : setup(defaults, kind, site);
  const terrain = { ...site, density: densityOf(base.people) };
  const bundle = unpackPaths(read(kind === 'night' ? 'paths' : 'back40'));
  const initial = snapshot(terrain, c, base.nodes, null, bundle);
  assert.equal(initial.tag, bundle.tag);
  const point = siteCandidate(site, { x: 1455, y: 1230 });
  const baseline = (n) => new Float32Array(n * n).fill(Infinity);
  for (const extra of kind === 'night' ? [0] : [0, 2.4, 3, 5]) {
    const nodes = extra ? base.nodes.concat({ ...point, radioHeight: extra }) : base.nodes;
    const settings = { ...c, beacons: nodes.length - c.users },
      n = nodes.length;
    const original = extra ? snapshot(terrain, settings, nodes, initial).loss : initial.loss;
    const beacon = extra ? n - 1 : kind === 'night' ? 502 : null;
    const survey =
      beacon == null ? [] : nodes.slice(0, c.users).map((a) => contact(terrain, settings, a, nodes[beacon]));
    const domain = survey.length
      ? Object.fromEntries(
          ['blocked', 'clears', 'supported', 'floating'].map((k) => [k, survey.filter((q) => q[k]).length]),
        )
      : null;
    const row = { kind, extra_m: extra, n, pairedLinks: (n * (n - 1)) / 2, domain, runs: {} };
    const matrix = Object.fromEntries(keys.map((k) => [k, baseline(n)]));
    const change = Object.fromEntries(keys.map((k) => [k, []]));
    const roughOnly = [];
    for (let i = 1; i < n; i++)
      for (let j = 0; j < i; j++) {
        const a = nodes[i],
          b = nodes[j],
          h1 = antennaHeight(c, a),
          h2 = antennaHeight(c, b),
          d = Math.max(1, distance(a, b));
        const current = published(d, h1, h2);
        for (const key of keys) {
          const delta = coherent(d, h1, h2, variants[key]) - current;
          change[key].push(delta);
          matrix[key][i * n + j] = matrix[key][j * n + i] =
            original[i * n + j] + (key === 'real15' ? 0 : delta);
        }
        roughOnly.push(Math.abs(change.loam30rough10cm.at(-1) - change.loam30.at(-1)));
      }
    row.absRoughnessEffect_dB = distns(roughOnly);
    const th = modem(settings).threshold;
    for (const key of keys) {
      const loss = matrix[key];
      const margin = (i, j) => txPower(settings, nodes[i]) - loss[i * n + j] - th;
      let usable = 0,
        flips = 0,
        down = 0,
        up = 0,
        both = 0,
        mediumTurboDown = 0,
        mediumTurboUp = 0;
      const turboThreshold = modem({ ...settings, preset: 'MediumTurbo' }).threshold;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          if (i !== j) {
            const label = margin(i, j) >= 0;
            usable += Number(label);
            flips += Number(label !== txPower(settings, nodes[i]) - original[i * n + j] >= th);
          }
      for (let j = 0; beacon != null && j < c.users; j++) {
        down += Number(margin(beacon, j) >= 0);
        up += Number(margin(j, beacon) >= 0);
        both += Number(margin(beacon, j) >= 0 && margin(j, beacon) >= 0);
        mediumTurboDown += Number(margin(beacon, j) >= turboThreshold - th);
        mediumTurboUp += Number(margin(j, beacon) >= turboThreshold - th);
      }
      const r = (row.runs[key] = {
        delta_dB: distns(change[key]),
        absDelta_dB: distns(change[key].map(Math.abs)),
        usable,
        flips,
      });
      if (beacon != null) {
        const subset = change[key].slice((beacon * (beacon - 1)) / 2, (beacon * (beacon - 1)) / 2 + c.users);
        r.beacon = { down, up, both, mediumTurboDown, mediumTurboUp };
        r.supportedDelta_dB = distns(subset.filter((_, i) => survey[i].supported));
      }
      if (kind === 'back40') {
        const result = simulate(settings, [{ nodes, loss }], source, friend, true);
        const score = scorePlan(result, [friend]);
        r.dm = {
          sends: score.n,
          heard: score.hits,
          ack: score.confirmed,
          airtime: round(score.airtime),
          directMargin_dB: round(margin(source, friend)),
        };
        if (extra) {
          r.dm.campToGA_dB = round(margin(beacon, friend));
          r.dm.gaToCamp_dB = round(margin(friend, beacon));
        }
      }
    }
    if (kind === 'night')
      assert.deepEqual([row.runs.real15.beacon.down, row.runs.real15.beacon.up], [263, 180]);
    if (kind === 'back40') {
      const known = [
        [8, 3],
        [8, 0],
        [8, 2],
      ];
      const expected = extra ? known[[2.4, 3, 5].indexOf(extra)] : [1, 0];
      assert.deepEqual([row.runs.real15.dm.heard, row.runs.real15.dm.ack], expected);
    }
    samples.push(row);
  }
}
console.log(
  JSON.stringify(
    {
      seed: 42,
      quantiles: [0.05, 0.5, 0.95, 1],
      delta: 'positive means more loss than baseline',
      variants,
      test,
      examples,
      samples,
    },
    null,
    2,
  ),
);
