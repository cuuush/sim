// Simulated counters only. No observer data or identities enter these runs.
// node scripts/observer_check.mjs 42 43 44 45 46 > out/observer-400.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { grow } from '../web/growth.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { auditLoad } from '../web/network.mjs';

const site = siteData();
site.tag = siteTag(site);
const median = (values) => {
  values.sort((a, b) => a - b);
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2;
};
const seeds = process.argv.slice(2).map(Number);
// First successful physical receptions, independent of decryption and
// intended recipient. All rates ending in Min are per handheld per minute
// except the fleet-prefixed counts. A first copy may have no hops left.
const firstKinds = {
  public: 'firstPublicMin',
  group: 'firstGroupMin',
  dm: 'firstDMMin',
  ack: 'firstAckMin',
  receipt: 'firstReceiptMin',
  position: 'firstCoarsePositionMin',
  privateFix: 'firstPrivateFixMin',
  nodeinfo: 'firstNodeInfoMin',
  beacon: 'firstBeaconMin',
  telemetry: 'firstTelemetryMin',
};
console.log(
  'seed,case,busy,meter,txDuty,goodMin,badMin,repeatMin,relayMin,cancelMin,canceledPct,public,group,dm,relayCopies,opaqueCopies,ranch,opaqueFix,opaqueGroup,opaqueDM,keptAfterDupe,' +
    'publicRequestsHour,allRequestsHour,publicRxMedianHour,publicRxMeanHour,channelRxMedianHour,channelRxMeanHour,allRxMedianHour,allRxMeanHour,' +
    'firstMin,opaqueFirstMin,opaqueRepeatMin,readableRepeatMin,' +
    Object.values(firstKinds).join(',') +
    ',positionCancelMin,fleetPositionStartsMin,fleetCoarseStartsMin,fleetPrivateFixStartsMin,fleetPositionHoldsMin,fleetPositionHeldEnd,' +
    'creditedMs,relayMs,opaqueRelayMs,' +
    Object.keys(firstKinds)
      .map((k) => k + 'Ms')
      .join(',') +
    ',campMeter,stageMeter,pathMeter,meterP10,meterP90',
);
for (const seed of seeds.length ? seeds : [42]) {
  const base = {
    ...festivalDefaults,
    ...festivalScenarios.day,
    scene: 'day',
    seed,
    mixedTraffic: true,
    broadcastAck: true,
  };
  const { nodes, people } = grow(generate(base, site), base, site, 400);
  const c = { ...base, users: 400, structures: false };
  const terrain = { ...site, density: densityOf(people) };
  const scan = snapshot(terrain, c, nodes);
  const screened = snapshot(terrain, { ...c, structures: true }, nodes);
  assert.notEqual(scan.tag, screened.tag);
  let offered;
  for (const [name, audit] of Object.entries({
    baseline: {},
    duplicate: { cancelOpaque: true },
    shared: { sharedKeys: true },
    noSquads: { squadShare: 0 },
    publicFixOnly: { publicFixOnly: true },
    noTexts: { traffic: 0 },
    noise7: { extraNoise: 7 },
    rearm: { rxRearm: true },
    legacy: { energyGate: true },
    structures: { structures: true },
    driver: { rxInterrupts: true },
    current: { rxInterrupts: true, structures: true },
    currentNoReset: { rxInterrupts: true, structures: true, rxRearm: false },
    currentDuplicate: { rxInterrupts: true, structures: true, cancelOpaque: true },
    currentNoPrivateFix: { rxInterrupts: true, structures: true, publicFixOnly: true },
    currentForestFirst: { rxInterrupts: true, structures: true, forestFirst: true },
    currentNoTexts: { rxInterrupts: true, structures: true, traffic: 0 },
    currentHalfRate: { rxInterrupts: true, structures: true, traffic: 0.5 },
    ...Object.fromEntries(
      Object.entries({
        synchronized: { localClocks: false },
        directProxy: { estimateDirect: true },
        allT1000: { x1Share: 0 },
        allX1: { x1Share: 100 },
        power22: { power: 22 },
        capture3: { captureDb: 3 },
        capture10: { captureDb: 10 },
        noise6: { extraNoise: 6 },
        noRetry: { broadcastAck: false },
        active0: { squadShare: 0 },
        active30: { squadShare: 0.3 },
        active100: { squadShare: 1 },
        noFix: { gpsSeconds: 0 },
        publicFixFlagsOff: { positionProfile: 'flagsOff' },
        telemetryOn: { deviceTelemetry: true },
        client70: { relay: 70 },
        client0: { relay: 0 },
        publicGroup: { sharedKeys: true },
        twoHops: { hops: 2 },
        oneHop: { hops: 1 },
        mediumTurbo: { preset: 'MediumTurbo' },
      }).map(([name, change]) => [name, { rxInterrupts: true, structures: true, ...change }]),
    ),
    structuresRearm: { structures: true, rxRearm: true },
    publicFixRearm: { publicFixOnly: true, rxRearm: true },
  })) {
    const settings = {
      ...c,
      ...audit,
      squadShare: c.squadShare, // audit overrides use fractions, UI uses percentages.
      traffic: audit.traffic ?? 1,
      extraNoise: audit.extraNoise ?? 0,
      rxRearm: audit.rxRearm,
      rxInterrupts: !!audit.rxInterrupts,
      forestFirst: !!audit.forestFirst,
      structures: !!audit.structures,
    };
    const r = auditLoad(settings, [settings.structures ? screened : scan], audit);
    if (audit.squadShare == null && audit.traffic == null) {
      offered ??= audit.offered;
      assert.deepEqual(audit.offered, offered);
    }
    const radios = audit.radios.slice(0, c.users);
    const seconds = r.load.series.length;
    const hours = seconds / 3600;
    const rate = (key) => radios.reduce((s, r) => s + r[key], 0) / radios.length / (seconds / 60);
    // Requests are fleet totals. Incoming rates are per handheld, including
    // those with zero arrivals. The generator has no separate emoji reactions.
    const incoming = (key) => [median(radios.map((r) => r[key])) / hours, rate(key) * 60];
    assert.ok(radios.every((r) => r.publicTexts <= r.channelTexts && r.channelTexts <= r.allTexts));
    if (audit.traffic === 0) assert.equal(rate('allTexts'), 0);
    const local = audit.readings.map(median);
    const area = (f) => median(local.filter((_, i) => f(nodes[i].group)));
    const meter = median(local.slice());
    const rank = local.slice().sort((a, b) => a - b);
    const credited = Object.values(audit.credited).reduce((total, ms) => total + ms, 0);
    assert.equal(
      credited,
      Object.keys(firstKinds).reduce((n, k) => n + (audit.credited[k] ?? 0), 0),
    );
    assert.ok(credited >= audit.creditedRelay && audit.creditedRelay >= audit.creditedOpaque);
    const duty = median(radios.map((r) => (100 * r.txSeconds) / seconds));
    const decisions = rate('cancelled') + rate('relays');
    const cancel = decisions ? (100 * rate('cancelled')) / decisions : '';
    const ranch = median(Array.from(r.load.monitors[0].busy));
    const minutes = seconds / 60;
    const first = Object.keys(firstKinds).map((kind) =>
      radios.reduce((sum, radio) => sum + (radio.firstByKind[kind] ?? 0), 0),
    );
    for (const radio of radios) {
      const count = Object.values(radio.firstByKind).reduce((a, b) => a + b, 0);
      assert.equal(radio.duplicate, radio.opaqueRepeats + radio.readableRepeats);
      assert.equal(radio.good, count + radio.duplicate);
      assert.ok(radio.opaqueFirst <= count && radio.positionCancelled <= radio.cancelled);
    }
    const firstTotal = first.reduce((a, b) => a + b, 0);
    assert.equal(
      firstTotal,
      radios.reduce((sum, radio) => sum + radio.good - radio.duplicate, 0),
    );
    // Match the visible time window by actual origin start, even if the
    // request was queued during warm-up. Ignore relay copies and the drain.
    const starts = (kind) => r.load.transmissions.filter((e) => !e.wave && e.kind === kind).length;
    const coarse = starts('position'),
      precise = starts('privateFix');
    assert.equal(
      coarse + precise,
      r.load.series.reduce((sum, row) => sum + row.posTx, 0),
    );
    // Count one hold per transition into a blocked, due state, not every
    // five-second poll. A primary and secondary may both be held.
    const holds = r.load.gates.reduce((sum, gate) => sum + gate.positions, 0);
    assert.equal(
      r.gated,
      r.load.gates.reduce((sum, gate) => sum + gate.held, 0),
    );
    console.log(
      [
        seed,
        name,
        r.busy,
        meter,
        duty,
        rate('good'),
        rate('bad'),
        rate('duplicate'),
        rate('relays'),
        rate('cancelled'),
        cancel,
        ...Object.values(audit.offered),
        r.relays,
        r.load.opaqueRelays,
        ranch,
        ...['privateFix', 'text', 'dm'].map((kind) => audit.opaqueKinds[kind] ?? 0),
        audit.kept,
        audit.offered.public / hours,
        Object.values(audit.offered).reduce((sum, count) => sum + count, 0) / hours,
        ...incoming('publicTexts'),
        ...incoming('channelTexts'),
        ...incoming('allTexts'),
        firstTotal / radios.length / minutes,
        rate('opaqueFirst'),
        rate('opaqueRepeats'),
        rate('readableRepeats'),
        ...first.map((count) => count / radios.length / minutes),
        rate('positionCancelled'),
        (coarse + precise) / minutes,
        coarse / minutes,
        precise / minutes,
        holds / minutes,
        r.gated,
        credited,
        audit.creditedRelay,
        audit.creditedOpaque,
        ...Object.keys(firstKinds).map((k) => audit.credited[k] ?? 0),
        area((g) => g === 7),
        area((g) => g < 7),
        area((g) => g === 8),
        rank[Math.floor(rank.length / 10)],
        rank[Math.floor(rank.length * 0.9)],
      ]
        .map((x) => (typeof x === 'number' ? +x.toFixed(3) : x))
        .join(','),
    );
  }
}
