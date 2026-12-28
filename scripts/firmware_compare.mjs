// node scripts/firmware_compare.mjs > out/receivers/firmware-comparison.csv
// node scripts/firmware_compare.mjs --current > out/receivers/firmware-current.csv
// Optional arguments select individual network seeds. The map, sender, four
// friends and link losses always use the same afternoon gate fixture.
// CHECK_TIMERS=1 also checks a synthetic control, without adding CSV rows.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, generate } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import { storyConfig, scenarioMessage } from '../web/scenarios.mjs';
import { campLayout, restoreCamp } from '../web/settings.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { firmwareConfig } from '../web/firmware.mjs';
import { auditLoad, simulate } from '../web/network.mjs';
import { channelKeys, trialEnd } from '../web/forwarding.mjs';

// Build the current pair from the same defaults as a fresh scenario URL.
// The five-client gate fixture remains pinned for published comparisons.
function currentGate() {
  const site = siteData();
  site.tag = siteTag(site);
  // The browser regression uses the explicitly linked MediumFast profile.
  const defaults = { ...webDefaults, preset: 'MediumFast' };
  const { base, config, source, friend, dm, group } = setup(storyConfig(defaults), 'gate', site);
  restoreCamp(base, site, campLayout(generate(defaults, site)));
  const scenario = {
    ...config, probeText: scenarioMessage('gate', config), probeGroup: group, probeAt: 130, burstStart: 120,
  };
  const scan = snapshot({ ...site, density: densityOf(base.people) }, scenario, base.nodes, null,
    unpackPaths(grid('2026/afternoon')));
  return { scenario, scan, source, friend, dm, group };
}
const current = process.argv.includes('--current');
const { scenario, scan, source, friend, dm, group } = current ? currentGate() : await import('./gate_fixture.mjs');
if (!current) assert.deepEqual(
  [scenario.scene, scenario.users, scenario.beacons, scenario.seed, scenario.preset, scenario.hops,
    scenario.probeAt, scenario.burst, scenario.move, scenario.mixedTraffic, group.length],
  ['day', 500, 5, 42, 'MediumFast', 3, 130, 0, false, true, 4],
);
const median = (values) => {
  values.sort((a, b) => a - b);
  return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2;
};
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

// Follow one encrypted broadcast through all retries, forwarding and queue
// removals, with new background requests continuing. All times start at Send.
function broadcast(c) {
  const { trials } = simulate(c, [scan], source, friend, dm, true);
  assert.equal(trials.length, 1);
  const [t] = trials;
  const hits = group.map((id) => t.forward[id].at).filter(Number.isFinite);
  assert.equal(t.messageTargets, group.length);
  assert.equal(t.messageHits, hits.length);
  const q = t.queueStats;
  assert(!t.truncated && q.waiting === 0);
  assert.equal(q.offered, t.events.length + q.rejected + q.evicted + q.cancelled);
  assert.equal(q.offered, t.events.length + t.removals.length);
  return {
    targets: group.length, reached: hits.length,
    last_delivery_s: hits.length === group.length ? Math.max(...hits) : null,
    tx: t.events.length, origin_tx: t.originAttempts, opaque_tx: t.events.filter((e) => e.opaque).length,
    last_tx_end_s: t.events.length ? t.end : null, queue_clear_s: trialEnd(t),
    rejected: q.rejected, evicted: q.evicted, cancelled: q.cancelled,
  };
}

// Independent, unprobed run. Count starts, queue losses and first readable
// text arrivals by their own event times in [0,240). Include arrivals from
// warm-up requests. Do not add the engine's post-window drain or turn these
// counts into delivery rates. A public message can have 499 recipients.
function loadWindow(c, pair) {
  const audit = { groupSource: source };
  const { probes, load } = auditLoad({ ...c, loadMinutes: 4, collectText: true }, [scan], audit);
  assert.equal(probes, 0);
  const { transmissions: tx, series, messages } = load;
  assert.equal(series.length, 240);
  const offered = messages.map((m) => [m.born, m.kind, m.bytes, m.from, m.to, m.recipientIds]);
  pair.offered ??= offered;
  assert.deepEqual(offered, pair.offered);
  const q = load.health.network[240];
  assert.equal(q.textsOffered, messages.length);
  assert.equal(q.drops, q.evicted + q.rejected);
  assert.equal(tx.length, sum(series, 'tx'));
  const starts = (kind) => tx.filter((e) => !e.wave && e.kind === kind).length;
  const coarse = starts('position'), precise = starts('privateFix');
  assert.equal(coarse + precise, sum(series, 'posTx'));
  if (!c.forestPositions && !c.privatePositionShare) assert.equal(sum(series, 'position'), 0);
  assert.equal(audit.readings.length, c.users);
  assert(audit.readings.every((readings) => readings.length === 240));
  const radios = audit.radios.slice(0, c.users);
  const all = sum(radios, 'allTexts'), channel = sum(radios, 'channelTexts'), pub = sum(radios, 'publicTexts');
  return {
    load_meter_pct: median(audit.readings.map(median)), load_tx: tx.length, load_relays: sum(series, 'relays'),
    load_coarse_starts: coarse, load_private_starts: precise,
    load_nodeinfo_starts: starts('nodeinfo') + starts('beacon'),
    load_rejected: q.rejected, load_evicted: q.evicted, load_pending_end: q.pending,
    load_public_requests: audit.offered.public, load_group_requests: audit.offered.group, load_dm_requests: audit.offered.dm,
    load_public_rx: pub, load_group_rx: channel - pub, load_dm_rx: all - channel,
  };
}

function compare(c, pair) {
  const gate = broadcast(c);
  if (current) return { users: c.users, camps: c.beacons, independent: c.independentBackoff, ...gate };
  return { ...gate, ...loadWindow(c, pair) };
}

const seeds = process.argv.slice(2).filter(arg => arg !== '--current').map(Number);
if (!seeds.length) seeds.push(...(current ? [scenario.seed] : [42, 43, 44, 45, 46]));
let header;
for (const seed of seeds) {
  assert(Number.isSafeInteger(seed));
  const pair = {};
  for (const firmware of ['ef27', 'stock']) {
    const profile = firmwareConfig({ ...scenario, seed }, firmware);
    const off = { ...profile, forestPositions: false, privatePositionShare: 0 };
    // Stock's normal sharing settings already are the control. Label that
    // observation once so a summary cannot double-weight it as a second run.
    const cases = current ? { profile } : firmware === 'stock' ? { profile_and_off: off } : { profile, off };
    if (firmware === 'stock') assert.deepEqual(profile, off);
    for (const [sharing, c] of Object.entries(cases)) {
      const { squads } = channelKeys(c, scan.nodes.length, source, true, scan.nodes);
      assert.deepEqual(squads[source].ids, [source, ...group]);
      const metrics = compare(c, pair);
      if (firmware === 'stock' && process.env.CHECK_TIMERS === '1') {
        // Even with GPS and device telemetry off, the event-mode scaling
        // coefficient can still change NodeInfo timing. Match that one
        // scheduler input to check the shared routing and queue behavior.
        const matched = { ...firmwareConfig(c, 'ef27'), eventMode: false, forestPositions: false, privatePositionShare: 0 };
        assert.deepEqual(compare(matched, pair), metrics);
      }
      const row = { seed, firmware, sharing, ...metrics };
      if (!header) {
        header = Object.keys(row);
        console.log(header.join(','));
      }
      console.log(header.map((k) => typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k]).join(','));
    }
  }
}
