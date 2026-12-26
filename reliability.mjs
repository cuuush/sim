// EF27 5741a58. The pending copy is made before the normal header is
// serialized. The bitfield (+2) and PKI text overhead (+12) still count
// for all actual TX airtime. See RadioInterface.cpp:856 and Router.cpp:1406.
export function retrySeconds(radio, bytes, pki, busySeconds) {
  const cw = 3 + Math.floor(5 * Math.max(0, Math.min(1, busySeconds / 60)));
  const packetMs = Math.floor(1000 * radio.air(Math.max(0, bytes - 2 - (pki ? 12 : 0))));
  return (4500 + 2 * packetMs + (2 ** cw + 48) * Math.round(1000 * radio.slot)) / 1000;
}

// Acknowledgment timers belong to an origin and packet identity. Reusing
// the packet on retries prevents a second delivery, an extra user request
// or a repeat being counted as a new trial.
export function reliability(radio, events, repeat, cancel) {
  function schedule(p, now) {
    const state = p.channel;
    p.deadline = now + retrySeconds(radio, p.size, p.pki, state.meters?.seconds(p.from, now) ?? state.busy[p.from]);
    const expire = (t) => {
      if (!p.pending) return;
      if (t < p.deadline) {
        events.add(p.deadline, expire);
        return;
      }
      if (state.queues[p.from].some((entry) => entry.p === p)) {
        schedule(p, t);
        return;
      }
      if (!p.remaining) {
        stop(p);
        return;
      }
      p.remaining--;
      if (p.message) p.message.retryPending = p.remaining > 0;
      repeat(p, t, p.remaining === 0);
      schedule(p, t);
    };
    events.add(p.deadline, expire);
  }
  function start(p) {
    const { from, channel } = p;
    const bucket = (channel.pending[from] ??= new Set());
    bucket.add(p);
    p.pending = true;
    if (p.message) p.message.retryPending = true;
    p.remaining = p.to < 0 ? 2 : 4;
    schedule(p, p.born);
  }
  function stop(p) {
    if (!p?.pending) return;
    p.channel.pending[p.from].delete(p);
    p.pending = false;
    if (p.message) p.message.retryPending = false;
    cancel(p, p.from);
  }
  // Other originating sends and decoded LoRa traffic delay retry deadlines.
  // Opaque receptions bypass ReliableRouter::shouldFilterReceived.
  function extend(bucket, air) {
    if (!bucket?.size) return;
    const ms = Math.floor(1000 * air) * 0.001;
    for (const p of bucket) p.deadline += ms;
  }
  // ReliableRouter.cpp:96–109. The implicit ACK first clears its own
  // request. A readable LoRa echo still delays every other pending timer
  // at that radio. A PKI echo is recognized from the header only.
  function overheard(p, air, readable) {
    stop(p);
    if (readable) extend(p.channel.pending[p.from], air);
  }
  return { start, stop, extend, overheard };
}
