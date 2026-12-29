// Synthetic only. Run node scripts/relay_mix.mjs 42 43 ... > runs.jsonl
// Nothing from the field recording is read by this study.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, matrix } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { listeners } from '../web/monitors.mjs';
import { auditLoad } from '../web/network.mjs';
import { meterEntries } from '../web/local-observer.mjs';
import { messageRate } from '../web/traffic-mix.mjs';
import { broadcastStudy } from '../web/ef-experiment.mjs';

const at = 130, begin = at - 60, end = 240;
const sum = list => list.reduce((a, b) => a + b, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, a + ' != ' + b);
const key = p => p.auditKind ?? (p.kind === 'receipt' ? 'ack' : p.kind);
const label = m => m.kind === 'dm' ? 'dm' : m.private ? 'group' : 'public';
const rows = () => Object.fromEntries(
  ['public','group','dm','privateFix','position','ack','nodeinfo','beacon','telemetry'].map(k => [k, {
    newTx: 0, retry: 0, relay: 0, opaque: 0, kept: 0, repeatedBySame: 0, cancel: 0,
    predates: 0, waited60: 0,
    originSec: 0, relaySec: 0, opaqueSec: 0, keptSec: 0,
    meterMs: 0, relayMs: 0, opaqueMs: 0,
  }]));

// A deliberately aggressive diagnostic. On a successful RF decode from a
// relay, withdraw ONE matching queued opaque broadcast of the selected type.
// The normal seen FIFO, eligibility rules, origin retries and DMs stay intact.
// Nonmembers cannot actually distinguish the two ports in the field.
function withdraw(kind) {
  return {
    queued() {},
    repeat: (q, p, id, from, wave) =>
      wave > 0 && (!kind || key(p) === kind) && q.some(e => e.p === p && e.opaque),
  };
}

