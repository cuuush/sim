// One-second bins are split at the actual start and end of each radio's
// union of detectable intervals. Include warm-up to avoid an empty first minute.
export function loadMonitor(users, end, listeners = null) {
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
    monitors = (listeners?.points ?? []).map((point) => ({ ...point, busy: new Float32Array(end) })),
    tails = new Float64Array(monitors.length).fill(-60),
    width = users + monitors.length;
  const bins = new Float64Array(width * (end + 60)),
    waits = [];
  let requestedAir = 0,
    radioSeconds = 0;
  function occupancy(id, start, finish) {
    if (id < users) record(id, start, finish);
  }
  function record(id, start, finish) {
    for (let t = Math.max(-60, start); t < Math.min(finish, end); ) {
      const s = Math.floor(t),
        until = Math.min(finish, s + 1);
      bins[(s + 60) * width + id] += until - t;
      t = until;
    }
  }
  function offered(t, kind, air) {
    const row = series[Math.floor(t)];
    row.demand++;
    if (kind === 'position' || kind === 'privateFix') row.position++;
    requestedAir += air;
  }
  function start(t, finish, wave, born, from, kind, scan) {
    if (!wave && born >= 0 && born < end) waits.push(t - born);
    if (t < 0 && finish > 0) entering.push({ from, t, end: finish, kind, wave });
    if (t >= 0 && t < end) {
      const row = series[Math.floor(t)];
      row.tx++;
      if (wave) row.relays++;
      else if (kind === 'text' || kind === 'dm' || kind === 'probe') row.textTx++;
      else if (kind === 'position' || kind === 'privateFix') row.posTx++;
      transmissions.push({ from, t, end: finish, kind, wave });
    }
    // Frames arrive in start order. A simultaneous transmission can extend
    // the local occupied interval, but overlapping airtime counts only once.
    if (listeners && t < end) {
      const audible = listeners.heard(scan, from);
      for (let i = 0; i < monitors.length; i++) {
        if (!audible[i] || finish <= tails[i]) continue;
        record(users + i, Math.max(t, tails[i]), finish);
        tails[i] = finish;
      }
    }
    radioSeconds += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
  }
  function finish() {
    const initial = { busy: 0, monitors: [] };
    const window = new Float64Array(width),
      values = new Float64Array(users);
    for (let s = 0; s < end + 60; s++) {
      const offset = s * width,
        old = (s - 60) * width;
      for (let i = 0; i < width; i++) {
        window[i] += bins[offset + i] - (s >= 60 ? bins[old + i] : 0);
        const busy = Math.max(0, Math.min(100, (window[i] * 100) / 60));
        if (i < users) values[i] = busy;
        else if (s >= 60) monitors[i - users].busy[s - 60] = busy;
        else if (s === 59) initial.monitors.push(busy);
      }
      if (s === 59) initial.busy = values.sort()[Math.floor((users - 1) * 0.5)];
      if (s < 60) continue;
      values.sort();
      const row = series[s - 60];
      row.busy = values[Math.floor((users - 1) * 0.5)];
      row.p95 = values[Math.floor((users - 1) * 0.95)];
    }
    waits.sort((a, b) => a - b);
    const quantile = (q) => waits[Math.floor(q * (waits.length - 1))] ?? null;
    return {
      series,
      initial,
      monitors,
      transmissions,
      entering,
      burst: series.reduce((total, row) => total + row.burst, 0),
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
  return { occupancy, start, offered, finish, series };
}
