// Synthetic EF settings comparison. Node 24, repository root.
// node scripts/config_pressure.mjs 42 43 44 45 46 > out/config-pressure.csv
// A worker can run one seed independently. See CONFIGURATION.md.
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate, movement, random } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { builds } from '../web/firmware.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { textFrame } from '../web/frames.mjs';
import { auditLoad } from '../web/network.mjs';
import { messageMix } from '../web/traffic-results.mjs';
import { broadcastStudy } from './ef_airtime.mjs';

const site = siteData();
site.tag = siteTag(site);
const median = values => {
  const v = [...values].sort((a, b) => a - b);
  return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
};
const sum = values => values.reduce((a, b) => a + b, 0);
const privateGPS = { forestPositions: false, positionSeconds: 3600, positionProfile: 'flagsOff' };
const reduced = { ...privateGPS, smartTime: 900, smartDistance: 400 };
const optIn = { ...reduced, privatePositionShare: 25 };
const silent = { forestPositions: false, privatePositionShare: 0 };
const community = {
  ...builds.stock.defaults, firmware: 'stock', ...privateGPS,
  privatePositionShare: 100, smartTime: 30, smartDistance: 100, gpsSeconds: 30,
};
// LOCAL_ONLY extremes assume that either none or all of the relay radios
// know at least one endpoint of each opaque DM. Maintain the same subset
// as the relay slider, which draws the handheld roles from seed + 15.
function localOnly(c, share, knownPeer) {
  const draw = random(c.seed + 15);
  return { localOnly: Array.from({ length: c.users }, () => draw() >= 1 - share), knownPeer };
}
function cases(c, mode) {
  if (firmwarePass) {
    const test = (copies = 2, share = 1, minQueue = 1) => ({ experiment: broadcastStudy(c, { copies, share, minQueue }) });
    const pair = (share = 1, minQueue = 1) => ({ ...test(2, share, minQueue), gateFreshFix: true });
    const arms = [
      ['ef', {}],
      ['twoCopies', {}, test()],
      ['half', {}, test(2, 0.5)],
      ['oneCopy', {}, test(1)],
      ['threeCopies', {}, test(3)],
      ['squad', privateGPS],
      ['squadTwo', privateGPS, test()],
      ['guard', {}, test(2, 1, 4)],
      ['halfGuard', {}, test(2, 0.5, 4)],
      ['squadGuard', privateGPS, test(2, 1, 4)],
    ];
    if (c.move) arms.push(
      ['gate', {}, { gateFreshFix: true }],
      ['both', {}, pair()],
      ['bothGuard', {}, pair(1, 4)],
      ['both50', {}, pair(0.5)],
      ['both80', {}, pair(0.8)],
      ['bothGuard50', {}, pair(0.5, 4)],
      ['bothGuard80', {}, pair(0.8, 4)],
      ['squadBoth', privateGPS, pair()],
    );
    return arms;
  }
  // Second pass keeps the same squad GPS thresholds across modem
  // choices. Retest the same control and assert the same requests.
  if (modemPass) return [
    ['squad', privateGPS],
    ['squadMT', { ...privateGPS, preset: 'MediumTurbo' }],
    ['squadSS', { ...privateGPS, preset: 'ShortSlow' }],
    ['squadSF', { ...privateGPS, preset: 'ShortFast' }],
    ['squadST', { ...privateGPS, preset: 'ShortTurbo' }],
    ['squadMute50', { ...privateGPS, relay: 50 }],
    ['squadMTMute50', { ...privateGPS, preset: 'MediumTurbo', relay: 50 }],
  ];
  const core = [
    ['ef', {}],
    ['squad', privateGPS],
    ['sparse', reduced],
    ['optIn', optIn],
    ['noGPS', silent],
    ['two', { ...reduced, hops: 2 }],
    ['turbo', { ...reduced, preset: 'MediumTurbo' }],
    ['mute25', { ...reduced, relay: 75 }],
    ['mute50', { ...reduced, relay: 50 }],
    ['mute80', { ...reduced, relay: 20 }],
    ['mute90', { ...reduced, relay: 10 }],
    ['local90unknown', reduced, localOnly(c, 0.9, false)],
    ['local90known', reduced, localOnly(c, 0.9, true)],
    ['local80unknown', reduced, localOnly(c, 0.8, false)],
    ['local80known', reduced, localOnly(c, 0.8, true)],
    ['guide', community],
    ['stockSparse', { ...community, smartTime: 900, smartDistance: 400, gpsSeconds: 120 }],
  ];
  if (mode.startsWith('small')) return core.filter(([name]) =>
    ['ef', 'squad', 'two', 'turbo', 'mute50', 'mute80', 'mute90', 'local90known', 'local90unknown'].includes(name));
  if (mode === 'walk') core.push(
    ['smart600', { ...privateGPS, smartTime: 600 }],
    ['smartOff', { ...privateGPS, smartEnabled: false }],
    ['stock600', { ...community, smartTime: 600, smartDistance: 200, gpsSeconds: 120 }],
  );
  if (mode !== 'rush') core.push(
    ['flags', { positionProfile: 'flagsOff' }],
    ['hour', { positionSeconds: 3600 }],
    ['noForest', { forestPositions: false }],
    ['noPrivate', { privatePositionShare: 0 }],
    ['efMute50', { relay: 50 }],
    ['efMute80', { relay: 20 }],
    ['localAll', reduced, localOnly(c, 1, true)],
  );
  return core;
}

