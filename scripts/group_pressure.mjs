// node scripts/group_pressure.mjs 42 43 44 45 46 > out/receivers/group-pressure.csv
// Keep the RF links, device roster, sender, text and four scored radios fixed.
// Controls for timing, eligibility and channel readability are offline only.
import assert from 'node:assert/strict';
import { scenario, scan, source, group } from './gate_fixture.mjs';
import { auditLoad } from '../web/network.mjs';
import { trialEnd } from '../web/forwarding.mjs';

const cases = {
  reference: {},
  stopAtRequest: { stopDemandAt: scenario.probeAt },
  stopAfter110s: { stopDemandAt: scenario.probeAt + 110 },
  publicRequest: { publicProbe: true },
  readableBackgroundGroups: { sharedKeys: true },
  bothReadable: { publicProbe: true, sharedKeys: true },
  cancelOpaqueExperiment: { cancelOpaque: true },
  history240Experiment: { historySize: 240 },
  timerMinus4dB: { timerSnrDelta: -4 },
  noBackgroundDMKeys: { noDMKeys: true },
  noPhoneRetries: { config: { broadcastAck: false } },
  halfRelays: { config: { relay: 50 } },
  quarterRelays: { config: { relay: 25 } },
  noSquadActivity: { config: { squadShare: 0 } },
  noTexts: { config: { traffic: 0 } },
  noTextsNoPrivateGPS: { config: { traffic: 0, privatePositionShare: 0 } },
  handheld14dBm: { config: { power: 14 } },
  handheld8dBm: { config: { power: 8 } },
};
const seeds = process.argv.slice(2).map(Number);
let header;
const sum = a => a.reduce((s, n) => s + n, 0);
const quantile = (a, p) => a.length ? a[Math.ceil(a.length * p) - 1] : null;
for (const seed of seeds.length ? seeds : [42]) {
  assert(Number.isSafeInteger(seed));
  let before, reference;
  for (const [name, { config, ...audit }] of Object.entries(cases)) {
    const c = { ...scenario, seed, ...config };
    // Count actual transmissions by the same radio while each selected
    // relay waited. A new queue admission alone need not become a send.
    const service = new WeakMap(), relays = [];
    audit.onService = (from, entry, queue) => {
      if (entry.wave && entry.p.root) relays.push(service.get(entry));
      for (const waiting of queue) {
        if (!waiting.wave || !waiting.p.root) continue;
        let counts = service.get(waiting);
        if (!counts) service.set(waiting, counts = { sent: 0, dm: 0 });
        counts.sent++;
        if (entry.opaque && entry.p.pki) counts.dm++;
      }
    };
    const { trials: [t] } = auditLoad(c, [scan], audit, source);
    assert(!t.truncated);
    const e = t.events, q = t.queueStats;
    const forwards = e.filter(r => r.wave);
    assert.equal(relays.length, forwards.length);
    const worst = forwards.reduce((a, b) => !a || b.waitMs > a.waitMs ? b : a, null);
    const intervening = relays[forwards.indexOf(worst)];
    assert.equal(q.waiting, 0);
    assert.equal(q.offered, e.length + q.rejected + q.evicted + q.cancelled);
    if (name === 'reference') {
      before = audit.atRequest;
      reference = t;
    }
    if ((audit.publicProbe && !audit.sharedKeys) || audit.stopDemandAt != null)
      assert.deepEqual(audit.atRequest, before);
    if (audit.stopDemandAt != null) {
      const cutoff = audit.stopDemandAt - scenario.probeAt;
      for (const kind of ['events', 'removals']) {
        const prior = row => (row.end ?? row.t) < cutoff;
        assert.deepEqual(t[kind].filter(prior), reference[kind].filter(prior));
      }
    }
    const hits = group.map(id => t.forward[id].at).filter(Number.isFinite);
    const arrivals = t.forward.flatMap((r, id) => id !== source && Number.isFinite(r.at) ? [r.at] : []).sort((a,b) => a-b);
    const ends = e.map(row => row.end).sort((a,b) => a-b);
    let union = 0, stop = 0, longestGap = 0;
    for (const row of e) {
      longestGap = Math.max(longestGap, row.t - stop);
      union += Math.max(0, row.end - Math.max(row.t, stop));
      stop = Math.max(stop, row.end);
    }
    const stats = {
      seed, variant: name, waiting_at_request: sum(audit.atRequest.map(r => r.waiting)),
      opaque_waiting: sum(audit.atRequest.map(r => r.opaque)),
      oldest_at_request_s: Math.max(...audit.atRequest.map(r => r.oldest)),
      reached: hits.length, last_friend_s: hits.length ? Math.max(...hits) : null,
      first_tx_s: e[0]?.t, first_decodes: arrivals.length,
      p90_first_decode_s: quantile(arrivals, .9), last_new_decode_s: arrivals.at(-1),
      tx: e.length, origin_tx: t.originAttempts, p50_tx_end_s: quantile(ends,.5), p90_tx_end_s: quantile(ends,.9),
      p99_tx_end_s: quantile(ends,.99), last_tx_end_s: t.end, final_event_s: trialEnd(t),
      any_copy_on_air_s: union, longest_interval_before_tx_s: longestGap,
      forwards_after_5min: e.filter(r => r.wave && r.t >= 300).length,
      new_after_5min: arrivals.filter(s => s >= 300).length,
      restarts: sum(e.map(r => r.rxRestarts)), busy_checks: sum(e.map(r => r.busyChecks)),
      tx_after_history_eviction: e.filter(r => r.opaqueCause === 'expired').length,
      rejected: q.rejected, evicted: q.evicted, cancelled: q.cancelled,
      slowest_sent_relay: worst && worst.from + 1, max_wait_s: worst && worst.waitMs / 1000,
      first_head_s: worst && worst.toHeadMs / 1000, admitted_ahead: worst?.overtaken,
      intervening_tx: intervening?.sent ?? 0, intervening_opaque_dm: intervening?.dm ?? 0,
    };
    if (!header) {
      header = Object.keys(stats);
      console.log(header.join(','));
    }
    console.log(header.map(k => typeof stats[k] === 'number' ? +stats[k].toFixed(4) : stats[k]).join(','));
  }
}
