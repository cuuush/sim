import { reliability } from './reliability.mjs';
import { nextHops } from './next-hop.mjs';
import { traceFrame } from './trace-frame.mjs';
import { loadMonitor } from './load.mjs';
import { queueCapacity, queueHealth } from './health.mjs';
import { listeners } from './monitors.mjs';
import { deviceOrder, fleet } from './energy.mjs';
import { channelKeys, claimOpaque, packetPriority, cancelReadable, receptionPath } from './forwarding.mjs';
import { positionFrame, ackFrame, probeSize, nodeInfoFrame, telemetryFrame } from './frames.mjs';
// A time-ordered, co-channel packet model. The same engine runs in the worker and Node.
import { modem, txPower } from './rf.mjs';
import { positionClock } from './position.mjs';
import { routineMessage, peer } from './traffic-mix.mjs';
import { random, clamp, distance } from './scene.mjs';

const reasons = {
  source: 'This radio sent the original packet.',
  forwarded: 'This radio decoded and relayed the packet.',
  destination: 'The addressed radio decoded the packet.',
  directed:
    'The sender selected a different next hop. This radio heard the packet but was not asked to relay it.',
  suppressed: 'The duplicate threshold was reached, cancelling this radio’s queued copy.',
  answered: 'This radio heard the recipient’s acknowledgment and cancelled its queued message.',
  hopLimit: 'This radio decoded the packet with no relay hops left.',
  relayOff: 'This radio decoded the packet with relaying disabled.',
  weak: 'Every completed copy was below receiver sensitivity.',
  collision: 'The strongest copy lacked the 6 dB lead needed to decode during an overlap.',
  halfDuplex: 'This radio was transmitting when the strongest usable copy arrived.',
  queued: 'The packet was still in this radio’s queue at the end of the run.',
  rejected: 'The transmit queue was full and had no lower priority packet to replace.',
  evicted: 'A higher priority packet displaced this copy from the transmit queue.',
  cutoff: 'Transmission started too late to finish before the end of the run.',
  unsent: 'No radio transmitted this packet during the run.',
  gate: 'Local channel use held a position update or skipped an automatic broadcast.',
};

export function explainReason(summaryOrCode) {
  const code = typeof summaryOrCode === 'string' ? summaryOrCode : summaryOrCode?.reason;
  return Object.hasOwn(reasons, code) ? reasons[code] : 'No packet evidence available.';
}

// Only the eight probes and their ACKs need a per-receiver record. Keep each
// direction independent even when the same radio relays both parts of a DM.
function diagnostics(n, source, packet) {
  return Array.from({ length: n }, (_, id) => ({
    opaque: id !== source && opaqueAt(packet, id),
    receivedTx: -1,
    at: null,
    dbm: null,
    parent: -1,
    tx: -1,
    reason: id === source ? 'queued' : 'unsent',
    best: null,
    via: -1,
    snapshot: -1,
  }));
}

// A handheld can demodulate a valid RF frame without having its payload key.
// Only the addressed radio can read a PKI request. We assume both endpoints
// have matching keys and the response uses the shared, readable channel.
function opaqueAt(packet, id) {
  return packet.pki ? id !== packet.to : !!packet.group && !packet.group.members[id];
}

// EF27 AirTime::Windows::syncNow ages the counter before a read or write.
// A synchronized burst can land exactly on a ten-second bucket boundary.
// Preserve request order for simultaneous sends. An unrelated event changing
// the heap shape must not shuffle which sender receives each backoff draw.
const earlier = (a, b) =>
  a.t < b.t || (a.t === b.t && (a.rollover !== b.rollover ? a.rollover : a.order < b.order));

class Events {
  items = [];
  order = 0;
  add(t, f, rollover = false, order = this.order++) {
    const a = this.items,
      event = { t, f, rollover, order };
    let i = a.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!earlier(event, a[parent])) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = event;
  }
  run(end) {
    const a = this.items;
    while (a.length && a[0].t <= end) {
      const current = a[0],
        last = a.pop();
      if (a.length) {
        let i = 0;
        while (2 * i + 1 < a.length) {
          let k = i * 2 + 1;
          if (k + 1 < a.length && earlier(a[k + 1], a[k])) k++;
          if (!earlier(a[k], last)) break;
          a[i] = a[k];
          i = k;
        }
        a[i] = last;
      }
      current.f(current.t);
    }
  }
}

// Warm up for one minute. Score four minutes, allowing the final flood to drain.
// scans[0] is the starting matrix, subsequent scans are at one-minute waypoints.
export function simulate(
  c,
  scans,
  source = 0,
  friend = -1,
  dmProbe = false,
  monitor = false,
  isolated = false,
) {
  return run(c, scans, source, friend, dmProbe, monitor, isolated);
}

// Single-request experiments on a frozen snapshot. Reuse only the RF
// neighbourhood, never mutable protocol state. Each sender gets fresh
// queues, collision history, timers, routing evidence and backoff stream.
export function isolatedDMs(c, scan, target) {
  const probeAt = c.probeAt >= 0 && c.probeAt < 240 && Number.isFinite(c.probeAt) ? c.probeAt : 10;
  const settings = { ...c, probeAt, omitProbes: false };
  const batch = {};
  return (sender) => run(settings, [scan], sender, target, true, false, true, batch);
}

