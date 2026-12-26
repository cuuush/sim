// Input for check_ef27_queue.py. Compare to the firmware on the same
// on-air bytes and the same pre-encoding pending-copy byte count.
import assert from 'node:assert/strict';
import { builds, intervalScale } from '../web/firmware.mjs';
import { cancelReadable } from '../web/forwarding.mjs';
import { modem, presets } from '../web/rf.mjs';
import { retrySeconds } from '../web/reliability.mjs';

const [profile, ref] = process.argv.slice(2);
const build = builds[profile];
assert.equal(build.ref, ref);
if (process.argv.includes('--dupes')) {
  for (const chat of [0, 1]) {
    for (const channel of [0, 6000, 6001]) {
      for (const tx of [0, 144000, 144001]) {
        for (const direct of [10, 11]) {
          const decisions = [0, 1].map(count => Number(cancelReadable(chat, count, channel / 1000, tx / 1000, direct)));
          console.log(chat, channel, tx, direct, ...decisions);
        }
      }
    }
  }
} else {
  const config = { ...build.defaults, firmware: profile, extraNoise: 0 };
  const labels = Object.keys(presets);
  assert.equal(labels.length, 10);
  for (const preset of labels) {
    const radio = modem({ ...config, preset });
    const label = preset.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
    console.log(label, radio.sf, radio.khz, radio.cr + 4, Math.round(1000 * radio.slot),
      ...[0, 40, 41, 80, 120].map(n => intervalScale(config, radio, n)));
    for (let bytes = 16; bytes <= 255; bytes++) {
      console.log(Math.round(radio.air(bytes) * 1e6));
    }
    for (const size of [30, 60, 68, 120, 240]) {
      for (const pki of [false, true]) {
        // Here size includes the 16-byte outer header. The saved copy has
        // neither the two-byte Data.bitfield nor the twelve PKI bytes.
        const onAir = size + (pki ? 12 : 0);
        for (const pct of [0, 19, 20, 39, 40, 60, 80, 100]) {
          console.log(size - 2 - 16, pct, Math.round(1000 * retrySeconds(radio, onAir, pki, pct * 0.6)));
        }
      }
    }
  }
}
