import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, generate, movement, parked } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { siteTag, snapshot } from '../web/paths.mjs';
import { openNetwork } from '../web/network.mjs';
import { streamView } from '../web/stream-view.mjs';
import { liveClock } from '../web/live.mjs';
import { channelMix, meshMix, mixHistory, history, textCount } from '../web/live-charts.mjs';
import { liveTuning, paceLabel, rateAt, ratePosition } from '../web/live-tuning.mjs';
import { meterMix, meterEntries } from '../web/local-observer.mjs';
import { trafficKind } from '../web/message-type.mjs';
import { campAt } from '../web/camping.mjs';
import { maxHourly } from '../web/traffic-mix.mjs';

const site = siteData();

test('live rate shows expected pace and resumes at the rate before a drag to zero', () => {
  assert.equal(paceLabel(400), '≈1 / 9 s');
  assert.equal(paceLabel(24000), '≈6.7/s');
  const fields = { shares:{ querySelectorAll:() => [] }, exact:{}, pace:{},
    volume:{ setAttribute() {} }, stop:{ setAttribute() {} }, move:{ setAttribute() {} } };
  const changes = [];
  liveTuning(key => fields[key], { ...interactiveDefaults, messagesPerHour:400 }, () => {},
    ({ messagesPerHour }) => changes.push(messagesPerHour));
  const { volume, stop, pace } = fields;
  volume.onpointerdown();
  for (const n of [400, 200, 3, 0]) {
    volume.valueAsNumber = n;
    volume.oninput();
  }
  volume.onchange();
  assert.equal(pace.textContent, 'Off');
  stop.onclick();
  assert.equal(pace.textContent, '≈1 / 9 s');
  assert.deepEqual(changes, [200, 3, 0, 400]);
});
site.tag = siteTag(site);
const c = { ...interactiveDefaults, ...festivalScenarios.day, scene: 'day',
  seed: 73, users: 36, beacons: 2, messagesPerHour: 0, move: false, burst: 0 };
const base = generate(c, site);
const [origin, destination] = [0, 60].map(t => {
  const { nodes, people } = movement(base, { ...c, move: true }, t);
  return snapshot({ ...site, density: densityOf(people) }, c, nodes);
});
const config = { messagesPerHour: maxHourly, textMix: { public: 0, group: 100, dm: 0 } };
const samples = (network, seconds) =>
  Array.from({ length: Math.ceil(seconds / 60) }, (_, i) => network.advance(Math.min(60, seconds - i * 60))).flat();

test('live camp listeners sample open ground without altering the network or the original nine meters', () => {
  const baseline = openNetwork(c, [origin, destination]);
  const expanded = openNetwork({ ...c, campListeners: true }, [origin, destination]);
  const count = baseline.points.length;
  assert.equal(count, 9);
  assert.deepEqual(expanded.points.slice(0, count), baseline.points);
  assert.equal(expanded.points.length, 14);
  for (const p of expanded.points.slice(count)) {
    assert.equal(campAt(p.x, p.y), p.name);
    assert.equal(parked(origin.terrain, p), false);
  }
  const edit = { ...config, walking: true };
  const reference = [baseline.initial, ...baseline.advance(20, true, edit)];
  const mapped = [expanded.initial, ...expanded.advance(20, true, edit)];
  for (const [i, sample] of mapped.entries()) {
    const expected = reference[i];
    assert.deepEqual(sample.row, expected.row);
    assert.deepEqual(sample.transmissions, expected.transmissions);
    for (const field of ['meter', 'busy', 'mix'])
      assert.deepEqual(sample[field].slice(0, count), expected[field]);
    assert.deepEqual(sample.health.areas.slice(0, count), expected.health.areas);
    assert.equal(sample.health.areas.length, expanded.points.length);
    sample.meter.forEach((v, id) => assert.equal(v, channelMix(sample.mix[id]).total / 600));
  }
});