function run(base, scan, mode) {
  const c = { ...base };
  if (mode === 'noPrivateGPS' || mode === 'noTextsOrPrivateGPS') c.privatePositionShare = 0;
  if (mode.startsWith('mediumFast')) c.preset = 'MediumFast';
  if (mode.startsWith('noTexts')) c.messagesPerHour = 0;
  const audit = {};
  if (mode === 'freshFixGate') audit.gateFreshFix = true;
  if (mode === 'groupOnly') audit.experiment = withdraw('group');
  if (mode === 'privateGPSOnly') audit.experiment = withdraw('privateFix');
  if (mode === 'broadcasts') audit.experiment = withdraw();
  if (mode === 'allOpaque' || mode === 'mediumFastCancel') audit.cancelOpaque = true; // broader sensitivity test
  if (mode === 'experimental') Object.assign(audit, { experiment: broadcastStudy(c), gateFreshFix: true });
  const stations = listeners(c, [scan], receivers(c, scan.nodes).reference);
  const site = 1;
  assert.equal(stations.points[site].name, 'Sherwood Court');
  const data = rows(), records = new WeakMap(), requests = [], all = rows();
  let until = begin, union = 0;
  audit.onRequest = m => {
    if (m.born >= end - 30) return;
    requests.push({ kind: label(m), born: m.born, from: m.from, size: m.bytes,
      targets: m.targets, reached: 0, copies: 0, kept: 0, relays: 0, opaque: 0, repeats: 0 });
    records.set(m, requests.at(-1));
  };
  audit.onDelivery = (m, age) => { if (age <= 30 && records.has(m)) records.get(m).reached++; };
  const senders = new WeakMap();
  audit.onRemoval = (_, e, t, reason) => {
    if (reason !== 'suppressed' || !e.wave || t < 0 || t >= end) return;
    const kind = key(e.p);
    all[kind].cancel++;
    if (t >= begin && t < at) data[kind].cancel++;
  };
  audit.onService = (from, e, queue, t) => {
    const { p, wave, opaque } = e;
    const kind = key(p);
    const kept = Number(e.duplicateTx != null);
    // Each packet object is a unique (origin, packet ID). Count repeats by
    // THIS radio separately from a hundred radios each sending once.
    let repeated = 0;
    if (wave) {
      if (!senders.has(p)) senders.set(p, new Set());
      const sent = senders.get(p);
      repeated = Number(sent.has(from));
      sent.add(from);
    }
    assert.ok(!kept || (wave && opaque));
    const cohort = records.get(p.message);
    if (cohort && t - p.born < 30) {
      cohort.copies++;
      cohort.relays += Number(!!wave);
      cohort.kept += kept;
      cohort.opaque += Number(opaque);
      cohort.repeats += repeated;
    }
    if (t >= end) return;
    const start = (row, since) => {
      if (wave) {
        row.relay++;
        row.opaque += Number(opaque);
        row.kept += kept;
        row.repeatedBySame += repeated;
        row.predates += Number(p.born < since);
        row.waited60 += Number(t - e.queuedAt > 60);
      } else if (p.tries > 0) row.retry++; // hook precedes tries++
      else row.newTx++;
    };
    if (t >= 0) start(all[kind], 0);
    if (t >= at || t + p.air <= begin) return;
    const row = data[kind];
    if (t >= begin) start(row, begin);
    if (!stations.heard(0, from, t)[site]) return;
    const lo = Math.max(t, begin), hi = Math.min(at, t + p.air);
    const dt = hi - lo;
    union += Math.max(0, hi - Math.max(until, lo));
    until = Math.max(until, hi);
    if (!wave) row.originSec += dt;
    else {
      row.relaySec += dt;
      if (opaque) row.opaqueSec += dt;
      if (kept) row.keptSec += dt;
    }
  };
  const result = auditLoad(c, [scan], audit);
  const { load } = result, monitor = load.monitors[site];
  const window = monitor.mix[at - 1];
  for (const entry of meterEntries(window)) {
    if (!entry.ms) continue;
    const row = data[entry.kind === 'text' ? 'public' : entry.kind];
    assert.ok(row, entry.kind);
    Object.assign(row, { meterMs: entry.ms, relayMs: entry.relay, opaqueMs: entry.opaque });
    assert.ok(row.meterMs >= row.relayMs && row.relayMs >= row.opaqueMs);
  }
  const total = (r,k) => sum(Object.values(r).map(d => d[k]));
  const tx = r => total(r, 'newTx') + total(r, 'retry') + total(r, 'relay');
  const starts = load.transmissions.filter(e => e.t >= begin && e.t < at);
  assert.equal(tx(data), starts.length);
  assert.equal(total(data, 'relay'), starts.filter(e => e.wave > 0).length);
  assert.equal(tx(all), load.transmissions.length);
  assert.equal(total(all, 'relay'), result.relays);
  assert.equal(total(all, 'kept'), audit.kept);
  assert.equal(total(all, 'opaque'), load.opaqueRelays);
  assert.equal(total(all, 'cancel'), audit.cancelled);
  near(total(data, 'meterMs') / 600, monitor.meter[at - 1]);
  near(total(data, 'relayMs'), window.relayMs);
  near(100 * (total(data, 'originSec') + total(data, 'relaySec')) / 60, monitor.airSum[at - 1]);
  near(100 * total(data, 'relaySec') / 60, monitor.relayAir[at - 1]);
  near(100 * union / 60, monitor.busy[at - 1]);
  // Compare a forwarding radio to a forwarding radio. The passive meter
  // above cannot originate or cancel anything.
  const radios = audit.radios.slice(0,c.users);
  const active = Object.fromEntries(['tx','relays','cancelled','good','bad','opaqueFirst','duplicate','readableRepeats','publicTexts']
    .map(k => [k, sum(radios.map(r => r[k]))]));
  active.meter = sum(audit.readings.map(r => sum(r)/r.length)) / c.users;
  active.txSec = sum(radios.map(r => r.txSeconds));
  const check = { meter:monitor.meter[at-1], busy:monitor.busy[at-1], starts:tx(data), forwards:total(data,'relay'),
    airSum:monitor.airSum[at-1], relayAir:monitor.relayAir[at-1] };
  const summary = {seed:c.seed, scene:c.scene, mode, users:c.users, check, active, data, requests,
    meter240: sum(monitor.meter)/end, busy240:sum(monitor.busy)/end,
    drops:result.queueDrops, hourly:messageRate(c), minutes:end/60, all };
  return summary;
}

const modes = ['normal','groupOnly','privateGPSOnly','broadcasts','allOpaque','experimental','noPrivateGPS','mediumFast','noTexts'];
const site = siteData();
const smaller = process.argv[2] === '--400', gps = process.argv[2] === '--gps';
const seeds = process.argv.slice(smaller || gps ? 3 : 2).map(Number);
for (const seed of seeds.length ? seeds : [42]) for (const scene of ['day','night']) {
  assert(Number.isSafeInteger(seed));
  const c = { ...webDefaults, ...festivalScenarios[scene], seed, scene, users:smaller ? 400 : 500, move:false,
    probeGroup:[], collectText:true, campListeners:true };
  const { people, nodes } = generate(c, site);
  const terrain = { ...site, density: densityOf(people) };
  const scan = { terrain, nodes, loss:matrix(terrain,c,nodes) };
  let reference;
  const arms = gps ? ['noTextsOrPrivateGPS', 'freshFixGate'] : smaller
    ? ['normal','allOpaque','mediumFast','mediumFastCancel'] : modes;
  for (const mode of arms) {
    const r = run(c, scan, mode);
    if (!mode.startsWith('noTexts')) {
      const plan = r.requests.map(({kind,born,from,size,targets}) => [kind,born,from,size,targets]);
      reference ??= plan;
      assert.deepEqual(plan, reference);
    }
    console.log(JSON.stringify(r));
  }
}
