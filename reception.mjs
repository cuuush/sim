// One half-duplex decoder per radio on a common frequency and spreading
// factor. This is an event-level approximation, not a chirp demodulator.
// As in Bor et al. (LoRaSim) allow acquisition with five intact upchirps
// remaining. The interrupt model distinguishes a failed explicit header
// from a payload lost after header validation. See SIMULATION.md.
import { preambleSymbols } from './rf.mjs';
import { trafficKind } from './message-type.mjs';

const epsilon = 1e-9; // seconds, for exactly touching symbol boundaries
const collision = 1,
  locked = 2,
  transmitting = 3;
const kinds = ['', 'collision', 'locked', 'halfDuplex'];

// A sweep over starts and ends avoids adding two interferers that occurred
// at different times. Only overlapping frames allocate receiver state.
// All states for independent propagation tests use separate decoder locks.
export function decoder(n, symbol, signal, captureDb = 6, rxInterrupts = false, study = null) {
  const acquire = study?.acquire ?? 5;
  const ratio = 10 ** (captureDb / 10);
  // Only offline experiments can relax capture after header validation.
  const payloadDb = study?.payloadDb ?? captureDb;
  const payloadRatio = 10 ** (payloadDb / 10);
  // EF27 RadioInterface.h:410–420. The extra two symbols in the firmware
  // polling grace are unnecessary here because the on-air start is known.
  const headerTime = (preambleSymbols + 4.25 + 8) * symbol;
  const sum = new Float64Array(n);
  const own = new Uint8Array(n);
  const until = new Float64Array(n).fill(-Infinity);
  const acquired = new Float64Array(n);
  const owner = new Int32Array(n);
  const pool = [];
  let last = -Infinity;

  function prepare(f) {
    if (!f.rx) {
      f.rx = pool.pop() ?? {
        first: new Uint8Array(n),
        failed: new Uint8Array(n),
        crc: new Uint8Array(n),
        power: new Float64Array(n),
        evidence: [],
      };
      f.rx.first.fill(0);
      f.rx.failed.fill(0);
      f.rx.crc.fill(0);
      f.rx.evidence.length = 0;
      f.rx.hasPower = false;
    }
    return f.rx;
  }

  // Copy just the competing transmission's identity and interval. Keeping
  // a frame or packet reference here would retain the entire event queue.
  // Trace can delay DM submission. Evidence shares the request clock
  // with the replay even for an overlap that began during discovery.
  const requestedAt = f => f.packet.root.requestedAt ?? f.packet.root.born;
  function identify(record, f, other) {
    if (f.packet && other?.packet) {
      const p = other.packet;
      record.kind = p.text ? (p.pki ? 'dm' : p.group ? 'group' : 'text') : trafficKind(p);
      record.wave = other.wave;
      record.start = other.t - requestedAt(f);
      record.end = other.end - requestedAt(f);
      record.sameMessage = p === f.packet;
    }
    return record;
  }
  function evidence(active, f, i, why, at, above, margin) {
    if (why === transmitting || why === locked) {
      const blocker = why === transmitting ? i : owner[i];
      const record = { blocker, interference: null };
      if (why === locked && f.packet) record.lockedAt = acquired[i] - requestedAt(f);
      for (const other of active) if (other.from === blocker) return identify(record, f, other);
      return record;
    }
    let blocker = -1,
      interference = -Infinity,
      strongest,
      count = 0;
    for (const other of active) {
      if (other === f) continue;
      const dbm = signal(other, i);
      if (!Number.isFinite(dbm)) continue;
      count++;
      if (dbm > interference) {
        interference = dbm;
        blocker = other.from;
        strongest = other;
      }
    }
    const combined = count > 1 ? 10 * Math.log10(above) : interference;
    return identify({
      blocker,
      interference,
      combined,
      count,
      afterLock: at,
      aggregateOnly: signal(f, i) - interference >= margin,
    }, f, strongest);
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
        acquired[i] = f.t + (rx.first[i] + acquire) * symbol;
        owner[i] = f.from;
      }
    }

    for (const f of active) {
      const rx = f.rx;
      const other = f === a ? b : a;
      const first = Math.ceil((now - f.t - epsilon) / symbol);
      const payload = start + epsilon >= f.t + headerTime;
      const threshold = payload ? payloadRatio : ratio;
      const margin = payload ? payloadDb : captureDb;
      for (const i of f.audible) {
        if (i === f.from || rx.failed[i] === transmitting) continue;
        if (rx.failed[i] && !own[i]) continue;
        let busy = until[i] > start;
        const held = busy && owner[i] === f.from;
        // The active Set is in TX start order. An older frame with a
        // damaged header may release this receiver inside the interval,
        // even when no TX starts or ends there. Only complete upchirps
        // after release count. The original RF energy still interferes.
        if (rxInterrupts && busy && !held && until[i] < now - epsilon) {
          const resume = Math.ceil((until[i] - f.t - epsilon) / symbol);
          if (resume + acquire <= preambleSymbols) {
            rx.first[i] = resume;
            busy = false;
          }
        }
        const above = multiple ? Math.max(0, sum[i] - rx.power[i]) : 0;
        // Keep the two-frame path exact in dB, including the 6 dB tie.
        let why;
        if (own[i]) why = transmitting;
        // A competing preamble that wins capture *after* this TX began
        // is a collision, not a pre-existing lock. Otherwise an unrelated
        // event splitting the overlap could change the reported cause.
        else if (busy && !held) why = acquired[i] <= f.t + epsilon ? locked : collision;
        else if (
          multiple ? rx.power[i] < threshold * above * (1 - 1e-12) : signal(f, i) - signal(other, i) < margin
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
        if (held && why === collision) {
          // RadioLibInterface.cpp:919–941,1430–1443 skips a failed
          // header without RX_DONE. Model release at the header boundary,
          // never at the first interference. A later CRC failure still
          // occupies the decoder and logs the entire completed frame.
          const headerEnd = f.t + headerTime;
          if (rxInterrupts && start + epsilon < headerEnd) until[i] = Math.min(headerEnd, f.end);
          else rx.crc[i] = 1;
        } else rx.crc[i] = 0;
        if (f.diagnostics) {
          // Only a missed receiver's strongest completed copy needs
          // evidence. Other copies still go through the full decoder.
          const status = f.packet?.details[i];
          if (!status || (status.at == null && (status.best === null || signal(f, i) > status.best)))
            rx.evidence[i] = evidence(active, f, i, why, held, above, margin);
        }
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

// A completed payload can yield a bad CRC. Detectable energy without
// RX_DONE can still trigger carrier sensing, without logging a packet.
export function radioReadout(frame, id) {
  return !frame.rx || !frame.rx.failed[id] || !!frame.rx.crc[id];
}
