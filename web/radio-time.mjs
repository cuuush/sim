// EF27 5741a58 src/airtime.cpp:35–149,190–255. Window boundaries follow
// each radio's uptime. Begin at -60 s with empty histories and unknown
// boot phases, seeded independently of the traffic and placement draws.
import { random } from './scene.mjs';

export function uptimeOffsets(seed, slots) {
  return Uint32Array.from(slots, (slot) =>
    Math.floor(60000 * random((seed ^ 0x33e41709) + Math.imul(slot, 0x045d9f3b))()),
  );
}

// Lazy updates as in AirTime::Windows::syncNow. Keep integer milliseconds
// right up to a utilization decision, including after a long idle gap.
export function deviceMeters(offsets, keepTxHistory = true) {
  const n = offsets.length;
  const last = Uint32Array.from(offsets, (x) => Math.floor(x / 10000));
  const buckets = new Uint32Array(6 * n),
    totals = new Uint32Array(n);
  const average = new Float32Array(n).fill(NaN);
  const minutes = keepTxHistory ? new Uint32Array(60 * n) : null;
  const sent = new Uint32Array(n);
  function sync(i, t) {
    const now = Math.floor(((t + 60) * 1000 + offsets[i] + 1e-6) / 10000);
    const prev = last[i];
    if (prev === now) return now;
    // Fold the full window before clearing the oldest bucket. Automatic
    // traffic uses the raw counter after clearing, adaptive hops the EMA.
    const stop = Math.min(now, prev + 6);
    for (let step = prev + 1; step <= stop; step++) {
      const sample = Math.fround(Math.fround(totals[i] / 60000) * 100);
      average[i] = Number.isNaN(average[i])
        ? sample
        : sample + Math.fround(Math.fround(average[i] - sample) * (127 / 128));
      const b = i * 6 + (step % 6);
      totals[i] -= buckets[b];
      buckets[b] = 0;
    }
    if (now > stop) average[i] *= (127 / 128) ** (now - stop);
    if (minutes && sent[i]) {
      const end = Math.floor(now / 6);
      for (let m = Math.floor(prev / 6) + 1; m <= end && sent[i]; m++) {
        const index = i * 60 + (m % 60);
        sent[i] -= minutes[index];
        minutes[index] = 0;
      }
    }
    last[i] = now;
    return now;
  }
  return {
    credit(i, t, ms, tx = false) {
      const step = sync(i, t);
      buckets[6 * i + (step % 6)] += ms;
      totals[i] += ms;
      if (tx) {
        sent[i] += ms;
        if (minutes) minutes[60 * i + (Math.floor(step / 6) % 60)] += ms;
      }
    },
    milliseconds(i, t) {
      sync(i, t);
      return totals[i];
    },
    seconds(i, t) {
      sync(i, t);
      return totals[i] / 1000;
    },
    txSeconds(i, t) {
      sync(i, t);
      return sent[i] / 1000;
    },
    smoothed(i, t) {
      sync(i, t);
      return Number.isNaN(average[i]) ? totals[i] / 600 : average[i];
    },
  };
}

// DeviceTelemetry.cpp:26–51. One outstanding periodic check, even after
// a busy spell longer than a full interval. Sending updates lastTelemetry.
export function telemetryPoll(events, first, until, interval, attempt) {
  const afterSend = 60 * Math.ceil(interval / 60);
  function check(t) {
    const next = t + (attempt(t) ? afterSend : 60);
    if (next < until) events.add(next, check);
  }
  if (first < until) events.add(first, check);
}
