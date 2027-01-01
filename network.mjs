import { Events } from './events.mjs';
import { festivalReport } from './festival-walk.mjs';
import { checkInGrace, checkInOutcome, resetCheckIn } from './meetup-plan.mjs';
import { linkTime, movingLinks } from './moving-links.mjs';
import { marginCode } from './pulse.mjs';
import { wearerAt, isSetMotion, isFestivalWalk, radioMovement, festivalItineraries, festivalMeetupArrivals } from './set-motion.mjs';
import { logSurvival } from './poisson.mjs';
import { localObserver } from './local-observer.mjs';
import { reliability } from './reliability.mjs';
import { nextHops } from './next-hop.mjs';
import { traceFrame } from './trace-frame.mjs';
import { loadMonitor } from './load.mjs';
import { broadcastStudy } from './ef-experiment.mjs';
import { listenerMeter, streamMeter } from './stream-meter.mjs';
import { queueCapacity, queueHealth } from './health.mjs';
import { listeners } from './monitors.mjs';
import { fleet } from './energy.mjs';
import { receivers as receiverFleet } from './receivers.mjs';
import { decoder, receptionFailure, radioReadout } from './reception.mjs';
import { channelKeys, claimOpaque, opaqueHistorySize, readableHistory, packetPriority, cancelReadable, receptionPath, trialEnd } from './forwarding.mjs';
import { positionFrame, ackFrame, probeSize, nodeInfoFrame, telemetryFrame } from './frames.mjs';
// A time-ordered, co-channel packet model. The same engine runs in the worker and Node.
import { deviceMeters, uptimeOffsets, telemetryPoll } from './radio-time.mjs';
import { createHopScaling } from './adaptive-hops.mjs';
import { modem, shadowSlots, txPower } from './rf.mjs';
import { positionClock } from './position.mjs';
import { positionFingerprint, publicPositionHistory } from './position-history.mjs';
import { buildOf, intervalScale } from './firmware.mjs';
import { hourlyTexts, routineMessage, peer, plannedAnswer, routineShares, messageRate, maxHourly, kinds } from './traffic-mix.mjs';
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
  collision: 'The strongest copy could not overcome the combined interference.',
  locked: 'The receiver was already synchronized to a different packet.',
  halfDuplex: 'This radio was transmitting when the strongest usable copy arrived.',
  queued: 'The packet was still in this radio’s queue at the end of the run.',
  rejected: 'The transmit queue was full and had no lower priority packet to replace.',
  phoneLimited: 'The radio rejected a second text from this phone within two seconds, before it entered the transmit queue.',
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
    bestTx: -1,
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

// MurmurHash3 fmix32. Mix the draw number separately from the radio key
// so nearby seeds or IDs do not produce shifted copies of the same stream.
function mix32(x) {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return x ^ (x >>> 16);
}
function backoffSlots(seed, channel, ids) {
  if (!ids) {
    // Preserve the shared draw order used in published experiments.
    const rng = random(seed + 501 + channel * 14971);
    return (_, cw) => Math.floor(rng() * 2 ** cw);
  }
  // All traffic on one radio uses the same counter. A disconnected
  // beacon can never consume the next draw of a different transmitter.
  const key = mix32(seed ^ 0x53ac97e5) ^ mix32(channel + 1);
  const keys = Int32Array.from(ids, id => mix32(key ^ Math.imul(id + 1, 0x9e3779b9)));
  const draws = new Uint32Array(ids.length);
  return (from, cw) => mix32(keys[from] ^ mix32(++draws[from])) >>> (32 - cw);
}