test('Mix uses a common count scale, preserves quiet seconds and separates meter share from sends', () => {
  const series = [
    { tx: 4, byType: { text: 1, group: 2, ack: 1 }, edits: { walking: true } },
    { tx: 0, byType: {} },
    { tx: 2, byType: { dm: 2 } },
  ];
  const chart = history({ series }, 0, 'mix', true);
  assert.equal(chart.ceiling, 4);
  assert.equal(chart.changes, 'M57 0V100');
  assert.deepEqual(chart.stacks, {
    text: 'M57.5 100.00V75.00', group: 'M57.5 75.00V25.00', ack: 'M57.5 25.00V0.00',
    dm: 'M59.5 100.00V50.00', position: '', other: '',
  });
  const local = mixHistory(series, [{ credits: [0, 6000, 0, 3000] }, { credits: [] }, { credits: [600] }]);
  assert.equal(local.ceiling, 100);
  assert.equal(local.stacks.group, 'M57.5 100.00V90.00');
  assert.equal(local.stacks.position, 'M57.5 90.00V85.00');
  assert.equal(local.stacks.text, 'M59.5 100.00V99.00');
  assert.equal(mixHistory([]).ceiling, 1);
});

test('zero → maximum group traffic → zero → DMs keeps the same clock, backlog and actual meter', () => {
  const live = openNetwork(c, [origin]);
  assert.ok(live.advance(5).every(s => textCount(s.row) === 0));
  const high = live.advance(12, false, config);
  assert.equal(high[0].t, 6);
  assert.ok(high.reduce((n, s) => n + s.row.requests.group, 0) > 40);
  assert.ok(high.every(s => textCount(s.row) === s.row.requests.group));
  const quiet = live.advance(5, false, { messagesPerHour: 0 });
  assert.equal(quiet[0].t, 18);
  assert.ok(quiet.every(s => !textCount(s.row)));
  assert.ok(quiet.some(s => s.row.relays && s.row.byType.group));
  assert.ok(quiet.at(-1).meter.some(Boolean));
  assert.ok(quiet.at(-1).health.network.textsOffered >= high.at(-1).health.network.textsOffered);
  const manual = live.advance(2, true);
  assert.equal(manual[0].test.at, 22);
  assert.equal(textCount(manual[0].row), 1);
  const dm = live.advance(5, false, { ...config, textMix: { public: 0, group: 0, dm: 100 } });
  assert.ok(dm.every(s => textCount(s.row) === s.row.requests.dm));
  assert.ok(dm.some(s => s.row.requests.dm));
  for (const sample of [...high, ...quiet, ...manual, ...dm]) {
    sample.mix.forEach((mix, i) => {
      const local = channelMix(mix);
      assert.equal(Object.values(local.entries).reduce((n, v) => n + v), local.total);
      assert.equal(local.total / 600, sample.meter[i]);
      assert.equal(mix.forwardedMs.reduce((n, v) => n + v), mix.relayMs);
      assert.ok(local.opaque <= local.relays && local.relays <= local.total);
    });
    const row = sample.row;
    assert.equal(row.tx, sample.transmissions.length);
    for (const [type, n] of Object.entries(row.byType))
      assert.equal(n, sample.transmissions.filter(e => trafficKind(e) === type).length);
  }
  const fleet = meshMix(high.map(s => s.row));
  assert.equal(fleet.total, high.slice(-5).reduce((n, s) => n + s.row.tx, 0));
  assert.ok(fleet.entries.group && fleet.opaque && fleet.opaque <= fleet.relays);
  assert.equal(c.messagesPerHour, 0);
});

test('old scheduled requests stay off beyond the four-minute boundary, including per-radio continuations', () => {
  const live = openNetwork({ ...c, messagesPerHour: 3600 }, [origin]);
  const off = [...live.advance(2, false, { messagesPerHour: 0 }), ...samples(live, 320)];
  assert.ok(off.every(s => !textCount(s.row)));
  assert.ok(off.some(s => s.row.tx));
  const on = live.advance(3, false, config);
  assert.ok(on.some(s => s.row.requests.group));
  assert.equal(on.at(-1).t, 325);
});

test('a mix-only edit preserves the request clock across preplanned and subsequent Poisson arrivals', () => {
  const scenario = { ...c, messagesPerHour: 1800 };
  const live = openNetwork(scenario, [origin]);
  const baseline = openNetwork(scenario, [origin]);
  const rows = [...live.advance(1, false, { textMix: config.textMix }), ...samples(live, 260)];
  const reference = samples(baseline, 261);
  assert.deepEqual(rows.map(s => s.row.requests.group), reference.map(s => textCount(s.row)));
  assert.ok(rows.slice(240).some(s => s.row.requests.group));
  assert.throws(() => live.advance(1, false, { messagesPerHour: Infinity }), /Invalid hourly/);
  assert.throws(() => live.advance(1, false, { textMix: { public: 15, group: 90, dm: 0 } }), /Invalid text/);
});

