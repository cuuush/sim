import assert from 'node:assert/strict';
import test from 'node:test';
import { decoder, radioReadout, receptionFailure } from '../web/reception.mjs';
import { modem, presets } from '../web/rf.mjs';
import { streamMeter } from '../web/stream-meter.mjs';

// Times below are in symbols. Use a nonzero clock and real frame lengths
// to catch rounding at the 28.25-symbol header boundary across presets.
function observe(signals, { interrupts, extra = [], preset = 'MediumFast' } = {}) {
  const { symbol, air } = modem({ preset, extraNoise: 0 });
  const rx = decoder(signals.length + 1, symbol, (frame) => frame.power, 6, interrupts);
  const at = (offset) => 114.8 + offset * symbol;
  const frames = signals.map(([offset, power], i) => ({
    from: i + 1,
    t: at(offset),
    end: at(offset) + air(60),
    power,
    audible: [0],
  }));
  const active = new Set();
  const times = new Set([...frames.flatMap((f) => [f.t, f.end]), ...extra.map(at)]);
  for (const now of [...times].sort((a, b) => a - b)) {
    rx.advance(active, now);
    for (const f of frames) {
      if (f.t === now) active.add(f);
      if (f.end === now) active.delete(f);
    }
  }
  return frames.map((f) => [receptionFailure(f, 0), radioReadout(f, 0)]);
}

test('a preamble lock alone yields no RX_DONE when the explicit header fails', () => {
  const failed = [
    ['collision', false],
    ['locked', false],
  ];
  const crc = [
    ['collision', true],
    ['locked', false],
  ];
  for (const preset of Object.keys(presets)) {
    const read = (offset) =>
      observe(
        [
          [0, -100],
          [offset, -99],
        ],
        { interrupts: true, preset },
      );
    assert.deepEqual(read(6), failed);
    // After release the two signals still overlap and neither can capture.
    assert.deepEqual(read(28.249), [
      ['collision', false],
      ['collision', false],
    ]);
    assert.deepEqual(read(28.25), crc);
    assert.deepEqual(read(31), crc);
  }
  // Historical runs credit the collision and hold through the entire frame.
  assert.deepEqual(
    observe([
      [0, -100],
      [20, -80],
    ]),
    crc,
  );
});

test('an unrelated event during acquisition cannot turn a capture into a pre-existing lock', () => {
  for (const interrupts of [false, true]) {
    for (const extra of [[], [10], [1, 4, 9, 10, 11, 16, 29]]) {
      // Four clean symbols cannot establish the first preamble. A later,
      // stronger signal captures the receiver at symbol 9.
      assert.deepEqual(observe([[0, -91], [4, -70]], { interrupts, extra }), [
        ['collision', false],
        ['', true],
      ]);
      // At exactly five symbols the first packet already had the lock.
      assert.deepEqual(observe([[0, -91], [5, -70]], { interrupts, extra }), [
        ['collision', !interrupts],
        ['locked', false],
      ]);
    }
  }
});

test('reacquisition needs five clean, complete symbols after the failed header ends', () => {
  for (const extra of [[], [24, 28.25, 31, 35]]) {
    const read = (offset) =>
      observe(
        [
          [0, -100],
          [offset, -80],
        ],
        { interrupts: true, extra },
      );
    assert.deepEqual(read(17.249), [
      ['collision', false],
      ['locked', false],
    ]);
    assert.deepEqual(read(17.25), [
      ['collision', false],
      ['', true],
    ]);
    assert.deepEqual(read(20), [
      ['collision', false],
      ['', true],
    ]);
  }
});

test('after release the next preamble can acquire a fresh lock before a third transmission', () => {
  const read = (offset) =>
    observe(
      [
        [0, -100],
        [18.5, -80],
        [offset, -60],
      ],
      { interrupts: true },
    );
  // Second packet's first complete free symbol starts at 28.5.
  assert.deepEqual(read(33.49), [
    ['collision', false],
    ['collision', false],
    ['', true],
  ]);
  assert.deepEqual(read(33.5), [
    ['collision', false],
    ['collision', false],
    ['locked', false],
  ]);
});

test('passive radio meters skip failed headers without reducing detectable airtime', () => {
  const radio = modem({ preset: 'MediumFast', extraNoise: 0 });
  const time = radio.air(60);
  function sample(offset, interrupts) {
    const meter = streamMeter(
      {
        points: [{}],
        heard: () => [true],
        levels: (_, i) => [i === 0 ? -100 : -80],
      },
      radio,
      6,
      interrupts,
    );
    const t = offset * radio.symbol;
    const a = meter.start(0, time, 0, 0, 0, 'text', 0);
    const b = meter.start(t, t + time, 0, 0, 1, 'text', 0);
    meter.complete(a);
    meter.complete(b);
    return meter.read(1);
  }
  const historical = sample(6);
  const corrected = sample(6, true);
  const oneReadout = Math.floor(time * 1000) / 600;
  assert.equal(historical.meter[0], oneReadout);
  assert.equal(corrected.meter[0], 0);
  assert.ok(corrected.busy[0] > 0);
  assert.deepEqual(corrected.busy, historical.busy);
  assert.equal(sample(20, true).meter[0], oneReadout);
  assert.equal(sample(30, true).meter[0], oneReadout);
});
