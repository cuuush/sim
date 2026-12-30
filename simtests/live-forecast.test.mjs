import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { forecastNetwork, openNetwork } from '../web/network.mjs';
import { festivalScenarios, interactiveDefaults, generate, movement } from '../web/scene.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { trialWalk } from '../web/moving-links.mjs';
import { densityOf } from '../web/rf.mjs';

const site = siteData();
site.tag = siteTag(site);
const config = { ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed: 73,
  users: 36, beacons: 2, messagesPerHour: 0, move: false, burst: 0, campListeners: true };
const base = generate(config, site);
const scans = [0, 60, 120].map(t => {
  const pose = movement(base, { ...config, move: true }, t);
  return snapshot({ ...site, density: densityOf(pose.people) }, config, pose.nodes);
});
scans[0].movementBase = base;
const edits = [
  { at: 1, patch: { walking: true } },
  { at: 29, patch: { messagesPerHour: 24000, textMix: { public: 0, group: 100, dm: 0 } } },
  { at: 35, patch: { walking: false } },
  { at: 44, patch: { messagesPerHour: 0 } },
];

// Compare against a real injection. The running worker has already advanced
// and knows nothing about forecasts, previews or single-request reports.
function compare(initial, friend = -1, frames = scans, at = 46, history = edits) {
  const source = 0, dm = friend !== -1;
  const plan = { initial, source, friend, dm, at, edits: history };
  const live = openNetwork(initial, frames, source, friend, dm);
  const input = t => history.find(e => e.at === t)?.patch;
  let before = live.initial;
  for (let t = 0; t < at; t++) [before] = live.advance(1, false, input(t));
  const result = forecastNetwork(initial, frames, source, friend, dm, plan);
  assert.equal(result.trials.length, 1);
  const [trial] = result.trials;
  assert.equal(trial.at, at);
  assert.equal(trial.live.walk, before.walk);
  assert.deepEqual(trial.live.busy, before.busy);
  assert.deepEqual(trial.live.meter, before.meter);
  assert.equal(trial.live.networkWaiting, before.health.network.pending);
  assert.equal(trial.live.waiting, before.health.depth[source]);
  assert.equal(trial.live.drops, before.health.network.drops);
  assert.equal(trial.truncated, false);
  assert.ok(result.backgroundThrough > at + trial.end);
  const starts = [];
  let status, transmissions = 0, requests = 0;
  for (let t = at; t < result.backgroundThrough; t++) {
    const [sample] = live.advance(1, t === at, input(t));
    status = sample.test;
    requests += Object.values(sample.row.requests).reduce((a, b) => a + b);
    transmissions += sample.row.tx;
    for (const e of sample.transmissions)
      if (e.kind === 'probe') starts.push([e.from, e.t - at, e.end - at, e.wave]);
  }
  assert.equal(status.done, true);
  assert.equal(trial.live.requests, requests);
  assert.equal(trial.live.transmissions, transmissions);
  assert.equal(trial.originAttempts, status.starts);
  assert.equal(trial.messageHits, status.received);
  assert.equal(trial.messageTargets, status.targets);
  assert.deepEqual(trial.queueStats, status.queueStats);
  assert.deepEqual(starts, trial.events.filter(e => !e.reply && !e.receipt).map(e => [e.from,e.t,e.end,e.wave]));
  return trial;
}

test('loaded preview, group message and DM inherit queues, contention and the stopped walk', () => {
  for (const [initial, friend] of [[config, -1], [{ ...config, probeGroup: [1, 2, 3, 4] }, -1], [config, 8]]) {
    const trial = compare(initial, friend);
    assert.equal(trial.live.walk, 34);
    assert.equal(trialWalk(trial, 100), 34);
    assert.equal(trial.live.rate, 0);
    assert.ok(trial.live.networkWaiting > 0);
    assert.ok(trial.live.drops > 0);
    assert.ok(trial.live.transmissions > trial.events.length);
    assert.equal(trial.live.requests, 1);
  }
});

test('the same history can branch at send time into a sustained surge or zero future demand', () => {
  const initial = { ...config, messagesPerHour: 40 };
  const low = compare(initial, -1, scans, 255, [{ at: 255, patch: { messagesPerHour: 0 } }]);
  const high = compare(initial, -1, scans, 255, [{ at: 255, patch: { messagesPerHour: 24000 } }]);
  assert.equal(low.senderMeter, high.senderMeter);
  assert.equal(low.senderBusy, high.senderBusy);
  assert.deepEqual(low.live.meter, high.live.meter);
  assert.equal(low.live.requests, 1);
  assert.ok(high.live.requests > 1);
  assert.notDeepEqual(low.events, high.events);
});

test('a changed audience never rewrites earlier squad demand, and a forecast is repeatable', () => {
  const initial = { ...config, messagesPerHour: 3000, probeGroup: [2, 3, 8] };
  const plan = { initial, source: 1, friend: -1, dm: false, at: 30, edits: [] };
  const snapshot = structuredClone(plan);
  const baseline = openNetwork(initial, scans, plan.source);
  const prior = baseline.advance(30).at(-1);
  for (const [friend, probeGroup] of [[-1, []], [-1, [4, 5]], [5, []]]) {
    const run = () => forecastNetwork({ ...config, probeGroup }, scans, 2, friend, friend >= 0, plan);
    const result = run();
    const [trial] = result.trials;
    assert.equal(trial.messageTargets, friend >= 0 ? 1 : probeGroup.length || config.users - 1);
    assert.deepEqual(trial.live.meter, prior.meter);
    assert.equal(trial.live.waiting, prior.health.depth[2]);
    assert.equal(trial.live.networkWaiting, prior.health.network.pending);
    assert.deepEqual(result, run());
  }
  assert.deepEqual(plan, snapshot);
});

test('an unanswered route discovery releases its actual DM and follows the fallback attempts', () => {
  const initial = { ...config, users: 2, beacons: 0, gpsSeconds: 0, routing: 'trace' };
  const links = [{ nodes: base.nodes.slice(0, 2), terrain: scans[0].terrain,
    loss: new Float32Array(4).fill(Infinity) }];
  const trial = compare(initial, 1, links, 0, []);
  assert.ok(trial.routing.traceWait > 0);
  assert.ok(trial.events[0].t >= trial.routing.traceWait);
  assert.ok(trial.originAttempts > 1);
  assert.equal(trial.messageHits, 0);
});
