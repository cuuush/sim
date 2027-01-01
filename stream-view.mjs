// Keep a minute of completed measurements, plus a small lookahead for
// drawing the next RF frame. A slow worker stalls the clock, never skips
// packet events. The worker owns the only copy of the ongoing network.
import { recentDrops } from './queue-view.mjs';

export function streamView(load, pull, sender) {
  const first = load.initialSample;
  const health = (load.health = {
    stream: true,
    duration: 0,
    offset: 0,
    radius: load.radius,
    n: first.health.depth.length,
    depth: first.health.depth,
    drops: first.health.drops,
    network: [first.health.network],
    areas: first.health.areas.map((row) => [row]),
  });
  load.series = [];
  load.initial = {
    monitors: first.busy.slice(),
    meter: first.meter?.slice(),
    rf: first.rf?.slice(),
    mix: first.mix?.slice(),
    airSum: first.airSum.slice(),
    relayAir: first.relayAir.slice(),
  };
  for (const monitor of load.monitors) {
    if (first.meter) monitor.meter = [];
    if (first.rf) monitor.rf = [];
    if (first.mix) monitor.mix = [];
    monitor.airSum = [];
    monitor.relayAir = [];
  }
  load.transmissions = first.transmissions;
  load.meter = first.meter;
  const pending = [];
  // History stores only the coalesced changes sent to the worker. Keeping
  // these past the chart window lets a forecast rebuild even old queues.
  const history = [];
  let requested = 0,
    edits,
    editAt = null,
    send = false,
    sendAt = null,
    horizon = 0,
    shown = 0;
  let walked = first.walk ?? 0;
  function append(sample) {
    load.walk = walked = sample.walk ?? 0;
    shown = sample.t;
    load.series.push(sample.row);
    load.meter = sample.meter;
    load.test = sample.test;
    if (sample.test?.at === sendAt) sendAt = null;
    if (sample.row.edits && sample.t === editAt + 1) editAt = null;
    const q = sample.health;
    health.depth = q.depth;
    health.drops = q.drops;
    function record(history, row) {
      history.push(row);
      row.recent = recentDrops(history, history.length - 1);
      if (history.length > 61) history.shift();
    }
    record(health.network, q.network);
    load.monitors.forEach((m, i) => {
      m.busy.push(sample.busy[i]);
      if (m.meter) m.meter.push(sample.meter[i]);
      if (m.rf) m.rf.push(sample.rf[i]);
      if (m.mix) m.mix.push(sample.mix[i]);
      m.airSum.push(sample.airSum[i]);
      m.relayAir.push(sample.relayAir[i]);
      if (m.busy.length > 60) {
        load.initial.monitors[i] = m.busy.shift();
        if (m.meter) load.initial.meter[i] = m.meter.shift();
        if (m.rf) load.initial.rf[i] = m.rf.shift();
        if (m.mix) load.initial.mix[i] = m.mix.shift();
        load.initial.airSum[i] = m.airSum.shift();
        load.initial.relayAir[i] = m.relayAir.shift();
      }
      record(health.areas[i], q.areas[i]);
    });
    if (load.series.length > 60) load.series.shift();
    health.duration = load.series.length;
    health.offset = shown - health.duration;
  }
  return {
    sender,
    ceiling: () => horizon,
    // An in-flight pull has already reserved its full interval. A speed
    // change can make that interval last many wall seconds. Report the
    // exact request time even before the worker returns those samples.
    tune(patch) {
      edits = { ...edits, ...patch };
      editAt = horizon + requested;
    },
    get editAt() { return editAt; },
    // A just-edited rate can apply a few seconds ahead of the playhead.
    // Include that edit, without rewriting a previously computed interval.
    get at() { return Math.max(shown, editAt ?? 0); },
    snapshot() {
      const log = structuredClone(history);
      if (edits) log.push({ at: editAt, patch: structuredClone(edits) });
      return { at: this.at, edits: log };
    },
    get tuning() {
      return editAt != null;
    },
    motionAt(t) {
      const to = pending[0];
      if (to?.walk == null) return walked;
      let distance = to.walk - walked;
      if (load.walkCycle && distance < 0) distance += load.walkCycle;
      const time = walked + distance * Math.max(0, Math.min(1, t - shown));
      return load.walkCycle ? time % load.walkCycle : time;
    },
    inject() {
      send = true;
      sendAt = horizon + requested;
    },
    get sendAt() { return sendAt; },
    get sending() {
      return sendAt != null;
    },
    accept(samples) {
      requested = 0;
      horizon = samples.at(-1).t;
      pending.push(...samples);
      load.transmissions = load.transmissions
        .filter((e) => e.end > shown)
        .concat(samples.flatMap((s) => s.transmissions));
    },
    step(time, playing, speed) {
      while (pending.length && pending[0].t <= time) append(pending.shift());
      // One sampled second often takes more than 250 ms on a phone.
      // While walking at ordinary speed, start the next exact worker
      // interval early enough to absorb that latency without a clock stop.
      const lead = walked && speed <= 2 ? Math.max(1.25 * speed, 1) : 0.25 * speed;
      if (!playing || requested || horizon - time > lead) return;
      requested = Math.ceil(speed / 5);
      if (edits) history.push({ at: horizon, patch: structuredClone(edits) });
      pull(requested, send, edits);
      edits = undefined;
      send = false;
    },
  };
}
