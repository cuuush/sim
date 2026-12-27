import test from 'node:test';
import assert from 'node:assert/strict';
import { liveClock, liveReading, demandTrace } from '../web/live.mjs';

test('1× follows wall time despite uneven frame delivery and pauses', () => {
  const timer = liveClock(240);
  timer.play(300);
  assert.equal(timer.tick(340), 0.04);
  assert.equal(timer.tick(120300), 120);
  timer.pause(120550);
  assert.equal(timer.tick(200000), 120.25);
  timer.play(200000);
  assert.equal(timer.tick(200750), 121);
});

test('speed changes, burst jump, completion and replay preserve simulation seconds', () => {
  const timer = liveClock(240, 3, 4);
  timer.play(0);
  timer.rate(12, 1000);
  assert.equal(timer.tick(2000), 19);
  timer.seek(120);
  assert.equal(timer.playing, false);
  assert.equal(timer.tick(5000), 120);
  timer.rate(24, 5000);
  timer.play(5100);
  assert.equal(timer.tick(10000), 237.6);
  assert.equal(timer.tick(10500), 240);
  assert.equal(timer.playing, false);
  timer.play(11000);
  assert.equal(timer.time, 0);
  assert.equal(timer.speed, 24);
});

function fixture() {
  const series = Array.from({ length: 240 }, (_, i) => ({
    busy: i / 10,
    tx: i,
    posTx: 0,
    textTx: i === 120 ? 99 : 0,
  }));
  const monitors = [25, 40].map((value) => ({ busy: new Float32Array(240).fill(value) }));
  return { series, monitors, initial: { busy: 11, monitors: [20, 30] } };
}

test('a partial first second only exposes the warm-up, with no future packet counts', () => {
  const load = fixture();
  load.series[0].tx = 21;
  load.series[0].posTx = 15;
  assert.deepEqual(liveReading(load, 0.999, 1), {
    index: -1,
    busy: 30,
    median: 11,
    gate: 25,
    tx: 0,
    positions: 0,
    texts: 0,
  });
  assert.equal(liveReading(load, 0, 0).gate, 0);
  assert.deepEqual(liveReading(load, 1, 1), {
    index: 0,
    busy: 40,
    median: 0,
    gate: 40,
    tx: 21,
    positions: 15,
    texts: 0,
  });
});

test('the 2:00 burst appears at 2:01, and station choice leaves network counts unchanged', () => {
  const load = fixture();
  for (const time of [120, 120.5, 120.9999]) {
    assert.equal(liveReading(load, time, 0).texts, 0);
    assert.equal(liveReading(load, time, 0).index, 119);
  }
  const first = liveReading(load, 121, 0);
  assert.equal(first.gate, 25);
  assert.equal(first.texts, 99);
  assert.deepEqual(liveReading(load, 121, 1), { ...first, busy: 40, gate: 40 });
  assert.equal(liveReading(load, 240, 1).index, 239);
  assert.equal(liveReading(load, 241, 1).tx, 239);
});

test('demand uses offered packets, fixed peak and completed seconds regardless of TX or relays', () => {
  const result = demandTrace([{ demand: 0, tx: 12 }, { demand: 125, tx: 0 }, { demand: 25, relays: 200 }]);
  assert.equal(result.peak, 125);
  assert.deepEqual(result.percent, [0, 100, 20]);
  assert.deepEqual(result.counts, [0, 125, 25]);
  assert.match(result.path, /H2V0H3V80$/);
  assert.deepEqual(demandTrace([{ demand: 0 }]).percent, [0]);
  assert.equal(demandTrace([]).path, '');
});

test('firmware guides follow local packet credits even if the energy curve crosses both guides', () => {
  const load = fixture();
  load.initial.meter = [10, 15];
  load.monitors[1].meter = [24.998, 25, 40];
  assert.equal(liveReading(load, .95, 1).meter, 15);
  assert.equal(liveReading(load, 1, 1).busy, 40);
  assert.deepEqual([0, 1, 2, 3].map(t => liveReading(load, t, 1).gate), [0, 0, 25, 40]);
});
