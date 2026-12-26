import test from 'node:test';
import assert from 'node:assert/strict';
import { modem, presets } from '../web/rf.mjs';
import { streamMeter } from '../web/stream-meter.mjs';

// Nominal US settings, explicit header, CRC, no coding-rate override.
// Each row gives SF, bandwidth in kHz, CR denominator, contention slot
// in ms and airtime in µs for a 60-byte frame INCLUDING the mesh header.
// https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshRadio.h#L216-L300
// https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1601-L1615
const vectors = {
  ShortTurbo: [7, 500, 5, 8, 30272],
  ShortFast: [7, 250, 5, 9, 60544],
  ShortSlow: [8, 250, 5, 12, 110848],
  MediumTurbo: [9, 500, 5, 12, 100608],
  MediumFast: [9, 250, 5, 16, 201216],
  MediumSlow: [10, 250, 5, 26, 381952],
  LongTurbo: [11, 500, 8, 26, 476160],
  LongFast: [11, 250, 5, 44, 681984],
  LongModerate: [11, 125, 8, 81, 2297856],
  LongSlow: [12, 125, 8, 155, 4071424],
};

// Both Seeed chips share the LRxxxx calculation in EF27's pinned RadioLib.
// Compute independently in whole µs and quarter symbols, with 16 preamble
// symbols, 4.25 sync symbols, and the initial 8 coded symbols. The last two
// presets require low data rate optimization (symbol time >= 16 ms).
// https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR11x0/LR_common.cpp#L90-L119
// https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/SX126x/SX126x.cpp#L739-L769
function referenceUs(sf, khz, denominator, bytes) {
  const symbolUs = (1000 << sf) / khz;
  const bitsPerBlock = 4 * (sf - (symbolUs >= 16000 ? 2 : 0));
  const bits = 8 * bytes + 16 - 4 * sf + 8 + 20;
  const blocks = Math.trunc((bits + bitsPerBlock - 1) / bitsPerBlock);
  return (symbolUs * ((16 + 8 + blocks * denominator) * 4 + 17)) / 4;
}

test('EF27 card and camp presets match RadioLib airtime and per-read meter credits for 2,400 frames', () => {
  assert.deepEqual(Object.keys(presets).sort(), Object.keys(vectors).sort());
  const station = { points: [{}], heard: () => [true], levels: () => [-80] };
  for (const [preset, [sf, khz, denominator, slotMs, exampleUs]] of Object.entries(vectors)) {
    const radio = modem({ preset, extraNoise: 0 });
    assert.equal(radio.slot * 1000, slotMs, preset);
    assert.equal(Math.round(radio.air(60) * 1e6), exampleUs, preset);
    for (let bytes = 16; bytes <= 255; bytes++) {
      const label = preset + ' ' + bytes + ' bytes';
      const us = referenceUs(sf, khz, denominator, bytes);
      const seconds = radio.air(bytes);
      assert.equal(Math.round(seconds * 1e6), us, label);
      // The counter truncates each individual radio read to whole ms.
      // https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.h#L612-L633
      const meter = streamMeter(station, radio, 6, true);
      meter.complete(meter.start(0, seconds, 0, 0, 0, 'text', 0, false));
      const sample = meter.read(seconds);
      assert.equal(sample.meter[0], Math.trunc(us / 1000) / 600, label);
      assert.equal(Math.round(sample.busy[0] * 600000), us, label);
    }
  }
});
