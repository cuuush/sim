import assert from 'node:assert/strict';
import test from 'node:test';
import { traceFrame } from '../web/trace-frame.mjs';
import { MAX_FRAME_BYTES } from '../web/frames.mjs';

test('EF27 traceroute request and reply sizes agree with protobuf wire examples', () => {
  const size = (hex) => 16 + Buffer.from(hex.replaceAll(' ', ''), 'hex').length;
  assert.equal(traceFrame(false, 0), size('08 46 18 01 48 02'));
  assert.equal(traceFrame(false, 1), size('08 46 12 09 0a 04 11223344 12 01 08 18 01 48 02'));
  assert.equal(traceFrame(true, 0), size('08 46 12 03 12 01 08 35 44332211 48 00'));
  assert.equal(
    traceFrame(true, 1, 1),
    size('08 46 12 13 0a 04 11223344 12 02 08 10 1a 04 12345678 22 01 08 35 44332211 48 00'),
  );
});

test('negative SNR expands signed varints and long routes cross a payload length boundary', () => {
  assert.equal(traceFrame(false, 1, 0, 1), 42);
  assert.equal(traceFrame(true, 0, 0, 1), 39);
  assert.equal(traceFrame(true, 7, 7), 106);
  assert.equal(traceFrame(true, 7, 7, 5), 151);
  assert.equal(traceFrame(true, 7, 7, 6), 161);
  assert.equal(traceFrame(true, 7, 7, 15), 242);
  assert.ok(traceFrame(true, 7, 7, 15) <= MAX_FRAME_BYTES);
});

test('traceroute only accepts feasible radio paths and SNR counts', () => {
  for (const args of [
    [false, 1, 1],
    [false, 0, 0, 1],
    [true, 1, 1, 4],
    [true, -1],
    [true, 8],
    [true, 3, 8],
    [true, 1.5],
  ])
    assert.throws(() => traceFrame(...args), RangeError);
});
