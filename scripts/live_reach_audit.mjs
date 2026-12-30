// node scripts/live_reach_audit.mjs [seed ...] > live-reach.csv
//
// Within each seed, hold all RF paths, the crowd, the sender and the
// original demand fixed. Set routine user texts to zero or 2,400/h a
// minute before the request, or at the request itself. The latter pair
// MUST have identical history, queue lengths and meters at injection.
// Even with zero new texts, GPS, other automatic traffic, retries and
// the existing backlog continue. Only the quiet control removes them.
//
// Independently advance a running session and compare each forecast with
// a real injection into that session. This tests simulator consistency,
// not agreement with a field measurement or with physical firmware.
import assert from 'node:assert/strict';
import { siteData, grid } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, stages, distance } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { forecastNetwork, openNetwork, simulate } from '../web/network.mjs';
import { messageRate } from '../web/traffic-mix.mjs';
import { textCount } from '../web/live-charts.mjs';

const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [42, 43, 44, 45, 46];
const at = 130;
const site = siteData();
site.tag = siteTag(site);
const cache = unpackPaths(grid('2026/afternoon'));
const sherwood = stages.findIndex(s => s.name === 'Sherwood Court');
const [x, y] = stages[sherwood].front;
const distanceToFront = p => distance(p, { x, y });
const cases = [
  ['quiet'], ['baseline'], ['pause_early', at - 60, 0], ['raise_early', at - 60, 2400],
  ['pause_now', at, 0], ['raise_now', at, 2400],
];

function live(c, scans, source, edits) {
  const plan = { initial: c, source, friend: -1, dm: false, at, edits };
  const forecast = forecastNetwork(c, scans, source, -1, false, plan);
  const [trial] = forecast.trials;
  const session = openNetwork(c, scans, source);
  const patch = t => edits.find(e => e.at === t)?.patch;
  let before, last, priorTexts = 0, otherStarts = 0, futureTexts = 0;
  for (let t = 0; t < at; t++) {
    [before] = session.advance(1, false, patch(t));
    if (t >= at - 60) priorTexts += textCount(before.row);
  }
  assert.ok(Math.abs(before.row.observer.meter - trial.senderMeter) < 1e-10);
  assert.equal(before.row.observer.queue, trial.live.waiting);
  assert.equal(before.health.network.pending, trial.live.networkWaiting);
  const starts = [];
  // Use the forecast endpoint to compare the same number of seconds and
  // explicitly assert the injected packet has no pending work there.
  for (let t = at; t < forecast.backgroundThrough; t++) {
    [last] = session.advance(1, t === at, patch(t));
    futureTexts += textCount(last.row);
    for (const e of last.transmissions) {
      if (e.kind === 'probe') starts.push([e.from, e.wave, e.t - at, e.end - at]);
      else otherStarts++;
    }
  }
  assert.ok(last.test.done && !trial.truncated);
  assert.deepEqual(starts, trial.events.map(e => [e.from, e.wave, e.t, e.end]));
  assert.deepEqual(last.test.queueStats, trial.queueStats);
  assert.equal(last.test.received, trial.messageHits);
  assert.equal(last.test.targets, trial.messageTargets);
  assert.equal(last.test.starts, trial.originAttempts);
  // Subtract the single test request. Count unrelated traffic over the
  // full simulated seconds, including the final fractional second's bin.
  return { trial, before, injected: last.test.received, priorTexts, otherStarts,
    futureTexts: futureTexts - 1, seconds: last.t - at };
}

console.log('seed,node,distance_m,case,rate_h,prior_texts_60s,sender_pct,sherwood_pct,rolling_pct,detectable_pct,' +
  'sender_waiting,fleet_waiting,fleet_drops,forecast_received,live_received,direct,weak,locked,collision,half_duplex,unsent,' +
  'origin_tx,relay_tx,probe_cancels,probe_drops,first_tx_s,last_tx_end_s,follow_s,other_texts,other_tx');
for (const seed of seeds) {
  assert.ok(Number.isSafeInteger(seed), 'Expected an integer seed');
  const c = {
    ...webDefaults, ...festivalScenarios.day, seed, scene: 'day', attendees: 50000,
    users: 500, beacons: 10, preset: 'MediumTurbo', power: 20, hops: 3,
    move: false, campListeners: true, probeGroup: [], probeText: '', packetSize: 60,
    burst: 0, messagesPerHour: null, textMix: null, efExperiment: false,
  };
  assert.equal(messageRate(c), 400);
  const { people, nodes } = generate(c, site);
  const sender = nodes.slice(0, c.users).filter(p => p.group === sherwood)
    .sort((a, b) => distanceToFront(a) - distanceToFront(b))[0];
  const source = nodes.indexOf(sender);
  assert.ok(source >= 0);
  const scans = [snapshot({ ...site, density: densityOf(people) }, c, nodes, null, cache)];
  let baseline;
  for (const [name, when, rate] of cases) {
    const edits = when == null ? [] : [{ at: when, patch: { messagesPerHour: rate } }];
    const quiet = name === 'quiet';
    const result = quiet
      ? { trial: simulate({ ...c, probeAt: at }, scans, source, -1, false, false, true).trials[0] }
      : live(c, scans, source, edits);
    const { trial, before } = result;
    if (name === 'baseline') baseline = before;
    if (when === at) assert.deepEqual(before, baseline);
    // Attribute each miss to its best completed copy, not to every failed
    // copy. A weak best copy can itself result from a relay never firing.
    const receivers = trial.forward.slice(0, c.users).filter((_, i) => i !== source);
    const direct = receivers.filter(p => p.at != null && p.parent === source).length;
    const missed = ['weak', 'locked', 'collision', 'halfDuplex', 'unsent'].map(
      reason => receivers.filter(p => p.at == null && p.reason === reason).length);
    assert.equal(missed.reduce((sum, n) => sum + n, trial.messageHits), c.users - 1);
    const q = trial.queueStats;
    console.log([
      seed, source + 1, distanceToFront(sender).toFixed(2), name, quiet ? '' : rate ?? messageRate(c),
      result.priorTexts, trial.senderMeter?.toFixed(3), before?.meter[sherwood].toFixed(3),
      before?.rf[sherwood].trailing.toFixed(3), before?.busy[sherwood].toFixed(3),
      before?.row.observer.queue, before?.health.network.pending, before?.health.network.drops,
      trial.messageHits, result.injected, direct, ...missed, trial.originAttempts,
      trial.events.length - trial.originAttempts, q.cancelled, q.rejected + q.evicted,
      trial.events[0]?.t.toFixed(5), trial.end.toFixed(5), result.seconds, result.futureTexts, result.otherStarts,
    ].join(','));
  }
}
