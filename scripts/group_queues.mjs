// Hold the gate layout, four friends and radio path matrix fixed. Change
// network random streams across rows, not the geometry seeded at 42.
// node scripts/group_queues.mjs 42 43 44 45 46 > out/receivers/group-queues.csv
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { interactiveDefaults as defaults, generate } from '../web/scene.mjs';
import { setup } from '../web/journeys.mjs';
import { storyConfig, scenarioMessage } from '../web/scenarios.mjs';
import { campLayout, restoreCamp } from '../web/settings.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { simulate } from '../web/network.mjs';
import { deliveryTiming } from '../web/replay.mjs';

const site = siteData();
site.tag = siteTag(site);
const { base, source, friend, dm, group, config } = setup(storyConfig(defaults), 'gate', site);
restoreCamp(base, site, campLayout(generate(defaults, site)));
const scenario = {
  ...config, probeText: scenarioMessage('gate', config), probeGroup: group, probeAt: 130, burstStart: 120,
};
const scan = snapshot(
  { ...site, density: densityOf(base.people) }, scenario, base.nodes, null,
  unpackPaths(grid(config.scene === 'day' ? '2026/afternoon' : '2026/paths')),
);
const cases = {
  reference: {},
  turbo: { preset: 'MediumTurbo' },
  twoHops: { hops: 2 },
  halfPrivateGPS: { privatePositionShare: 50 },
  noPrivateGPS: { privatePositionShare: 0 },
  ignoreRXRestart: { rxRearm: false }, // deliberately counterfactual
  quiet: {},
};
const seeds = process.argv.slice(2).map(Number);
let header;
for (const seed of seeds.length ? seeds : [42]) {
  assert(Number.isSafeInteger(seed));
  for (const [name, change] of Object.entries(cases)) {
    const run = simulate({ ...scenario, seed, ...change }, [scan], source, friend, dm, true, name === 'quiet');
    const t = run.trials[0];
    assert(!t.truncated);
    const { arrivals, forwards } = deliveryTiming(t, group, source);
    const events = t.events;
    const later = arrivals.length ? events.filter(e => e.t >= arrivals.at(-1)) : [];
    const relays = events.filter(e => e.wave);
    const opaque = relays.filter(e => e.opaque);
    const admitted = reason => opaque.filter(e => e.opaqueCause === reason);
    const expired = admitted('expired');
    const first = admitted('first'), retries = admitted('retry');
    assert.equal(first.length + retries.length + expired.length, opaque.length);
    assert.equal(t.originAttempts + relays.length, events.length);
    const sum = (key) => relays.reduce((n, e) => n + e[key], 0);
    const slowest = relays.reduce((a, b) => !a || b.waitMs > a.waitMs ? b : a, null);
    const final = events.reduce((i, e, j) => i < 0 || e.end > events[i].end ? j : i, -1);
    const chain = [];
    for (let i = final; i >= 0; i = events[i].parentTx) {
      assert(events[i].parentTx < i);
      chain.unshift(events[i]);
    }
    const q = t.queueStats;
    assert.equal(q.waiting, 0);
    assert.equal(q.offered, events.length + q.evicted + q.rejected + q.cancelled);
    assert.equal(q.offered, events.length + t.removals.length);
    assert.ok(t.removals.every(e => e.t >= 0 && e.wait >= 0));
    const row = {
      seed, variant: name, targets: group.length, reached: arrivals.length, last_delivery_s: arrivals.at(-1),
      last_tx_end_s: t.end, first_echo_s: t.firstOverheard, accepted_echo_s: t.echo,
      tx: events.length, origin_tx: t.originAttempts, forwarding_radios: forwards.length,
      opaque_tx: opaque.length, first_id_tx: first.length, origin_retry_override_tx: retries.length,
      after_id_eviction_tx: expired.length, after_id_eviction_no_new_rx: expired.filter(e => !e.received.length).length,
      already_queued_tx: opaque.filter(e => e.alreadyQueued).length,
      sent_after_duplicate: opaque.filter(e => e.duplicateTx != null).length,
      after_delivery: arrivals.length ? later.length : null,
      no_new_rx_after_delivery: arrivals.length ? later.filter(e => !e.received.length).length : null,
      queue_offers: q.offered, rejected: q.rejected, evicted: q.evicted, cancelled: q.cancelled,
      last_removal_s: t.removals.at(-1)?.t,
      dropped_after_load_window: t.removals.filter(e =>
        (e.reason === 'rejected' || e.reason === 'evicted') && e.t + t.at > 300).length,
      max_wait_s: slowest && slowest.waitMs / 1000,
      relay_wait_s: sum('waitMs') / 1000, before_head_s: sum('toHeadMs') / 1000,
      receive_restarts: sum('rxRestarts'), busy_checks: sum('busyChecks'),
      final_tx_route: chain.map(e => e.from + 1).join('>'),
      final_tx_waits_s: chain.map(e => (e.waitMs / 1000).toFixed(4)).join('>'),
    };
    if (!header) {
      header = Object.keys(row);
      console.log(header.join(','));
    }
    console.log(header.map(k => typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k]).join(','));
  }
}
