// Run from the repository root on Node 20+
//   node --single-threaded scripts/radio_feedback.mjs > out/radio-feedback.csv
// Optional positional arguments select the Back 40 layout seeds. The 25% walking
// rush always uses seed 42. Writes CSV to stdout. No source files are changed.
//
// Re-run the event engine so changed decodes can affect future forwarding,
// backoff draws, traffic gates, queue occupancy, ACKs and suppression.
// These capture rules are uncalibrated stress tests. Independent LoRa
// interferers can occupy separate demodulator bins (Garlisi et al.,
// https://doi.org/10.1109/ACCESS.2021.3108021, Fig. 4). Timing matters
// https://pmc.ncbi.nlm.nih.gov/articles/PMC7865706/ sections 2 and 3.
// Pair = original engine. Sum = compare each overlapping interval's simultaneous
// interference with the same 6 dB rule. Lock = retain a cleanly acquired
// frame until its end. SumLock applies both rules, including during acquisition.
//
// Back 40 probe outcomes use A for a returned ACK, H for heard only and -
// for missed. Probe TX seconds sum all copies including ACKs per request.
// A rush scores all 125 requested texts against 499 recipients, including
// unsent messages as zero. Busiest is the passive listener with the highest
// 60 s peak. Busy and busy95 are across handhelds over 240 s. Queue drops
// include displaced relays. Keep separate from failed original requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { grid, siteData } from './radio_audit.mjs';
import { simulate } from '../web/network.mjs';
import { festivalDefaults as defaults, generate, movement } from '../web/scene.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { setup } from '../web/journeys.mjs';
import { siteCandidate, scorePlan } from '../web/planning.mjs';
import { measureLoad, profiles } from '../web/load-controls.mjs';
const web = new URL('../web/', import.meta.url);
function capturePolicy(n, radio, signal, model) {
  const sum = model === 'sum' || model === 'sumLock';
  const lock = model === 'lock' || model === 'sumLock';
  const until = new WeakMap(); // each radio has one receiver per independent trial channel
  const header = 28.25 * radio.symbol; // 16-symbol preamble, 4.25, first 8 coded symbols

  // Interference can only increase at a frame start. For half-open intervals
  // include a rival at its start but exclude it at its end. Single rivals are
  // already covered by the original pairwise and half-duplex checks.
  function groups(f, rivals) {
    if (!sum || rivals.length < 2) return [];
    const starts = new Set(rivals.map((r) => Math.max(f.t, r.t)));
    return Array.from(starts, (t) => rivals.filter((r) => r.t <= t && t < r.end)).filter((g) => g.length > 1);
  }
  function excessive(simultaneous, i, desired) {
    for (const g of simultaneous) {
      let ratio = 0;
      for (const r of g) ratio += 10 ** ((signal(r, i) - desired) / 10);
      if (ratio > 10 ** (-6 / 10) + 1e-12) return true;
    }
    return false;
  }

  function starting(frame, active) {
    if (!lock) return;
    if (!until.has(active)) until.set(active, new Float64Array(n).fill(-Infinity));
    const hold = until.get(active);
    // Resolve acquisitions lazily when another transmission starts. This avoids
    // changing the event queue's tie order. No future transmissions are used.
    for (const f of active) {
      const acquired = f.t + header;
      if (f.checked || f.end <= frame.t || acquired > frame.t) continue;
      f.checked = true;
      const early = f.others.filter((r) => r.t < acquired);
      const simultaneous = groups(f, early);
      for (let i = 0; i < n; i++) {
        if (i === f.from || f.excluded[i] || hold[i] > f.t) continue;
        const desired = signal(f, i);
        if (desired < radio.threshold) continue;
        if (early.some((r) => r.from === i || desired - signal(r, i) < 6)) continue;
        if (!excessive(simultaneous, i, desired)) hold[i] = f.end;
      }
    }
    // A conservative bracket. Even if a lock ends partway through the new
    // preamble or the old payload is later corrupted, allow no reacquisition.
    frame.excluded = new Uint8Array(n);
    for (let i = 0; i < n; i++) frame.excluded[i] = +(hold[i] > frame.t);
  }
  function veto(frame, i, desired) {
    if (lock && frame.excluded[i]) return true;
    if (!sum || frame.others.length < 2) return false;
    frame.simultaneous ??= groups(frame, frame.others);
    return excessive(frame.simultaneous, i, desired);
  }
  return { starting, veto };
}

// Reuse the current public simulator implementation with two in-memory hooks.
// Stop on a changed insertion point instead of silently running a different test.
// Only delivery is perturbed. Chart visibility, CAD, receiver sensitivity, PHY
// airtime and scheduled application requests use the original code. The
// two additional vetoes have no individual blocker ID. Only inspect outcomes
// and timing with this offline engine.
async function experimentEngine() {
  let source = readFileSync(new URL('network.mjs', web), 'utf8');
  function splice(marker, replacement) {
    assert.equal(source.split(marker).length, 2, 'Unexpected network.mjs: ' + marker);
    source = source.replace(marker, () => replacement);
  }
  const factory = '  const campStats = ';
  splice(factory, '  const rx = capturePolicy(n, radio, signal, c.capture);\n' + factory);
  const start = '      active.add(frame);';
  splice(start, '      rx.starting(frame, active);\n' + start);
  const verdict = '          if (collided) {';
  splice(verdict, '          if (!collided && rx.veto(frame, i, level)) collided = true;\n' + verdict);
  source = source.replaceAll("from './", "from '" + web.href);
  const body = capturePolicy.toString() + '\n' + source;
  return (await import('data:text/javascript;base64,' + Buffer.from(body).toString('base64'))).simulate;
}
const experiment = await experimentEngine();
const models = ['pair', 'sum', 'lock', 'sumLock'];
const rerun = (model, c, ...args) =>
  model === 'pair' ? simulate(c, ...args) : experiment({ ...c, capture: model }, ...args);

