// Continuous observation uses the same fixed listeners as a timed run.
// Integrate the union at each listener independently. A separate decoder
// estimates which frames could generate a firmware RX or bad-CRC readout.
// All measurements are passive. None affect forwarding or traffic.
import { listenerAirtime } from './load.mjs';
import { deviceMeters, uptimeOffsets } from './radio-time.mjs';
import { trafficKind, trafficLegend } from './message-type.mjs';
import { meterMix } from './local-observer.mjs';
import { decoder, radioReadout } from './reception.mjs';

const blank = () => ({
  tx: 0,
  // Counts of actual starts anywhere on the mesh. Independent of which
  // frames passed the header check at a particular passive listener.
  byType: Object.fromEntries(Object.keys(trafficLegend).map(k => [k, 0])),
  requests: { text: 0, group: 0, dm: 0 },
  relays: 0,
  opaque: 0,
  kept: 0,
  cancelled: 0,
  textTx: 0,
  posTx: 0,
  fixes: 0,
  rejectedGPS: 0,
  evictedGPS: 0,
  cancelledGPS: 0,
  positionRequests: { fresh: 0, movement: 0, scheduled: 0, secondary: 0 },
  demand: 0,
  burst: 0,
});
// Both modes feed this decoder from actual on-air frames, including
// warm-up. Sampling is passive and never schedules traffic on the mesh.
export function listenerMeter(stations, radio, captureDb, rxInterrupts, seed, study) {
  const n = stations.points.length;
  const rx = decoder(n, radio.symbol, (f, i) => f.levels[i], captureDb, rxInterrupts, study);
  const air = new Set();
  const offsets =
    seed == null
      ? new Uint32Array(n)
      : uptimeOffsets(
          seed,
          stations.points.map((_, i) => -1 - i),
        );
  const meters = deviceMeters(offsets, false);
  const mixes = Array.from(offsets, meterMix);
  function start(t, end, from, scan, heard, kind, wave, audience, opaque) {
    // Passive listeners are outside the transmitting ID space.
    const frame = { t, end, kind, wave, audience, opaque, from: from + n, audible: [], levels: stations.levels(scan, from, t) };
    for (let i = 0; i < n; i++) {
      if (!heard[i]) continue;
      frame.audible.push(i);
    }
    rx.advance(air, t);
    air.add(frame);
    return frame;
  }
  function complete(frame) {
    rx.advance(air, frame.end);
    air.delete(frame);
    for (const i of frame.audible) {
      if (radioReadout(frame, i)) {
        const ms = Math.floor((frame.end - frame.t) * 1000 + 1e-7);
        meters.credit(i, frame.end, ms);
        mixes[i].credit(frame.kind, frame.audience, frame.wave, frame.end, ms, frame.rx?.failed[i], frame.opaque);
      }
    }
    rx.release(frame);
  }
  return {
    start, complete,
    read: t => stations.points.map((_, i) => meters.milliseconds(i, t) / 600),
    mix: t => mixes.map(m => m.read(t)),
  };
}

export function streamMeter(stations, radio, captureDb, rxInterrupts = false, seed) {
  const n = stations.points.length;
  const copies = listenerAirtime(n);
  const receiver = listenerMeter(stations, radio, captureDb, rxInterrupts, seed);
  const tails = new Float64Array(n).fill(-60);
  const spans = Array.from({ length: n }, () => []);
  let row = blank(),
    transmissions = [];
  function start(t, end, wave, born, from, kind, scan, opaque, audience, correction) {
    const heard = stations.heard(scan, from, t);
    copies.record(heard, t, end, wave);
    const frame = receiver.start(t, end, from, scan, heard, kind, wave, audience, opaque);
    for (const i of frame.audible) {
      if (end <= tails[i]) continue;
      const list = spans[i];
      if (list.length && t <= tails[i]) list.at(-1)[1] = end;
      else list.push([t, end]);
      tails[i] = end;
    }
    if (end > 0) {
      const event = { from, t, end, wave, kind, snapshot: scan, ...correction };
      if (audience) event.audience = audience;
      transmissions.push(event);
    }
    if (t >= 0) {
      row.tx++;
      row.byType[trafficKind({ kind, audience })]++;
      if (wave) {
        row.relays++;
        if (opaque) row.opaque++;
      } else if (kind === 'text' || kind === 'dm' || kind === 'probe') row.textTx++;
      else if (kind === 'position' || kind === 'privateFix') row.posTx++;
    }
    return frame;
  }
  function read(t) {
    const busy = spans.map((list) => {
      let seconds = 0;
      while (list.length && list[0][1] <= t - 60) list.shift();
      for (const [a, b] of list) seconds += Math.min(t, b) - Math.max(t - 60, a);
      return Math.min(100, (seconds * 100) / 60);
    });
    const meter = receiver.read(t);
    const result = { t, busy, meter, mix: receiver.mix(t), row, transmissions, ...copies.read(t) };
    row = blank();
    transmissions = [];
    return result;
  }
  return {
    start,
    complete: receiver.complete,
    read,
    fix() {
      row.fixes++;
    },
    positionRemoval(reason) {
      if (reason === 'rejected') row.rejectedGPS++;
      else if (reason === 'evicted') row.evictedGPS++;
      else row.cancelledGPS++;
    },
    position(reason) {
      row.positionRequests[reason]++;
    },
    offered(t, kind, air, audience) {
      row.demand++;
      if (audience) row.requests[audience]++;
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
