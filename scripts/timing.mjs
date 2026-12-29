// Run from the repo root. Uses simulated packet timestamps and injected ideal display refresh clocks.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const source = (f) => import(pathToFileURL(join(process.cwd(), f)));
const { webDefaults, festivalScenarios, generate, movement, distance } = await source('web/scene.mjs');
const { densityOf } = await source('web/rf.mjs');
const { siteTag, snapshot } = await source('web/paths.mjs');
const { setup, messages } = await source('web/journeys.mjs');
const { replayPlan, replayClock } = await source('web/replay.mjs');
const { hopOverview } = await source('web/hops.mjs');
const { openNetwork, simulate } = await source('web/network.mjs');
const { siteData } = await source('scripts/radio_audit.mjs');
const { liveClock } = await source('web/live.mjs');
const { airtimeIndex } = await source('web/traffic-layer.mjs');
const { streamView } = await source('web/stream-view.mjs');
const site = siteData();
site.tag = siteTag(site);
const round = (n) => +n.toFixed(4);
const defaults = { ...webDefaults, ...festivalScenarios.day, scene: 'day', move: false, probeAt: 130 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);
function advance(live, duration, inject = false) {
  const samples = [];
  for (let i = 0; i < duration; i += 60)
    samples.push(...live.advance(Math.min(60, duration - i), !i && inject));
  return samples;
}
function frames(fps, speed, tx) {
  const active = airtimeIndex(tx);
  const last = tx.at(-1).end;
  const timer = liveClock(Infinity, 0, speed);
  const touched = new Set();
  timer.play(0);
  for (let i = 0; timer.time <= last + 1; i++) {
    const t = timer.tick((i * 1000) / fps);
    near(t, (i * speed) / fps);
    for (const k of active(t)) touched.add(k);
  }
  return touched.size;
}
function pullDelay(load, samples) {
  let pending, delay;
  const view = streamView(load, (count, inject, patch) => {
    if (inject) {
      assert.equal(patch.messagesPerHour, 0);
      delay = view.ceiling();
    }
    pending = samples.slice(view.ceiling(), view.ceiling() + count);
  });
  const timer = liveClock(Infinity, 0, 24, null, view.ceiling);
  timer.play(0);
  view.step(0, true, 24);
  view.accept(pending);
  view.step(0, true, 24);
  view.accept(pending);
  assert.equal(view.ceiling(), 10);
  view.inject();
  view.tune({ messagesPerHour: 0 });
  timer.rate(0.25, 0);
  let steps = 0;
  while (delay === undefined && steps < 5000) {
    view.step(timer.tick((++steps * 1000) / 60), true, 0.25);
  }
  assert.equal(view.sendAt, delay);
  assert.equal(view.editAt, delay);
  return { at: delay, waitWallSec: round(steps / 60) };
}
function check(id, users) {
  const input = { ...defaults, users };
  const {
    base,
    config,
    source: sender,
    friend,
    dm,
    group,
  } = id === 'manual'
    ? { base: generate(input, site), config: input, source: 0, friend: -1, dm: false, group: [] }
    : setup(input, id, site);
  const at = id === 'exit' ? 10 : 130;
  const c = {
    ...config,
    probeAt: at,
    probeGroup: group,
    probeText: messages[id] ?? '',
    burstStart: at - 10,
  };
  const shots = Array.from({ length: c.move ? 5 : 1 }, (_, i) => {
    const { nodes, people } = i ? movement(base, c, 60 * i) : base;
    return snapshot({ ...site, density: densityOf(people) }, c, nodes);
  });
  if (c.move) shots[0].movementBase = base;
  const { trials } = simulate(c, shots, sender, friend, dm, true);
  const trial = trials[0];
  const live = openNetwork({ ...c, campListeners: true }, shots, sender, friend, dm);
  const data = advance(live, at);
  near(data.at(-1).row.observer.meter, trial.senderMeter);
  const plan = replayPlan({ trial, users, audience: friend >= 0 ? [friend] : group, source: sender });
  const cue = hopOverview(trial, plan, c.hops).start;
  const replayTimes = {};
  for (const speed of [0.25, 0.5, 1, 2, 4, 'auto']) {
    const timer = replayClock(plan);
    timer.seek(cue);
    timer.rate(speed, 0);
    timer.play(0);
    const wall =
      speed === 'auto' ? plan.toView(plan.duration) - plan.toView(cue) : (plan.duration - cue) / speed;
    for (let j = 0; j <= 19; j++) {
      const time = timer.tick((1000 * wall * j) / 19);
      const sim =
        speed === 'auto'
          ? plan.fromView(plan.toView(cue) + (wall * j) / 19)
          : cue + ((wall * j) / 19) * speed;
      near(time, sim);
      const status = plan.at(time);
      assert.equal(
        status.received,
        (friend >= 0
          ? [friend]
          : group.length
            ? group
            : Array.from({ length: users }, (_, i) => i)
        ).filter(
          (i) => i !== sender && Number.isFinite(trial.forward[i]?.at) && trial.forward[i].at <= time,
        ).length,
      );
    }
    replayTimes[speed] = round(wall);
  }
  const samples = advance(live, Math.max(110, Math.ceil(plan.duration) + 2), true);
  const result = samples.at(-1).test;
  const sends = samples.flatMap((s) => s.transmissions).filter((e) => e.kind === 'probe');
  const sendLog = trial.events.filter((e) => !e.reply);
  let exact = sends.length === sendLog.length;
  for (const [i, e] of sends.entries())
    exact &&=
      e.from === sendLog[i].from &&
      e.t - at === sendLog[i].t &&
      Math.abs(e.end - at - sendLog[i].end) < 1e-8;
  console.log({
    id,
    users,
    preset: c.preset,
    at,
    warm: round(live.initial.meter[0]),
    meter: round(trial.senderMeter),
    cue: round(cue),
    duration: round(plan.duration),
    replayTimes,
    tx: trial.events.length,
    requestTx: sends.length,
    exact,
    done: result.done,
    liveHits: result.received,
    matched: result.received === trial.messageHits && result.starts === trial.originAttempts,
  });
  if (id === 'manual') {
    const tx = data.flatMap((s) => s.transmissions).filter((e) => e.t >= 0);
    const duration = tx.map((e) => e.end - e.t).sort((a, b) => a - b);
    console.log(
      'live TX',
      tx.length,
      'durations s',
      [duration[0], duration[Math.floor(duration.length / 2)], duration.at(-1)].map(round),
    );
    for (const speed of [0.25, 0.5, 1, 2, 4, 12, 24]) {
      console.log('rate', speed, 'seen 60/30/15fps', ...[60, 30, 15].map((fps) => frames(fps, speed, tx)));
    }
    console.log(
      'switch 24x to .25x',
      pullDelay(
        {
          initialSample: live.initial,
          radius: live.radius,
          monitors: live.points.map(() => ({ busy: [] })),
        },
        data,
      ),
    );
  }
  assert.ok(exact && result.done && result.received === trial.messageHits);
}
check('manual', 500);
check('gate', 100);
check('exit', 100);

