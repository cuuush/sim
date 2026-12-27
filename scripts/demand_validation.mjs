// Synthetic traffic only. Node 24, from the repository root.
// node scripts/demand_validation.mjs > out/demand-validation.csv
import assert from 'node:assert/strict';
import { siteData } from './radio_audit.mjs';
import { broadcastStudy } from './ef_airtime.mjs';
import { auditLoad } from '../web/network.mjs';
import { densityOf, matrix, modem, txPower } from '../web/rf.mjs';
import { intervalScale } from '../web/firmware.mjs';
import { receivers } from '../web/receivers.mjs';
import { festivalScenarios, generate, interactiveDefaults } from '../web/scene.mjs';
import { checkIns } from '../web/traffic-mix.mjs';
import { vehicles } from '../web/vehicles.mjs';

const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [73171, 186053, 297157];
assert.ok(seeds.every(Number.isSafeInteger) && new Set(seeds).size === seeds.length);
const sum = xs => xs.reduce((a, x) => a + x, 0);
const mean = xs => sum(xs) / xs.length;
function median(xs) {
  const sorted = xs.slice().sort((a, b) => a - b);
  return (sorted[(xs.length - 1) >> 1] + sorted[xs.length >> 1]) / 2;
}
const noGPS = { forestPositions: false, privatePositionShare: 0 };
const publicOnly = { textMix: { public: 100, group: 0, dm: 0 } };
const baseline = { messagesPerHour: null, textMix: null, shortTexts: false };
const cases = {
  checks: {}, telemetry: { deviceTelemetry: true }, noRetry: { broadcastAck: false },
  allT1000: { x1Share: 0 }, private25: { privatePositionShare: 25 },
  forestFirst: { forestFirst: true }, noForest: { forestPositions: false },
  compact: { positionProfile: 'compact' },
  noPrivate: { privatePositionShare: 0 }, noGPS,
  two: {}, twoNoPrivate: { privatePositionShare: 0 },
  publicOnly, publicNoPrivate: { ...publicOnly, privatePositionShare: 0 },
  noTexts: { messagesPerHour: 0 }, identityOnly: { ...noGPS, messagesPerHour: 0 },
  baseline,
  // One rule only, inspired by the earlier order of duplicate filtering.
  // Keep all other EF27 behavior, including the newer history and queues.
  dupeCheck: {}, dupeNoPrivate: { privatePositionShare: 0 }, dupeBaseline: baseline,
};
const site = siteData();
// Expected primary requests from the initial clocks alone. The meter can
// defer them. This calculation never changes the packet simulation.
function clockBounds(c, { nodes, loss }) {
  const radio = modem(c), n = nodes.length;
  const { levels } = receivers(c, n, radio);
  const powers = nodes.map(node => txPower(c, node));
  const interval = online => c.positionSeconds * intervalScale(c, radio, online);
  const optIn = c.squadShare / 100 * (c.privatePositionShare / 100);
  const expected = online => optIn * c.loadMinutes * 60 / interval(online);
  let direct = 0;
  for (let i = 0; i < c.users; i++) {
    let heard = 0;
    for (let j = 0; j < n; j++) if (i !== j && powers[j] - loss[j * n + i] >= levels[i]) heard++;
    direct += expected(heard);
  }
  const full = c.users * expected(120);
  assert.ok(full <= direct && direct <= c.users * expected(0));
  console.error('Seed %d expected private fixes before gating · direct links %s · 120 online %s',
    c.seed, direct.toFixed(2), full.toFixed(2));
}
let columns;
for (const seed of seeds) {
  const base = {
    ...interactiveDefaults, ...festivalScenarios.day, ...checkIns, scene: 'day',
    seed, crowdSeed: seed + 21313, users: 400, attendees: 50000, beacons: 5,
    independentBackoff: true, loadMinutes: 10, collectText: true,
  };
  assert.deepEqual([base.firmware, base.preset, base.hops, base.messagesPerHour], ['ef27', 'MediumFast', 3, 150]);
  assert.deepEqual([base.forestFirst, base.forestPositions, base.positionProfile], [false, true, 'full']);
  site.cars = vehicles(base.occupancy, base.crowdSeed, false).heights;
  const { nodes, people } = generate(base, site);
  const terrain = { ...site, density: densityOf(people) };
  const scan = { nodes, terrain, loss: matrix(terrain, base, nodes) };
  clockBounds(base, scan);
  const schedules = new Map();
  for (const [name, patch] of Object.entries(cases)) {
    const c = { ...base, ...patch };
    const audit = name.startsWith('dupe') ? { cancelOpaque: true } : {};
    if (name === 'two' || name === 'twoNoPrivate') {
      audit.experiment = broadcastStudy(c, { copies: 2, minQueue: 2 });
      audit.gateFreshFix = true;
    }
    const { busy, load } = auditLoad(c, [scan], audit);
    const offers = load.messages.map(m => [m.born, m.kind, m.from, m.to, m.bytes, m.recipientIds]);
    const key = JSON.stringify([c.messagesPerHour, c.textMix, c.shortTexts]);
    if (!schedules.has(key)) schedules.set(key, offers);
    assert.deepEqual(offers, schedules.get(key), 'Different requests for ' + name);
    const times = rows => rows.map(row => row[0]);
    if (c.messagesPerHour === base.messagesPerHour)
      assert.deepEqual(times(offers), times(schedules.values().next().value));
    assert.equal(offers.length, sum(Object.values(audit.offered)));

    const radios = audit.radios.slice(0, c.users);
    const rate = k => mean(radios.map(r => r[k])) / c.loadMinutes;
    const total = sum(Object.values(audit.credited));
    const credited = k => 100 * (audit.credited[k] ?? 0) / total;
    const starts = k => load.transmissions.filter(e => !e.wave && e.kind === k).length;
    const reads = sum(radios.map(r => r.good + r.bad + r.tx));
    const listener = name => load.monitors.find(m => m.name === name);
    const ranch = listener('Ranch Arena'), ga = listener('GA camping');
    assert.ok(total > 0 && reads > 0);
    // Every good physical decode is either a first observation or a repeat,
    // including unreadable copies. Router duplicate counters can differ.
    for (const r of radios) assert.equal(r.good, r.duplicate + sum(Object.values(r.firstByKind)));
    const row = {
      seed, name, ...audit.offered,
      meter: median(audit.readings.map(median)), meanMeter: mean(audit.readings.map(mean)), busy,
      ranchMeter: mean(ranch.meter), ranchBusy: mean(ranch.busy), gaMeter: mean(ga.meter), gaBusy: mean(ga.busy),
      goodMin: rate('good'), badMin: rate('bad'), repeatMin: rate('duplicate'), firstMin: rate('good') - rate('duplicate'),
      relayMin: rate('relays'), cancelMin: rate('cancelled'), txMin: rate('tx'), channelTextMin: rate('channelTexts'),
      creditedMs: total, msPerReadOrTx: total / reads, opaqueRelayPct: 100 * audit.creditedOpaque / total,
      privateFixPct: credited('privateFix'), forestPct: credited('position'), telemetryPct: credited('telemetry'),
      groupPct: credited('group'), publicPct: credited('public'), dmPct: credited('dm'),
      privateStarts: starts('privateFix'), forestStarts: starts('position'), telemetryStarts: starts('telemetry'),
      identityStarts: starts('nodeinfo') + starts('beacon'), textStarts: starts('text'), dmStarts: starts('dm'),
      pending: load.health.network.at(-1).pending,
    };
    if (!columns) console.log((columns = Object.keys(row)).join(','));
    assert.ok(columns.every(k => k === 'name' || Number.isFinite(row[k])));
    console.log(columns.map(k => k === 'name' ? name : +row[k].toFixed(4)).join(','));
  }
}
