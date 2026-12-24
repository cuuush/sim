import { loadMonitor } from './load.mjs';
import { listeners } from './monitors.mjs';
import { fleet } from './energy.mjs';
import { positionFrame, ackFrame, probeSize } from './frames.mjs';
// A time-ordered, co-channel packet model. The same engine runs in the worker and Node.
import { modem, txPower } from './rf.mjs';
import { cell, smartDistance } from './position.mjs';
import { random, clamp } from './scene.mjs';

const reasons = {
  source: 'This radio sent the original packet.',
  forwarded: 'This radio decoded and relayed the packet.',
  destination: 'The addressed radio decoded the packet.',
  suppressed: 'Another copy arrived before this radio could relay, cancelling its queued copy.',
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
function diagnostics(n, source) {
  return Array.from({ length: n }, (_, id) => ({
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

// EF27 AirTime::Windows::syncNow ages the counter before a read or write.
// A synchronized burst can land exactly on a ten-second bucket boundary.
const earlier = (a, b) => a.t < b.t || (a.t === b.t && a.rollover && !b.rollover);

class Events {
  items = [];
  add(t, f, rollover = false) {
    const a = this.items,
      event = { t, f, rollover };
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
  if (!c.omitProbes && (friend === source || (dmProbe && friend < 0)))
    throw Error('Choose a different recipient');
  const radio = modem(c),
    n = scans[0].nodes.length,
    end = 240;
  const demand = random(c.seed + 803),
    roles = random(c.seed + 15),
    texts = random(c.seed + 301);
  const load = monitor ? loadMonitor(c.users, end, listeners(c, scans, radio.threshold)) : null;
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
      queues: Array.from({ length: n }, () => []),
      token: new Uint32Array(n),
      waiting: new Uint8Array(n),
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
  const campStats = Array.from({ length: n - c.users }, () => ({ received: 0, forwarded: 0, first: 0 }));
  const capable = (frame, i) => frame.from === i || signal(frame, i) >= radio.threshold;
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

  function send(t, from, kind, size, to = -1, limit = c.hops, requestTime = t, replyTo = null) {
    const p = {
      channel: replyTo?.channel ?? (isolated && probes.length ? createChannel() : shared),
      born: t,
      requestTime,
      from,
      kind,
      to,
      limit,
      air: radio.air(size),
      seen: new Uint8Array(n),
      parent: new Int32Array(n).fill(-1),
      reached: 0,
      atBeacon: false,
    };
    p.seen[from] = 2;
    if (kind === 'probe') {
      p.trace = [];
      p.events = [];
      probes.push(p);
    }
    // Retain the first decoded parent for each hop, separate from duplicate suppression.
    if (kind === 'probe' || replyTo) {
      p.legs = [];
      p.details = diagnostics(n, from);
      p.replyTo = replyTo;
      if (replyTo) replyTo.reply = p;
    }
    if (t >= 0 && t < end) {
      load?.offered(t, kind, p.air);
      // Keep a request cohort separate from the timestamped on-air chart.
      // Requests can still be waiting after the four-minute chart ends.
      if (messages && (kind === 'text' || kind === 'dm')) {
        p.message = { kind, from, to, born: t, burst: false, start: null, reached: 0 };
        if (kind === 'dm') p.message.delivered = false;
        messages.push(p.message);
      }
      counts[kind] = (counts[kind] || 0) + 1;
      if (kind === 'text') textPairs += c.users - 1;
      if (kind === 'position' || kind === 'privateFix') sentPos++;
      if (kind === 'position') {
        uplink++;
        fixes.add(from);
      }
      if (kind === 'dm') dm++;
    }
    enqueue(p, from, 0, t);
    return p.message;
  }
  // One priority queue and one active TX timer per physical radio. Stale
  // timers are harmless when a duplicate or a higher priority arrival wins.
  // EF27's LR11x0 and LR20x0 drivers leave the oscillator running in
  // standby. Budget CAD here, with no invented per-card cold start.
  const startDelay = 4.5 * radio.symbol;
  const positionBytes = positionFrame(c.positionProfile);
  const priority = {
    reply: 5,
    ack: 5,
    probe: 4,
    dm: 4,
    text: 4,
    position: 3,
    privateFix: 3,
    beacon: 2,
    nodeinfo: 2,
    telemetry: 1,
  };
  let queueDrops = 0,
    sourceDrops = 0;
  function enqueue(p, from, wave, now, cw = 0) {
    const q = p.channel.queues[from],
      rank = 2 * priority[p.kind] + Number(wave > 0);
    const head = q[0];
    if (q.length === 16) {
      // The relay tie-breaker affects ordering only. MeshPacketQueue
      // permits replacing a normal packet only at strictly higher priority.
      const evict = priority[p.kind] > priority[q[15].p.kind];
      const dropped = evict ? q.pop().p : p;
      if (dropped.details) dropped.details[from].reason = evict ? 'evicted' : 'rejected';
      if (dropped.born >= 0 && dropped.born < end) {
        queueDrops++;
        if (dropped.from === from) {
          sourceDrops++;
          if (dropped.message && dropped.message.start == null) dropped.message.dropped = true;
        }
      }
      if (!evict) return;
    }
    let at = q.length;
    while (at > 0 && rank > q[at - 1].rank) at--;
    q.splice(at, 0, { p, wave, rank, cw });
    if (q[0] !== head) arm(from, now, p.channel);
  }
  function cancel(p, from, now) {
    const q = p.channel.queues[from];
    const at = q.findIndex((e) => e.p === p);
    if (at < 0) return;
    if (p.details) p.details[from].reason = 'suppressed';
    q.splice(at, 1);
    if (at === 0) arm(from, now, p.channel);
  }
  function arm(from, now, state) {
    const { token, queues, waiting, slots, active, busy, buckets } = state;
    const ticket = ++token[from],
      q = queues[from];
    if (waiting[from] || !q.length) return;
    const { p, wave, cw } = q[0];
    const backoff =
      radio.slot * (wave ? 16 + slots(cw) : slots(3 + Math.floor(5 * clamp(busy[from] / 60, 0, 1))));
    const when = now + backoff + startDelay;
    events.add(when, (t) => {
      if (token[from] !== ticket) return;
      let wait = null;
      for (const f of active) {
        if (f.end > t && (!wait || f.end > wait.end) && t - f.t >= 4.5 * radio.symbol && capable(f, from))
          wait = f;
      }
      if (wait) {
        if (t >= 0 && t < end) {
          deferrals++;
          if (load) load.series[Math.floor(t)].deferred++;
        }
        waiting[from] = 1;
        wait.resume.push(from);
        return;
      }
      q.shift();
      waiting[from] = 1;
      const credits = new Uint16Array(n);
      const finish = t + p.air,
        scan = snapshot(t),
        frame = { t, from, wave, end: finish, loss: scans[scan].loss, others: [], resume: [from] };
      if (!wave && p.born >= 0 && p.born < end && (p.kind === 'position' || p.kind === 'privateFix')) {
        // The request cohort drains to 5:00. Only the first four minutes
        // belong to the live observation window.
        onAirPos++;
        if (t < end) positionStartsInWindow++;
      }
      let event;
      if (p.details) {
        const root = p.replyTo || p;
        const tx = { from, wave, t: t - root.born, parent: p.parent[from], reply: !!p.replyTo };
        event = { ...tx, end: finish - root.born, received: [], snapshot: scan };
        const sender = p.details[from];
        sender.tx = root.events.length;
        sender.reason = wave ? 'forwarded' : 'source';
        root.trace.push(tx);
        root.events.push(event);
        // A frame may start before the drain deadline and finish after it.
        if (!wave && finish > drainEnd)
          for (const status of p.details) if (status.reason === 'unsent') status.reason = 'cutoff';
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
      load?.start(t, finish, wave, p.born, from, p.kind, scan);
      if (!wave && p.message) p.message.start = t;
      if (from >= c.users && p.kind === 'text' && p.born >= 0 && p.born < end)
        campStats[from - c.users].forwarded++;
      txTime[from] += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
      for (let i = 0; i < n; i++) {
        if (!capable(frame, i)) continue;
        const start = Math.max(tail[i], t),
          add = Math.max(0, finish - start);
        if (load && add > 0) load.occupancy(i, start, finish);
        const local = isolated ? Math.max(0, finish - Math.max(t, state.tail[i])) : add;
        credits[i] = Math.floor(local * 1000 + 1e-7);
        if (isolated) state.tail[i] = Math.max(state.tail[i], finish);
        channel[i] += Math.max(0, Math.min(end, finish) - Math.max(0, start));
        tail[i] = Math.max(tail[i], finish);
      }
      events.add(finish, (now) => {
        active.delete(frame);
        for (let i = 0; i < n; i++) {
          const credit = credits[i] * 0.001;
          busy[i] += credit;
          buckets[bucket][i] += credit;
          if (i === from || i === p.from || (!event && p.seen[i] === 2)) continue;
          const level = signal(frame, i);
          const status = p.details?.[i];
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
          if (p.seen[i] === 2) continue;
          if (level < radio.threshold) continue;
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
            if (level - competing < 6) {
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
            if (load && now >= 0 && now < end && i < c.users) load.series[Math.floor(now)].collision++;
            continue;
          }
          if (p.seen[i]) {
            p.seen[i] = 2;
            cancel(p, i, now);
            continue;
          }
          p.seen[i] = 1;
          p.parent[i] = from;
          if (event) {
            event.received.push(i);
            p.legs[i] = { from, to: i, dbm: level, t: event.end };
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
          if (i < c.users) p.reached++;
          if (p.message) p.message.reached = p.reached;
          if (p.born >= 0 && p.born < end) {
            if (p.kind === 'text') {
              if (i < c.users) {
                textHits++;
                if (from >= c.users) campStats[from - c.users].first++;
              } else campStats[i - c.users].received++;
            }
            if (p.kind === 'position' && !p.atBeacon && i >= c.users) {
              p.atBeacon = true;
              uplinkHits++;
              campFixes.add(p.from);
            }
          }
          if (p.to === i) {
            if (status) status.reason = 'destination';
            if (p.kind === 'probe') {
              send(now, i, 'reply', ackFrame(), p.from, Math.min(c.hops, wave + 2), p.born, p);
            }
            if (p.kind === 'ack' && p.requestTime >= 0 && p.requestTime < end) ack++;
            if (p.kind === 'dm') {
              if (p.message) p.message.delivered = true;
              if (p.born >= 0 && p.born < end) {
                dmHits++;
                delays.push(now - p.born);
              }
              send(now, i, 'ack', ackFrame(), p.from, Math.min(c.hops, wave + 2), p.born);
            }
            continue;
          }
          if (wave >= p.limit || !relay[i]) {
            if (status) status.reason = wave >= p.limit ? 'hopLimit' : 'relayOff';
            continue;
          }
          const snr = Math.trunc(clamp(level - radio.noise, -20, 10));
          const cw = 3 + Math.floor((snr + 20) / 6);
          enqueue(p, i, wave + 1, now, cw);
        }
        // Redraw backoff after this frame has been credited and any decoded
        // duplicates have cancelled the corresponding queued transmissions.
        for (const id of frame.resume) {
          waiting[id] = 0;
          arm(id, now, state);
        }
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
  for (let i = 0; !isolated && i < n; i++) {
    const periodic = (interval, f) => {
      for (let t = -60 + demand() * interval; t < end; t += interval) events.add(t, f);
    };
    if (i >= c.users) {
      periodic(c.beaconInterval, (t) => {
        if (disabled.has(i)) return;
        if (busy[i] < 24) send(t, i, 'beacon', 92);
        else if (gates && t >= 0) gates[i].nodeInfo++;
      });
      continue;
    }
    demand(); // Keep the historical demand phases after removing the ESP32 mix.
    const cap = 120; // Both modeled cards have the nRF52840 hot node store.
    let heard = 0;
    for (let j = 0; j < n; j++) if (powers[j] - scans[0].loss[i * n + j] >= radio.threshold) heard++;
    const scale =
      1 + (Math.max(0, Math.min(cap, heard) - 40) * 2 ** radio.sf) / (radio.khz * (c.eventMode ? 25 : 100));
    const squad = demand() < 0.65;
    // The firmware checks for movement and due positions independently of
    // packet reception. A closed gate holds one request until a later tick.
    const interval = 900 * scale,
      initial = squad ? interval : Math.max(21960, interval);
    let lastPrimary = -60 - demand() * initial,
      lastCopy = -60 - demand() * c.keepalive;
    let last = scans[0].nodes[i],
      copy = last;
    let held = false,
      heldCopy = false;
    // EF27 PositionModule.h enforces a five-minute minimum in event mode.
    const minimum = c.eventMode ? Math.max(300, c.smartTime) : c.smartTime;
    const positionTick = (t) => {
      const minute = Math.max(0, t / 60);
      const j = Math.min(Math.floor(minute), scans.length - 1);
      const a = scans[j].nodes[i],
        b = scans[Math.min(j + 1, scans.length - 1)].nodes[i];
      const pos = a === b ? a : { x: a.x + (b.x - a.x) * (minute - j), y: a.y + (b.y - a.y) * (minute - j) };
      const moving = scans.length > 1 && smartDistance(pos, last, squad) >= c.smartDistance;
      // The coarse primary channel loses its stationary floor upon a cell change.
      const due = !squad && cell(pos) === cell(last) ? Math.max(21960, interval) : interval;
      if (held || t - lastPrimary >= due || (moving && t - lastPrimary >= minimum)) {
        if (busy[i] >= 15) {
          if (!held && t >= 0) positionGate(i, 1);
          held = true;
        } else {
          if (held && t >= 0) positionGate(i, -1);
          held = false;
          last = pos;
          lastPrimary = t;
          send(t, i, squad ? 'privateFix' : 'position', positionBytes);
        }
      }
      if (
        squad &&
        t - lastCopy >= 900 &&
        (heldCopy || t - lastCopy >= c.keepalive || cell(pos) !== cell(copy))
      ) {
        if (busy[i] >= 15) {
          if (!heldCopy && t >= 0) positionGate(i, 1);
          heldCopy = true;
        } else {
          if (heldCopy && t >= 0) positionGate(i, -1);
          heldCopy = false;
          copy = pos;
          lastCopy = t;
          send(t, i, 'position', positionBytes);
        }
      }
    };
    const phase = demand() * 5;
    for (let t = -60 + phase; t < end; t += 5)
      events.add(t, (now) => {
        if (now >= 0 && now < 5) {
          if (held) positionGate(i, 1);
          if (heldCopy) positionGate(i, 1);
        }
        positionTick(now);
      });
    periodic(1800 * scale, (t) => {
      if (busy[i] < 15) send(t, i, 'telemetry', 50);
      else if (gates && t >= 0) gates[i].telemetry++;
    });
    periodic(10800, (t) => {
      if (busy[i] < 24) send(t, i, 'nodeinfo', 92);
      else if (gates && t >= 0) gates[i].nodeInfo++;
    });
    const rate = ((0.4 + (squad ? 0.4 : 0)) * c.traffic) / 3600;
    if (rate === 0) continue;
    for (let t = -60 - Math.log(1 - texts()) / rate; t < end; t -= Math.log(1 - texts()) / rate) {
      const isDM = texts() < 0.15 / (squad ? 0.8 : 0.4);
      const to = (i + 1 + Math.floor(texts() * (c.users - 1))) % c.users;
      events.add(t, (now) =>
        send(now, i, isDM ? 'dm' : 'text', c.packetSize + (isDM ? 12 : 0), isDM ? to : -1),
      );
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
      events.add(randomize() * 60, (now) => send(now, leaving[i], 'text', c.packetSize));
    }
  }
  // A synchronized post-set meetup. Keep this demand independent of the
  // background text process, contention RNG and radio preset.
  if (!isolated && c.burst) {
    const spread = random(c.seed + 9973),
      ids = Array.from({ length: c.users }, (_, i) => i);
    for (let j = 0; j < Math.round((c.users * c.burst) / 100); j++) {
      const k = j + Math.floor(spread() * (ids.length - j));
      [ids[k], ids[j]] = [ids[j], ids[k]];
      events.add(120 + spread() * (c.burstWindow ?? 5), (now) => {
        if (now >= end) return;
        if (load) load.series[Math.floor(now)].burst++;
        const message = send(now, ids[j], 'text', c.packetSize);
        if (message) message.burst = true;
      });
    }
  }
  for (let t = 10; !c.omitProbes && t < end; t += 30)
    events.add(t, (now) => send(now, source, 'probe', probeSize(c, dmProbe), dmProbe ? friend : -1));
  events.run(drainEnd); // airtime and battery remain clipped to the scoring window
  // Count original requests still queued across all radios at cutoff.
  // A pending relay is not an additional unsent user message.
  let unsent = 0;
  for (const { queues } of channels)
    for (const q of queues)
      for (const { wave, p } of q) {
        if (!wave && p.born >= 0 && p.born < end) unsent++;
      }

  const receivers = c.users - Number(source < c.users);
  const reach = new Uint8Array(n);
  for (const p of probes) for (let i = 0; i < n; i++) if (i !== source && p.seen[i]) reach[i]++;
  const mean = probes.length ? probes.reduce((s, p) => s + p.reached, 0) / probes.length : 0;
  function route(p, dest) {
    const legs = [];
    if (!p || dest < 0 || !p.seen[dest]) return legs;
    for (let i = dest; i !== p.from; i = p.parent[i]) legs.push(p.legs[i]);
    return legs.reverse();
  }
  const trials = probes.map((p) => ({
    at: p.born,
    trace: p.trace,
    events: p.events,
    end: p.events.reduce((last, e) => Math.max(last, e.end), 0),
    forward: p.details,
    backward: p.reply?.details ?? null,
    parent: p.parent,
    heard: p.reached,
    snapshot: snapshot(p.born + (p.trace[0]?.t ?? 0)),
    route: route(p, friend),
    reply: route(p.reply, source),
  }));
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
    load: load ? { ...load.finish(), gates, messages } : undefined,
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
