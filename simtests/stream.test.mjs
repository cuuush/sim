import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { festivalDefaults, festivalScenarios, generate } from '../web/scene.mjs';
import { densityOf, modem } from '../web/rf.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { simulate, openNetwork, auditLoad } from '../web/network.mjs';
import { streamView } from '../web/stream-view.mjs';
import { liveClock } from '../web/live.mjs';
import { streamMeter } from '../web/stream-meter.mjs';

const config = {
  ...festivalDefaults,
  ...festivalScenarios.day,
  scene: 'day',
  users: 40,
  beacons: 2,
  mixedTraffic: true,
  broadcastAck: true,
  routing: 'auto',
  traffic: 6,
  seed: 42,
};
const site = siteData();
site.tag = siteTag(site);
const { nodes, people } = generate(config, site);
const scans = [snapshot({ ...site, density: densityOf(people) }, config, nodes)];
const advance = (session, seconds, inject = false) => {
  const result = [];
  while (seconds > 0) {
    const duration = Math.min(seconds, 60);
    result.push(...session.advance(duration, inject));
    seconds -= duration;
    inject = false;
  }
  return result;
};

test('Live reproduces timed RF starts, listeners and queues through a burst, then keeps going', () => {
  const c = { ...config, burst: 100, burstWindow: 0, omitProbes: true, collectText: true };
  const live = openNetwork(c, scans);
  const { load } = simulate(c, scans, 0, -1, false, true);
  for (const { t, row, busy, health } of advance(live, 240)) {
    const i = t - 1;
    assert.equal(row.tx, load.series[i].tx);
    assert.equal(row.relays, load.series[i].relays);
    assert.equal(row.demand, load.series[i].demand);
    assert.deepEqual(health.network, load.health.network[t]);
    assert.deepEqual(health.depth, load.health.depth.slice(t * nodes.length, (t + 1) * nodes.length));
    for (const [j, pct] of busy.entries()) assert.ok(Math.abs(pct - load.monitors[j].busy[i]) < 1e-5);
  }
  const tail = advance(live, 420);
  assert.equal(tail.at(-1).t, 660);
  assert.ok(tail.some((s) => s.row.tx));
  assert.ok(!tail.some((s) => s.row.burst));
});

for (const [mode, friend, probeGroup] of [
  ['public', -1, []],
  ['DM', 1, []],
  ['group', -1, [1, 2, 3, 4]],
]) {
  test(
    'Live ' + mode + ' uses the same background, waits and deliveries as the map at the same second',
    () => {
      const c = { ...config, probeAt: 130, probeGroup };
      const dm = friend >= 0;
      const trial = simulate(c, scans, 0, friend, dm, true).trials[0];
      const live = openNetwork(c, scans, 0, friend, dm);
      const before = advance(live, 130);
      assert.ok(before.every((s) => !s.test));
      assert.ok(Math.abs(before.at(-1).row.observer.meter - trial.senderMeter) < 1e-10,
        'The sender radio meter in the map review matches Live at request time');
      const samples = advance(live, 100, true);
      const result = samples.at(-1).test;
      assert.equal(result.at, 130);
      assert.equal(result.starts, trial.originAttempts);
      assert.equal(result.received, trial.messageHits);
      assert.equal(result.targets, trial.messageTargets);
      assert.equal(result.ack, !!trial.reply.length);
      assert.equal(result.relays, trial.events.filter((e) => e.wave && !e.reply).length);
      const actual = samples.flatMap((s) => s.transmissions).filter((e) => e.kind === 'probe');
      assert.equal(actual.length, trial.events.filter((e) => !e.reply).length);
      for (const e of actual) {
        assert.equal(e.audience, dm ? 'dm' : probeGroup.length ? 'group' : undefined);
        const match = trial.events.find((ev) => ev.from === e.from && ev.t === e.t - 130);
        assert.ok(match);
        assert.ok(match.toHeadMs >= 0 && match.toHeadMs <= match.waitMs);
        for (const key of ["ahead", "overtaken", "rxRestarts", "busyChecks"])
          assert.ok(Number.isInteger(match[key]) && match[key] >= 0);
        if (match.wave && match.slots != null) {
          const cw = 3 + Math.floor((match.snr + 20) / 6);
          assert.ok(match.slots >= 16 && match.slots < 16 + 2 ** cw);
          assert.equal(match.slotMs, modem(c).slot * 1000);
          assert.ok(match.waitMs + 1e-6 >= match.slots * match.slotMs);
        }
      }
    },
  );
}

