// One half-duplex decoder per radio on a common frequency and spreading
// factor. This is an event-level approximation, not a chirp demodulator.
// As in Bor et al. (LoRaSim) allow acquisition with five intact upchirps
// remaining. Once acquired, hold the decoder until the frame ends, even
// if a later collision destroys the payload. See SIMULATION.md.
import { preambleSymbols } from './rf.mjs';

const acquire = 5;
const epsilon = 1e-9; // seconds, for exactly touching symbol boundaries
const collision = 1,
  locked = 2,
  transmitting = 3;
const kinds = ['', 'collision', 'locked', 'halfDuplex'];

// A sweep over starts and ends avoids adding two interferers that occurred
// at different times. Only overlapping frames allocate receiver state.
// All states for independent propagation tests use separate decoder locks.
export function decoder(n, symbol, signal, captureDb = 6) {
  const ratio = 10 ** (captureDb / 10);
  const sum = new Float64Array(n);
  const own = new Uint8Array(n);
  const until = new Float64Array(n).fill(-Infinity);
  const owner = new Int32Array(n);
  const pool = [];
  let last = -Infinity;

  function prepare(f) {
    if (!f.rx) {
      f.rx = pool.pop() ?? {
        first: new Uint8Array(n),
        failed: new Uint8Array(n),
        power: new Float64Array(n),
        evidence: [],
      };
      f.rx.first.fill(0);
      f.rx.failed.fill(0);
      f.rx.evidence.length = 0;
      f.rx.hasPower = false;
    }
    return f.rx;
  }

  function evidence(active, f, i, why, at, above) {
    if (why === transmitting) return { blocker: i, interference: null };
    if (why === locked) return { blocker: owner[i], interference: null };
    let blocker = -1,
      interference = -Infinity,
      count = 0;
    for (const other of active) {
      if (other === f) continue;
      const dbm = signal(other, i);
      if (!Number.isFinite(dbm)) continue;
      count++;
      if (dbm > interference) {
        interference = dbm;
        blocker = other.from;
      }
    }
    const combined = count > 1 ? 10 * Math.log10(above) : interference;
    return {
      blocker,
      interference,
      combined,
      count,
      afterLock: at,
      aggregateOnly: signal(f, i) - interference >= captureDb,
    };
  }

  function advance(active, now) {
    const start = last;
    last = now;
    // Single, clean frames acquire implicitly. If another TX starts later,
    // its first overlap below will establish all locks from that clean time.
    if (active.size < 2 || now - start <= epsilon) return;
    const multiple = active.size > 2;
    if (multiple) sum.fill(0);
    own.fill(0);
    let a, b;
    for (const f of active) {
      if (!a) a = f;
      else b = f;
      own[f.from] = 1;
      const rx = prepare(f);
      // Include even below-sensitivity competitors, in linear mW. Use
      // each frame's original link matrix, including over a walk boundary.
      if (multiple) {
        if (!rx.hasPower) {
          for (let i = 0; i < n; i++) rx.power[i] = 10 ** (signal(f, i) / 10);
          rx.hasPower = true;
        }
        for (let i = 0; i < n; i++) sum[i] += rx.power[i];
      }
      const elapsed = (start - f.t + epsilon) / symbol;
      if (elapsed < acquire) continue;
      for (const i of f.audible) {
        if (i === f.from || rx.failed[i] || until[i] > start || elapsed < rx.first[i] + acquire) continue;
        until[i] = f.end;
        owner[i] = f.from;
      }
    }

    for (const f of active) {
      const rx = f.rx;
      const other = f === a ? b : a;
      const first = Math.ceil((now - f.t - epsilon) / symbol);
      for (const i of f.audible) {
        if (i === f.from || rx.failed[i] === transmitting) continue;
        if (rx.failed[i] && !own[i]) continue;
        const busy = until[i] > start;
        const held = busy && owner[i] === f.from;
        const above = multiple ? Math.max(0, sum[i] - rx.power[i]) : 0;
        // Keep the two-frame path exact in dB, including the 6 dB tie.
        let why;
        if (own[i]) why = transmitting;
        else if (busy && !held) why = locked;
        else if (
          multiple ? rx.power[i] < ratio * above * (1 - 1e-12) : signal(f, i) - signal(other, i) < captureDb
        )
          why = collision;
        else continue;

        // Before lock the receiver can still acquire five complete symbols.
        // Once locked it cannot switch to a stronger packet mid-payload.
        if (!held && first + acquire <= preambleSymbols) {
          rx.first[i] = first;
          continue;
        }
        rx.failed[i] = why;
        if (f.diagnostics) rx.evidence[i] = evidence(active, f, i, why, held, above);
      }
    }
  }

  function release(f) {
    if (!f.rx) return;
    if (pool.length < 16) pool.push(f.rx);
    f.rx = null;
  }
  return { advance, release };
}

export function receptionFailure(frame, i) {
  return frame.rx ? kinds[frame.rx.failed[i]] : '';
}
