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
  dmRelays: 0,
  dmRetries: 0,
  oldestDmRelay: 0,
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
// The live clock samples [t - 60, t) at integer seconds. Keep counts by
// completion second, independent of each listener's firmware bucket phase.
// Count every finished on-air copy once at each listener. Only in-range
// outcomes need a separate count, so even a large fleet out of range has
// constant storage. Never retain frames or decoder locks here.
function recentReception(n) {
  const seconds = new Map();
  function complete(frame, ms) {
    const second = Math.floor(frame.end);
    let bin = seconds.get(second);
    if (!bin) {
      bin = { total: 0, radios: Array.from({ length: n }, () => ({ ms: 0, lost: 0, crc: 0, decoded: 0 })) };
      seconds.set(second, bin);
    }
    bin.total++;
    for (const i of frame.audible) {
      const radio = bin.radios[i];
      if (!radioReadout(frame, i)) radio.lost++;
      else {
        radio.ms += ms;
        if (frame.rx?.failed[i]) radio.crc++;
        else radio.decoded++;
      }
    }
  }
  function read(t) {
    for (const second of seconds.keys()) {
      if (second >= t - 60) break;
      seconds.delete(second);
    }
    return Array.from({ length: n }, (_, i) => {
      let total = 0, ms = 0, lost = 0, crc = 0, decoded = 0;
      for (const bin of seconds.values()) {
        const radio = bin.radios[i];
        total += bin.total;
        ms += radio.ms;
        lost += radio.lost;
        crc += radio.crc;
        decoded += radio.decoded;
      }
      return { trailing: ms / 600, weak: total - lost - crc - decoded, lost, crc, decoded };
    });
  }
  return { complete, read };
}

// Both modes feed this decoder from actual on-air frames, including
// warm-up. Sampling is passive and never schedules traffic on the mesh.
export function listenerMeter(stations, radio, captureDb, rxInterrupts, seed, study, recent) {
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
    const ms = Math.floor((frame.end - frame.t) * 1000 + 1e-7);
    recent?.complete(frame, ms);
    for (const i of frame.audible) {
      if (radioReadout(frame, i)) {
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
  const recent = recentReception(n);
  const receiver = listenerMeter(stations, radio, captureDb, rxInterrupts, seed, null, recent);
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
      const type = trafficKind({ kind, audience });
      row.byType[type]++;
      if (type === 'dm') {
        if (wave) {
          row.dmRelays++;
          // Age of the original request when this copy started. A relay
          // can have spent much less time in this particular queue.
          row.oldestDmRelay = Math.max(row.oldestDmRelay, t - born);
        } else if (born === -Infinity) row.dmRetries++;
      }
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
    const result = { t, busy, meter, rf: recent.read(t), mix: receiver.mix(t), row, transmissions, ...copies.read(t) };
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
    offered(t, kind, air, audience, humanReply) {
      row.demand++;
      if (audience) row.requests[audience]++;
      if (humanReply) row.humanReplies = (row.humanReplies ?? 0) + 1;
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