// The first requested DM includes any explicit Traceroute first exchange.
const traceConfig = { ...defaults, users: 30, beacons: 2 };
const base = generate(traceConfig, site);
const friend = Array.from({ length: traceConfig.users - 1 }, (_, i) => i + 1).sort(
  (a, b) => distance(base.nodes[a], base.nodes[0]) - distance(base.nodes[b], base.nodes[0]),
)[0];
const snapshots = [snapshot({ ...site, density: densityOf(base.people) }, traceConfig, base.nodes)];
for (const routing of ['auto', 'trace']) {
  const c = { ...traceConfig, routing };
  const {
    trials: [trial],
  } = simulate(c, snapshots, 0, friend, true, true);
  const live = openNetwork(c, snapshots, 0, friend, true);
  live.advance(60);
  live.advance(60);
  const prior = live.advance(10).at(-1);
  near(prior.row.observer.meter, trial.senderMeter);
  const samples = live.advance(40, true);
  const frames = samples.flatMap(s => s.transmissions);
  const first = frames.find(e => e.from === 0 && e.kind === 'probe');
  near(first.t - c.probeAt, trial.events[0].t);
  near(first.end - c.probeAt, trial.forward[friend].at);
  if (routing === 'trace') {
    const response = frames.find(e => e.kind === 'traceReply');
    near(response.end - c.probeAt, trial.routing.traceWait);
    near(trial.routing.traceWait, trial.events[0].queuedAt);
  }
  const tx = samples
    .flatMap((s) => s.transmissions)
    .filter((e) => e.from === 0 && ['trace', 'probe'].includes(e.kind))
    .map((e) => [e.kind, +(e.t - 130).toFixed(4)]);
  console.log({
    routing,
    friend,
    trial: trial.events[0]?.t,
    tx,
    trace: trial.routing?.trace,
    discoverySeconds: trial.routing?.traceWait,
    dmReceivedAt: trial.forward[friend]?.at,
  });
}
