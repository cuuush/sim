// Sum detectable on-air copies, including overlaps. Unsent requests
// contribute nothing. The separate busy meter coalesces overlaps.
// Both engines sample on whole seconds. Store only the trailing minute
// and in-flight tails, independent of how many frames overlap.
export function listenerAirtime(count) {
  const bins = new Map();
  const window = new Float64Array(count * 2);
  let next = -60;
  function record(heard, start, end, wave) {
    const offset = wave ? count : 0;
    for (let t = Math.max(start, -60); t < end; ) {
      const second = Math.floor(t);
      const until = Math.min(end, second + 1);
      let bin = bins.get(second);
      if (!bin) {
        bin = new Float64Array(window.length);
        bins.set(second, bin);
      }
      for (let i = 0; i < count; i++) if (heard[i]) bin[offset + i] += until - t;
      t = until;
    }
  }
  function read(t) {
    for (; next < t; next++) {
      const entering = bins.get(next);
      const leaving = bins.get(next - 60);
      for (let i = 0; i < window.length; i++)
        window[i] += (entering ? entering[i] : 0) - (leaving ? leaving[i] : 0);
      if (leaving) bins.delete(next - 60);
    }
    const airSum = [],
      relayAir = [];
    for (let i = 0; i < count; i++) {
      const origin = Math.max(0, window[i]);
      const relay = Math.max(0, window[count + i]);
      airSum.push(((origin + relay) * 100) / 60);
      relayAir.push((relay * 100) / 60);
    }
    return { airSum, relayAir };
  }
  return { record, read };
}

// One-second bins are split at the actual start and end of each radio's
// union of detectable intervals. Include warm-up to avoid an empty first minute.
export function loadMonitor(users, end, listeners = null, receiver = null) {
  const series = Array.from({ length: end }, () => ({
    busy: 0,
    p95: 0,
    tx: 0,
    textTx: 0,
    posTx: 0,
    relays: 0,
    burst: 0,
    position: 0,
    demand: 0,
    deferred: 0,
    collision: 0,
  }));
  const transmissions = [],
    entering = [],
    monitors = (listeners?.points ?? []).map((point) => ({
      ...point,
      busy: new Float32Array(end),
      ...(receiver && { meter: new Float64Array(end), mix: [] }),
      airSum: new Float32Array(end),
      relayAir: new Float32Array(end),
    })),
    copies = listenerAirtime(monitors.length),
    tails = new Float64Array(monitors.length).fill(-60),
    width = users + monitors.length;
  // Frames arrive in start order. Finalize each elapsed second at the
  // next start, retaining just the trailing minute plus in-flight airtime.
  // Recycle a second's buffer once its subtraction is complete.
  const bins = [],
    free = [],
    waits = [];
  const initial = { busy: 0, monitors: [], airSum: [], relayAir: [] };
  const window = new Float64Array(width),
    values = new Float64Array(users);
  let elapsed = 0;
  let opaqueRelays = 0,
    requestedAir = 0,
    radioSeconds = 0;
  function occupancy(id, start, finish) {
    if (id < users) record(id, start, finish);
  }
  function record(id, start, finish) {
    for (let t = Math.max(-60, start); t < Math.min(finish, end); ) {
      const s = Math.floor(t),
        until = Math.min(finish, s + 1);
      const bin = (bins[s + 60] ??= free.pop() ?? new Float64Array(width));
      bin[id] += until - t;
      t = until;
    }
  }
  function offered(t, kind, air) {
    const row = series[Math.floor(t)];
    row.demand++;
    if (kind === 'position' || kind === 'privateFix') row.position++;
    requestedAir += air;
  }
  function start(t, finish, wave, born, from, kind, scan, opaque = false, audience) {
    advance(Math.min(end, Math.floor(t)) + 60);
    if (!wave && born >= 0 && born < end) waits.push(t - born);
    // Let a single-message replay reference the same observation, without
    // duplicating the main transmission log.
    const event = t < end && finish > 0 ? { from, t, end: finish, kind, wave } : null;
    if (event && audience) event.audience = audience;
    if (t < 0 && event) entering.push(event);
    if (t >= 0 && t < end) {
      const row = series[Math.floor(t)];
      row.tx++;
      if (wave && opaque) opaqueRelays++;
      if (wave) row.relays++;
      else if (kind === 'text' || kind === 'dm' || kind === 'probe') row.textTx++;
      else if (kind === 'position' || kind === 'privateFix') row.posTx++;
      transmissions.push(event);
    }
    // Sum every copy first, then merge overlaps for local busy time.
    if (listeners && t < end) {
      const audible = listeners.heard(scan, from, t);
      copies.record(audible, t, Math.min(finish, end), wave);
      for (let i = 0; i < monitors.length; i++) {
        if (!audible[i] || finish <= tails[i]) continue;
        record(users + i, Math.max(t, tails[i]), finish);
        tails[i] = finish;
      }
    }
    radioSeconds += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
    return event;
  }
  function advance(until) {
    while (elapsed < until) {
      const s = elapsed++,
        bin = bins[s],
        old = s >= 60 && bins[s - 60];
      for (let i = 0; i < width; i++) {
        window[i] += (bin ? bin[i] : 0) - (old ? old[i] : 0);
        const busy = Math.max(0, Math.min(100, (window[i] * 100) / 60));
        if (i < users) values[i] = busy;
        else if (s >= 60) monitors[i - users].busy[s - 60] = busy;
        else if (s === 59) initial.monitors.push(busy);
      }
      if (old) {
        bins[s - 60] = null;
        free.push(old.fill(0));
      }
      if (s === 59) {
        initial.busy = values.sort()[Math.floor((users - 1) * 0.5)];
        Object.assign(initial, copies.read(0));
      }
      if (s < 60) continue;
      if (monitors.length) {
        // The first visible bin is [0, 1) and its reading is at t=1.
        const index = s - 60;
        const { airSum, relayAir } = copies.read(index + 1);
        for (let i = 0; i < monitors.length; i++) {
          monitors[i].airSum[index] = airSum[i];
          monitors[i].relayAir[index] = relayAir[i];
        }
      }
      values.sort();
      const row = series[s - 60];
      row.busy = values[Math.floor((users - 1) * 0.5)];
      row.p95 = values[Math.floor((users - 1) * 0.95)];
    }
  }
  function sample(t) {
    if (!receiver) return;
    const meter = receiver.read(t);
    const mix = receiver.mix(t);
    if (!t) Object.assign(initial, { meter, mix });
    else for (let i = 0; i < monitors.length; i++) {
      monitors[i].meter[t - 1] = meter[i];
      monitors[i].mix[t - 1] = mix[i];
    }
  }
  function finish() {
    advance(end + 60);
    waits.sort((a, b) => a - b);
    const quantile = (q) => waits[Math.floor(q * (waits.length - 1))] ?? null;
    return {
      series,
      initial,
      monitors,
      transmissions,
      entering,
      burst: series.reduce((total, row) => total + row.burst, 0),
      opaqueRelays,
      requestedAir,
      radioSeconds,
      wait50: quantile(0.5),
      wait95: quantile(0.95),
      peak: Math.max(...series.map((p) => p.busy)),
      over25: series.filter((p) => p.busy >= 25).length,
      over40: series.filter((p) => p.busy >= 40).length,
      starts: waits.length,
    };
  }
  return { occupancy, start, offered, sample, finish, series };
}
