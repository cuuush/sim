// Shared simulator counterpart of experiments/ef27-airtime.patch. The caller supplies
// successful RF decodes only. A packet object is one immutable (source, id,
// channel, destination, hop_start, payload) throughout a simulated flood.
// Only handhelds opt in. Camps keep stock behavior. The simulator filters
// muted clients before enqueueing, so they can never cancel a relay.
import { random } from './scene.mjs';

export function broadcastStudy(c, { copies = 2, share = 1, minQueue = 1, singleAtQueue = 0 } = {}) {
  if (!Number.isInteger(minQueue) || minQueue < 1 || minQueue > 16) throw Error('Expected a queue depth of 1–16');
  if (singleAtQueue !== 0 && (copies !== 2 || !Number.isInteger(singleAtQueue) ||
      singleAtQueue < minQueue || singleAtQueue > 16)) throw Error('Invalid single-witness queue threshold');
  if (c.firmware !== 'ef27' || !c.routing || !Number.isInteger(copies) || copies < 1 ||
      !(share >= 0 && share <= 1)) throw Error('Expected EF27 clients, relay IDs and a positive witness threshold');
  const choose = random(c.seed + 823417);
  const installed = Array.from({ length: c.users }, () => choose() < share);
  const stats = { installed: installed.filter(Boolean).length, suppressed: 0, lastHop: 0 };
  // Discard observations with their queue entry, even after eviction or TX.
  const markers = new WeakMap();
  return {
    stats,
    enabled: id => installed[id],
    queued(queue, entry, id, from, byte, retry) {
      if (!installed[id] || !entry.opaque || entry.p.to >= 0 || !entry.wave || retry || !byte(from)) return;
      if (queue.some(e => e !== entry && e.p === entry.p)) return;
      markers.set(entry, { initial: byte(from), heard: new Set() });
    },
    repeat(queue, p, id, from, wave, byte, inWindow) {
      if (!installed[id] || p.to >= 0 || !p.limit) return false;
      const entry = queue.find(e => e.p === p);
      const marker = markers.get(entry);
      if (!marker) return false;
      if (!wave) {
        markers.delete(entry); // protect a pending relay on an origin retry
        return false;
      }
      // Remaining hops = hop_start - wave. A less useful repeat cannot
      // suppress a copy with more hops left. A final RF hop can cover a
      // queued final hop even though it never enters the seen ring.
      if (wave > entry.wave) return false;
      const witness = byte(from);
      if (!witness || witness === byte(id) || witness === byte(p.from) || witness === marker.initial) return false;
      if (marker.heard.has(witness)) return false;
      const pressured = singleAtQueue && queue.length >= singleAtQueue;
      if (marker.heard.size < copies - 1 && !pressured) {
        marker.heard.add(witness);
        return false;
      }
      if (queue.length < minQueue) return false;
      markers.delete(entry);
      if (inWindow) {
        stats.suppressed++;
        if (pressured && !marker.heard.size) stats.single = (stats.single ?? 0) + 1;
        if (wave === p.limit) stats.lastHop++;
      }
      return true;
    },
  };
}