// Warm up for one minute. Score the requested window, allowing the final flood to drain.
// scans[0] is the starting matrix, subsequent scans are at one-minute waypoints.
export function simulate(
  c,
  scans,
  source = 0,
  friend = -1,
  dmProbe = false,
  monitor = false,
  isolated = false,
  progress = null,
  motionClock = null,
) {
  return run(c, scans, source, friend, dmProbe, monitor, isolated, null, null, false, progress, null, null, motionClock);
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

// The offline audit accepts additional controls unavailable to the UI.
export function auditLoad(c, scans, audit, sender = null) {
  const groupSource = sender ?? audit.groupSource ?? 0;
  if (!Number.isInteger(groupSource) || groupSource < 0 || groupSource >= scans[0].nodes.length)
    throw Error('Invalid group sender');
  // One selected broadcast may be injected into a controlled background.
  // A cutoff on new routine demand never discards a queued packet, ACK
  // or retry, and is unavailable on the normal simulator and live paths.
  if (sender != null && (!Number.isFinite(c.probeAt) || c.probeAt < 0 || c.probeAt >= 240 ||
      c.burst || c.move || c.timedStudy)) throw Error('Use one stationary broadcast with routine demand');
  if (audit.stopDemandAt != null && (sender == null || !Number.isFinite(audit.stopDemandAt) ||
      audit.stopDemandAt < c.probeAt)) throw Error('Stop routine demand at or after the selected request');
  if (audit.historySize != null && (!Number.isSafeInteger(audit.historySize) || audit.historySize < 1))
    throw Error('Invalid history size');
  // EF27's AdminModule.cpp:977–983 maps ROUTER_LATE back to CLIENT.
  if (audit.lateCamp && c.firmware !== 'stock') throw Error('Late camp relays require stock firmware');
  // For offline LOCAL_ONLY sensitivity only. NodeDB identity knowledge
  // isn't modeled, so require an explicit assumption for opaque unicasts.
  if (audit.localOnly && (audit.localOnly.length !== c.users || typeof audit.knownPeer !== 'boolean'))
    throw Error('Select handhelds and state the DM endpoint knowledge assumption');
  audit.cancelled = 0;
  audit.relayKinds = {};
  audit.opaqueKinds = {};
  audit.kept = 0;
  audit.credited = {};
  audit.creditedRelay = 0;
  audit.creditedOpaque = 0;
  audit.offered = { public: 0, group: 0, dm: 0 };
  audit.readings = Array.from({ length: c.users }, () => []);
  audit.radios = scans[0].nodes.map(() => ({
    good: 0,
    bad: 0,
    duplicate: 0,
    firstByKind: {},
    opaqueFirst: 0,
    opaqueRepeats: 0,
    readableRepeats: 0,
    tx: 0,
    relays: 0,
    cancelled: 0,
    positionCancelled: 0,
    airtime: 0,
    txSeconds: 0,
    publicTexts: 0,
    channelTexts: 0,
    allTexts: 0,
  }));
  return run({ ...c, omitProbes: sender == null }, scans, groupSource, -1, false, true, false, null, audit);
}

// A single event heap survives all pulls. Only completed seconds leave the
// worker. No repeated warm-up, queue drain, RNG reset or artificial probes.
export function openNetwork(c, scans, source = 0, friend = -1, dm = false) {
  if (source === friend || (dm && friend < 0)) throw Error('Choose a different recipient');
  return run(
    { ...c, omitProbes: true, collectText: true },
    scans,
    source,
    friend,
    dm,
    true,
    false,
    null,
    null,
    true,
  );
}

// The live heap contains timers and closures. Replaying its seed and applied
// inputs in the map worker gives us an independent branch, including packets
// already on air, without consuming a single event in the running network.
export function forecastNetwork(c, scans, source, friend, dm, plan, progress) {
  if (source === friend || (dm && friend < 0)) throw Error('Choose a different recipient');
  let previous = -1;
  if (!Number.isSafeInteger(plan.at) || plan.at < 0) throw Error('Invalid load time');
  for (const { at } of plan.edits) {
    if (!Number.isSafeInteger(at) || at <= previous || at > plan.at) throw Error('Invalid load history');
    previous = at;
  }
  const options = { ...plan.initial, probeGroup: c.probeGroup, probeText: c.probeText,
    omitProbes: true, collectText: true, campListeners: true };
  return run(options, scans, source, friend, dm, true, false, null, null, true, progress, null, plan);
}

// Continuous counterpart of auditLoad for the offline relay study.
export function auditContinuous(c, scans, study) {
  if (study?.historySize != null && (!Number.isSafeInteger(study.historySize) || study.historySize < 1))
    throw Error('Invalid history size');
  return run({ ...c, omitProbes: true, collectText: true }, scans, 0, -1, false, true,
    false, null, null, true, null, study);
}

function run(
  c,
  scans,
  source,
  friend,
  dmProbe,
  monitor,
  isolated,
  batch,
  audit,
  rolling = false,
  progress = null,
  study = audit,
  forecast = null,
  motionClock = null,
) {
  // Only a boolean can opt the simulator into the two published review
  // patches. Never use callbacks or a pending relay ledger from a preset.
  if (!study && c.firmware === 'ef27' && c.efExperiment === true && c.routing)
    study = { experiment: broadcastStudy(c), gateFreshFix: true };
  const experiment = study?.experiment;
  if (!c.omitProbes && (friend === source || (dmProbe && friend < 0)))
    throw Error('Choose a different recipient');
  const radio = modem(c),
    timerNoise = radio.noise - (audit?.timerSnrDelta ?? 0),
    historySize = study?.historySize ?? opaqueHistorySize,
    n = scans[0].nodes.length,
    end = rolling ? Infinity : c.omitProbes && c.loadMinutes === 10 ? 600 : 240;
  const probeTimes = forecast ? [forecast.at] : c.omitProbes
    ? []
    : Number.isFinite(c.probeAt) && c.probeAt >= 0 && c.probeAt < end
      ? [c.probeAt]
      : Array.from({ length: 8 }, (_, i) => 10 + 30 * i);
  // One exact trailing-minute measurement per request, including fractional
  // starts, beacon senders and the warm-up. The graph need not be enabled.
  const senderAir = isolated ? null : new Float64Array(probeTimes.length);
  // Silence test packets without changing who shares the selected squad
  // key for routine group messages and position reports in the mixed load.
  const keys = channelKeys(c, n, source, !dmProbe && friend < 0, scans[0].nodes);
  // Changing the test audience must not retroactively reorganize the
  // squads that supplied earlier encrypted traffic or their GPS updates.
  if (forecast) keys.squads = channelKeys(forecast.initial, n, forecast.source,
    !forecast.dm && forecast.friend < 0, scans[0].nodes).squads;
  const conversations = random(c.seed + 83147);
  const demand = random(c.seed + 803),
    roles = random(c.seed + 15),
    texts = random(c.seed + 301),
    lengths = random(c.seed + 41081);
  const hardware = batch?.hardware ?? receiverFleet(c, scans[0].nodes, radio);
  if (batch) batch.hardware = hardware;
  // Archived command-line studies use synchronized buckets. Stable IDs
  // preserve a device's phase across placement, fleet and modem changes.
  const phased = c.localClocks ?? c.rxInterrupts;
  const independent = c.independentBackoff === true;
  const ids = phased || independent ? shadowSlots(scans[0].nodes) : null;
  const offsets = phased ? uptimeOffsets(c.seed, ids) : new Uint32Array(n);
  const positionHistory = publicPositionHistory(c, offsets);
  const observer = rolling ? localObserver(offsets[source]) : null;
  // Walking can start or freeze independently of the radio clock. RF,
  // position fixes, area membership and passive receivers share this clock.
  let walked = 0, walkAt = 0, walking = rolling && (c.move ?? scans.length > 1);
  const routeEnd = (scans.length - 1) * 60;
  const walkCycle = isFestivalWalk(c) && routeEnd ? routeEnd : 0;
  const elapsedWalk = rolling
    ? (t) => walked + (walking ? Math.max(0, t - walkAt) : 0)
    : motionClock ?? ((t) => t);
  const routeTime = walkCycle ? t => Math.max(0, elapsedWalk(t)) % walkCycle
    : rolling ? t => Math.min(routeEnd, elapsedWalk(t)) : elapsedWalk;
  // A live session may begin stationary, then walk or hold without changing
  // the firmware clock. All three consumers use the same movement model.
  const mapBase = scans.length > 1 && scans[0].movementBase;
  const motionConfig = mapBase && !c.move ? { ...c, move: true } : c;
  const routed = mapBase && isSetMotion(mapBase, motionConfig);
  const location = routed ? (index, seconds) => wearerAt(mapBase, motionConfig, index, seconds) : null;
  const routedLinks = routed ? movingLinks(motionConfig, mapBase) : null;
  const festival = routed && walkCycle && mapBase.festivalProgram;
  const plan = festival ? festivalItineraries(mapBase, motionConfig) : null;
  if (plan) resetCheckIn(plan, scans);
  const meetup = festival === 'friday-meet' && dmProbe && !isolated && !forecast &&
    mapBase.festivalMeetup?.people[1] === mapBase.nodes[friend]?.person;
  let checkIn;
  // Only auditLoad can supply this observer and decoder study. User presets
  // cannot override the receiving model or the measured powers here.
  const rfStudy = audit?.rfStudy;
  const stations = rfStudy?.observer ??
    (monitor ? listeners(motionConfig, scans, hardware.reference, routeTime, rolling) : null);
  if (rolling && !stations) throw Error('Live listeners require terrain data');
  // Timed network load uses exactly the same passive radio as Live.
  // Only the offline study needs that second decoder during a probe.
  // It reads once, so don't return an unpopulated time series for it.
  const chartMeter = c.omitProbes && c.collectText && !isolated;
  const timedMeter = !rolling && stations && (chartMeter || rfStudy)
    ? listenerMeter(stations, radio, c.captureDb, c.rxInterrupts, phased ? c.seed : undefined, rfStudy)
    : null;
  const load = rolling
    ? streamMeter(stations, radio, c.captureDb, c.rxInterrupts, phased ? c.seed : undefined)
    : monitor
      ? loadMonitor(c.users, end, stations, chartMeter ? timedMeter : null)
      : null;
  const health =
    load && chartMeter
      ? queueHealth(scans, stations?.points ?? [], end, routeTime, location)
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
  const signal = (frame, i) =>
    powers[i] === -Infinity ? -Infinity : powers[frame.from] - frame.loss[frame.offset + i];
  // One shared channel for ordinary traffic. In propagation tests each probe
  // and its ACK use a fresh channel so even floods longer than 30 s cannot
  // disturb the next trial. Relative motion still follows the festival clock.
  const channels = [];
  let nextIdentity = 0;
  function createChannel() {
    const state = {
      active: new Set(),
      decoder: decoder(n, radio.symbol, signal, c.captureDb, c.rxInterrupts, rfStudy),
      pending: [],
      queues: Array.from({ length: n }, () => []),
      deadline: new Float64Array(n).fill(Infinity),
      waiting: new Uint8Array(n),
      opaqueWrites: new Uint32Array(n),
      readable: c.firmware && !isolated ? Array.from({ length: n }, readableHistory) : null,
      meters: deviceMeters(offsets, !isolated),
      // Integer slots as in EF27 RadioInterface::getTxDelayMsec.
      slots: backoffSlots(c.seed, channels.length, independent ? ids : null),
    };
    channels.push(state);
    return state;
  }
  const shared = createChannel();
  // Observe before other events at exactly t. Explicit order preserves the
  // relative ordering and random draws of all existing radio events.
  if (health && !rolling) {
    const observe = (t) => {
      health.sample(t, shared.queues, messages);
      load.sample(t);
    };
    for (let t = 0; t <= end; t++) events.add(t, observe, true, -1);
  }
  if (audit) {
    // One reading per second from the real local scheduling buckets, not
    // the external energy monitor. Include idle radios in the denominator.
    const read = (t) => {
      for (let i = 0; i < c.users; i++) audit.readings[i].push(shared.meters.milliseconds(i, t) / 600);
    };
    for (let t = 0.5; t < end; t++) events.add(t, read, true, -1);
  }
  const txTime = new Float64Array(n),
    channel = new Float64Array(n);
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
    textWithin30 = 0,
    uplink = 0,
    uplinkHits = 0,
    dm = 0,
    dmHits = 0,
    dmWithin30 = 0,
    humanReplies = 0,
    unavailableSquadRequests = 0,
    phoneLimited = 0,
    ack = 0;
  // One connected phone per handheld. Independent of the RF queue, and
  // shared by all TEXT_MESSAGE_APP channels, including direct messages.
  const lastPhoneText = c.phoneIngress && !isolated ? new Float64Array(c.users).fill(-Infinity) : null;
  const snapshot = (t) => clamp(Math.round(routeTime(t) / 60), 0, scans.length - 1);
  // A matched outage keeps node IDs, shadow draws, and the demand RNG stable.
  const disabled = new Set(c.offlineBeacons ?? []);
  const powers = scans[0].nodes.map((node, i) =>
    node.beacon && disabled.has(i) ? -Infinity : rfStudy?.powers?.[i] ?? txPower(c, node),
  );
  // An already-running fleet. Approximate HopScaling's historic direct
  // neighbour tally by viable incoming paths in the initial snapshot.
  const neighbours = batch?.neighbours ?? new Uint16Array(n);
  if (!batch?.neighbours) {
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        if (i !== j && powers[j] - scans[0].loss[j * n + i] >= hardware.levels[i]) neighbours[i]++;
    if (batch) batch.neighbours = neighbours;
  }
  const campStats = Array.from({ length: n - c.users }, () => ({ received: 0, forwarded: 0, first: 0 }));
  const capable = (frame, i) => frame.from === i || signal(frame, i) >= hardware.levels[i];
  // Repeated packets on one waypoint share a fixed sensitivity mask.
  // Keep exact dBm for capture. Every transmitter, including a hidden
  // interferer below sensitivity, contributes to the decoder. Preserve ID
  // order for exact ties and archived runs with a shared backoff stream.
  const reachable = batch?.reachable ?? scans.map(() => []);
  if (batch) batch.reachable = reachable;
  const scratch = new Uint16Array(n);
  function receiversAt(scan, from, frame) {
    // A moving link can cross sensitivity between two packets in the
    // same minute. Rebuild that sender mask from its corrected loss row.
    if (frame.dynamic) {
      let count = 0;
      for (let i = 0; i < n; i++) if (capable(frame, i)) scratch[count++] = i;
      return scratch.slice(0, count);
    }
    const rows = reachable[scan];
    if (!rows[from]) {
      let count = 0;
      for (let i = 0; i < n; i++) if (capable(frame, i)) scratch[count++] = i;
      rows[from] = scratch.slice(0, count);
    }
    return rows[from];
  }
  // Fixed-duration experiments measure load over a common interval. A
  // message has its own lifetime. Do not drain its queue in artificial
  // silence after that interval. timedStudy reproduces historical cutoffs
  // for offline comparisons only and is never set by the interactive UI.
  const follow = !isolated && !c.omitProbes && !c.timedStudy;
  const ongoing = rolling || follow;
  const demandEnd = ongoing ? (audit?.stopDemandAt ?? Infinity) : end;
  const drainEnd = isolated ? Infinity : end + 60;
  let airborne = 0,
    tracesOnAir = 0;
  function hasWork(matches) {
    for (const q of shared.queues) for (const { p } of q) if (matches(p)) return true;
    for (const bucket of shared.pending) {
      if (!bucket?.size) continue;
      for (const p of bucket) if (p.remaining > 0 && matches(p)) return true;
    }
    return false;
  }
  // Cold state for a new experiment. A loaded simulation shares a channel;
  // isolated tests share confirmed evidence but never RF interference.
  const routing = c.routing;
  const hints = routing ? nextHops(c, scans[0].nodes) : null;
  let traceResult = '';
  let afterTrace, discovery;
  const isTest = (p) => p.kind === 'probe' || p.kind === 'reply';
  function selectHop(p, now) {
    if (isTest(p) && routing === 'fresh') return { via: -1, reason: 'Route memory disabled for this test.' };
    return hints.lookup(p.from, p.to, now);
  }
  const retries = reliability(
    radio,
    events,
    (p, now, last) => {
      if (p.to >= 0) {
        if (last) {
          if (p.routeInfo && p.via >= 0) p.routeInfo.fallback = true;
          hints.failed(p.from, p.to);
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
  // HopScalingModule.cpp:411–467. A fresh session has no prior
  // histogram. No hourly roll can occur within a fixed load test. Only
  // ongoing experiments need to keep the sample tables or run the clock.
  const historicalCounts = !c.rxInterrupts || audit?.estimateDirect;
  const scaling = ongoing && !historicalCounts ? createHopScaling(c, scans[0].nodes) : null;
  if (scaling) {
    const pollHops = (t) => {
      for (let i = 0; i < n; i++) scaling.tick(i, shared.meters.smoothed(i, t));
      events.add(t + 300, pollHops);
    };
    events.add(-30, pollHops); // first check 30 seconds into the one-minute warm-up
  }
  // Router.cpp:631–650 applies the routine limit at the source only.
  function send(t, from, kind, size, to = -1, limit = c.hops, answered = null, once = false, trace = null, conversation = null) {
    // A diagnostic extreme where no background DM has a known destination
    // key. Keep the offered message schedule and every non-DM draw intact.
    if (audit?.noDMKeys && kind === 'dm') return null;
    if (scaling && to < 0) limit = scaling.limit(from, kind, limit);
    // A private channel message is one broadcast with a different key.
    // Only unicast uses the PKI/recipient-ACK path.
    const privateChat = kind === 'group' || (kind === 'text' && !c.mixedTraffic && c.chatSize);
    if (c.squadKeysByCrew && privateChat && !keys.squads[from].targets) {
      if (t >= 0 && t < end) unavailableSquadRequests++;
      return null;
    }
    if (kind === 'group') kind = 'text';
    const text = kind === 'probe' || kind === 'text' || kind === 'dm';
    const pki = text && to >= 0;
    const group =
      kind === 'probe'
        ? (audit?.publicProbe ? null : keys.probe)
        : (kind === 'privateFix' || privateChat) && !audit?.sharedKeys
          ? keys.squads[from]
          : null;
    const tracing = kind === 'trace' || kind === 'traceReply';
    const receipt = kind === 'receipt';
    const p = {
      identity: ++nextIdentity,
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
    const replyTo = conversation?.replyTo;
    if (conversation?.ask && (privateChat || kind === 'dm'))
      p.userAnswer = plannedAnswer(c.conversationReplyShare, from, to, group?.ids, conversations, c.shortTexts);
    if (positionHistory && kind === 'position') p.positionMark = positionFingerprint(positionClocks[from].point);
    if (audit && text) p.auditKind = pki ? 'dm' : (privateChat || group) ? 'group' : 'public';
    p.seen[from] = 2;
    if (kind === 'probe') {
      // Read the same six uptime buckets as Live at the request, before
      // any queue delay. senderBusy remains the separate RF time union.
      // The timeline includes explicit route discovery. Packet lifetime
      // and retry timers still start only when the DM enters the radio.
      p.requestedAt = discovery?.at ?? t;
      p.senderMeter = isolated ? null : (discovery?.meter ?? shared.meters.milliseconds(from, t) / 600);
      if (audit) {
        if (rfStudy && timedMeter) audit.listenerAtRequest = timedMeter.read(t);
        audit.atRequest = shared.queues.map(q => ({
          waiting: q.length,
          opaque: q.filter(e => e.opaque).length,
          oldest: q.reduce((age, e) => Math.max(age, t - e.queuedAt), 0),
        }));
      }
      p.trace = [];
      p.events = [];
      // A request may outlive the load chart. Count every copy separately
      // from application deliveries. Replies share the request's counters.
      p.queueStats = { offered: 0, rejected: 0, evicted: 0, cancelled: 0, waiting: 0 };
      if ((!rolling || forecast) && !batch) p.removals = [];
      p.busyDeferrals = 0;
      if (rolling) {
        p.number = (probes.at(-1)?.number ?? 0) + 1;
        p.countedTx = p.liveRelays = 0;
      }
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
            neighborAge: choice.neighborAge,
            learnedVia: -1,
            learning: 'No recipient acknowledgment heard yet.',
            attempts: 0,
            ackAttempts: 0,
            fallback: false,
            echo: null,
            trace: traceResult,
            ...(discovery && { traceWait: t - discovery.at }),
          };
      }
    }
    if (t >= 0 && t < end) {
      if (replyTo) humanReplies++;
      load?.offered(t, kind, p.air, text ? (pki ? 'dm' : group ? 'group' : 'text') : null, !!replyTo);
      if (audit && text) audit.offered[p.auditKind]++;
      // DeviceTelemetry.cpp:103–117 samples the sender's meter when the
      // report is built. Queue delay and forwarding never change that value.
      if (audit?.telemetry && kind === 'telemetry') {
        p.report = { from, at: t, meter: shared.meters.milliseconds(from, t) / 600, heard: [] };
        audit.telemetry.push(p.report);
      }
      // Keep a request cohort separate from the timestamped on-air chart.
      // Requests can still be waiting after the visible chart ends.
      if (messages && (kind === 'text' || kind === 'dm' || (rolling && kind === 'probe'))) {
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
          ...(replyTo && { replyTo }),
        };
        if (!rolling && c.collectText && kind === 'text') {
          p.message.recipientIds = group ? group.ids.filter((id) => id !== from) : null;
          p.message.decoded = p.seen;
        }
        if (kind === 'dm') p.message.delivered = p.message.confirmed = false;
        messages.push(p.message);
        study?.onRequest?.(p.message, group?.ids);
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
    // PhoneAPI.cpp:2145–2167 in both pins. Keep rejected requests in
    // demand, but create no queue entry, timer, airtime or peer ACK. The
    // cooldown starts before RF admission, even if that queue is full.
    if (lastPhoneText && text && from < c.users) {
      const ms = Math.floor(1000 * t);
      if (ms - lastPhoneText[from] < 2000) {
        if (t >= 0 && t < end) phoneLimited++;
        p.phoneLimited = true;
        if (p.message) p.message.dropped = p.message.phoneLimited = true;
        if (p.details) for (const status of p.details) status.reason = 'phoneLimited';
        return p.message;
      }
      lastPhoneText[from] = ms;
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
  const scanEpsilon = c.rxInterrupts ? 1e-9 : 0; // same symbol-boundary tolerance as the decoder
  let rxRearms = 0;
  const rearm = c.rxRearm ?? c.rxInterrupts;
  // EF27 5741a58 RadioLibInterface.cpp:613–645,666–674,1476. A valid
  // header followed by RX_DONE (even a bad CRC) during the nominal CAD
  // interval means the payload was already locked when the driver checked
  // canSendImmediately(). That scan could not have started. Rearm from RX
  // completion. An arrival *starting* inside CAD cannot finish or acquire
  // five upchirps there, and still competes with TX in the decoder.
  // Preserve the old good-packets-before-CAD-only timing experiment.
  function receivedDuringBackoff(state, i, frame, now) {
    const due = state.deadline[i];
    if (
      i === frame.from ||
      !Number.isFinite(due) ||
      (c.rxInterrupts ? due < now : due <= now + startDelay) ||
      state.waiting[i] ||
      !state.queues[i].length
    )
      return false;
    return signal(frame, i) >= hardware.levels[i] &&
      (c.rxInterrupts ? radioReadout(frame, i) : !receptionFailure(frame, i));
  }
  const positionBytes = positionFrame(c.positionProfile);
  const positionClocks = [];
  const lateCamp = audit?.lateCamp;
  const telemetrySeconds = c.telemetrySeconds ?? buildOf(c).defaults.telemetrySeconds;
  let queueDrops = 0,
    sourceDrops = 0;
  let pendingGPS = 0;
  const positionOrigin = (p, wave) => !wave && (p.kind === 'position' || p.kind === 'privateFix');
  function removedCopy(p, from, wave, time, reason, entry) {
    if (rolling && positionOrigin(p, wave)) {
      if (reason !== 'rejected') pendingGPS--;
      if (time >= 0) load.positionRemoval(reason);
    }
    if (audit?.onRemoval && reason !== 'evicted' && reason !== 'rejected') audit.onRemoval(from, entry, time, reason);
    const root = p.root;
    if (!root) return;
    const counts = root.queueStats;
    if (reason === 'rejected') counts.rejected++;
    else {
      counts.waiting--;
      if (reason === 'evicted') counts.evicted++;
      else counts.cancelled++;
    }
    root.removals?.push({
      t: time - root.requestedAt, from, wave, reply: !!p.answered, reason,
      ...(wave && opaqueAt(p, from) && { opaque: true }),
      queuedAt: entry ? entry.queuedAt - root.requestedAt : null,
      wait: entry ? time - entry.queuedAt : 0,
    });
  }
  function enqueue(p, from, wave, now, cw = 0, branch = null, replaceHead = false, receivedFrom = -1, retry = false) {
    // FloodingRouter / NextHopRouter record our own outgoing identity
    // before radio admission. Broadcast loopback also reaches the text app.
    if (!wave && p.channel.readable)
      p.channel.readable[from].remember(p.identity, p.text && p.to < 0 && now === p.born);
    if (p.root) p.root.queueStats.offered++;
    const q = p.channel.queues[from],
      opaque = wave > 0 && opaqueAt(p, from),
      priority = packetPriority(p.kind, wave > 0, opaque, p.pki),
      rank = 2 * priority + Number(wave > 0);
    const head = q[0];
    let removed = null;
    if (q.length === queueCapacity) {
      // The relay tie-breaker affects ordering only. MeshPacketQueue
      // permits replacing a normal packet only at strictly higher priority.
      if (lateCamp && from >= c.users) {
        const victim = lateCamp.victim(q, priority, now);
        if (victim >= 0) removed = q.splice(victim, 1)[0];
      } else if (priority > q[queueCapacity - 1].priority) removed = q.pop();
      const evict = removed != null;
      const dropped = removed?.p ?? p;
      removedCopy(dropped, from, removed?.wave ?? wave, now, evict ? 'evicted' : 'rejected', removed);
      // Count the queue event at its actual time and radio. The
      // older totals below use the parent request's birth window instead.
      health?.drop(now, from, evict, removed?.wave ?? wave);
      if (observer && from === source) observer.drop();
      if (dropped.details && dropped.details[from].tx < 0)
        dropped.details[from].reason = evict ? 'evicted' : 'rejected';
      if (now <= drainEnd && dropped.born >= 0 && dropped.born < end) {
        queueDrops++;
        if (dropped.from === from) {
          sourceDrops++;
          if (dropped.message && dropped.message.start == null) dropped.message.dropped = true;
        }
      }
      if (!evict) {
        audit?.onOffer?.(from, { p, wave, priority, opaque }, false, null);
        return false;
      }
    }
    let at = q.length;
    while (at > 0 && rank > q[at - 1].rank) at--;
    // Instrument the selected packet only. Queue diagnostics never change
    // priority, draw additional slots or charge waiting time as airtime.
    const stats = p.root
      ? { ahead: at, overtaken: 0, rxRestarts: 0, busyChecks: 0, toHeadMs: at ? null : 0 }
      : null;
    // Classify at enqueue. The relay history may have turned over many
    // more times by the time the copy actually gets a turn on the radio.
    if (stats && opaque) {
      stats.opaqueCause = branch.opaqueCause;
      stats.alreadyQueued = q.some((entry) => entry.p === p);
    }
    for (let i = at; i < q.length; i++) if (q[i].stats) q[i].stats.overtaken++;
    if (rolling && positionOrigin(p, wave)) pendingGPS++;
    if (p.root) p.root.queueStats.waiting++;
    q.splice(at, 0, { p, wave, rank, cw, priority, branch, opaque, dupes: 0, queuedAt: now, stats });
    if (experiment && opaque && p.to < 0) experiment.queued(q, q[at], from, receivedFrom, hints.byte, retry);
    audit?.onOffer?.(from, q[at], true, removed);
    if (replaceHead) recordHead(q[0], now);
    if (replaceHead || q[0] !== head) arm(from, now, p.channel);
    return true;
  }
  function recordHead(entry, t) {
    if (entry?.stats && entry.stats.toHeadMs == null) entry.stats.toHeadMs = (t - entry.queuedAt) * 1000;
  }
  function cancel(p, from, reason = 'suppressed', now) {
    const q = p.channel.queues[from];
    const at = q.findIndex((e) => e.p === p);
    if (at < 0) return;
    if (reason === 'suppressed' && now >= 0 && now < end && q[at].wave) {
      if (audit) {
        audit.cancelled++;
        audit.radios[from].cancelled++;
        if (p.kind === 'position' || p.kind === 'privateFix') audit.radios[from].positionCancelled++;
      }
      if (rolling) load.cancelled();
      if (observer && from === source) observer.cancel();
    }
    if (p.details) p.details[from].reason = reason;
    removedCopy(p, from, q[at].wave, events.now, reason, q[at]);
    q.splice(at, 1);
    if (at === 0) recordHead(q[0], events.now);
    // RadioLibInterface.cpp:371–390 removes the packet without restarting
    // the radio's timer. The next packet can use the pending opportunity.
  }
  function arm(from, now, state, beforeTx) {
    const { deadline, queues, waiting, slots, active, meters } = state;
    const q = queues[from];
    if (waiting[from] || !q.length) return;
    const scheduled = q[0];
    const { wave, cw } = scheduled;
    // Only the offline stock camp experiment supplies a tx_after timestamp.
    // RadioLibInterface.cpp:743–751 keeps it through RX interrupts and
    // draws a fresh weighted backoff if an overdue late copy needs a timer.
    const count = lateCamp && scheduled.lateAt > now ? null : wave
      ? 16 + slots(from, cw)
      : slots(from, 3 + Math.min(5, Math.floor((beforeTx ?? meters.milliseconds(from, now)) / 12000)));
    const ready = count == null ? scheduled.lateAt : now + radio.slot * count;
    if (lateCamp && scheduled.lateAt != null) scheduled.lateAt = ready;
    const when = ready + startDelay;
    // EF27 RadioLibInterface.cpp:325–329,782–795 and
    // NotifiedWorkerThread.cpp:78–93. Changing the front packet may shorten
    // an existing normal TX timer. The queue is read when that timer fires.
    if (when >= deadline[from]) return;
    deadline[from] = when;
    events.add(when, (t) => {
      if (deadline[from] !== t) return;
      deadline[from] = Infinity;
      if (!q.length) return;
      // A pending timer can predate the clamp or belong to a different
      // head. Check the actual packet before CAD (RadioLibInterface:680).
      if (lateCamp && q[0].lateAt != null && q[0].lateAt + startDelay > t) {
        arm(from, t - startDelay, state);
        return;
      }
      let wait = null;
      for (const f of active) {
        // A timer can be popped just before an RX_DONE at the same
        // timestamp. The radio was busy at the start of this scan.
        if (f.end > t - scanEpsilon && (!wait || f.end > wait.end) &&
            t - f.t >= startDelay - scanEpsilon && capable(f, from))
          wait = f;
      }
      if (wait) {
        if (q[0].stats) q[0].stats.busyChecks++;
        // Count only actual busy checks by this originating request.
        // Unrelated queue delays, relays and ACKs have their own clocks.
        if (!q[0].wave && q[0].p.kind === 'probe') q[0].p.busyDeferrals++;
        if (t >= 0 && t < end) {
          deferrals++;
          if (load && !rolling) load.series[Math.floor(t)].deferred++;
        }
        // RadioLibInterface.cpp:670–708 schedules another random delay at
        // a busy check. A radio cannot know which frame will finish last.
        // A later receive interrupt can overwrite this deadline again.
        if (c.rxInterrupts) arm(from, t, state);
        else {
          waiting[from] = 1;
          wait.resume.push(from);
        }
        return;
      }
      const entry = q.shift();
      study?.onService?.(from, entry, q, t);
      if (entry.p.root) entry.p.root.queueStats.waiting--;
      recordHead(q[0], t);
      const { p, wave, branch, opaque } = entry;
      if (rolling && positionOrigin(p, wave)) pendingGPS--;
      waiting[from] = 1;
      const legacyCredit = audit?.energyGate ? new Uint16Array(n) : null;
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
        links = routedLinks?.(from, routeTime(t), scans[scan]),
        frame = {
          t,
          from,
          wave,
          end: finish,
          loss: links?.loss ?? scans[scan].loss,
          offset: links ? 0 : from * n,
          dynamic: links?.dynamic,
          packet: p,
          diagnostics: !!p.details && !batch && (!rolling || !!forecast),
          resume: [from],
        };
      if (
        t <= drainEnd &&
        !wave &&
        p.born >= 0 &&
        p.born < end &&
        (p.kind === 'position' || p.kind === 'privateFix')
      ) {
        // The final minute of queue draining is outside the chart.
        onAirPos++;
        if (t < end) positionStartsInWindow++;
      }
      // Preserve the exact packet's receiver margins for replay. The
      // coverage illustration must not substitute a stationary row when a
      // particular transmitter or receiver has walked around a corner.
      let correction;
      if (frame.dynamic && (rolling || p.root)) {
        const walk = linkTime(routeTime(t));
        const margins = new Int8Array(n);
        for (let i = 0; i < n; i++) margins[i] = marginCode(signal(frame, i) - hardware.levels[i]);
        correction = { walk, margins };
        const point = location(from, walk), prior = scans[scan].nodes[from];
        if (point.x !== prior.x || point.y !== prior.y || point.fx !== prior.fx || point.fy !== prior.fy)
          correction.senderPose = { x: point.x, y: point.y, fx: point.fx, fy: point.fy };
      }
      let event, txIndex;
      if (p.tracing) tracesOnAir++;
      if (p.root) {
        const root = p.root;
        airborne++;
        root.airborne = (root.airborne ?? 0) + 1;
        if (!wave && root.routeInfo) {
          if (p.kind === 'probe') root.routeInfo.attempts++;
          if (p.kind === 'reply') root.routeInfo.ackAttempts++;
        }
        const tx = {
          from,
          wave,
          t: t - root.requestedAt,
          parent: branch?.from ?? -1,
          parentTx: branch?.tx ?? -1,
          parentDbm: branch?.dbm ?? null,
          reply: !!p.answered,
          opaque,
          retry: !wave && (p.tries > 1 || (p.once && !p.receipt)),
          via,
          receipt: p.receipt,
        };
        // Log the timer that actually fired. A new front packet can
        // inherit a pending opportunity from an earlier queue entry.
        Object.assign(tx, entry.stats);
        tx.queuedAt = entry.queuedAt - root.requestedAt;
        tx.waitMs = (t - entry.queuedAt) * 1000;
        tx.slots = scheduled === entry ? count : null;
        tx.slotMs = radio.slot * 1000;
        if (entry.duplicateTx != null) tx.duplicateTx = entry.duplicateTx;
        if (branch) tx.snr = Math.trunc(clamp(branch.dbm - timerNoise, -20, 10));
        txIndex = root.events.length;
        event = { ...tx, end: finish - root.requestedAt, received: [], snapshot: scan, ...correction };
        const sender = p.details?.[from];
        if (sender) {
          if (sender.tx < 0) sender.tx = txIndex;
          sender.reason = wave ? 'forwarded' : 'source';
        }
        root.trace.push(tx);
        root.events.push(event);
        // Keep the complete on-air duration, but no decode is observed past
        // the drain deadline. A relay or an ACK can cross it too.
        if (!follow && finish > drainEnd) {
          root.truncated = true;
          if (sender && !wave)
            for (const status of p.details) if (status.reason === 'unsent') status.reason = 'cutoff';
        }
      }
      state.decoder.advance(active, t);
      active.add(frame);
      if (t >= 0 && t < end) {
        attempts++;
        relays += Number(wave > 0);
        if (audit && wave) {
          audit.relayKinds[p.kind] = (audit.relayKinds[p.kind] ?? 0) + 1;
          if (opaque) audit.opaqueKinds[p.kind] = (audit.opaqueKinds[p.kind] ?? 0) + 1;
          if (entry.duplicateTx != null) audit.kept++;
        }
      }
      if (rolling && t >= 0 && entry.duplicateTx != null) load.kept();
      // A relay's ability to read a copy never changes the frame category.
      const audience = p.text ? (p.pki ? 'dm' : p.group ? 'group' : undefined) : undefined;
      const observed = load?.start(
        t,
        finish,
        wave,
        !wave && p.tries > 1 ? -Infinity : p.born,
        from,
        p.kind,
        scan,
        opaque,
        audience,
        correction,
      );
      const listened = timedMeter && t < end
        ? timedMeter.start(t, finish, from, scan, stations.heard(scan, from, t), p.kind, wave, audience, opaque) : null;
      // Root identity excludes this probe, all its relays and both kinds of
      // ACK. Keep unrelated receipts, even during warm-up and drain when the
      // visible chart may have no entry. Times here are still absolute.
      if (ambient && !p.root && finish > probeTimes[0] - 3) {
        const tx = observed ?? { from, t, end: finish, kind: p.kind, wave };
        tx.snapshot = scan;
        ambient.push(tx);
      }
      if (!wave && p.message) p.message.start ??= t;
      if (from >= c.users && p.kind === 'text' && p.born >= 0 && p.born < end)
        campStats[from - c.users].forwarded++;
      txTime[from] += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
      const audible = (frame.audible = receiversAt(scan, from, frame));
      // Only the fixed observation window needs graph intervals. While
      // following late copies every receiver still runs the decoder and
      // updates its own meter below. The legacy audit uses these spans too.
      const sampleCount = t < end || legacyCredit ? audible.length : 0;
      for (let j = 0; j < sampleCount; j++) {
        const i = audible[j];
        const start = Math.max(tail[i], t),
          add = Math.max(0, finish - start);
        if (load && !rolling && add > 0) load.occupancy(i, start, finish);
        // The same disjoint audible intervals as load.occupancy, clipped to
        // each request. Frames already on air count only up to the request.
        if (i === source && senderAir && add > 0) {
          for (let k = 0; k < probeTimes.length; k++) {
            const at = probeTimes[k];
            if (at > start && at - 60 < finish)
              senderAir[k] += Math.min(finish, at) - Math.max(start, at - 60);
          }
        }
        if (legacyCredit) legacyCredit[i] = Math.floor(add * 1000 + 1e-7);
        channel[i] += Math.max(0, Math.min(end, finish) - Math.max(0, start));
        tail[i] = Math.max(tail[i], finish);
      }
      events.add(finish, (now) => {
        state.decoder.advance(active, now);
        active.delete(frame);
        if (p.tracing) tracesOnAir--;
        if (p.root) {
          airborne--;
          p.root.airborne--;
        }
        if (audit && now >= 0 && now < end) {
          // Compare hardware counters before packet history, address and key
          // filters. A collision before lock need not increment a CRC counter.
          const sender = audit.radios[from];
          sender.tx++;
          if (wave) sender.relays++;
          sender.airtime += air;
          sender.txSeconds += air;
          for (const id of audible) {
            if (id === from) continue;
            const counter = audit.radios[id];
            if (!receptionFailure(frame, id)) {
              counter.good++;
              // This is an RF repeat, including our own echo. EF27's
              // router-level rxDupe excludes unreadable packets. An intact
              // first copy still counts here even at the final hop or when
              // addressed to someone else. Never alter routing history.
              const unreadable = opaqueAt(p, id);
              if (p.seen[id]) {
                counter.duplicate++;
                if (unreadable) counter.opaqueRepeats++;
                else counter.readableRepeats++;
              } else {
                if (unreadable) counter.opaqueFirst++;
                const key = p.auditKind ?? p.kind;
                counter.firstByKind[key] = (counter.firstByKind[key] ?? 0) + 1;
              }
            } else if (radioReadout(frame, id)) counter.bad++;
            else continue;
            counter.airtime += air;
          }
        }
        // RadioLibInterface logs TX, RX and bad reads in whole ms on
        // completion. The external energy graph still includes every
        // detectable interval. A listener with no lock gets no RX log.
        const credited = Math.floor(air * 1000 + 1e-7);
        // RadioLibInterface.cpp:608–609 schedules the next timer before
        // finishSentPacket() adds this TX to the local meter.
        const beforeTx = c.rxInterrupts ? meters.milliseconds(from, now) : undefined;
        for (const i of audible) {
          if (!legacyCredit && i !== from && !radioReadout(frame, i)) continue;
          const ms = legacyCredit ? legacyCredit[i] : credited;
          if (observer && i === source) {
            observer.credit(p, wave, now, ms, i !== from && receptionFailure(frame, i), opaque);
            if (i === from) observer.transmit(wave);
            else {
              const opaque = opaqueAt(p, i);
              observer.receive(receptionFailure(frame, i), p.seen[i], opaque, p.text && p.to < 0 && !opaque && p.from !== i);
            }
          }
          meters.credit(i, now, ms, i === from);
          // Count what a handheld actually logged, once per completed
          // read or send. Transmitter airtime alone omits local fanout.
          if (audit && i < c.users && now >= 0 && now < end) {
            const key = p.auditKind ?? p.kind;
            audit.credited[key] = (audit.credited[key] ?? 0) + ms;
            if (wave) audit.creditedRelay += ms;
            if (opaque) audit.creditedOpaque += ms;
          }
        }
        if (rolling) load.complete(observed);
        else if (listened) timedMeter.complete(listened);
        if (!opaque) p.seen[from] = 2;
        // Diagnostics also need the strongest *inaudible* copy while
        // background frames need only the receivers above sensitivity.
        const full = !!p.details && !batch;
        const length = full ? n : audible.length;
        const originRepeat = !wave && p.tries > 1 && p.limit > 0;
        for (let j = 0; j < length; j++) {
          const i = full ? j : audible[j];
          if (rearm && receivedDuringBackoff(state, i, frame, now)) {
            if (now >= 0 && now < end) rxRearms++;
            // Invalidate the old timer before drawing the new delay. The
            // receive interrupt precedes application-level filtering.
            const head = state.queues[i][0];
            if (head.stats) head.stats.rxRestarts++;
            state.deadline[i] = Infinity;
            arm(i, now, state);
          }
          // A retransmission is the same application request. The intended
          // receiver can answer it again without a second app delivery.
          // Hearing a copy after the sender's retry window is still an RF
          // observation. Only an active pending entry can act on the echo.
          if (event && wave && i === p.from && p.root === p && p.firstOverheard == null &&
              capable(frame, i) && !receptionFailure(frame, i))
            p.firstOverheard = now - p.requestedAt;
          const echo = i === p.from && p.pending;

          const repeat = !wave && p.tries > 1 && (i === p.to || (originRepeat && relay[i]));
          if (i === from) continue;
          // A late private or public text can outlive both readable histories.
          // Preserve the application first-hit bitmap even when this radio
          // would now forward the packet again. Never refresh on a failed RX.
          let reappeared = false;
          if (state.readable && !opaqueAt(p, i) && capable(frame, i) && !receptionFailure(frame, i)) {
            const duplicate = state.readable[i].remember(p.identity, p.text && (p.to < 0 || p.to === i));
            reappeared = !duplicate && p.text && p.to < 0 && p.seen[i] && i !== p.from && relay[i];
          }
          const seen = p.seen[i] === 2 && !echo && !repeat && !reappeared;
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
          // Repeated DM replies share one delivery record but have fresh
          // packet history. A later failed ACK cannot undo an earlier hit.
          const waitingForCopy = status && !p.seen[i] && status.at == null;
          if (strongest) {
            if (Number.isFinite(level)) {
              status.best = level;
              status.bestTx = txIndex;
              status.via = from;
            }
            if (waitingForCopy) {
              status.snapshot = scan;
              if (level < hardware.levels[i]) status.reason = 'weak';
            }
          }
          if (seen && !onlyTimer) continue;
          // Per-receiver counts explain mixed losses (e.g. two weak paths
          // and a busy decoder). Space is bounded by radios, not relays.
          if (waitingForCopy && frame.diagnostics) {
            const miss = level < hardware.levels[i] ? 'weak' : receptionFailure(frame, i);
            if (miss) {
              const counts = (status.misses ??= { weak: 0, collision: 0, locked: 0, halfDuplex: 0 });
              counts[miss]++;
            }
          }
          if (level < hardware.levels[i]) continue;
          // Keep evidence only if a forwarded duplicate was successfully heard
          // while this exact opaque copy was still waiting. A carrier-sense
          // deferral or a corrupt duplicate cannot establish this. This is
          // passive inspection and must never affect forwarding.
          if (
            (event || audit || rolling) &&
            wave &&
            p.opaqueStamps?.[i] &&
            state.queues[i].length &&
            !receptionFailure(frame, i)
          ) {
            // A repeated origin can leave multiple copies in one queue.
            // All of them were waiting when this radio heard the repeat.
            for (const queued of state.queues[i])
              if (queued.p === p && queued.opaque) queued.duplicateTx ??= txIndex ?? -1;
          }
          // The EF27 experiment can withdraw a pending opaque broadcast
          // only on a good RF decode. A ring miss with hops left still goes
          // through normal admission. Origin repeats protect pending work.
          if (experiment && p.to < 0 && p.opaqueStamps?.[i] && state.queues[i].length &&
              (!wave || wave === p.limit || state.opaqueWrites[i] - p.opaqueStamps[i] < historySize) &&
              !receptionFailure(frame, i) &&
              experiment.repeat(state.queues[i], p, i, from, wave, hints.byte, now >= 0 && now < end))
            cancel(p, i, 'suppressed', now);
          // A prior eligible opaque decode in the FIFO makes the next copy
          // irrelevant to delivery and suppression. Its airtime still counts.
          if (
            !audit?.cancelOpaque &&
            !originRepeat &&
            p.opaqueStamps &&
            p.opaqueStamps[i] &&
            state.opaqueWrites[i] - p.opaqueStamps[i] < historySize
          )
            continue;
          const recordMiss = strongest && waitingForCopy;
          const failed = receptionFailure(frame, i);
          if (failed) {
            if (recordMiss) {
              status.reason = failed;
              const evidence = frame.rx.evidence[i];
              if (evidence) {
                status.blocker = evidence.blocker;
                status.interference = evidence.interference;
                status.conflict = evidence;
              }
            }
            if (!rolling && !onlyTimer && load && now >= 0 && now < end && i < c.users)
              load.series[Math.floor(now)].collision++;
            continue;
          }
          if (echo) {
            p.echo = now - (p.requestedAt ?? p.born);
            if (p.routeInfo) p.routeInfo.echo = p.echo;
            retries.overheard(p, air, !opaqueAt(p, i));
            continue;
          }
          const first = p.seen[i] === 0;
          const unreadable = opaqueAt(p, i);
          if (!unreadable && state.pending[i]?.size) retries.extend(state.pending[i], air);
          if (onlyTimer) continue;
          // A public update in the same cell still took airtime. Filter
          // before module delivery and forwarding, using the fix at send.
          if (first && !unreadable && p.kind === 'position' && positionHistory?.drop(i, p.from, p.positionMark, now)) {
            p.seen[i] = 2;
            if (audit && now >= 0 && now < end) audit.positionFiltered = (audit.positionFiltered ?? 0) + 1;
            continue;
          }
          // Learn about the original sender only after a successful readable
          // decode. Forwarders of a private DM cannot inspect that message.
          if (!unreadable && (first || originRepeat)) {
            hints?.observe(i, p.from, wave, now);
            scaling?.observe(i, p.from, wave);
          }
          if (p.receipt) {
            if (i === p.to) retries.stop(p.answered);
            // EF27 and stock NextHopRouter.cpp:236–241,412–428. A
            // zero-hop receipt still answers a specific queued ACK at
            // every listener that decoded it. Object identity binds the
            // full origin, destination and request ID. Preserve older
            // unversioned studies, which stopped only the sender's timer.
            else if (c.firmware) cancel(p.answered, i, 'answered');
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
            // PositionModule updates its local precision on a readable
            // position, before any decision to forward it. Retain the
            // original motion model in unversioned historical studies.
            if (c.firmware && !unreadable && (p.kind === 'position' || p.kind === 'privateFix'))
              positionClocks[i]?.receive(p.kind);
            if (p.parent) p.parent[i] = from;
            if (event && status && status.at == null) {
              event.received.push(i);
              status.receivedTx = txIndex;
              status.at = event.end;
              status.dbm = level;
              status.parent = from;
              status.snapshot = scan;
              status.reason = 'queued';
              if (status.misses) delete status.misses;
              if (status.blocker !== undefined) {
                delete status.blocker;
                delete status.interference;
                delete status.conflict;
              }
            }
            const intended = p.to >= 0 ? i === p.to : i < c.users && !unreadable;
            if (audit && p.report && intended && now < end) p.report.heard.push(i);
            // Count first readable arrivals by receive time. Include warm-up
            // requests still in flight, exclude post-window queue drainage.
            if (audit && p.auditKind && intended && i !== p.from && now >= 0 && now < end) {
              const counter = audit.radios[i];
              counter.allTexts++;
              if (p.auditKind !== 'dm') counter.channelTexts++;
              if (p.auditKind === 'public') counter.publicTexts++;
            }
            if (i < c.users) p.reached++;
            if (intended) {
              p.hits++;
              if (p.userAnswer?.responder === i) {
                const at = now + p.userAnswer.delay;
                if (at < demandEnd) {
                  const original = { from: p.from, born: p.born, received: now };
                  const replyKind = p.pki ? 'dm' : 'group';
                  const destination = p.pki ? p.from : -1;
                  const bytes = p.userAnswer.size;
                  events.add(at, t => {
                    if (c.messagesPerHour !== 0) send(t, i, replyKind, bytes, destination, c.hops,
                      null, false, null, { replyTo: original });
                  });
                }
              }
              // Passive offline timings. Count each intended recipient once
              // and retain late deliveries even during the extra drain.
              if (study?.onDelivery && p.message) study.onDelivery(p.message, now - p.born, i);
              if (study?.onFix && p.kind === 'privateFix' && p.born >= 0 && p.born < end)
                study.onFix(p.from, i, now - p.born, p.born);
              if (p.root && p.group) p.lastHit = now - p.born;
            }
            if (p.message) {
              p.message.heard = p.reached;
              p.message.reached = p.hits;
            }
            if (p.born >= 0 && p.born < end) {
              if (p.kind === 'text') {
                if (intended) {
                  textHits++;
                  if (now - p.born <= 30) textWithin30++;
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
                  const proof = match ? hints.learn(i, p.from, p.trace.first, now, 'trace') : null;
                  traceResult =
                    proof?.via >= 0
                      ? 'Traceroute confirmed the first hop.'
                      : (proof?.reason ?? 'The return path did not verify the first hop.');
                  if (!wave) send(now, i, 'receipt', ackFrame(), p.from, 0, p, true);
                  afterTrace?.(now);
                }
                continue;
              }
              if (p.kind === 'reply' || p.kind === 'ack') {
                const request = p.answered;
                if (p.kind === 'ack' && !request.confirmed && request.born >= 0 && request.born < end) ack++;
                if (!request.confirmed && routing) {
                  // The sender can observe a PKI echo but cannot add it to
                  // readable PacketHistory. A direct ACK is different.
                  hints.success(i, p.from, now);
                  const learned = !p.limit
                    ? { via: -1, reason: 'Zero-hop replies carry no relay ID.' }
                    : isTest(p) && routing === 'fresh'
                      ? { via: -1, reason: 'This test discards route evidence.' }
                      : hints.learn(i, p.from, from, now, wave ? 'relayedAck' : 'directAck');
                  if (request.routeInfo) {
                    request.routeInfo.learning = learned.reason;
                    request.routeInfo.learnedVia = learned.via;
                  }
                }
                if (study?.onAck && request.message && !request.confirmed)
                  study.onAck(request.message, now - request.born);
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
                  if (now - p.born <= 30) dmWithin30++;
                  if (!rolling) delays.push(now - p.born);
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
          // EF27 NextHopRouter.cpp:30–51. A LOCAL_ONLY radio still receives
          // and forwards its own readable squad traffic. A foreign private
          // broadcast cannot use it. Opaque PKI needs a known endpoint.
          if (unreadable && audit?.localOnly?.[i] && !(p.pki && audit.knownPeer)) continue;
          let replaceHead = false, opaqueCause, opaqueRetry = false;
          if (audit?.cancelOpaque && unreadable && !first) {
            // Isolate cancellation on a successfully decoded non-origin
            // duplicate. Keep PKI, keys, packet sizes and priorities intact.
            if (!originRepeat) {
              cancel(p, i, 'suppressed', now);
              continue;
            }
            if (state.queues[i].some((e) => e.p === p)) continue;
          }
          if (unreadable) {
            // Router::perhapsHandleReceived bypasses normal duplicate
            // cancellation for opaque frames. A final-hop RF decode does
            // not consume a slot or prevent a later eligible copy.
            if (wave >= p.limit) {
              if (first && status) status.reason = 'hopLimit';
              continue;
            }
            const previous = p.opaqueStamps[i];
            const inserted = claimOpaque(state.opaqueWrites, p.opaqueStamps, i, historySize);
            if (!inserted && !originRepeat) continue;
            opaqueRetry = !inserted;
            // These categories say which rule let this exact copy through.
            // A retry arriving after FIFO turnover would qualify either way.
            if (event || study?.onService) opaqueCause = !previous ? 'first' : inserted ? 'expired' : 'retry';
          } else if (!first && !reappeared) {
            const q = state.queues[i];
            const at = q.findIndex((entry) => entry.p === p);
            const queued = q[at];
            // EF27 FloodingRouter.cpp:29–60 and NextHopRouter.cpp:137–148
            // handle hop upgrades *before* the readable origin-retry check.
            // A direct retry can replace a longer path still in this queue.
            // Equal-depth retries leave that entry alone. A retry can also
            // restart forwarding if there is no longer a queued copy.
            if (queued && wave + 1 < queued.wave) {
              replaceHead = at === 0;
              removedCopy(p, i, queued.wave, now, 'replaced', queued);
              q.splice(at, 1);
            } else if (originRepeat) {
              if (queued) continue;
            } else {
              if (!queued) continue;
              if (lateCamp && i >= c.users) {
                lateCamp.clamp(q, at, now, radio.slot);
                if (!at) recordHead(q[0], now);
                continue;
              }
              const direct = historicalCounts ? neighbours[i] : (scaling?.direct(i) ?? 0);
              if (cancelReadable(p.text, queued.dupes++, meters.seconds(i, now), meters.txSeconds(i, now), direct)) {
                // The duplicate that cancels a relay need not be its first
                // or strongest copy. Keep the exact event for inspection.
                if (status) status.cancelledByTx = txIndex;
                p.seen[i] = 2;
                cancel(p, i, 'suppressed', now);
              }
              continue;
            }
          } else if (wave >= p.limit) {
            p.seen[i] = 2;
            if (status) status.reason = 'hopLimit';
            continue;
          }
          const snr = Math.trunc(clamp(level - timerNoise, -20, 10));
          const cw = 3 + Math.floor((snr + 20) / 6);
          const ancestry = event
            ? { from, dbm: level, tx: txIndex, opaqueCause }
            : p.tracing
              ? {
                  first: branch?.first ?? i,
                  negative: (branch?.negative ?? p.trace?.negative ?? 0) + Number(level < radio.noise),
                }
              : opaqueCause ? { opaqueCause } : null;
          if (status && status.tx < 0) status.reason = 'queued';
          if (reappeared) {
            p.seen[i] = 1; // allow later readable duplicates to cancel this queued copy
            if (audit) audit.readableTextReentries = (audit.readableTextReentries ?? 0) + 1;
          }
          enqueue(p, i, wave + 1, now, cw, ancestry, replaceHead, from, opaqueRetry);
        }
        // Redraw backoff after this frame has been credited and any decoded
        // duplicates have cancelled the corresponding queued transmissions.
        for (const id of frame.resume) {
          waiting[id] = 0;
          arm(id, now, state, id === from ? beforeTx : undefined);
        }
        state.decoder.release(frame);
        frame.resume.length = 0;
      });
    });
  }

  // Independent offered demand. Changing hop limit must not change who wants to text.
  // Freeze the four-minute gate counts even when a probe is still in flight.
  let measuring = true;
  if (follow)
    events.add(
      end,
      () => {
        measuring = false;
      },
      true,
      -1,
    );
  function positionGate(id, change) {
    if (!measuring) return;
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
  // Existing audit inputs use a fraction. The adjustable fleet settings are
  // percentages. Keep the original squad and traffic draws exactly in place.
  const squadShare = audit?.squadShare ?? (c.squadShare ?? 65) / 100;
  // An explicit total is the Poisson intensity across all handhelds.
  // Changing the audience or text length keeps the arrival clock intact.
  // Without edits preserve the original per-member process and seeded runs.
  let shares = routineShares(c);
  let retuned = false, mixChanged = false;
  const writers = [];
  const groupSenders = [];
  const privateShare = audit?.publicFixOnly ? 0 : (c.privatePositionShare ?? buildOf(c).defaults.privatePositionShare) / 100;
  const privateOptIn = random(c.seed + 78289);
  const gpsPhases = random(c.seed + 68311);
  for (let i = 0; !isolated && i < n; i++) {
    const periodic = (interval, f) => {
      const first = -60 + demand() * interval;
      if (!ongoing) {
        for (let t = first; t < end; t += interval) events.add(t, f);
        return;
      }
      const repeat = (t) => {
        if (t >= demandEnd) return;
        const next = f(t) ?? interval;
        events.add(t + next, repeat);
      };
      events.add(first, repeat);
    };
    if (i >= c.users) {
      // The camp control specifies an explicit offered interval, including stress cases.
      periodic(c.beaconInterval, (t) => {
        if (disabled.has(i)) return;
        if (shared.meters.seconds(i, t) < 24) send(t, i, 'beacon', nodeInfoFrame(c.rxInterrupts ? 'rak3401' : 'stationG3'));
        else if (gates && t >= 0 && t < end) gates[i].nodeInfo++;
      });
      continue;
    }
    demand(); // Keep the historical demand phases after removing the ESP32 mix.
    const scale = intervalScale(c, radio, neighbours[i]);
    const active = demand() < squadShare;
    const squad = c.squadKeysByCrew ? keys.squads[i].targets > 0
      : active && (!c.variedSquads || keys.squads[i].targets > 0);
    if ((rolling || shares) && squad && keys.squads[i].targets) groupSenders.push(i);
    // EF27 PositionPrecision.cpp:25–56. The published sample squad key
    // cannot send fixes. A provisioned member can text without enabling
    // precise positions. Draw once per handset on a separate stream.
    const privateFix = privateOptIn() < privateShare && squad;
    // Consume the same phases with the GPS or telemetry disabled. The
    // choice of offered texts and senders stays fixed across comparisons.
    const primaryPhase = demand(),
      copyPhase = demand(),
      tickPhase = demand() * 5;
    const gpsSeconds = c.gpsSeconds ?? 120;
    const firstFix = gpsPhases() * gpsSeconds;
    const clock =
      gpsSeconds > 0 &&
      positionClock(c, {
        squad: privateFix,
        scale,
        primaryPhase,
        copyPhase,
        initial: scans[0].nodes[i],
        onPosition: rolling ? (t, kind, reason) => {
          if (t < 0) return;
          load.position(reason);
          study?.onPosition?.(t, i, kind, reason);
        } : undefined,
        send: (t, kind) => {
          // EF27 PositionModule.cpp:439–465,498–500. A fresh primary
          // supersedes its own unsent predecessor. A coarse secondary
          // saves and restores the primary ID. Relays remain independent.
          if (c.firmware === 'stock' || !privateFix || kind === 'privateFix') {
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
    if (clock) {
      positionClocks[i] = clock;
      // GPS callbacks are independent of the five-second polling timer.
      // Set routes sample the actual path at this fix, including bends,
      // departure delays and arrivals between RF waypoints.
      const fix = (t) => {
        const seconds = routeTime(t);
        let point;
        if (location) point = location(i, seconds);
        else {
          const minute = Math.min(seconds / 60, scans.length - 1), j = Math.floor(minute);
          const a = scans[j].nodes[i], b = minute === j ? a : scans[j + 1].nodes[i];
          point = a === b ? a : { x: a.x + (b.x - a.x) * (minute - j), y: a.y + (b.y - a.y) * (minute - j) };
        }
        if (t >= 0 && rolling) load.fix();
        clock.fix(
          t, point,
          study?.gateFreshFix && (!experiment || experiment.enabled(i)) &&
            (c.smartEnabled === false || shared.meters.seconds(i, t) >= 15),
        );
        if (t + gpsSeconds < demandEnd) events.add(t + gpsSeconds, fix);
      };
      if ((c.firmware || scans.length > 1) && firstFix < demandEnd) events.add(firstFix, fix);
      // Keep just the next poll in the heap. All polls of this clock
      // originally occupied one contiguous block in the insertion order.
      // Preserve its place on exact ties, even with a packet at that time.
      const order = events.order++;
      const poll = (now) => {
        if (now >= demandEnd) return;
        clock.tick(now, shared.meters.seconds(i, now));
        if (now + 5 < demandEnd) events.add(now + 5, poll, false, order);
      };
      events.add(-60 + tickPhase, poll, false, order);
    }
    // EF27 configures an interval but mesh telemetry is opt-in. A blocked
    // report stays due at the next 60 s DeviceTelemetry::runOnce() poll.
    const interval = telemetrySeconds * scale;
    const firstReport = -60 + demand() * interval;
    if (c.deviceTelemetry)
      telemetryPoll(events, firstReport, demandEnd, interval, (t) => {
        if (shared.meters.seconds(i, t) < 15) {
          send(t, i, 'telemetry', telemetryFrame());
          return true;
        }
        if (gates && t >= 0 && t < end) gates[i].telemetry++;
        return false;
      });
    // Normal handheld NodeInfo polls every 3 h with a congestion-scaled
    // 30 min minimum since the last send. Assume steady prior operation
    // without ad-hoc replies. NodeInfoModule.cpp:154–175,244–254.
    periodic(10800 * Math.ceil((1800 * scale) / 10800), (t) => {
      if (shared.meters.seconds(i, t) < 24) {
        if (c.firmware) {
          const stale = shared.queues[i].find((e) => !e.wave && e.p.kind === 'nodeinfo');
          if (stale) cancel(stale.p, i, 'stale', t);
        }
        if (send(t, i, 'nodeinfo', nodeInfoFrame(hardware.isX1[i] ? 'x1' : 't1000e'))) return;
      } else if (gates && t >= 0 && t < end) gates[i].nodeInfo++;
      // A gated or rejected attempt leaves the previous timestamp intact.
      // Poll again in 3 h even when a successful send would defer longer.
      if (c.firmware) return 10800;
    });
    const rate = (c.messagesPerHour == null
      ? hourlyTexts(Number(squad)) * c.traffic
      : c.messagesPerHour / c.users) / 3600;
    if (!rolling && rate === 0) continue;
    // Source selection happens at the request, after all squad memberships
    // are known. Reuse the peer draw for group senders so neither the next
    // arrival nor the GPS stream depends on message type. If no users are
    // active, an explicit group request can come from any assigned member.
    const request = (t, { kind, size }, choice) => {
      const from = kind === 'group' && shares && groupSenders.length && (!squad || !keys.squads[i].targets)
        ? groupSenders[Math.floor(choice * groupSenders.length)] : i;
      const to = kind === 'dm'
        ? peer(c.users, i, choice, c.mixedTraffic && squad ? keys.squads[i].ids : null) : -1;
      send(t, from, kind, size, to, c.hops, null, false, null,
        c.conversationReplyShare > 0 ? { ask: true } : null);
    };
    if (rolling) writers.push({ squad, request });
    if (!rate) continue;
    // Keep the original four-minute demand identical when extending a walk.
    // A Poisson arrival process can restart at the boundary without bias.
    const offer = (start, stop, texts, lengths) => {
      for (let t = start - logSurvival(texts()) / rate; t < stop; t -= logSurvival(texts()) / rate) {
        const draw = texts();
        let sizeDraw;
        const message = routineMessage(c, squad, draw, () => (sizeDraw = lengths()), shares);
        const choice = texts();
        // Keep all draws through 240 s even in a demand-stop audit. A
        // shorter loop would change the earlier schedule for later radios.
        if (t < demandEnd) events.add(t, (now) => {
          if (retuned) return;
          // Changing only the mix preserves the original request times,
          // senders and payload quantiles, including pending draws.
          const current = mixChanged
            ? routineMessage(c, squad, draw, () => sizeDraw ?? lengths(), shares)
            : message;
          request(now, current, choice);
        });
      }
    };
    offer(-60, 240, texts, lengths);
    if (ongoing) {
      // Continue each independent Poisson stream beyond the benchmark.
      const nextText = random(c.seed + 51001 + i),
        nextSize = random(c.seed + 61001 + i);
      const later = (t) => {
        if (retuned || t >= demandEnd) return;
        request(t, routineMessage(c, squad, nextText(), nextSize, shares), nextText());
        events.add(t - logSurvival(nextText()) / rate, later);
      };
      events.add(240 - logSurvival(nextText()) / rate, later);
    } else if (end > 240) offer(240, end, random(c.seed + 51001 + i), random(c.seed + 61001 + i));
  }
  // One set ends while the other audiences stay. Keep these extra messages
  // independent of both the ordinary background and the all-stage stress test.
  if (!isolated && c.move && c.departureShare) {
    const randomize = random(c.seed + 70031);
    const leaving = scans[0].nodes.flatMap((p, i) =>
      (p.group === 0 && !p.moved && i !== (forecast?.source ?? source) ? [i] : []));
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
        if (rolling) load.surge();
        else if (load) load.series[Math.floor(now)].burst++;
        const message = send(now, ids[j], c.mixedTraffic ? 'group' : 'text', c.packetSize);
        if (message) message.burst = true;
      });
    }
  }
  const traceFirst = routing === 'trace' && dmProbe;
  function startTrace(t) {
    traceResult = 'No verified traceroute response before this send.';
    send(t, source, 'trace', traceFrame(false, 0), friend);
  }
  function sendProbe(t, appointment = false) {
    send(t, source, 'probe', probeSize(c, dmProbe), dmProbe ? friend : -1);
    const packet = probes.at(-1);
    if (meetup && (rolling ? appointment : probeTimes.length === 1) && !checkIn && packet) {
      events.add(t + checkInGrace, now => {
        if (checkIn) return;
        checkIn = checkInOutcome(plan, scans, mapBase.nodes[friend].person, routeTime(now),
          packet.details[friend].at != null, c.phoneAway);
      });
    }
  }
  // Discovery is an explicit simulator action. EF27 can learn from the
  // response, but never requires a traceroute before every ordinary DM.
  function traceThenSend(t) {
    afterTrace = (now) => {
      afterTrace = null;
      events.add(now, sendProbe);
    };
    events.add(t, startTrace);
  }
  function finishDiscovery(t) {
    // A returned trace releases the DM at the exact decode time. Failing
    // that, release on the first second after all possible copies finish.
    if (afterTrace && !tracesOnAir && !hasWork((p) => p.tracing)) afterTrace(t);
  }
  let backgroundThrough = drainEnd, liveState;
  if (traceFirst && follow && probeTimes.length === 1) {
    const [at] = probeTimes;
    events.run(at, true);
    discovery = { at, meter: shared.meters.milliseconds(source, at) / 600 };
    traceThenSend(at);
    let tick = at;
    while (afterTrace) {
      events.run(++tick, true);
      finishDiscovery(tick);
    }
    // Even an exceptionally delayed failed trace must release its DM
    // before the drain loop checks the DM's queue and in-flight copies.
    backgroundThrough = Math.max(backgroundThrough, Math.ceil(tick / 10) * 10);
  } else {
    // Historical series and isolated path studies start with prior route
    // evidence. Keep their preflight and scheduled send times reproducible.
    if (traceFirst && !c.omitProbes) events.add(-50, startTrace);
    if (!forecast) for (const t of probeTimes) events.add(t, sendProbe);
  }
  if (rolling) {
    // The named Ranch walk has one agreed check-in on the festival clock.
    if (meetup && Number.isFinite(c.probeAt)) events.add(c.probeAt, t => {
      requestedAt = t;
      sendProbe(t, true);
    });
    let clock = 0,
      requestedAt;
    const earlier = { all: 0, partial: 0, missed: 0, unsent: 0 };
    const received = (p) => friend >= 0 ? Number(p.seen[friend] > 0) : p.hits;
    const targets = (p) => friend >= 0 ? 1 : p.targets;
    const canRetry = (p) => p?.pending && p.remaining > 0;
    // Queue and in-flight counts include replies and receipts. Only the
    // request and the first DM reply can have a retry timer of their own.
    const complete = (p) => !p.airborne && !p.queueStats.waiting && !canRetry(p) && !canRetry(p.reply);
    const probeStatus = () => {
      const p = probes.at(-1);
      if (!p) return requestedAt == null ? undefined : { at: requestedAt, tracing: true };
      // A new send doesn't stop older floods. Keep only active requests
      // and the latest result, reducing finished requests to four counts.
      let active = 0;
      for (let i = 0; i < probes.length - 1; i++) {
        const old = probes[i];
        if (!complete(old)) probes[active++] = old;
        else if (!old.tries) earlier.unsent++;
        else if (received(old) === targets(old)) earlier.all++;
        else if (received(old)) earlier.partial++;
        else earlier.missed++;
      }
      probes[active] = p;
      probes.length = active + 1;
      // Process each TX once, even when a long flood runs for hours.
      while (p.countedTx < p.events.length) {
        const e = p.events[p.countedTx++];
        if (e.wave && !e.reply) p.liveRelays++;
      }
      const done = complete(p);
      const lostBeforeStart = !!p.message?.dropped && !p.tries;
      return {
        at: requestedAt,
        number: p.number,
        starts: p.tries,
        relays: p.liveRelays,
        received: received(p),
        targets: targets(p),
        done,
        ack: !!p.confirmed,
        dropped: done && lostBeforeStart,
        ...(p.phoneLimited && { phoneLimited: true }),
        retrying: !done && lostBeforeStart,
        queueStats: { ...p.queueStats },
        earlier: { active, ...earlier },
      };
    };
    // After the first rate edit, the independent equal-rate handset
    // Poisson processes are equivalent to one process with a uniform
    // writer draw. Integrate the remaining hazard over each second, even
    // while dragging. Zero freezes this clock only. Never cancel an
    // existing radio request, relay, retry, GPS fix or manual send.
    const arrivals = random(c.seed + 99071);
    const senderDraw = random(c.seed + 99073);
    const kindDraw = random(c.seed + 99079);
    const sizeDraw = random(c.seed + 99083);
    let remaining = -logSurvival(arrivals());
    function offerSecond() {
      const intensity = c.messagesPerHour / 3600;
      if (!intensity) return;
      while (remaining < intensity) {
        const t = clock + remaining / intensity;
        const { squad, request } = writers[Math.floor(senderDraw() * writers.length)];
        const message = routineMessage(c, squad, kindDraw(), sizeDraw, shares);
        const choice = senderDraw();
        events.add(t, (now) => request(now, message, choice));
        remaining -= logSurvival(arrivals());
      }
      remaining -= intensity;
    }
    function tune(patch) {
      if (patch.messagesPerHour != null) {
        const rate = patch.messagesPerHour;
        if (!Number.isFinite(rate) || rate < 0 || rate > maxHourly) throw Error('Invalid hourly rate');
        c.messagesPerHour = rate;
        retuned = true;
      }
      if (patch.textMix) {
        const split = kinds.map(k => patch.textMix[k]);
        if (split.some(v => !Number.isInteger(v) || v < 0) || split.reduce((a, b) => a + b) !== 100)
          throw Error('Invalid text mix');
        c.textMix = { ...patch.textMix };
        c.mixedTraffic = true;
        mixChanged = true;
      }
      shares = routineShares(c);
      if (patch.walking != null) {
        walked = routeTime(clock);
        walkAt = clock;
        walking = !!patch.walking;
      }
    }
    const read = () => {
      const sample = load.read(clock);
      sample.walk = routeTime(clock);
      sample.row.rate = messageRate(c);
      sample.row.pendingGPS = pendingGPS;
      if (lastPhoneText) sample.row.phoneLimited = phoneLimited;
      sample.row.walking = walking && sample.walk < routeEnd;
      if (routed) sample.row.movement = radioMovement(mapBase, motionConfig, sample.walk);
      sample.row.observer = observer.read(shared.meters.seconds(source, clock), shared.queues[source].length, clock);
      if (scaling) sample.row.observer.routineHops = scaling.limit(source, 'position', c.hops);
      sample.health = health.sample(clock, shared.queues, messages);
      study?.onQueues?.(clock, shared.queues);
      sample.test = probeStatus();
      return sample;
    };
    events.run(0, true);
    const session = {
      initial: read(),
      points: stations.points,
      radius: health.data.radius,
      advance(seconds = 1, inject = false, edits) {
        if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) throw Error('Invalid clock step');
        if (edits) tune(edits);
        if (inject) {
          // The first explicit DM can
          // request discovery on this same channel, with normal retries.
          if (requestedAt != null && !probes.length) throw Error('Route discovery in progress');
          if (requestedAt == null && traceFirst) {
            if (forecast) discovery = { at: clock, meter: shared.meters.milliseconds(source, clock) / 600 };
            traceThenSend(clock);
          }
          else events.add(clock, sendProbe);
          requestedAt = clock;
        }
        const samples = [];
        for (let i = 0; i < seconds; i++) {
          if (retuned) offerSecond();
          events.run(++clock, true);
          finishDiscovery(clock);
          const sample = read();
          if (i === 0 && edits) sample.row.edits = edits;
          samples.push(sample);
        }
        return samples;
      },
    };
    if (!forecast) return session;
    let edit = 0, prior = session.initial;
    // Use precisely the same second-boundary ordering as the visible
    // stream, including live tuning, discovery and subsequent arrivals.
    do {
      const patch = forecast.edits[edit]?.at === clock ? forecast.edits[edit++].patch : undefined;
      const inject = clock === forecast.at;
      if (inject) {
        if (patch) tune(patch);
        liveState = {
          rate: messageRate(c), walk: routeTime(clock), walking, routeEnd,
          waiting: prior.health.depth[source], networkWaiting: prior.health.network.pending,
          drops: prior.health.network.drops, requests: 0, transmissions: 0,
          meter: prior.meter, busy: prior.busy,
        };
      }
      const [sample] = session.advance(1, inject, inject ? undefined : patch);
      prior = sample;
      if (liveState) {
        const { text, group, dm } = sample.row.requests;
        liveState.requests += text + group + dm;
        liveState.transmissions += sample.row.tx;
      }
      if (clock % 60 === 0) progress?.(clock, null, forecast.at);
    } while (!probes.length || afterTrace || airborne || hasWork(p => p.root));
    backgroundThrough = clock;
    liveState.through = clock;
  } else events.run(backgroundThrough);
  // Check only work descended from selected requests. Routine traffic
  // continues indefinitely, so the whole event heap never becomes empty.
  // Chunk size only affects progress notifications, never the event clock.
  // Interactive Friday reviews observe the first five model minutes.
  // A cutoff leaves outstanding copies pending. It never expires a queue
  // entry or changes the background traffic, even beyond the chart window.
  const reviewWindow = festival && !rolling && !traceFirst && !c.followAllRelays && probeTimes.length === 1;
  if (reviewWindow && airborne) for (const p of probes) if (p.airborne) p.truncated = true;
  if (follow && !reviewWindow) {
    let through = backgroundThrough;
    while (airborne || hasWork((p) => p.root)) {
      through += 10;
      if (progress && through % 60 === 10) {
        const p = probes.length === 1 && probes[0];
        progress(through - 10, p?.group ? { hits: p.hits, targets: p.targets, last: p.lastHit } : null);
      }
      events.run(through);
    }
    backgroundThrough = through;
  }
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
      for (const { wave, p, queuedAt, opaque } of q) {
        if (p.root) {
          p.root.truncated = true;
          (p.root.openWaits ??= []).push(queuedAt - p.root.requestedAt);
          if (opaque) p.root.openOpaque = (p.root.openOpaque ?? 0) + 1;
        }
        if (!wave && p.message && p.message.start == null) p.message.queued = true;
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
    if (first.walk != null) return distance(location(source, first.walk), location(friend, first.walk));
    const { nodes } = scans[first.snapshot];
    return distance(nodes[source], nodes[friend]);
  }
  const trials = probes.map((p, i) => ({
    at: p.requestedAt,
    ...(liveState && { live: liveState }),
    ...(plan && { meetupArrivals: festivalMeetupArrivals(mapBase, motionConfig) }),
    ...(checkIn && { checkIn }),
    ...(walkCycle && { walkCycle }),
    senderMeter: p.senderMeter,
    senderBusy: senderAir ? clamp((senderAir[i] * 100) / 60, 0, 100) : null,
    busyDeferrals: p.busyDeferrals,
    routing: p.routeInfo,
    echo: p.echo ?? null,
    firstOverheard: p.firstOverheard ?? null,
    originAttempts: p.tries,
    ...(p.phoneLimited && { phoneLimited: true }),
    broadcastAck: !!(c.broadcastAck && !p.pki),
    trace: p.trace,
    queueStats: p.queueStats,
    openWaits: p.openWaits,
    ...(p.openOpaque && { openOpaque: p.openOpaque }),
    removals: p.removals,
    events: p.events,
    end: p.events.reduce((last, e) => Math.max(last, e.end), 0),
    truncated: !!p.truncated,
    // Last observed TX end can precede the cutoff (queued) or exceed it
    // (in flight). Report the actual observation limit on the same clock.
    observationEnd: p.truncated ? drainEnd - p.requestedAt : undefined,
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
    const until = trial.at + trialEnd(trial);
    while (ambient.length && ambient.at(-1).t >= until) ambient.pop();
  }
  for (const trial of trials) {
    trial.route = receptionPath(trial, friend);
    trial.reply = receptionPath(trial, source, true);
  }
  const delivered = trials.filter((p) => p.route.length).length,
    confirmed = trials.filter((p) => p.reply.length).length;
  // The single-trace export is chronological even if trial 1 never sent.
  const example = probes.length ? 0 : -1;
  const sample = probes[example];
  const percentile = (a, q) => a[Math.floor((a.length - 1) * q)];
  const pct = (a, b) => (b ? (100 * a) / b : null);
  const delivery = {
    ...(plan && { festival: festivalReport(plan) }),
    reach, delivered, confirmed, trials, example, probes: probes.length,
    trace: sample?.trace ?? [], parent: sample?.parent ?? new Int32Array(n).fill(-1),
    exampleAt: sample?.requestedAt ?? null, mesh: probes.length ? pct(mean, receivers) : null,
  };
  if (forecast) return { ...delivery, backgroundThrough, queueDrops, sourceDrops, ...(lastPhoneText && { phoneLimited }) };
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
    ...(rearm && { rxRearms }),
    ...(isolated && {
      isolatedOverlap: trials.some((p, i) => i + 1 < trials.length && p.at + p.end > trials[i + 1].at),
    }),
    campStats: campStats.map((stats, i) => ({ ...stats, txSeconds: txTime[c.users + i] })),
    queueDrops,
    backgroundThrough: isolated ? null : backgroundThrough,
    sourceDrops,
    unsent,
    ...delivery,
    text: pct(textHits, textPairs),
    textTargets: textPairs,
    textWithin30,
    positions: pct(uplinkHits, uplink),
    onAirPos,
    positionStartsInWindow,
    stalePositions,
    publicQueued: uplink,
    publicOrigins: fixes.size,
    heardOrigins: campFixes.size,
    dm,
    dmHits,
    dmWithin30,
    humanReplies,
    ...(lastPhoneText && { phoneLimited }),
    unavailableSquadRequests,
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
    ...fleet(c, txTime, end, hardware.isX1),
  };
}
