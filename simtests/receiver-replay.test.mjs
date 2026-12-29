import test from 'node:test';
import assert from 'node:assert/strict';
import { replayFrames } from '../scripts/receiver_replay.mjs';
import { webDefaults } from '../web/scene.mjs';
import { receivers } from '../web/receivers.mjs';

const c = { ...webDefaults, probeAt: 130 };
const { t1000, x1 } = receivers(c);
const frames = [
  { from: 0, t: 126, end: 126.1 },
  { from: 1, t: 126.05, end: 126.15 },
  { from: 2, t: 129.9, end: 130.02 },
];

test('two overlapping packets can count just one bad CRC on a passive card', () => {
  const radio = replayFrames(c, frames, [-90, -90, -100], t1000);
  assert.deepEqual(radio, { weak: 0, decoded: 0, locked: 1, collision: 1, crc: 1, meter: 100/600 });
  const late = replayFrames(c, frames, [-90,-90,-100], t1000, { payloadDb: 0 });
  assert.equal(late.meter, radio.meter);
  assert.equal(late.crc, 0);
  assert.equal(late.decoded, 1);
});

test('the X1 can resolve a weak frame the older card misses on the same schedule', () => {
  const run = threshold => replayFrames(c, frames.slice(0, 1), [-126.5], threshold);
  assert.equal(run(t1000).weak, 1);
  assert.equal(run(x1).decoded, 1);
  // A weak competitor still interferes below its own receive threshold.
  const overlap = replayFrames(c, frames, [-125, -127, -100], t1000);
  assert.equal(overlap.weak, 1);
  assert.equal(overlap.crc, 1);
});
