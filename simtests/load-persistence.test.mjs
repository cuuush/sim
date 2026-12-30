import assert from 'node:assert/strict';
import test from 'node:test';
import { driveStream, liveClock } from '../web/live.mjs';
import { streamView } from '../web/stream-view.mjs';
import { siteData } from '../scripts/radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { openNetwork, forecastNetwork } from '../web/network.mjs';

function sample(t) {
  const area = { drops: 2 * t, origin: 0, relay: 0 };
  return {
    t, row: { t }, health: { depth: [0], drops: [2 * t], network: area, areas: [area] },
    busy: [t], meter: [t], rf: [{ trailing: t }], airSum: [t], relayAir: [t],
    transmissions: [{ end: t + 1 }],
  };
}

function watch() {
  const load = { initialSample: sample(0), monitors: [{ busy: [] }] };
  const requests = [];
  const stream = streamView(load, (count, _, patch) => requests.push({ count, patch }));
  function respond() {
    const { count } = requests.shift();
    stream.accept(Array.from({ length: count }, (_, i) => sample(stream.ceiling() + 1 + i)));
  }
  return { stream, load, requests, respond };
}

test('map forecasts use committed and pending traffic changes with the worker’s exact request times', () => {
  const { stream, load, requests, respond } = watch();
  stream.step(0, true, 24);
  assert.deepEqual(stream.snapshot(), { at: 0, edits: [] });
  stream.tune({ messagesPerHour: 50 });
  stream.tune({ messagesPerHour: 7200, textMix: { group: 100 } });
  stream.tune({ walking: true });
  const first = stream.snapshot();
  const patch = { messagesPerHour: 7200, textMix: { group: 100 }, walking: true };
  assert.deepEqual(first, { at: 5, edits: [{ at: 5, patch }] });
  respond();
  stream.step(2.5, false, 24);
  assert.equal(requests.length, 0);
  assert.equal(stream.at, 5);
  assert.equal(load.series.at(-1).t, 2);
  stream.step(2.5, true, 24);
  assert.deepEqual(requests[0].patch, patch);
  assert.deepEqual(stream.snapshot(), first);
  stream.tune({ walking: false });
  first.edits[0].patch.textMix.group = 0;
  assert.deepEqual(stream.snapshot(), { at: 10, edits: [{ at: 5, patch }, { at: 10, patch: { walking: false } }] });
  for (let i = 0; i < 15; i++) {
    respond();
    stream.step(stream.ceiling(), true, 24);
  }
  assert.equal(stream.snapshot().at, 80);
  assert.equal(stream.snapshot().edits.length, 2);
  assert.deepEqual(load.initial.rf, [{ trailing: 20 }]);
  assert.equal(load.monitors[0].rf.length, 60);
  assert.equal(load.monitors[0].rf.at(-1).trailing, 80);
  assert.equal(load.health.areas[0].at(-1).drops, 160);
});

