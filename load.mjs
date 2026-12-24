// One-second bins are split at the actual start and end of each radio's
// union of detectable intervals. Include warm-up to avoid an empty first minute.
export function loadMonitor(users, end) {
  const series = Array.from({ length: end }, () => ({
    busy: 0,
    p95: 0,
    tx: 0,
    position: 0,
    demand: 0,
    deferred: 0,
    collision: 0,
  }));
  const bins = new Float64Array(users * (end + 60)),
    waits = [];
  let requestedAir = 0,
    radioSeconds = 0;
  function occupancy(id, start, finish) {
    if (id >= users) return;
    for (let t = Math.max(-60, start); t < Math.min(finish, end); ) {
      const s = Math.floor(t),
        until = Math.min(finish, s + 1);
      bins[(s + 60) * users + id] += until - t;
      t = until;
    }
  }
  function offered(t, kind, air) {
    const row = series[Math.floor(t)];
    row.demand++;
    if (kind === 'position' || kind === 'privateFix') row.position++;
    requestedAir += air;
  }
  function start(t, finish, wave, born) {
    if (!wave && born >= 0 && born < end) waits.push(t - born);
    if (t >= 0 && t < end) series[Math.floor(t)].tx++;
    radioSeconds += Math.max(0, Math.min(end, finish) - Math.max(t, 0));
  }
  function finish() {
    const window = new Float64Array(users),
      values = new Float64Array(users);
    for (let s = 0; s < end + 60; s++) {
      const offset = s * users,
        old = (s - 60) * users;
      for (let i = 0; i < users; i++) {
        window[i] += bins[offset + i] - (s >= 60 ? bins[old + i] : 0);
        values[i] = Math.max(0, Math.min(100, (window[i] * 100) / 60));
      }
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
