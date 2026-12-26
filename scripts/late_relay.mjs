// Offline hooks for stock 2.8.4 alpha (24904d0). Only camp radios receive
// these calls. No favored links, zero-cost hops or special handling for
// unreadable duplicates. A ROUTER_LATE's first slot is a normal CLIENT slot.
export const lateCamp = {
  // FloodingRouter.cpp:128–169 and RadioLibInterface.cpp:801–822.
  // A *readable* relay duplicate moves a pending copy to the late queue
  // once, using the SNR of the queued copy, not the incoming duplicate.
  clamp(q, at, now, slot) {
    const entry = q[at];
    if (entry.lateAt != null) return;
    // RadioInterface.cpp:895–900, CWmax = 8. No random draw on clamp.
    entry.lateAt = now + (16 + 2 ** entry.cw) * slot;
    if (entry.stats) {
      entry.stats.clampedAt = now - entry.p.born;
      entry.stats.lateUntil = entry.lateAt - entry.p.born;
    }
    // MeshPacketQueue.cpp:20–31. Rank uses a priority byte and a relay
    // bit. Every normal packet precedes every late one, even a late ACK.
    entry.rank -= 512;
    q.splice(at, 1);
    let pos = q.length;
    while (pos && entry.rank > q[pos - 1].rank) pos--;
    q.splice(pos, 0, entry);
  },

  // MeshPacketQueue.cpp:151–232. A new offer is normal. Moving an
  // existing packet into the late queue cannot overflow the queue.
  victim(q, priority, now) {
    let overdue = -1, normal = -1;
    for (let i = 0; i < q.length; i++) {
      const { lateAt } = q[i];
      if (lateAt == null) normal = i;
      else if (lateAt <= now && (overdue < 0 || lateAt <= q[overdue].lateAt)) overdue = i;
    }
    if (overdue >= 0) return overdue;
    if (q.at(-1).priority < priority) return q.length - 1;
    return normal >= 0 && q[normal].priority < priority ? normal : -1;
  },
};