test('only panel rendering pauses on close, with no polling while paused or the tab is hidden', t => {
  const frames = new Map(), timers = new Map();
  let now = 0, id = 0;
  const schedule = queue => fn => { queue.set(++id, fn); return id; };
  const advance = (ms, queue) => {
    now += ms;
    assert.equal(queue.size, 1);
    const [[key, fn]] = queue;
    queue.delete(key);
    fn(now);
  };
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', schedule(timers));
  t.mock.method(globalThis, 'clearTimeout', handle => timers.delete(handle));
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.requestAnimationFrame = schedule(frames);
  globalThis.cancelAnimationFrame = handle => frames.delete(handle);
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
    delete globalThis.document;
  });
  const { stream, respond, load } = watch();
  const clock = liveClock(Infinity, 0, 1, null, stream.ceiling);
  const framesDrawn = [];
  const driver = driveStream(clock, stream, () => framesDrawn.push(stream.at), true);
  clock.play(now);
  driver.refresh();
  respond();
  advance(1000, frames);
  assert.equal(stream.at, 1);
  driver.setVisible(false);
  assert.equal(frames.size, 0);
  const rendered = framesDrawn.length;
  for (let i = 0; i < 5; i++) {
    respond();
    advance(1000, timers);
  }
  assert.equal(framesDrawn.length, rendered);
  assert.equal(stream.at, 6);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0);
  now += 100_000;
  respond();
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stream.at, 6);
  assert.equal(framesDrawn.length, rendered);
  now += 1000;
  driver.sync();
  assert.equal(stream.at, 7);
  assert.equal(framesDrawn.length, rendered);
  driver.setVisible(true);
  assert.equal(timers.size, 0);
  assert.equal(framesDrawn.at(-1), 7);
  assert.deepEqual(load.series.map(r => r.t), [1, 2, 3, 4, 5, 6, 7]);
  clock.pause(now);
  driver.refresh();
  driver.setVisible(false);
  now += 5000;
  driver.setVisible(true);
  assert.equal(frames.size + timers.size, 0);
  assert.equal(stream.at, 7);
  clock.play(now);
  driver.setVisible(false);
  assert.equal(timers.size, 1);
  driver.destroy();
  assert.equal(frames.size + timers.size, 0);
});

test('a paused slider edit leaves the same backlog and deliveries as injecting at the next worker boundary', () => {
  const site = siteData();
  site.tag = siteTag(site);
  const c = {
    ...interactiveDefaults, ...festivalScenarios.day, scene: 'day', seed: 73, users: 36, beacons: 2,
    messagesPerHour: 0, move: false, burst: 0, campListeners: true,
  };
  const base = generate(c, site);
  const scans = [0, 60].map(t => {
    const { nodes, people } = movement(base, { ...c, move: true }, t);
    return snapshot({ ...site, density: densityOf(people) }, c, nodes);
  });
  scans[0].movementBase = base;
  const session = openNetwork(c, scans);
  let response;
  const load = { initialSample: session.initial, monitors: session.points.map(() => ({ busy: [] })) };
  const stream = streamView(load, (...args) => { response = session.advance(...args); });
  stream.step(0, true, 24);
  stream.tune({ messagesPerHour: 24000, textMix: { public: 0, group: 100, dm: 0 }, walking: true });
  for (let i = 5; i < 40; i += 5) {
    stream.accept(response);
    stream.step(i, true, 24);
  }
  // The 36–40 s batch has already been computed. The newest graph point
  // is 39 s. Stopping new texts cannot change what was sent in that batch.
  stream.accept(response);
  stream.step(39.6, false, 24);
  const stop = { messagesPerHour: 0, walking: false };
  stream.tune(stop);
  const plan = { source: 0, friend: -1, dm: false, initial: c, ...stream.snapshot() };
  const before = response.at(-1);
  assert.equal(plan.at, before.t);
  assert.equal(load.series.length, 39);
  const result = forecastNetwork(c, scans, 0, -1, false, plan);
  const trial = result.trials[0];
  assert.equal(trial.live.rate, 0);
  assert.equal(trial.live.walk, 35);
  assert.equal(trial.live.walking, false);
  assert.ok(trial.live.networkWaiting > 0 && trial.live.drops > 0);
  assert.equal(trial.live.networkWaiting, before.health.network.pending);
  assert.equal(trial.live.drops, before.health.network.drops);
  assert.deepEqual(trial.live.meter, before.meter);
  const after = session.advance(1, true, stop);
  while (after.at(-1).t < result.backgroundThrough)
    after.push(...session.advance(Math.min(60, result.backgroundThrough - after.at(-1).t)));
  const test = after.at(-1).test;
  assert.ok(test.done);
  assert.equal(trial.messageHits, test.received);
  assert.deepEqual(trial.queueStats, test.queueStats);
  const tx = after.flatMap(s => s.transmissions).filter(e => e.kind === 'probe');
  assert.deepEqual(trial.events.map(e => [e.from, e.t]), tx.map(e => [e.from, e.t - plan.at]));
});