test('The second-by-second view cannot consume future data or retain the entire run', () => {
  const live = openNetwork(config, scans);
  const load = {
    initialSample: live.initial,
    radius: live.radius,
    monitors: live.points.map(() => ({ busy: [] })),
  };
  let response;
  const view = streamView(load, (seconds, inject) => {
    response = live.advance(seconds, inject);
  });
  const timer = liveClock(Infinity, 0, 24, null, view.ceiling);
  timer.play(0);
  view.step(0, true, 24);
  assert.equal(timer.tick(1000), 0);
  assert.equal(load.series.length, 0);
  view.accept(response);
  assert.equal(load.series.length, 0);
  view.step(timer.tick(2000), true, 24);
  assert.equal(timer.time, 5);
  for (let i = 0; i < 80; i++) {
    view.accept(response);
    view.step(view.ceiling(), true, 24);
  }
  assert.equal(load.series.length, 60);
  assert.equal(load.health.network.length, 61);
  assert.equal(load.health.offset, 345);
  assert.equal(load.monitors[0].busy.length, 60);
  assert.ok(load.transmissions.every((e) => e.end > 400));
});

test('A collision before lock can occupy the channel without registering two radio RX events', () => {
  const meter = streamMeter({ points: [{}], heard: () => [true], levels: () => [-90] }, modem(config), 6);
  const a = meter.start(0, 0.3, 0, 0, 0, 'text', 0, false);
  const b = meter.start(0, 0.3, 0, 0, 1, 'text', 0, false);
  meter.complete(a);
  meter.complete(b);
  const row = meter.read(1);
  assert.equal(row.busy[0], 0.5);
  assert.equal(row.meter[0], 0);
  const c = meter.start(2, 2.3, 0, 2, 0, 'position', 0, false);
  meter.complete(c);
  assert.equal(meter.read(3).meter[0], 0.5);
  assert.equal(meter.read(63).busy[0], 0);
});

test('Auditing per-radio counters is passive', () => {
  const audit = {};
  const measured = auditLoad(config, scans, audit);
  const plain = simulate({ ...config, omitProbes: true }, scans, 0, -1, false, true);
  assert.deepEqual(measured.load.series, plain.load.series);
  const live = advance(openNetwork(config, scans), 240);
  assert.equal(live.reduce((n, { row }) => n + row.kept, 0), audit.kept);
  assert.ok(audit.kept > 0 && live.every(({ row }) => row.kept <= row.opaque));
  assert.equal(live.reduce((n, { row }) => n + row.cancelled, 0), audit.cancelled);
  assert.equal(
    audit.radios.reduce((n, r) => n + r.cancelled, 0),
    audit.cancelled,
  );
});

test('custom hourly mix has the same demand and radio activity in Live and Timed past minute four', () => {
  const c = { ...config, loadMinutes: 10, omitProbes: true, collectText: true,
    messagesPerHour: 600, textMix: { public: 10, group: 60, dm: 30 }, shortTexts: true };
  const { load } = simulate(c, scans, 0, -1, false, true);
  const samples = advance(openNetwork(c, scans), 600);
  assert.equal(load.series.length, samples.length);
  for (const { t, row } of samples)
    for (const k of ['demand', 'tx', 'relays']) assert.equal(row[k], load.series[t - 1][k], k + ' at ' + t);
  assert.ok(load.messages.some(m => m.born >= 240 && m.kind === 'dm'));
  assert.ok(load.messages.some(m => m.born >= 240 && m.kind === 'text' && m.private));
});
