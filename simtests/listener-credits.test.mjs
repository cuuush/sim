import test from 'node:test';
import assert from 'node:assert/strict';
import { siteData } from '../scripts/radio_audit.mjs';
import { webDefaults, generate, festivalScenarios, distance, stages } from '../web/scene.mjs';
import { listeners } from '../web/monitors.mjs';
import { densityOf, modem, pathLoss } from '../web/rf.mjs';
import { sensitivities } from '../web/receivers.mjs';
import { streamMeter } from '../web/stream-meter.mjs';
import { streamView } from '../web/stream-view.mjs';
import { history } from '../web/live-charts.mjs';
import { airtimeReport } from '../web/queue-view.mjs';

const radio = modem(webDefaults);
const duration = radio.air(60);
const credit = Math.floor(duration * 1000) / 600;
function synthetic(levels) {
  const stations = {
    points: levels[0].map(() => ({})),
    levels: (_, from) => levels[from],
    heard: (_, from) => levels[from].map(dbm => dbm >= -125),
  };
  return streamMeter(stations, radio, 6, true);
}
const start = (meter, t, from) => meter.start(t, t + duration, 0, t, from, 'text', 0);

test('weak energy can erase a locally audible packet but does not itself earn radio time', () => {
  // Two signals at -127 dBm add to -123.99 dBm. Against -119 dBm the
  // 6 dB capture test fails even though neither interferer decodes alone.
  const levels = [[-119, -119], [-127, -127], [-127, -145]];
  const meter = synthetic(levels);
  const frames = levels.map((_, i) => start(meter, 0, i));
  frames.forEach(meter.complete);
  const sample = meter.read(1);
  assert.equal(sample.busy[0], sample.busy[1]);
  assert.ok(Math.abs(sample.busy[0] - duration / 0.6) < 1e-8);
  assert.deepEqual(sample.meter, [0, credit]);
  assert.deepEqual(sample.rf, [
    { trailing: 0, weak: 2, lost: 1, crc: 0, decoded: 0 },
    { trailing: credit, weak: 2, lost: 0, crc: 0, decoded: 1 },
  ]);
});

test('a weak late interferer spoils the payload after a good header and the radio still earns that time', () => {
  const meter = synthetic([[-122], [-126]]);
  const a = start(meter, 0, 0);
  const b = start(meter, 35 * radio.symbol, 1);
  meter.complete(a);
  meter.complete(b);
  const sample = meter.read(1);
  assert.equal(sample.meter[0], credit);
  assert.equal(sample.mix[0].badMs, Math.floor(duration * 1000));
  assert.deepEqual(sample.rf[0], { trailing: credit, weak: 1, lost: 0, crc: 1, decoded: 0 });
});

test('EF27 clears the oldest bucket in one step while rolling credits retain the last 60 seconds', () => {
  const meter = synthetic([[-90]]);
  // Follow the network clock, completing only events strictly before t.
  // The minute prior to t=0 is already populated by warm-up.
  function step(t) {
    meter.complete(start(meter, t - 0.5, 0));
    const sample = meter.read(t);
    sample.health = {
      areas: [{ drops: 0, relayDrops: 0, originDrops: 0 }],
      network: { drops: 0, relayDrops: 0, originDrops: 0 },
      depth: [],
    };
    return sample;
  }
  for (let t = -59; t < 0; t++) step(t);
  const load = { initialSample: step(0), monitors: [{ busy: [] }] };
  const view = streamView(load, () => {});
  for (let t = 1; t <= 130; t++) {
    const sample = step(t);
    assert.equal(sample.rf[0].decoded, 60);
    assert.equal(sample.rf[0].trailing, 60 * credit);
    assert.ok(Math.abs(sample.meter[0] - (50 + t % 10) * credit) < 1e-10);
    view.accept([sample]);
    view.step(t, false, 1);
  }
  assert.equal(load.monitors[0].rf.length, 60);
  assert.equal(load.initial.rf[0].decoded, 60);
  const chart = history(load, 0, 'airtime');
  assert.equal(chart.trailing, 'M0 90.00' + Array.from({ length: 60 }, (_, i) => 'H' + (i + 1) + 'V90.00').join(''));
  assert.notEqual(chart.trailing, chart.line);
  assert.ok(!history(load, 0, 'queues').trailing);
  assert.match(airtimeReport(load, 0, 60), /Rolling 60 s · dashed line<\/span><b>10\.0%/);
});

test('a Sherwood transmission uses per-area terrain losses and tracks power edits on a cached site', () => {
  const c = {
    ...webDefaults, ...festivalScenarios.day, scene: 'day', users: 500,
    power: 20, shadow: 0, seed: 42, campListeners: true,
  };
  const site = siteData();
  const { nodes, people } = generate(c, site);
  const stage = stages.find(s => s.name === 'Sherwood Court');
  const sender = nodes.slice(0, c.users).sort((a, b) => distance(a, stage) - distance(b, stage))[0];
  const terrain = { ...site, density: densityOf(people) };
  const scans = [{ terrain, nodes: [sender] }];
  const sensitivity = sensitivities(c).reference;
  const high = listeners(c, scans, sensitivity);
  const low = listeners({ ...c, power: 10 }, scans, sensitivity);
  const result = [high, low].map(stations => {
    const meter = streamMeter(stations, modem(c), c.captureDb, c.rxInterrupts, c.seed);
    meter.complete(start(meter, 0, 0));
    return meter.read(1);
  });
  for (const [i, point] of high.points.entries()) {
    const loss = pathLoss(terrain, c, sender, point);
    assert.equal(high.levels(0, 0)[i], 20 - loss);
    assert.equal(low.levels(0, 0)[i], 10 - loss);
    for (const [j, power] of [20, 10].entries()) {
      assert.equal(result[j].rf[i].weak, Number(power - loss < sensitivity));
      assert.equal(result[j].meter[i], power - loss >= sensitivity ? credit : 0);
    }
  }
  assert.ok(result[0].meter.some((v, i) => v && !result[1].meter[i]));
  assert.ok(result[1].meter.some(v => v));
});