function run(seed, mode, emit, previous) {
  const small = mode.startsWith('small');
  const scene = mode === 'day' || small ? 'day' : 'night';
  const rush = mode === 'rush';
  const base = {
    ...interactiveDefaults, ...festivalScenarios[scene], ...checkIns, seed, scene,
    move: scene === 'night', collectText: true, loadMinutes: rush ? 4 : 10,
    messagesPerHour: scene === 'day' ? 150 : 330,
    ...(rush ? { burst: 25, burstWindow: 60, packetSize: textFrame('where u at') } : {}),
  };
  let crowd = generate(base, site);
  if (small) {
    crowd = grow(crowd, base, site, 100);
    base.users = 100;
    base.messagesPerHour = 66;
    if (mode === 'smallNoCamp') {
      base.beacons = 0;
      crowd.nodes = crowd.nodes.slice(0, base.users);
    }
  }
  const scans = previous?.slice(0, base.loadMinutes + 1) ?? Array.from({ length: base.move ? base.loadMinutes + 1 : 1 }, (_, minute) => {
    const { people, nodes } = movement(crowd, base, minute * 60);
    return snapshot({ ...site, density: densityOf(people) }, base, nodes);
  });
  if (base.move) scans[0].movementBase = crowd;
  let schedule;
  for (const [name, patch, options] of cases(base, mode)) {
    const c = { ...base, ...patch };
    const arrivals = new Map(), fixPairs = new Set();
    const audit = { ...options, onDelivery(message, delay) {
      if (!arrivals.has(message)) arrivals.set(message, []);
      arrivals.get(message).push(delay);
    }, onFix(sender, id, delay) {
      if (delay <= 30) fixPairs.add(sender * c.users + id);
    } };
    const result = auditLoad(c, scans, audit);
    const { load } = result;
    assert.equal(load.series.length, 60 * base.loadMinutes);
    const requests = load.messages.map(m => [m.born, m.from, m.to, m.kind, m.private, m.bytes, m.recipientIds, m.burst]);
    schedule ??= requests;
    assert.deepEqual(requests, schedule, 'Message requests differ for ' + name);
    const groups = load.messages.filter(m => m.kind === 'text' && m.private && m.burst === rush);
    const dms = load.messages.filter(m => m.kind === 'dm');
    for (const m of load.messages) {
      const delays = arrivals.get(m) ?? [];
      assert.equal(delays.length, m.kind === 'dm' ? Number(m.delivered) : m.reached);
      assert.ok(delays.every(d => d >= 0));
    }
    if (rush) assert.equal(groups.length, 125);
    const mix = messageMix(load.messages);
    const onTime = (m, seconds) => arrivals.get(m)?.filter(d => d <= seconds).length ?? 0;
    const at30 = m => onTime(m, 30);
    const q = load.health.network.at(-1);
    const tx = load.transmissions;
    const fixes = kind => tx.filter(e => !e.wave && e.kind === kind).length;
    const credited = sum(Object.values(audit.credited));
    emit({
      seed, mode, name, minutes: base.loadMinutes, requests: requests.length,
      group: groups.length, targets: sum(groups.map(m => m.targets)), hits: sum(groups.map(m => m.reached)),
      by30: sum(groups.map(at30)), by60: sum(groups.map(m => onTime(m, 60))),
      all30: groups.filter(m => at30(m) === m.targets).length,
      dm: mix.dm.requests, dm30: sum(dms.map(at30)), dmHits: mix.dm.delivered, confirmed: mix.dm.confirmed,
      publicTargets: mix.public.targets, publicHits: mix.public.delivered,
      meter: median(audit.readings.map(median)), busy: result.busy,
      ranchBusy: median(load.monitors[0].busy), peak: Math.max(...load.monitors.map(m => Math.max(...m.busy))),
      originDrops: q.originDrops, relayDrops: q.relayDrops, pending: q.pending, pendingTexts: q.textsPending,
      peakPending: Math.max(...load.health.network.map(s => s.pending)),
      tx: tx.length, relays: tx.filter(e => e.wave).length,
      opaquePct: 100 * audit.creditedOpaque / credited,
      fixPairs30: fixPairs.size, precise: fixes('privateFix'), coarse: fixes('position'),
      positionPct: 100 * ((audit.credited.privateFix ?? 0) + (audit.credited.position ?? 0)) / credited,
      ...(firmwarePass && {
        installed: audit.experiment?.stats.installed ?? 0, suppressed: audit.experiment?.stats.suppressed ?? 0,
        lastHop: audit.experiment?.stats.lastHop ?? 0,
        opaqueText: audit.opaqueKinds.text ?? 0, opaqueFix: audit.opaqueKinds.privateFix ?? 0,
        opaqueDM: audit.opaqueKinds.dm ?? 0,
      }),
    });
  }
  return scans;
}
let columns;
function emit(row) {
  if (!columns) console.log((columns = Object.keys(row)).join(','));
  console.log(columns.map(k => typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k]).join(','));
}
const modemPass = process.argv[2] === '--modems' || process.argv[2] === '--small-modems';
const firmwarePass = ['--firmware', '--small-firmware'].includes(process.argv[2]);
const smallFleet = ['--small', '--small-modems', '--small-firmware'].includes(process.argv[2]);
const seeds = process.argv.slice(smallFleet || modemPass || firmwarePass ? 3 : 2).map(Number);
assert.ok(seeds.every(Number.isInteger));
for (const seed of seeds.length ? seeds : [42]) {
  if (smallFleet) {
    run(seed, 'small', emit);
    run(seed, 'smallNoCamp', emit);
    continue;
  }
  run(seed, 'day', emit);
  const scans = run(seed, 'walk', emit);
  run(seed, 'rush', emit, scans);
}
