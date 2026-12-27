// Continuous observation uses the same fixed listeners as a timed run.
// Integrate the union at each listener independently. A separate decoder
// estimates which frames could generate a firmware RX or bad-CRC readout.
// All measurements are passive. None affect forwarding or traffic.
import { listenerAirtime } from './load.mjs';
import { deviceMeters, uptimeOffsets } from './radio-time.mjs';
import { decoder, radioReadout } from './reception.mjs';

const blank = () => ({
  tx: 0,
  relays: 0,
  opaque: 0,
  kept: 0,
  cancelled: 0,
  textTx: 0,
  posTx: 0,
  demand: 0,
  burst: 0,
});
export function streamMeter(stations, radio, captureDb, rxInterrupts = false, seed) {
  const n = stations.points.length;
  const copies = listenerAirtime(n);
  const rx = decoder(n, radio.symbol, (f, i) => f.levels[i], captureDb, rxInterrupts);
  const air = new Set();
  const tails = new Float64Array(n).fill(-60);
  const spans = Array.from({ length: n }, () => []);
  const offsets =
    seed == null
      ? new Uint32Array(n)
      : uptimeOffsets(
          seed,
          stations.points.map((_, i) => -1 - i),
        );
  const meters = deviceMeters(offsets, false);
  let row = blank(),
    transmissions = [];
  function start(t, end, wave, born, from, kind, scan, opaque, audience) {
    const heard = stations.heard(scan, from, t);
    copies.record(heard, t, end, wave);
    // Passive listeners are outside the transmitting ID space.
    const frame = { t, end, from: from + n, audible: [], levels: stations.levels(scan, from, t) };
    for (let i = 0; i < n; i++) {
      if (!heard[i]) continue;
      frame.audible.push(i);
      if (end <= tails[i]) continue;
      const list = spans[i];
      if (list.length && t <= tails[i]) list.at(-1)[1] = end;
      else list.push([t, end]);
      tails[i] = end;
    }
    rx.advance(air, t);
    air.add(frame);
    if (end > 0) {
      const event = { from, t, end, wave, kind, snapshot: scan };
      if (audience) event.audience = audience;
      transmissions.push(event);
    }
    if (t >= 0) {
      row.tx++;
      if (wave) {
        row.relays++;
        if (opaque) row.opaque++;
      } else if (kind === 'text' || kind === 'dm' || kind === 'probe') row.textTx++;
      else if (kind === 'position' || kind === 'privateFix') row.posTx++;
    }
    return frame;
  }
  function complete(frame) {
    rx.advance(air, frame.end);
    air.delete(frame);
    for (const i of frame.audible) {
      if (radioReadout(frame, i))
        meters.credit(i, frame.end, Math.floor((frame.end - frame.t) * 1000 + 1e-7));
    }
    rx.release(frame);
  }
  function read(t) {
    const busy = spans.map((list) => {
      let seconds = 0;
      while (list.length && list[0][1] <= t - 60) list.shift();
      for (const [a, b] of list) seconds += Math.min(t, b) - Math.max(t - 60, a);
      return Math.min(100, (seconds * 100) / 60);
    });
    const meter = busy.map((_, i) => meters.milliseconds(i, t) / 600);
    const result = { t, busy, meter, row, transmissions, ...copies.read(t) };
    row = blank();
    transmissions = [];
    return result;
  }
  return {
    start,
    complete,
    read,
    offered() {
      row.demand++;
    },
    kept() {
      row.kept++;
    },
    cancelled() {
      row.cancelled++;
    },
    surge() {
      row.burst++;
    },
  };
}