function run(c, scans, source, friend, dmProbe, monitor, isolated, batch) {
  if (!c.omitProbes && (friend === source || (dmProbe && friend < 0)))
    throw Error('Choose a different recipient');
  const radio = modem(c),
    n = scans[0].nodes.length,
    end = 240;
  const probeTimes = c.omitProbes
    ? []
    : Number.isFinite(c.probeAt) && c.probeAt >= 0 && c.probeAt < end
      ? [c.probeAt]
      : Array.from({ length: 8 }, (_, i) => 10 + 30 * i);
  // One exact trailing-minute measurement per request, including fractional
  // starts, beacon senders and the warm-up. The graph need not be enabled.
  const senderAir = isolated ? null : new Float64Array(probeTimes.length);
  const keys = channelKeys(c, n, source, !c.omitProbes && !dmProbe && friend < 0);
  const demand = random(c.seed + 803),
    roles = random(c.seed + 15),
    texts = random(c.seed + 301),
    lengths = random(c.seed + 41081);
  const stations = monitor ? listeners(c, scans, radio.threshold) : null;
  const load = monitor ? loadMonitor(c.users, end, stations) : null;
  const health =
    load && c.omitProbes && c.collectText && !isolated
      ? queueHealth(scans, stations?.points ?? [], end)
      : null;
  // An optional diagnostic trace can account for unrelated packets around
  // a probe. The player only needs the probe's own event log.
  const ambient = c.collectAmbient && load && !isolated && probeTimes.length === 1 ? [] : null;
  const messages = monitor ? [] : null;
  // The automatic traffic gate never applies to user messages or their ACKs.
  const gates = monitor
    ? Array.from({ length: n }, () => ({ positions: 0, held: 0, telemetry: 0, nodeInfo: 0 }))
    : null;
  const events = new Events(),
    tail = new Float64Array(n).fill(-1000);
  // One shared channel for ordinary traffic. In propagation tests each probe
  // and its ACK use a fresh channel so even floods longer than 30 s cannot
  // disturb the next trial. Relative motion still follows the festival clock.
  const channels = [];
  function createChannel() {
    const rng = random(c.seed + 501 + channels.length * 14971);
    const state = {
      active: new Set(),
      pending: [],
      queues: Array.from({ length: n }, () => []),
      deadline: new Float64Array(n).fill(Infinity),
      waiting: new Uint8Array(n),
      opaqueWrites: new Uint32Array(n),
      sent: new Float64Array(n),
      busy: new Float64Array(n),
      tail: isolated ? new Float64Array(n).fill(-1000) : tail,
      buckets: Array.from({ length: 6 }, () => new Float64Array(n)),
      // Integer slots as in EF27 RadioInterface::getTxDelayMsec.
      slots: (cw) => Math.floor(rng() * 2 ** cw),
    };
    channels.push(state);
    return state;
  }
  const shared = createChannel(),
    busy = shared.busy;
  // Observe before other events at exactly t. Explicit order preserves the
  // relative ordering and random draws of all existing radio events.
  if (health) {
    const observe = (t) => health.sample(t, shared.queues, messages);
    for (let t = 0; t <= end; t++) events.add(t, observe, true, -1);
  }
  const txTime = new Float64Array(n),
    channel = new Float64Array(n);
  let bucket = 0;
  const relay = Array.from({ length: n }, (_, i) => i >= c.users || roles() * 100 < c.relay);
  const probes = [],
    counts = {},
    delays = [];
  let attempts = 0,
    relays = 0,
    deferrals = 0,
    gated = 0,
    sentPos = 0;
  const fixes = new Set(),
    campFixes = new Set();
  let onAirPos = 0,
    positionStartsInWindow = 0,
    stalePositions = 0,
    textHits = 0,
    textPairs = 0,
    uplink = 0,
    uplinkHits = 0,
    dm = 0,
    dmHits = 0,
    ack = 0;
  const snapshot = (t) => clamp(Math.round(t / 60), 0, scans.length - 1);
  // A matched outage keeps node IDs, shadow draws, and the demand RNG stable.
  const disabled = new Set(c.offlineBeacons ?? []);
  const powers = scans[0].nodes.map((node, i) =>
    node.beacon && disabled.has(i) ? -Infinity : txPower(c, node),
  );
  const signal = (frame, i) =>
    powers[i] === -Infinity ? -Infinity : powers[frame.from] - frame.loss[frame.from * n + i];
  // An already-running fleet. Approximate HopScaling's historic direct
  // neighbour tally by viable incoming paths in the initial snapshot.
  const neighbours = batch?.neighbours ?? new Uint16Array(n);
  if (!batch?.neighbours) {
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        if (i !== j && powers[j] - scans[0].loss[j * n + i] >= radio.threshold) neighbours[i]++;
    if (batch) batch.neighbours = neighbours;
  }
  const campStats = Array.from({ length: n - c.users }, () => ({ received: 0, forwarded: 0, first: 0 }));
  const capable = (frame, i) => frame.from === i || signal(frame, i) >= radio.threshold;
  // Repeated packets on one waypoint share a fixed sensitivity mask.
  // Keep exact dBm for capture. Every transmitter, including a hidden
  // interferer below sensitivity, stays in frame.others. Preserve ID
  // order because relay backoffs draw from a shared random stream.
  const reachable = batch?.reachable ?? scans.map(() => []);
  if (batch) batch.reachable = reachable;
  const scratch = new Uint16Array(n);
  const creditPool = [];
  function receiversAt(scan, from, frame) {
    const rows = reachable[scan];
    if (!rows[from]) {
      let count = 0;
      for (let i = 0; i < n; i++) if (capable(frame, i)) scratch[count++] = i;
      rows[from] = scratch.slice(0, count);
    }
    return rows[from];
  }
  // An isolated LongSlow flood can take several minutes. Drain every trial
  // to completion at the final waypoint, including the last request at 220 s.
  const drainEnd = isolated ? Infinity : end + 60;
  function tick(t) {
    bucket = (bucket + 1) % 6;
    for (const { busy, buckets } of channels) {
      for (let i = 0; i < n; i++) busy[i] = Math.max(0, busy[i] - buckets[bucket][i]);
      buckets[bucket].fill(0);
    }
    if (isolated && events.items.length) events.add(t + 10, tick, true);
  }
  if (isolated) events.add(-50, tick, true);
  else for (let t = -50; t <= drainEnd; t += 10) events.add(t, tick, true);

  // Cold state for a new experiment. A loaded simulation shares a channel;
  // isolated tests share confirmed evidence but never RF interference.
  const routing = c.routing;
  const hints = routing ? nextHops(c, scans[0].nodes) : null;
  const audibleAt = (t) => {
    const { loss } = scans[snapshot(t)];
    return (sender, rx) => sender !== rx && powers[sender] - loss[sender * n + rx] >= radio.threshold;
  };
  let traceResult = '';
  const isTest = (p) => p.kind === 'probe' || p.kind === 'reply';
  function selectHop(p, now) {
    if (isTest(p) && routing === 'fresh') return { via: -1, reason: 'Route memory disabled for this test.' };
    return hints.lookup(p.from, p.to, now, audibleAt(now));
  }
  const retries = reliability(
    radio,
    events,
    (p, now, last) => {
      if (p.to >= 0) {
        if (last) {
          if (p.routeInfo && p.via >= 0) p.routeInfo.fallback = true;
          hints.forget(p.from, p.to);
          p.via = -1;
        } else {
          const choice = selectHop(p, now);
          if (p.routeInfo && p.via >= 0 && choice.via < 0) p.routeInfo.fallback = true;
          p.via = choice.via;
        }
      }
      enqueue(p, p.from, 0, now);
    },
    (p, i) => cancel(p, i, 'source'),
  );
  // EF27 Router.cpp:631–650 limits adaptive hops to routine announcements,
  // never chat. Use the configured cap here: HopScalingModule.cpp:411–467
  // needs hourly history to lower it, beyond this five-minute experiment.
  function send(t, from, kind, size, to = -1, limit = c.hops, answered = null, once = false, trace = null) {
    // A private channel message is one broadcast with a different key.
    // Only unicast uses the PKI/recipient-ACK path.
    const privateChat = kind === 'group' || (kind === 'text' && !c.mixedTraffic && c.chatSize);
    if (kind === 'group') kind = 'text';
    const text = kind === 'probe' || kind === 'text' || kind === 'dm';
    const pki = text && to >= 0;
    const group =
      kind === 'probe' ? keys.probe : kind === 'privateFix' || privateChat ? keys.squads[from] : null;
    const tracing = kind === 'trace' || kind === 'traceReply';
    const receipt = kind === 'receipt';
    const p = {
      via: -1,
      size,
      tries: 0,
      tracing,
      trace,
      receipt,
      once,
      channel: answered?.channel ?? (isolated && probes.length ? createChannel() : shared),
      born: t,
      answered,
      group,
      text,
      pki,
      opaqueStamps: pki || group ? new Uint32Array(n) : null,
      targets: to >= 0 ? 1 : (group?.targets ?? c.users - Number(from < c.users)),
      hits: 0,
      from,
      kind,
      to,
      limit,
      air: radio.air(size),
      seen: new Uint8Array(n),
      // Only replay probes expose a parent tree. Background traffic,
      // replies and retries route using the packet and the current branch.
      parent: kind === 'probe' ? new Int32Array(n).fill(-1) : null,
      reached: 0,
      atBeacon: false,
    };
    p.seen[from] = 2;
    if (kind === 'probe') {
      p.trace = [];
      p.events = [];
      p.busyDeferrals = 0;
      probes.push(p);
    }
    // Retain the first decoded parent for each hop, separate from duplicate suppression.
    if (kind === 'probe' || kind === 'reply') {
      p.details = answered?.reply?.details ?? diagnostics(n, from, p);
      if (answered) answered.reply ??= p;
    }
    p.root = kind === 'probe' ? p : answered?.root;
    const reliable =
      routing && !once && (pki || tracing || kind === 'reply' || kind === 'ack' || (text && c.broadcastAck));
    if (reliable) {
      if (to >= 0 && !tracing) {
        const choice = selectHop(p, t);
        p.via = choice.via;
        if (kind === 'probe')
          p.routeInfo = {
            mode: routing,
            via: p.via,
            reason: choice.reason,
            learnedVia: -1,
            learning: 'No recipient acknowledgment heard yet.',
            attempts: 0,
            ackAttempts: 0,
            fallback: false,
            echo: null,
            trace: traceResult,
          };
      }
    }
    if (t >= 0 && t < end) {
      load?.offered(t, kind, p.air);
      // Keep a request cohort separate from the timestamped on-air chart.
      // Requests can still be waiting after the four-minute chart ends.
      if (messages && (kind === 'text' || kind === 'dm')) {
        p.message = {
          kind,
          bytes: size,
          from,
          to,
          born: t,
          burst: false,
          start: null,
          reached: 0,
          heard: 0,
          targets: p.targets,
          private: !!group || pki,
        };
        if (c.collectText && kind === 'text') {
          p.message.recipientIds = group ? group.ids.filter((id) => id !== from) : null;
          p.message.decoded = p.seen;
        }
        if (kind === 'dm') p.message.delivered = p.message.confirmed = false;
        messages.push(p.message);
      }
      counts[kind] = (counts[kind] || 0) + 1;
      if (kind === 'text') textPairs += p.targets;
      if (kind === 'position' || kind === 'privateFix') sentPos++;
      if (kind === 'position') {
        uplink++;
        fixes.add(from);
      }
      if (kind === 'dm') dm++;
    }
    if (p.channel.pending[from]?.size)
      retries.extend(p.channel.pending[from], radio.air(size - (pki ? 14 : 2)));
    const queued = enqueue(p, from, 0, t);
    if (queued && reliable) retries.start(p);
    return text ? p.message : queued;
  }
  // One priority queue and one active TX timer per physical radio.
  // EF27's LR11x0 and LR20x0 drivers leave the oscillator running in
  // standby. Budget CAD here, with no invented per-card cold start.
  const startDelay = 4.5 * radio.symbol;
  const captureDb = c.captureDb ?? 6; // Offline sensitivity bracket only.
  let rxRearms = 0;
  // Optional timing stress test. EF27 5741a58 uses one notification slot
  // for RX and queued TX (NotifiedWorkerThread.cpp:27–40, RadioLibInterface.cpp:
  // 613–645,1476). Assume one interrupt per successful PHY decode. Include
  // duplicates and unreadable payloads. Exclude damaged frames, coalescing,
  // ongoing CAD and radios already waiting for this channel to clear.
  function receivedDuringBackoff(state, i, frame, now) {
    const due = state.deadline[i];
    if (
      i === frame.from ||
      !Number.isFinite(due) ||
      due <= now + startDelay ||
      state.waiting[i] ||
      !state.queues[i].length
    )
      return false;
    const level = signal(frame, i);
    if (level < radio.threshold) return false;
    for (const f of frame.others) {
      if (f.from === i || level - signal(f, i) < captureDb) return false;
    }
    return true;
  }
  const positionBytes = positionFrame(c.positionProfile);
  let queueDrops = 0,
    sourceDrops = 0;
  function enqueue(p, from, wave, now, cw = 0, branch = null, replaceHead = false) {
    const q = p.channel.queues[from],
      opaque = wave > 0 && opaqueAt(p, from),
      priority = packetPriority(p.kind, wave > 0, opaque, p.pki),
      rank = 2 * priority + Number(wave > 0);
    const head = q[0];
    if (q.length === queueCapacity) {
      // The relay tie-breaker affects ordering only. MeshPacketQueue
      // permits replacing a normal packet only at strictly higher priority.
      const evict = priority > q[queueCapacity - 1].priority;
      const removed = evict ? q.pop() : null;
      const dropped = removed?.p ?? p;
      // Count the queue event at its actual time and radio. The
      // older totals below use the parent request's birth window instead.
      health?.drop(now, from, evict, removed?.wave ?? wave);
      if (dropped.details && dropped.details[from].tx < 0)
        dropped.details[from].reason = evict ? 'evicted' : 'rejected';
      if (dropped.born >= 0 && dropped.born < end) {
        queueDrops++;
        if (dropped.from === from) {
          sourceDrops++;
          if (dropped.message && dropped.message.start == null) dropped.message.dropped = true;
        }
      }
      if (!evict) return false;
    }
    let at = q.length;
    while (at > 0 && rank > q[at - 1].rank) at--;
    q.splice(at, 0, { p, wave, rank, cw, priority, branch, opaque, dupes: 0, queuedAt: now });
    if (replaceHead || q[0] !== head) arm(from, now, p.channel);
    return true;
  }
  function cancel(p, from, reason = 'suppressed') {
    const q = p.channel.queues[from];
    const at = q.findIndex((e) => e.p === p);
    if (at < 0) return;
    if (p.details) p.details[from].reason = reason;
    q.splice(at, 1);
    // RadioLibInterface.cpp:371–390 removes the packet without restarting
    // the radio's timer. The next packet can use the pending opportunity.
  }
  function arm(from, now, state) {
    const { deadline, queues, waiting, slots, active, busy, buckets } = state;
    const q = queues[from];
    if (waiting[from] || !q.length) return;
    const { wave, cw } = q[0];
    const backoff =
      radio.slot * (wave ? 16 + slots(cw) : slots(3 + Math.floor(5 * clamp(busy[from] / 60, 0, 1))));
    const when = now + backoff + startDelay;
    // EF27 RadioLibInterface.cpp:325–329,782–795 and
    // NotifiedWorkerThread.cpp:78–93. Changing the front packet may shorten
    // an existing normal TX timer. The queue is read when that timer fires.
    if (when >= deadline[from]) return;
    deadline[from] = when;
    events.add(when, (t) => {
      if (deadline[from] !== t) return;
      deadline[from] = Infinity;
      if (!q.length) return;
      let wait = null;
      for (const f of active) {
        if (f.end > t && (!wait || f.end > wait.end) && t - f.t >= 4.5 * radio.symbol && capable(f, from))
          wait = f;
      }
      if (wait) {
        // Count only actual busy checks by this originating request.
        // Unrelated queue delays, relays and ACKs have their own clocks.
        if (!q[0].wave && q[0].p.kind === 'probe') q[0].p.busyDeferrals++;
        if (t >= 0 && t < end) {
          deferrals++;
          if (load) load.series[Math.floor(t)].deferred++;
        }
        waiting[from] = 1;
        wait.resume.push(from);
        return;
      }
      const { p, wave, branch, opaque } = q.shift();
      waiting[from] = 1;
      const credits = creditPool.pop() ?? new Uint16Array(n);
      const air =
        p.tracing && branch
          ? radio.air(
              traceFrame(
                p.kind === 'traceReply',
                p.trace?.forwardHops ?? wave,
                p.trace ? wave : 0,
                branch.negative,
              ),
            )
          : p.air;
      // Opaque forwarders clear next_hop. A receiver always decodes a
      // matching destination regardless of which relay was requested.
      const via = wave ? -1 : p.via;
      if (!wave) p.tries++;
      const finish = t + air,
        scan = snapshot(t),
        frame = { t, from, wave, end: finish, loss: scans[scan].loss, others: [], resume: [from] };
      if (!wave && p.born >= 0 && p.born < end && (p.kind === 'position' || p.kind === 'privateFix')) {
        // The request cohort drains to 5:00. Only the first four minutes
        // belong to the live observation window.
        onAirPos++;
        if (t < end) positionStartsInWindow++;
      }
      let event, txIndex;
      if (p.root) {
        const root = p.root;
        if (!wave && root.routeInfo) {
          if (p.kind === 'probe') root.routeInfo.attempts++;
          if (p.kind === 'reply') root.routeInfo.ackAttempts++;
        }
        const tx = {
          from,
          wave,
          t: t - root.born,
          parent: branch?.from ?? -1,
          parentTx: branch?.tx ?? -1,
          parentDbm: branch?.dbm ?? null,
          reply: !!p.answered,
          opaque,
          retry: !wave && (p.tries > 1 || (p.once && !p.receipt)),
          via,
          receipt: p.receipt,
        };
        txIndex = root.events.length;
        event = { ...tx, end: finish - root.born, received: [], snapshot: scan };
        const sender = p.details?.[from];
        if (sender) {
          if (sender.tx < 0) sender.tx = txIndex;
          sender.reason = wave ? 'forwarded' : 'source';
        }
        root.trace.push(tx);
        root.events.push(event);
        // Keep the complete on-air duration, but no decode is observed past
        // the drain deadline. A relay or an ACK can cross it too.
        if (finish > drainEnd) {
          root.truncated = true;
          if (sender && !wave)
            for (const status of p.details) if (status.reason === 'unsent') status.reason = 'cutoff';
        }
      }
      for (const f of active)
        if (f.end > t) {
          frame.others.push(f);
          f.others.push(frame);
        }
      active.add(frame);
      if (t >= 0 && t < end) {
        attempts++;
        relays += Number(wave > 0);
      }
      const observed = load?.start(
        t,
        finish,
        wave,
        !wave && p.tries > 1 ? -Infinity : p.born,
        from,
        p.kind,
        scan,
      );
      // Root identity excludes this probe, all its relays and both kinds of
      // ACK. Keep unrelated receipts, even during warm-up and drain when the
      // four-minute chart may have no entry. Times here are still absolute.
      if (ambient && !p.root && finish > probeTimes[0] - 3) {
        const tx = observed ?? { from, t, end: finish, kind: p.kind, wave };
        tx.snapshot = scan;
        ambient.push(tx);
      }
      if (!wave && p.message) p.message.start ??= t;
      if (from >= c.users && p.kind === 'text' && p.born >= 0 && p.born < end)
        campStats[from - c.users].forwarded++;
      txTime[from] += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
      const audible = receiversAt(scan, from, frame);
      for (let j = 0; j < audible.length; j++) {
        const i = audible[j];
        const start = Math.max(tail[i], t),
          add = Math.max(0, finish - start);
        if (load && add > 0) load.occupancy(i, start, finish);
        // The same disjoint audible intervals as load.occupancy, clipped to
        // each request. Frames already on air count only up to the request.
        if (i === source && senderAir && add > 0) {
          for (let k = 0; k < probeTimes.length; k++) {
            const at = probeTimes[k];
            if (at > start && at - 60 < finish)
              senderAir[k] += Math.min(finish, at) - Math.max(start, at - 60);
          }
        }
        const local = isolated ? Math.max(0, finish - Math.max(t, state.tail[i])) : add;
        credits[i] = Math.floor(local * 1000 + 1e-7);
        if (isolated) state.tail[i] = Math.max(state.tail[i], finish);
        channel[i] += Math.max(0, Math.min(end, finish) - Math.max(0, start));
        tail[i] = Math.max(tail[i], finish);
      }
      events.add(finish, (now) => {
        active.delete(frame);
        state.sent[from] += Math.floor(air * 1000 + 1e-7) * 0.001;
        if (!opaque) p.seen[from] = 2;
        // Diagnostics also need the strongest *inaudible* copy while
        // background frames need only the receivers above sensitivity.
        const full = !!p.details && !batch;
        const length = full ? n : audible.length;
        const originRepeat = !wave && p.tries > 1 && p.limit > 0;
        for (let j = 0; j < length; j++) {
          const i = full ? j : audible[j];
          const credit = credits[i] * 0.001;
          busy[i] += credit;
          buckets[bucket][i] += credit;
          if (c.rxRearm && receivedDuringBackoff(state, i, frame, now)) {
            if (now >= 0 && now < end) rxRearms++;
            // Invalidate the old timer before drawing the new delay. The
            // receive interrupt precedes application-level filtering.
            state.deadline[i] = Infinity;
            arm(i, now, state);
          }
          // A retransmission is the same application request. The intended
          // receiver can answer it again without a second app delivery.
          const echo = i === p.from && p.pending;

          const repeat = !wave && p.tries > 1 && (i === p.to || (originRepeat && relay[i]));
          if (i === from) continue;
          const seen = p.seen[i] === 2 && !echo && !repeat;
          const onlyTimer = seen && state.pending[i]?.size && !opaqueAt(p, i);
          if (!echo && i === p.from && !onlyTimer) continue;
          if (seen && !event && !onlyTimer) continue;
          const level = signal(frame, i);
          // A batch needs only the destination's decode and the ACK at
          // the sender. Branch ancestry is recorded for every relay.
          const status = batch && i !== p.to ? null : p.details?.[i];
          // Keep the strongest completed copy separate from the first one
          // decoded. A stronger relay can arrive after a successful decode.
          const strongest = status && (status.best === null || level > status.best);
          if (strongest) {
            if (Number.isFinite(level)) {
              status.best = level;
              status.via = from;
            }
            if (!p.seen[i]) {
              status.snapshot = scan;
              if (level < radio.threshold) status.reason = 'weak';
            }
          }
          if (seen && !onlyTimer) continue;
          if (level < radio.threshold) continue;
          // A prior eligible opaque decode in the FIFO makes the next copy
          // irrelevant to delivery and suppression. Its airtime still counts.
          if (
            !originRepeat &&
            p.opaqueStamps &&
            p.opaqueStamps[i] &&
            state.opaqueWrites[i] - p.opaqueStamps[i] < 32
          )
            continue;
          const recordMiss = strongest && !p.seen[i];
          let collided = false,
            blocker = -1,
            interference = -Infinity;
          for (const f of frame.others) {
            if (f.from === i) {
              collided = true;
              blocker = i;
              break;
            }
            const competing = signal(f, i);
            if (level - competing < captureDb) {
              collided = true;
              if (!recordMiss) break;
              if (competing > interference) {
                blocker = f.from;
                interference = competing;
              }
            }
          }
          if (collided) {
            if (recordMiss) {
              status.reason = blocker === i ? 'halfDuplex' : 'collision';
              status.blocker = blocker;
              status.interference = blocker === i ? null : interference;
            }
            if (!onlyTimer && load && now >= 0 && now < end && i < c.users)
              load.series[Math.floor(now)].collision++;
            continue;
          }
          if (echo) {
            if (p.routeInfo) p.routeInfo.echo = now - p.born;
            p.echo = now - p.born;
            retries.overheard(p, air, !opaqueAt(p, i));
            continue;
          }
          const first = p.seen[i] === 0;
          const unreadable = opaqueAt(p, i);
          if (!unreadable && state.pending[i]?.size) retries.extend(state.pending[i], air);
          if (onlyTimer) continue;
          if (p.receipt) {
            if (i === p.to) retries.stop(p.answered);
            continue;
          }
          if (repeat && !first && i === p.to) {
            // A direct duplicate gets a zero-hop response, not another
            // delivery to the application. Never acknowledge a receipt.
            if (p.pki) send(now, i, p.kind === 'probe' ? 'reply' : 'ack', ackFrame(), p.from, 0, p, true);
            else if ((p.answered || p.tracing) && !p.once)
              send(now, i, 'receipt', ackFrame(), p.from, 0, p, true);
            continue;
          }
          if (first) {
            // Keep the first successful physical decode, even for an encrypted
            // payload the receiver cannot read or a packet with no hops left.
            p.seen[i] = 1;
            if (p.parent) p.parent[i] = from;
            if (event && status && status.at == null) {
              event.received.push(i);
              status.receivedTx = txIndex;
              status.at = event.end;
              status.dbm = level;
              status.parent = from;
              status.snapshot = scan;
              status.reason = 'queued';
              if (status.blocker !== undefined) {
                delete status.blocker;
                delete status.interference;
              }
            }
            const intended = p.to >= 0 ? i === p.to : i < c.users && !unreadable;
            if (i < c.users) p.reached++;
            if (intended) p.hits++;
            if (p.message) {
              p.message.heard = p.reached;
              p.message.reached = p.hits;
            }
            if (p.born >= 0 && p.born < end) {
              if (p.kind === 'text') {
                if (intended) {
                  textHits++;
                  if (from >= c.users) campStats[from - c.users].first++;
                } else if (i >= c.users) campStats[i - c.users].received++;
              }
              if (p.kind === 'position' && !p.atBeacon && i >= c.users) {
                p.atBeacon = true;
                uplinkHits++;
                campFixes.add(p.from);
              }
            }
            // EF27 NextHopRouter::cancelRelayAnsweredBy. A readable ACK
            // identifies one specific queued request. Duplicated ACKs are
            // filtered before this step and cannot cancel a later request.
            if (p.answered && i !== p.to) cancel(p.answered, i, 'answered');
            if (p.to === i) {
              p.seen[i] = 2;
              if (status) status.reason = 'destination';
              if (p.answered) retries.stop(p.answered);
              const responseLimit = Math.min(c.hops, wave + 2);
              if (p.tracing) {
                if (p.kind === 'trace') {
                  const trace = {
                    forwardHops: wave,
                    negative: (branch?.negative ?? 0) + Number(level < radio.noise),
                    first: branch?.first ?? i,
                  };
                  send(
                    now,
                    i,
                    'traceReply',
                    traceFrame(true, wave, 0, trace.negative),
                    p.from,
                    responseLimit,
                    p,
                    false,
                    trace,
                  );
                } else {
                  const match = p.limit > 0 && hints.byte(from) === hints.byte(p.trace.first);
                  const proof = match
                    ? hints.learn(i, p.from, p.trace.first, now, audibleAt(now), 'trace')
                    : null;
                  traceResult =
                    proof?.via >= 0
                      ? 'Traceroute confirmed the first hop.'
                      : (proof?.reason ?? 'The return path did not verify the first hop.');
                  if (!wave) send(now, i, 'receipt', ackFrame(), p.from, 0, p, true);
                }
                continue;
              }
              if (p.kind === 'reply' || p.kind === 'ack') {
                const request = p.answered;
                if (p.kind === 'ack' && !request.confirmed && request.born >= 0 && request.born < end) ack++;
                if (!request.confirmed && routing) {
                  // The sender can observe a PKI echo but cannot add it to
                  // readable PacketHistory. A direct ACK is different.
                  const learned = !p.limit
                    ? { via: -1, reason: 'Zero-hop replies carry no relay ID.' }
                    : isTest(p) && routing === 'fresh'
                      ? { via: -1, reason: 'This test discards route evidence.' }
                      : hints.learn(i, p.from, from, now, audibleAt(now), wave ? 'relayedAck' : 'directAck');
                  if (request.routeInfo) {
                    request.routeInfo.learning = learned.reason;
                    request.routeInfo.learnedVia = learned.via;
                  }
                }
                request.confirmed = true;
                if (batch && p.kind === 'reply') {
                  // At the first received ACK the DM path and reply path
                  // are fixed. Later relays cannot change either outcome.
                  events.items.length = 0;
                  return;
                }
                if (request.message) request.message.confirmed = true;
                if (routing && !p.once && (!wave || via >= 0))
                  send(now, i, 'receipt', ackFrame(), p.from, 0, p, true);
              }
              if (p.kind === 'dm') {
                if (p.message) p.message.delivered = true;
                if (p.born >= 0 && p.born < end) {
                  dmHits++;
                  delays.push(now - p.born);
                }
              }
              if (p.pki)
                send(now, i, p.kind === 'probe' ? 'reply' : 'ack', ackFrame(), p.from, responseLimit, p);
              continue;
            }
            if (!relay[i]) {
              p.seen[i] = 2;
              if (status) status.reason = 'relayOff';
              continue;
            }
          }
          if (via >= 0 && hints.byte(via) !== hints.byte(i)) {
            if (first && status) status.reason = 'directed';
            continue;
          }
          let replaceHead = false;
          if (unreadable) {
            // Router::perhapsHandleReceived bypasses normal duplicate
            // cancellation for opaque frames. A final-hop RF decode does
            // not consume a slot or prevent a later eligible copy.
            if (wave >= p.limit) {
              if (first && status) status.reason = 'hopLimit';
              continue;
            }
            if (!claimOpaque(state.opaqueWrites, p.opaqueStamps, i) && !originRepeat) continue;
          } else if (!first && originRepeat) {
            if (state.queues[i].some((e) => e.p === p)) continue;
          } else if (!first) {
            const q = state.queues[i];
            const at = q.findIndex((entry) => entry.p === p);
            if (at < 0) continue;
            const queued = q[at];
            if (wave + 1 >= queued.wave) {
              if (cancelReadable(p.text, queued.dupes++, busy[i], state.sent[i], neighbours[i])) {
                // The duplicate that cancels a relay need not be its first
                // or strongest copy. Keep the exact event for inspection.
                if (status) status.cancelledByTx = txIndex;
                p.seen[i] = 2;
                cancel(p, i);
              }
              continue;
            }
            // A readable copy with more hops left replaces the queued copy.
            // Keep its actual branch separate from the first RF observation.
            replaceHead = at === 0;
            q.splice(at, 1);
          } else if (wave >= p.limit) {
            p.seen[i] = 2;
            if (status) status.reason = 'hopLimit';
            continue;
          }
          const snr = Math.trunc(clamp(level - radio.noise, -20, 10));
          const cw = 3 + Math.floor((snr + 20) / 6);
          const ancestry = event
            ? { from, dbm: level, tx: txIndex }
            : p.tracing
              ? {
                  first: branch?.first ?? i,
                  negative: (branch?.negative ?? p.trace?.negative ?? 0) + Number(level < radio.noise),
                }
              : null;
          if (status && status.tx < 0) status.reason = 'queued';
          enqueue(p, i, wave + 1, now, cw, ancestry, replaceHead);
        }
        // Redraw backoff after this frame has been credited and any decoded
        // duplicates have cancelled the corresponding queued transmissions.
        for (const id of frame.resume) {
          waiting[id] = 0;
          arm(id, now, state);
        }
        // A long surge can keep the channel continuously occupied. Other
        // frames still need this transmitter and its link matrix, but can
        // release chains of completed overlaps and deferrals immediately.
        if (creditPool.length < 32) {
          credits.fill(0);
          creditPool.push(credits);
        }
        frame.others.length = frame.resume.length = 0;
      });
    });
  }

  // Independent offered demand. Changing hop limit must not change who wants to text.
  function positionGate(id, change) {
    gated += change;
    if (gates) {
      gates[id].held += change;
      if (change > 0) gates[id].positions++;
    }
  }
  // EF27 TrafficManagementModule.cpp:1160 applies its six-hour duplicate
  // position filter only to well-known preset channels (Channels.cpp:527).
  // Neither forest-chat nor a private squad qualifies. Sender-side precision,
  // distance and interval gates still apply, as does packet-ID suppression.
  const gpsPhases = random(c.seed + 68311);
  const x1 = new Set(
    isolated ? [] : deviceOrder(c.users, c.seed).slice(0, Math.round((c.users * c.x1Share) / 100)),
  );
  for (let i = 0; !isolated && i < n; i++) {
    const periodic = (interval, f) => {
      for (let t = -60 + demand() * interval; t < end; t += interval) events.add(t, f);
    };
    if (i >= c.users) {
      // The camp control specifies an explicit offered interval, including stress cases.
      periodic(c.beaconInterval, (t) => {
        if (disabled.has(i)) return;
        if (busy[i] < 24) send(t, i, 'beacon', nodeInfoFrame('stationG3'));
        else if (gates && t >= 0) gates[i].nodeInfo++;
      });
      continue;
    }
    demand(); // Keep the historical demand phases after removing the ESP32 mix.
    const cap = 120; // Both modeled cards have the nRF52840 hot node store.
    const heard = neighbours[i];
    const scale =
      1 + (Math.max(0, Math.min(cap, heard) - 40) * 2 ** radio.sf) / (radio.khz * (c.eventMode ? 25 : 100));
    const squad = demand() < 0.65;
    // Consume the same phases with the GPS or telemetry disabled. The
    // choice of offered texts and senders stays fixed across comparisons.
    const primaryPhase = demand(),
      copyPhase = demand(),
      tickPhase = demand() * 5;
    const gpsSeconds = c.gpsSeconds ?? 120;
    const firstFix = gpsPhases() * gpsSeconds;
    if (gpsSeconds > 0) {
      const clock = positionClock(c, {
        squad,
        scale,
        primaryPhase,
        copyPhase,
        initial: scans[0].nodes[i],
        send: (t, kind) => {
          // EF27 PositionModule.cpp:439–465,498–500. A fresh primary
          // supersedes its own unsent predecessor. A coarse secondary
          // saves and restores the primary ID. Relays remain independent.
          if (!squad || kind === 'privateFix') {
            const stale = shared.queues[i].find((e) => !e.wave && e.p.from === i && e.p.kind === kind);
            if (stale) {
              cancel(stale.p, i);
              if (t >= 0 && t < end) stalePositions++;
            }
          }
          return send(t, i, kind, positionBytes) !== false;
        },
        gate: (change) => positionGate(i, change),
      });
      // No stage movement before t=0. The independent GPS clock samples
      // the interpolated route, then the radio retains that fix between polls.
      const fix = (t) => {
        const minute = t / 60,
          j = Math.min(Math.floor(minute), scans.length - 1);
        const a = scans[j].nodes[i],
          b = scans[Math.min(j + 1, scans.length - 1)].nodes[i];
        clock.fix(
          t,
          a === b ? a : { x: a.x + (b.x - a.x) * (minute - j), y: a.y + (b.y - a.y) * (minute - j) },
        );
        if (t + gpsSeconds < end) events.add(t + gpsSeconds, fix);
      };
      if (scans.length > 1 && firstFix < end) events.add(firstFix, fix);
      // Keep just the next poll in the heap. All polls of this clock
      // originally occupied one contiguous block in the insertion order.
      // Preserve its place on exact ties, even with a packet at that time.
      const order = events.order++;
      const poll = (now) => {
        clock.tick(now, busy[i]);
        if (now + 5 < end) events.add(now + 5, poll, false, order);
      };
      events.add(-60 + tickPhase, poll, false, order);
    }
    // EF27 configures an interval but mesh telemetry is opt-in. A blocked
    // report stays due at the next 60 s DeviceTelemetry::runOnce() poll.
    const telemetry = (t) => {
      if (!c.deviceTelemetry) return;
      if (busy[i] < 15) send(t, i, 'telemetry', telemetryFrame());
      else {
        if (gates && t >= 0) gates[i].telemetry++;
        if (t + 60 < end) events.add(t + 60, telemetry);
      }
    };
    periodic(1800 * scale, telemetry);
    // Normal handheld NodeInfo polls every 3 h with a congestion-scaled
    // 30 min minimum since the last send. Assume steady prior operation
    // without ad-hoc replies. NodeInfoModule.cpp:154–175,244–254.
    periodic(10800 * Math.ceil((1800 * scale) / 10800), (t) => {
      if (busy[i] < 24) send(t, i, 'nodeinfo', nodeInfoFrame(x1.has(i) ? 'x1' : 't1000e'));
      else if (gates && t >= 0) gates[i].nodeInfo++;
    });
    const rate = ((0.4 + (squad ? 0.4 : 0)) * c.traffic) / 3600;
    if (rate === 0) continue;
    for (let t = -60 - Math.log(1 - texts()) / rate; t < end; t -= Math.log(1 - texts()) / rate) {
      const { kind, size } = routineMessage(c, squad, texts(), lengths);
      const to = peer(c.users, i, texts(), c.mixedTraffic && squad ? keys.squads[i].ids : null);
      events.add(t, (now) => send(now, i, kind, size, kind === 'dm' ? to : -1));
    }
  }
  // One set ends while the other audiences stay. Keep these extra messages
  // independent of both the ordinary background and the all-stage stress test.
  if (!isolated && c.move && c.departureShare) {
    const randomize = random(c.seed + 70031);
    const leaving = scans[0].nodes.flatMap((p, i) => (p.group === 0 && !p.moved && i !== source ? [i] : []));
    const count = Math.round((leaving.length * c.departureShare) / 100);
    for (let i = 0; i < count; i++) {
      const j = i + Math.floor(randomize() * (leaving.length - i));
      [leaving[i], leaving[j]] = [leaving[j], leaving[i]];
      events.add(randomize() * 60, (now) =>
        send(now, leaving[i], c.mixedTraffic ? 'group' : 'text', c.packetSize),
      );
    }
  }
  // A synchronized post-set meetup. Keep this demand independent of the
  // background text process, contention RNG and radio preset. A single
  // departure story can place it at the start of the walk instead of 2:00.
  if (!isolated && c.burst) {
    const spread = random(c.seed + 9973),
      burstStart = c.burstStart ?? 120,
      ids = Array.from({ length: c.users }, (_, i) => i);
    for (let j = 0; j < Math.round((c.users * c.burst) / 100); j++) {
      const k = j + Math.floor(spread() * (ids.length - j));
      [ids[k], ids[j]] = [ids[j], ids[k]];
      const at = burstStart + spread() * (c.burstWindow ?? 5);
      if (!(at >= 0 && at < end)) continue;
      events.add(at, (now) => {
        if (load) load.series[Math.floor(now)].burst++;
        const message = send(now, ids[j], c.mixedTraffic ? 'group' : 'text', c.packetSize);
        if (message) message.burst = true;
      });
    }
  }
  if (routing === 'trace' && dmProbe && !c.omitProbes) {
    traceResult = 'No verified traceroute response before this send.';
    events.add(-50, (t) => send(t, source, 'trace', traceFrame(false, 0), friend));
  }
  for (const t of probeTimes)
    events.add(t, (now) => send(now, source, 'probe', probeSize(c, dmProbe), dmProbe ? friend : -1));
  events.run(drainEnd); // airtime and battery remain clipped to the scoring window
  if (batch) {
    const [p] = probes;
    const trial = { events: p.events, forward: p.details, backward: p.reply?.details };
    const rx = p.details[friend];
    // Only audible receivers were visited above. If no completed copy
    // was strong enough, the full diagnostic loop reports a weak signal.
    return {
      route: receptionPath(trial, friend),
      reply: receptionPath(trial, source, true),
      originAttempts: p.tries,
      reason: rx.reason === 'unsent' && p.tries ? 'weak' : rx.reason,
    };
  }
  // A queued relay, reply or scheduled retry leaves its parent trial open
  // even when the last observed send completed before the cutoff. A timer
  // with no retries left can only expire, so that alone does not count.
  // Continue to count unsent origin requests independently of relay copies.
  let unsent = 0;
  for (const { queues, pending } of channels) {
    for (const q of queues)
      for (const { wave, p } of q) {
        if (p.root) p.root.truncated = true;
        if (!wave && p.born >= 0 && p.born < end) unsent++;
      }
    for (const entries of pending) {
      if (!entries?.size) continue;
      for (const p of entries) if (p.root && p.remaining > 0) p.root.truncated = true;
    }
  }

  const receivers = c.users - Number(source < c.users);
  const reach = new Uint8Array(n);
  for (const p of probes) for (let i = 0; i < n; i++) if (i !== source && p.seen[i]) reach[i]++;
  const mean = probes.length ? probes.reduce((s, p) => s + p.reached, 0) / probes.length : 0;
  // A queued message can cross several walking waypoints before it goes
  // on air. Use the same coordinates that supplied that first link budget.
  function distanceAtSend(first) {
    if (!first || friend < 0) return undefined;
    const { nodes } = scans[first.snapshot];
    return distance(nodes[source], nodes[friend]);
  }
  const trials = probes.map((p, i) => ({
    at: p.born,
    senderBusy: senderAir ? clamp((senderAir[i] * 100) / 60, 0, 100) : null,
    busyDeferrals: p.busyDeferrals,
    routing: p.routeInfo,
    echo: p.echo ?? null,
    originAttempts: p.tries,
    broadcastAck: !!(c.broadcastAck && !p.pki),
    trace: p.trace,
    events: p.events,
    end: p.events.reduce((last, e) => Math.max(last, e.end), 0),
    truncated: !!p.truncated,
    // Last observed TX end can precede the cutoff (queued) or exceed it
    // (in flight). Report the actual observation limit on the same clock.
    observationEnd: p.truncated ? drainEnd - p.born : undefined,
    distanceAtSend: distanceAtSend(p.events[0]),
    forward: p.details,
    backward: p.reply?.details ?? null,
    parent: p.parent,
    heard: p.reached,
    messageHits: p.hits,
    messageTargets: p.targets,
    snapshot: p.events[0]?.snapshot ?? snapshot(p.born),
  }));
  if (ambient) {
    const trial = trials[0];
    // A queued request can spend the entire observation waiting without
    // ever getting on air. Other radios keep using the channel meanwhile.
    const until = trial.at + (trial.observationEnd ?? trial.end);
    while (ambient.length && ambient.at(-1).t >= until) ambient.pop();
  }
  for (const trial of trials) {
    trial.route = receptionPath(trial, friend);
    trial.reply = receptionPath(trial, source, true);
  }
  const delivered = trials.filter((p) => p.route.length).length,
    confirmed = trials.filter((p) => p.reply.length).length;
  // Prefer a received example for route inspection when any succeeded. Retain
  // the misses as selectable examples, including probes that never went on air.
  const pool = trials.filter((p) => p.trace.length && (!delivered || p.route.length));
  const example = pool.length
    ? trials.indexOf(
        pool.reduce((best, p) => (Math.abs(p.heard - mean) < Math.abs(best.heard - mean) ? p : best)),
      )
    : probes.length
      ? 0
      : -1;
  const sample = probes[example];
  const percentile = (a, q) => a[Math.floor((a.length - 1) * q)];
  const pct = (a, b) => (b ? (100 * a) / b : null);
  const utilization = Array.from(channel.slice(0, c.users), (v) => (v * 100) / end).sort((a, b) => a - b);
  return {
    load: load
      ? {
          ...load.finish(),
          gates,
          messages,
          ...(ambient && { ambient }),
          ...(health && { health: health.data }),
        }
      : undefined,
    ...(c.rxRearm && { rxRearms }),
    ...(isolated && {
      isolatedOverlap: trials.some((p, i) => i + 1 < trials.length && p.at + p.end > trials[i + 1].at),
    }),
    campStats: campStats.map((stats, i) => ({ ...stats, txSeconds: txTime[c.users + i] })),
    queueDrops,
    sourceDrops,
    unsent,
    reach,
    delivered,
    confirmed,
    trials,
    example,
    probes: probes.length,
    trace: sample?.trace ?? [],
    parent: sample?.parent ?? new Int32Array(n).fill(-1),
    exampleAt: sample?.born ?? null,
    mesh: probes.length ? pct(mean, receivers) : null,
    text: pct(textHits, textPairs),
    positions: pct(uplinkHits, uplink),
    onAirPos,
    positionStartsInWindow,
    stalePositions,
    publicQueued: uplink,
    publicOrigins: fixes.size,
    heardOrigins: campFixes.size,
    dm,
    dmHits,
    ack,
    delays,
    attempts,
    relays,
    deferrals,
    offeredPos: sentPos + gated,
    sentPos,
    gated,
    counts,
    busy: percentile(utilization, 0.5),
    busy95: percentile(utilization, 0.95),
    ...fleet(c, txTime, end),
  };
}
