// Compare two passive cards receiving an identical timestamped stream.
// No packet, backoff, route, interference level or delivery changes here.
import { decoder, radioReadout, receptionFailure } from '../web/reception.mjs';
import { deviceMeters, uptimeOffsets } from '../web/radio-time.mjs';
import { modem } from '../web/rf.mjs';

export function replayFrames(c, schedule, levels, threshold, study = {}) {
  const rx = decoder(1, modem(c).symbol, f => f.dbm, study.captureDb, c.rxInterrupts, study);
  const meter = deviceMeters(uptimeOffsets(c.seed, [-2]), false); // Sherwood map listener
  const active = new Set(), events = [];
  const out = { weak: 0, decoded: 0, locked: 0, collision: 0, crc: 0 };
  for (const { from, t, end } of schedule) {
    if (t >= c.probeAt) continue;
    const dbm = levels[from];
    // Reserve ID 0 for the passive receiver. Retain weak interferers.
    const f = { from: from + 1, t, end, dbm, audible: dbm >= threshold ? [0] : [] };
    events.push({ f, time: t, start: true });
    if (end < c.probeAt) events.push({ f, time: end, start: false });
  }
  events.sort((a,b) => a.time - b.time || Number(a.start) - Number(b.start));
  for (const { f, time, start } of events) {
    rx.advance(active, time);
    if (start) {
      active.add(f);
      continue;
    }
    active.delete(f);
    const read = f.audible.length && radioReadout(f, 0);
    if (read) meter.credit(0, time, Math.floor((f.end - f.t) * 1000 + 1e-7));
    if (time >= c.probeAt - 60) {
      if (!f.audible.length) out.weak++;
      else {
        const why = receptionFailure(f, 0);
        out[why || 'decoded']++;
        if (why && read) out.crc++;
      }
    }
    rx.release(f);
  }
  return { ...out, meter: meter.milliseconds(0, c.probeAt) / 600 };
}
