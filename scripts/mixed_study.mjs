// node scripts/mixed_study.mjs > out/mixed-study.csv
// The default UI workload, without any extra diagnostic probe traffic.
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, generate, movement } from '../web/scene.mjs';
import { simulate } from '../web/network.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';
import { measureLoad } from '../web/load-controls.mjs';
import { summarizeAreas } from '../web/traffic-results.mjs';

const defaults = {
  ...festivalDefaults,
  mixedTraffic: true,
  broadcastAck: true,
  omitProbes: true,
  collectText: true,
};
const site = siteData();
site.tag = siteTag(site);
const base = generate(defaults, site);
const frames = Array.from({ length: 5 }, (_, minute) => {
  const { nodes, people } = movement(base, defaults, minute * 60);
  const terrain = { ...site, density: densityOf(people) };
  const cache = unpackPaths(grid(minute ? 'walk-' + minute : 'paths'));
  const scan = snapshot(terrain, defaults, nodes, null, cache);
  assert.equal(scan.tag, cache.tag);
  return scan;
});
frames[0].movementBase = base;

let header;
for (const [test, patch] of [
  ['normal', {}],
  ['walking', { move: true }],
  ['meetup', { move: true, burst: 25, burstWindow: 60 }],
  ['simultaneous', { move: true, burst: 25, burstWindow: 0 }],
  ['meetup_no_gate', { move: true, burst: 25, burstWindow: 60, positionGate: false }],
  ['meetup_no_retries', { move: true, burst: 25, burstWindow: 60, broadcastAck: false }],
  ['meetup_rx_restart', { move: true, burst: 25, burstWindow: 60, rxRearm: true }],
  ['meetup_noise', { move: true, burst: 25, burstWindow: 60, extraNoise: 6 }],
]) {
  let offered;
  for (const preset of ['MediumFast', 'MediumTurbo'])
    for (const hops of [2, 3]) {
      const c = { ...defaults, ...patch, preset, hops };
      const r = simulate(c, c.move ? frames : frames.slice(0, 1), 0, -1, false, true);
      assert.equal(r.probes, 0);
      const { load } = r;
      const messages = load.messages
        .map((m) => [m.born, m.from, m.to, m.private, m.bytes, m.burst])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      offered ??= messages;
      assert.deepEqual(messages, offered);
      const areas = summarizeAreas(load, base.nodes, c.users);
      const summary = measureLoad(c, r);
      const { mix, queues: q } = summary;
      assert.equal(mix.dm.delivered, r.dmHits);
      assert.equal(mix.dm.confirmed, r.ack);
      assert.equal(q.textsOffered, messages.length);
      assert.equal(
        areas.reduce((n, g) => n + g.received, 0),
        summary.delivered,
      );
      assert.equal(
        areas.reduce((n, g) => n + g.attempts, 0),
        summary.targets,
      );
      const row = {
        test,
        preset,
        hops,
        public_requests: mix.public.requests,
        public_copies: mix.public.delivered,
        public_targets: mix.public.targets,
        group_requests: mix.group.requests,
        group_copies: mix.group.delivered,
        group_targets: mix.group.targets,
        dm_requests: mix.dm.requests,
        dm_received: mix.dm.delivered,
        dm_ack: mix.dm.confirmed,
        surge_requests: summary.burst,
        surge_copies: summary.burst ? summary.delivered : null,
        surge_targets: summary.burst ? summary.targets : null,
        surge_all: summary.burst ? summary.allReceived : null,
        started_in_60s: summary.within,
        scored_requests: summary.attempted,
        wait_p95_s: summary.p95,
        pending_packets_240s: q.pending,
        pending_texts_240s: q.textsPending,
        lost_texts_240s: q.textsDropped,
        origin_drops_240s: q.originDrops,
        relay_drops_240s: q.relayDrops,
        peak_queue_site: load.monitors[q.peak.index].name,
        peak_queue_time_s: q.peak.time,
        peak_queue_mean: q.peak.mean,
        busiest_site: summary.at,
        peak_busy_pct: summary.peak,
        offered_positions: r.offeredPos,
        held_positions: r.gated,
        stale_positions: r.stalePositions,
      };
      if (!header) {
        header = Object.keys(row);
        console.log(header.join(','));
      }
      console.log(header.map((k) => (typeof row[k] === 'number' ? +row[k].toFixed(4) : row[k])).join(','));
    }
}
