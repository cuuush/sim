// Node 24. Run one seed and workload at a time, e.g. node scripts/camp_audit.mjs gradual 73171
// No silent drain. The engine keeps generating and relaying traffic for another 30 s.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { broadcastStudy } from './ef_airtime.mjs';
import { planningDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { textFrame } from '../web/frames.mjs';
import { auditContinuous } from '../web/network.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { checkIns } from '../web/traffic-mix.mjs';

const [, , workload, arg, only] = process.argv;
const seed = Number(arg);
assert.ok(Number.isSafeInteger(seed) && seed > 0);
const groups = {
  gradual: ['ef','five','none','pole','low','gps','relay','pair','guard','two','adaptive','half','turbo','hop2','squad','noise','noiseTwo'],
  adoption: ['ef','quarter','noPrivate','noForest','noGps','noPrivateTwo','noPrivateAdaptive','noGpsTwo'],
  day: ['ef','five','none','pair','two','adaptive','half','squad'],
  small: ['ef','pair','two','adaptive'],
  rush: ['ef','pair','two','adaptive','half','turbo','hop2','squad'],
  compact: ['ef','five','pair','two','adaptive'],
  large: ['ef','five','pair','two','adaptive'],
  exit: ['ef','five','pair','two','adaptive'],
  sparse: ['ef','pair','two','adaptive'],
  lowTraffic: ['ef','pair','two','adaptive'],
};
assert.ok(Object.hasOwn(groups, workload));
const users = ({ small: 100, sparse: 100, compact: 400, large: 800 })[workload] || 500;
const day = ['small','sparse','day'].includes(workload);
const scene = day ? 'day' : 'night';
const rush = workload === 'rush';
const c = { ...planningDefaults, ...festivalScenarios[scene], ...checkIns,
  seed, scene, users, beacons: workload === 'sparse' ? 0 : 10, independentBackoff: true,
  // Vary the physical audience, speed draws, carrying poses and vehicle layout too.
  crowdSeed: seed + 21313, move: !day, turnover: !day && !rush && workload !== 'exit',
  loadMinutes: rush ? 4 : 10, messagesPerHour: workload === 'lowTraffic' ? 60 :
    (workload === 'day' ? 150 : Math.round(users * 0.66)),
  ...(rush && { burst: 25, burstWindow: 60, packetSize: textFrame('where u at') }),
};
const site = siteData();
site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
site.tag = siteTag(site);
const crowd = generate(c, site);
const duration = c.loadMinutes * 60;
const scans = Array.from({length: c.move ? c.loadMinutes + 1 : 1}, (_, i) => {
  const { people, nodes } = movement(crowd, c, i * 60);
  return snapshot({ ...site, density: densityOf(people) }, c, nodes);
});
if (c.move) scans[0].movementBase = crowd;
const left = scans.at(-1).nodes.filter((n, i) => n.person != null && (n.x !== crowd.nodes[i].x || n.y !== crowd.nodes[i].y)).length;
let schedule, columns;
const controls = {
  five: { beacons: 5 }, none: { beacons: 0 }, low: { mast: 2.4 }, pole: { mast: 5 },
  noise: { extraNoise: 6 }, noiseTwo: { extraNoise: 6 }, turbo: { preset: 'MediumTurbo' },
  squad: { forestPositions: false, positionSeconds: 3600, positionProfile: 'flagsOff' },
  hop2: { hops: 2 },
  quarter: { privatePositionShare: 25 }, noPrivate: { privatePositionShare: 0 },
  noForest: { forestPositions: false }, noGps: { privatePositionShare: 0, forestPositions: false },
  noPrivateTwo: { privatePositionShare: 0 }, noPrivateAdaptive: { privatePositionShare: 0 },
  noGpsTwo: { privatePositionShare: 0, forestPositions: false },
};
const policies = {
  relay: {}, pair: {}, guard: { minQueue: 4 }, two: { minQueue: 2 }, noiseTwo: { minQueue: 2 },
  noPrivateTwo: { minQueue: 2 }, noPrivateAdaptive: { minQueue: 2, singleAtQueue: 8 },
  noGpsTwo: { minQueue: 2 },
  adaptive: { minQueue: 2, singleAtQueue: 8 }, half: { minQueue: 2, share: 0.5 },
};
for (const arm of groups[workload]) {
  if (only && !only.split(',').includes(arm)) continue;
  const cfg = { ...c, ...controls[arm] };
  // Preserve the exact wearable loss matrix. Recompute every changed mast path.
  const frames = cfg.mast === c.mast && cfg.beacons === c.beacons ? scans :
    scans.map(s => snapshot(s.terrain, cfg, s.nodes.slice(0, users + cfg.beacons), s));
  if (cfg.move) frames[0].movementBase = { ...crowd, nodes: frames[0].nodes };
  const rows = new Map(), positions = new Set();
  const experiment = policies[arm] && broadcastStudy(cfg, policies[arm]);
  for (let i = users; i < frames[0].nodes.length; i++) assert.ok(!experiment?.enabled(i));
  const study = { experiment, gateFreshFix: arm === 'gps' || (!!experiment && arm !== 'relay'),
    onRequest(m, ids) {
      if (m.born < duration) rows.set(m, { ids, hits: new Set(), ack: 0 });
    },
    onDelivery(m, delay, id) {
      assert.ok(delay >= 0);
      if (!rows.has(m) || delay > 30) return;
      const r = rows.get(m);
      assert.ok(id !== m.from && id < users && !r.hits.has(id));
      if (m.kind === 'dm') assert.equal(id, m.to);
      else if (m.private) assert.ok(r.ids.includes(id));
      r.hits.add(id);
    },
    onFix(from, to, delay, born) { if (born < duration && delay <= 30) positions.add(from * users + to); },
    onAck(m, delay) { if (rows.has(m) && delay <= 30) rows.get(m).ack = 1; },
  };
  const session = auditContinuous(cfg, frames, study);
  const ranch = session.points.findIndex(p => p.name === 'Ranch Arena');
  const ga = session.points.findIndex(p => p.name === 'GA camping');
  assert.ok(ranch >= 0 && ga >= 0);
  const a = { seed, workload, users, left, camps: cfg.beacons, mast: cfg.mast, minutes: c.loadMinutes, rate: c.messagesPerHour, arm,
    ranchBusy: 0, ranchMeter: 0, gaBusy: 0, gaMeter: 0, signalSum: 0, relaySum: 0,
    tx: 0, relays: 0, campTx: 0, gps: 0, meanPending: 0, maxPending: 0, meanFull: 0 };
  let q;
  for (let minute = 0; minute < c.loadMinutes; minute++) {
    for (const s of session.advance(60)) {
      q = s.health.network;
      a.ranchBusy += s.busy[ranch] / duration;
      a.ranchMeter += s.meter[ranch] / duration;
      a.gaBusy += s.busy[ga] / duration;
      a.gaMeter += s.meter[ga] / duration;
      a.signalSum += s.airSum[ranch] / duration;
      a.relaySum += s.relayAir[ranch] / duration;
      a.tx += s.row.tx;
      a.relays += s.row.relays;
      a.campTx += s.transmissions.filter(x => x.from >= users && x.t >= 0).length;
      a.gps += s.row.posTx;
      a.meanPending += q.pending / duration;
      a.maxPending = Math.max(a.maxPending, q.pending);
      a.meanFull += q.full / duration;
    }
  }
  assert.equal(q.textsOffered, rows.size);
  Object.assign(a, { pending: q.pending, originDrops: q.originDrops, relayDrops: q.relayDrops, textDrops: q.textsDropped,
    requested: rows.size, started: q.textsStarted, installed: experiment?.stats.installed || 0,
    withdrawn: experiment?.stats.suppressed || 0, single: experiment?.stats.single || 0 });
  session.advance(30);
  const requests = [...rows].map(([m,r]) => [m.born, m.from, m.to, m.kind, m.private, m.bytes, r.ids, m.burst]);
  schedule ??= requests;
  assert.deepEqual(requests, schedule, 'different request schedule in ' + arm);
  Object.assign(a, { groups: 0, targets: 0, by30: 0, all30: 0, publicTargets: 0, public30: 0,
    dm: 0, dm30: 0, ack30: 0, fixPairs30: positions.size });
  for (const [m, { hits, ack }] of rows) {
    if (m.kind === 'dm') {
      a.dm++;
      a.dm30 += hits.size;
      a.ack30 += ack;
      assert.ok(ack <= hits.size);
    } else if (!m.private) {
      a.publicTargets += m.targets;
      a.public30 += hits.size;
    } else if (m.burst === rush) {
      assert.equal(m.targets, 4);
      a.groups++;
      a.targets += m.targets;
      a.by30 += hits.size;
      if (hits.size === m.targets) a.all30++;
    }
  }
  if (rush) assert.equal(a.groups, 125);
  if (!columns) console.log((columns = Object.keys(a)).join(','));
  console.log(columns.map(k => typeof a[k] === 'number' ? +a[k].toFixed(4) : a[k]).join(','));
}
