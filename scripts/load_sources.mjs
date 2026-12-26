// node scripts/load_sources.mjs 42 43 44 45 46 > out/load-sources.csv
// Paired stationary Afternoon runs. Synthetic traffic only. The first minute
// of radio history precedes the 600 measured seconds. No test packet.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { auditLoad } from '../web/network.mjs';
import { firmwareConfig } from '../web/firmware.mjs';

const site = siteData();
site.tag = siteTag(site);
const sum = values => values.reduce((n, x) => n + x, 0);
const median = values => {
  const xs = [...values].sort((a, b) => a - b);
  return (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
};
const seeds = process.argv.slice(2).map(Number);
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
  for (const [name, change] of Object.entries({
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
    if (!offers.has(c.traffic)) offers.set(c.traffic, audit.offered);
    assert.deepEqual(audit.offered, offers.get(c.traffic));
    const { public: publicTexts, group, dm } = audit.offered;
    if (!c.traffic) assert.equal(publicTexts + group + dm, 0);
    const radios = audit.radios.slice(0, c.users);
    const rate = key => sum(radios.map(r => r[key])) / c.users / minutes;
    const credited = sum(Object.values(audit.credited));
    assert.ok(credited >= audit.creditedRelay && audit.creditedRelay >= audit.creditedOpaque);
    const share = (...kinds) => 100 * sum(kinds.map(kind => audit.credited[kind] ?? 0)) / credited;
    assert.ok(Math.abs(100 - share('public', 'group', 'dm', 'ack', 'receipt', 'position',
      'privateFix', 'beacon', 'telemetry', 'nodeinfo')) < 1e-6);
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
    };
    if (!header) console.log((header = Object.keys(row)).join(','));
    console.log(header.map(key => typeof row[key] === 'number' ? +row[key].toFixed(4) : row[key]).join(','));
  }
}