test('a late walk and hold share the same RF clock with the crowd and never jump to the end of the route', () => {
  const stationary = openNetwork(c, [origin]);
  const route = [{ ...origin, movementBase: base }, destination];
  const live = openNetwork(c, route);
  const untouched = live.advance(45);
  assert.deepEqual(untouched, stationary.advance(45));
  const start = live.advance(15, false, { walking: true, messagesPerHour: 3600 });
  assert.equal(start.at(-1).walk, 15);
  const hold = live.advance(20, false, { walking: false });
  assert.ok(hold.every(s => s.walk === 15));
  assert.ok(hold.some(s => s.row.tx));
  assert.ok(hold.flatMap(s => s.transmissions).every(e => e.snapshot === 0));
  const end = live.advance(50, false, { walking: true });
  assert.equal(end[0].walk, 16);
  assert.equal(end.at(-1).t, 130);
  assert.equal(end.at(-1).walk, 60);
  assert.equal(end.at(-1).row.walking, false);
  assert.ok(end.slice(16).flatMap(s => s.transmissions).some(e => e.snapshot === 1));
});

test('the local breakdown partitions actual frame milliseconds and counts unreadable relays once', () => {
  const ledger = meterMix(0);
  ledger.credit('text', 'group', 0, 0, 120);
  ledger.credit('text', 'group', 1, 1, 120, true, true);
  ledger.credit('privateFix', null, 2, 1, 240, false, true);
  ledger.credit('position', null, 2, 2, 300);
  ledger.credit('telemetry', null, 0, 3, 100);
  ledger.credit('beacon', null, 0, 4, 100);
  const reading = ledger.read(4);
  const local = channelMix(reading);
  assert.equal(local.total, 980);
  assert.equal(local.relays, 660);
  assert.equal(local.opaque, 360);
  assert.equal(local.entries.group, 240);
  assert.equal(local.entries.position, 540);
  assert.equal(local.entries.other, 200);
  assert.equal(meterEntries(reading).find(e => e.kind === 'telemetry').ms, 100);
  assert.equal(reading.badMs, 120);
  assert.equal(channelMix(ledger.read(60)).total, 0);
});

test('an in-flight pull coalesces successive edits without changing the rendered past', () => {
  const session = openNetwork(c, [origin]);
  const load = { initialSample: session.initial, monitors: session.points.map(() => ({ busy: [] })) };
  const calls = [];
  const view = streamView(load, (...args) => calls.push(args));
  view.step(0, true, 1);
  view.tune({ messagesPerHour: 55 });
  view.tune(config);
  view.step(0, true, 1);
  assert.equal(calls.length, 1);
  view.accept(session.advance(...calls[0]));
  view.step(1, false, 1);
  assert.equal(calls.length, 1);
  assert.ok(view.tuning);
  assert.equal(load.series[0].rate, 0);
  view.step(1, true, 1);
  assert.deepEqual(calls[1][2], config);
  view.accept(session.advance(...calls[1]));
  assert.equal(history(load, 0, 'airtime').changes, '');
  view.step(2, false, 1);
  assert.equal(view.tuning, false);
  assert.equal(history(load, 0, 'airtime').changes, 'M59 0V100');
  assert.ok(load.series[1].requests.group > 0);
});

test('slow motion and fast forward preserve later speed changes, slider has a stable full range', () => {
  const timer = liveClock(Infinity, 0, 0.25);
  timer.play(0);
  assert.equal(timer.tick(4000), 1);
  timer.rate(0.5, 4000);
  timer.rate(24, 6000);
  assert.equal(timer.tick(7000), 26);
  for (let i = 1; i <= 2000; i++) assert.ok(rateAt(i) > rateAt(i - 1));
  for (const n of [0, 5, 150, 330, 1000, 1100, 5000, maxHourly]) assert.equal(rateAt(ratePosition(n)), n);
});