// Negative controls verify the original and untouched experiment engines agree,
// disjoint rivals do not add, a six-decibel tie is sufficient, and preamble
// capture requires a clean interval before the new frame begins.
function verify() {
  const radio = { symbol: 1, threshold: -126 };
  const policy = (mode) => capturePolicy(5, radio, (f) => f.dbm, mode);
  const frame = (from, dbm, t, end) => ({ from, dbm, t, end, others: [] });
  function trial(t, dbm = -90, conflict = false) {
    const rx = policy('lock');
    const old = frame(2, dbm, 0, 60),
      next = frame(3, -70, t, 100);
    const active = new Set();
    rx.starting(old, active);
    active.add(old);
    if (conflict) old.others.push(frame(4, -90, 5, 7));
    rx.starting(next, active);
    return rx.veto(next, 0, -70);
  }
  assert.equal(trial(28), false);
  assert.equal(trial(28.25), true);
  assert.equal(trial(35, -127), false);
  assert.equal(trial(35, -90, true), false);
  assert.equal(trial(60), false);
  function overlap(start, weaker = -87) {
    const f = frame(2, -80, 0, 60);
    f.others = [frame(3, -87, -1, 10), frame(4, weaker, start, 15)];
    return policy('sum').veto(f, 0, -80);
  }
  assert.equal(overlap(10), false);
  assert.equal(overlap(9), true);
  assert.equal(overlap(0, -86 + 10 * Math.log10(1 - 10 ** -0.1)), false);
  const c = { ...defaults, users: 5, beacons: 0, hops: 1, traffic: 0, seed: 12 };
  const nodes = Array.from({ length: 5 }, (_, i) => ({ x: 500 + i, y: 900, beacon: false }));
  const loss = new Float32Array(25).fill(190);
  for (const i of [2, 3, 4]) {
    loss[i] = loss[5 * i] = 145;
    loss[5 + i] = loss[5 * i + 1] = i === 2 ? 100 : 107;
  }
  const args = [[{ nodes, loss }], 0, 1, false, true, true];
  const original = simulate(c, ...args);
  assert.deepEqual(original, experiment({ ...c, capture: 'pair' }, ...args));
  assert.equal(original.delivered, 8);
  assert.equal(rerun('sum', c, ...args).delivered, 0);
}
verify();

const site = siteData();
site.tag = siteTag(site);
const extra = { ...siteCandidate(site, { x: 1455, y: 1230 }), radioHeight: 3 };
assert.equal(extra.name, 'Back 40');
function scan(c, { nodes, people }, key) {
  const bundle = c.seed === 42 ? unpackPaths(grid(key)) : null;
  const s = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, bundle);
  if (bundle) assert.equal(s.tag, bundle.tag);
  return s;
}
const round = (v) => (v == null ? '' : +v.toFixed(4));
let header;
function test(scenario, base, scans, source = 0, friend = -1) {
  const rush = scenario === 'rush25';
  const last = scans[0].nodes.length;
  const expanded = scans.map((s) => snapshot(s.terrain, base, [...s.nodes, extra], s));
  for (const preset of ['MediumFast', 'MediumTurbo']) {
    for (const extra_m of [0, 3]) {
      const c = { ...base, preset, beacons: base.beacons + Number(!!extra_m) };
      const args = [extra_m ? expanded : scans, source, friend, !rush, rush];
      for (const model of models) {
        const r = rerun(model, c, ...args);
        const msg = rush ? measureLoad(c, r) : null;
        const score = rush ? null : scorePlan(r, [friend]);
        if (rush) assert.equal(msg.attempted, 125);
        const via = (path) => path.some((leg) => leg.from === last);
        const row = {
          scenario,
          seed: c.seed,
          preset,
          extra_m,
          model,
          attempts: score?.n ?? msg.attempted,
          heard: score?.hits ?? '',
          ack: score?.confirmed ?? '',
          via_extra: rush ? '' : r.trials.filter((t) => via(t.route)).length,
          ack_via_extra: rush ? '' : r.trials.filter((t) => via(t.reply)).length,
          probe_tx_s: round(score?.airtime),
          probe_outcomes: r.trials.map((t) => (t.reply.length ? 'A' : t.route.length ? 'H' : '-')).join(''),
          rush_started: msg?.started ?? '',
          rush_reach_pct: round(msg?.reach),
          rush_p95_s: round(msg?.p95),
          peak_pct: round(msg?.peak),
          busiest: msg?.at ?? '',
          tx: r.attempts,
          relays: r.relays,
          deferred: r.deferrals,
          dropped: r.queueDrops,
          busy_pct: round(r.busy),
          busy95_pct: round(r.busy95),
        };
        if (!header) {
          header = Object.keys(row);
          console.log(header.join(','));
        }
        console.log(header.map((k) => row[k]).join(','));
      }
    }
  }
}
const rush = { ...defaults, ...profiles.rush, omitProbes: true };
const base = generate(rush, site);
test(
  'rush25',
  rush,
  Array.from({ length: 5 }, (_, i) => scan(rush, movement(base, rush, i * 60), i ? 'walk-' + i : 'paths')),
);
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed));
  const { config, base, source, friend } = setup({ ...defaults, seed }, 'back40', site);
  assert.equal(base.nodes[source].name, 'Back 40');
  assert.equal(base.nodes[friend].name, 'Kilowatt');
  test('back40', config, [scan(config, base, 'back40')], source, friend);
}
