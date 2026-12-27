// node scripts/load_sources.mjs 42 43 44 45 46 > out/load-sources.csv
// node scripts/load_sources.mjs --check-ins 42 43 44 45 46 > out/check-ins.csv
// Paired stationary Afternoon runs. Synthetic traffic only. The first minute
// of radio history precedes the 600 measured seconds. No test packet.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { auditLoad } from '../web/network.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { messageMix } from '../web/traffic-results.mjs';
import { checkIns } from '../web/traffic-mix.mjs';

const site = siteData();
site.tag = siteTag(site);
const sum = values => values.reduce((n, x) => n + x, 0);
const median = values => {
  const xs = [...values].sort((a, b) => a - b);
  return (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
};
const compareChecks = process.argv[2] === '--check-ins';
const seeds = process.argv.slice(compareChecks ? 3 : 2).map(Number);
let header;
for (const seed of seeds.length ? seeds : [42]) {
  const base = {
    ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed, loadMinutes: 10,
  };
  const { people, nodes } = generate(base, site);
  const scan = snapshot({ ...site, density: densityOf(people) }, base, nodes, null,
    seed === 42 ? unpackPaths(grid('2026/afternoon')) : null);
  const noPositions = { privatePositionShare: 0, forestPositions: false };
  const guide = {
    ...firmwareConfig(base, 'stock'), privatePositionShare: 100, forestPositions: false,
    positionSeconds: 3600, smartTime: 30, smartDistance: 100, gpsSeconds: 30, positionProfile: 'flagsOff',
  };
  const offers = new Map();
  const counts = new Map();
  for (const [name, change] of Object.entries(compareChecks ? {
    baseline: {},
    fixed330: { messagesPerHour: 330 },
    private330: { ...checkIns, messagesPerHour: 330, shortTexts: false },
    short330: { ...checkIns, messagesPerHour: 330 },
    fixed150: { messagesPerHour: 150 },
    private150: { ...checkIns, shortTexts: false },
    checkIns,
    checkInsTwo: { ...checkIns, hops: 2 },
    checkInsOne: { ...checkIns, hops: 1 },
    checkInsNoGPS: { ...checkIns, ...noPositions },
  } : {
    default: {}, halfTexts: { traffic: 0.5 }, quarterTexts: { traffic: 0.25 }, noTexts: { traffic: 0 },
    noPrivateFixes: { privatePositionShare: 0 }, noPositions,
    noPositionsQuarter: { ...noPositions, traffic: 0.25 },
    noPositionsOrTexts: { ...noPositions, traffic: 0 },
    stockGuide: guide, stockGuideQuarter: { ...guide, traffic: 0.25 },
  })) {
    const c = { ...base, ...change };
    const audit = {};
    const { busy, load } = auditLoad(c, [scan], audit);
    assert.equal(load.series.length, 600);
    const tx = load.transmissions;
    const minutes = load.series.length / 60;
    const origins = kind => tx.filter(e => !e.wave && e.kind === kind).length;
    const coarse = origins('position'), precise = origins('privateFix');
    assert.equal(coarse + precise, sum(load.series.map(s => s.posTx)));
    if (!c.privatePositionShare) assert.equal(precise, 0);
    if (!c.forestPositions) assert.equal(coarse, 0);
    const sameMix = JSON.stringify([c.traffic, c.messagesPerHour, c.textMix]);
    if (!offers.has(sameMix)) offers.set(sameMix, audit.offered);
    assert.deepEqual(audit.offered, offers.get(sameMix));
    const { public: publicTexts, group, dm } = audit.offered;
    if (c.messagesPerHour != null) {
      const total = publicTexts + group + dm;
      if (!counts.has(c.messagesPerHour)) counts.set(c.messagesPerHour, total);
      assert.equal(total, counts.get(c.messagesPerHour));
    }
    if (!c.traffic) assert.equal(publicTexts + group + dm, 0);
    const radios = audit.radios.slice(0, c.users);
    const rate = key => sum(radios.map(r => r[key])) / c.users / minutes;
    const credited = sum(Object.values(audit.credited));
    assert.ok(credited >= audit.creditedRelay && audit.creditedRelay >= audit.creditedOpaque);
    const share = (...kinds) => 100 * sum(kinds.map(kind => audit.credited[kind] ?? 0)) / credited;
    assert.ok(Math.abs(100 - share('public', 'group', 'dm', 'ack', 'receipt', 'position',
      'privateFix', 'beacon', 'telemetry', 'nodeinfo')) < 1e-6);
    const mix = messageMix(load.messages);
    assert.equal(mix.group.requests, group);
    assert.equal(mix.public.requests, publicTexts);
    assert.equal(mix.dm.requests, dm);
    const row = {
      seed, name, minutes, publicTexts, group, dm, coarse, precise, tx: tx.length,
      relayTx: tx.filter(e => e.wave > 0).length, busy, ranchBusy: median(load.monitors[0].busy),
      meter: median(audit.readings.map(median)), relayPerMin: rate('relays'),
      canceledPerMin: rate('cancelled'), channelRxPerMin: rate('channelTexts'),
      goodPerMin: rate('good'), badPerMin: rate('bad'), duplicatePerMin: rate('duplicate'),
      relayPct: 100 * audit.creditedRelay / credited,
      opaqueRelayPct: 100 * audit.creditedOpaque / credited,
      publicPct: share('public'), groupPct: share('group'), dmPct: share('dm'),
      replyPct: share('ack', 'receipt'), coarsePct: share('position'), precisePct: share('privateFix'),
      otherPct: share('nodeinfo', 'beacon', 'telemetry'),
      ...(compareChecks ? {
        hops: c.hops, groupHits: mix.group.delivered, groupTargets: mix.group.targets,
        dmHits: mix.dm.delivered, dmConfirmed: mix.dm.confirmed,
      } : {}),
    };
    if (!header) console.log((header = Object.keys(row)).join(','));
    console.log(header.map(key => typeof row[key] === 'number' ? +row[key].toFixed(4) : row[key]).join(','));
  }
}
