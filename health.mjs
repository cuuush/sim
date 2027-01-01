import { M } from './scene.mjs';

// Clock s shows the queue immediately before events at s, matching the
// completed airtime bins [0,s). Include the warm-up backlog, but count
// request and drop events only after the displayed clock starts.
export function healthAt(load, t, area = -1) {
  const h = load?.health;
  if (!h) return null;
  const i = Math.max(0, Math.min(h.duration, Math.floor(t || 0)));
  return (area < 0 ? h.network : h.areas[area])?.[i] ?? null;
}

const dropCounts = () => ({
  drops: 0,
  rejected: 0,
  evicted: 0,
  originDrops: 0,
  relayDrops: 0,
});
const snapshot = (totals) => ({
  ...totals,
  radios: 0,
  pending: 0,
  dmRelays: 0,
  groupOrigins: 0,
  groupRelays: 0,
  opaqueGroupRelays: 0,
  opaqueRelays: 0,
  opaquePositions: 0,
  oldestOpaque: 0,
  oldestGroup: 0,
  positions: 0,
  queuedRadios: 0,
  full: 0,
  maxDepth: 0,
  oldest: 0,
  textsOffered: 0,
  textsStarted: 0,
  textsWaitMax: 0,
  textsPending: 0,
  textsDropped: 0,
});

export const queueCapacity = 16;
export const areaRadius = 150; // metres around the same fixed RF listeners

// These are observations of the actual simulated radio queues, not inferred
// from utilization. A radio can lie in multiple listener areas or in none.
// Include every radio in the network denominator, including idle camp nodes.
export function queueHealth(scans, points, duration, routeTime = t => t, location = null) {
  const n = scans[0].nodes.length;
  const rolling = duration === Infinity;
  const depth = new Uint8Array((rolling ? 1 : duration + 1) * n);
  // Per-radio counts in [s-1,s), not lifetime totals. Row zero stays blank.
  const drops = new Uint16Array(depth.length);
  const network = [],
    areas = points.map(() => []);
  const series = [network, ...areas],
    totals = series.map(dropCounts);
  const data = { n, duration, radius: areaRadius, depth, drops, network, areas };
  const radius2 = (areaRadius / M) ** 2;

  // Bit zero covers the fleet. Each other bit selects one of the nine
  // passive listeners. Interpolate the same positions as the live map.
  function mask(id, t) {
    const seconds = Math.max(0, routeTime(t));
    let x, y;
    if (location) ({ x, y } = location(id, seconds));
    else {
      const minute = Math.min(seconds / 60, scans.length - 1), k = Math.floor(minute);
      const a = scans[k].nodes[id], b = minute === k ? a : scans[k + 1]?.nodes[id] ?? a;
      x = a.x + (b.x - a.x) * (minute - k);
      y = a.y + (b.y - a.y) * (minute - k);
    }
    let bits = 1;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if ((p.x - x) ** 2 + (p.y - y) ** 2 <= radius2) bits |= 1 << (i + 1);
    }
    return bits;
  }
  const fixed = scans.length === 1 ? scans[0].nodes.map((_, i) => mask(i, 0)) : null;
  const membership = (id, t) => fixed?.[id] ?? mask(id, t);
  // Retire completed text requests into counters. Keep only the records
  // that can still change (waiting or retrying) in a continuous session.
  const retired = rolling ? series.map(() => snapshot(dropCounts())) : null;
  const textAreas = [];
  function drop(t, id, evicted, wave) {
    if (t < 0 || t >= duration) return;
    drops[(rolling ? 0 : Math.floor(t) + 1) * n + id]++;
    const bits = membership(id, t);
    for (let i = 0; i < totals.length; i++) {
      if (!(bits & (1 << i))) continue;
      const area = totals[i];
      area.drops++;
      if (evicted) area.evicted++;
      else area.rejected++;
      if (wave) area.relayDrops++;
      else area.originDrops++;
    }
  }

  function sample(s, queues, messages) {
    const rows = totals.map(snapshot);
    const waiting = new Set();
    for (let id = 0; id < n; id++) {
      const q = queues[id],
        count = q.length;
      depth[(rolling ? 0 : s) * n + id] = count;
      let oldest = 0, dmRelays = 0, positions = 0;
      let opaqueRelays = 0, opaquePositions = 0, oldestOpaque = 0;
      let groupOrigins = 0, groupRelays = 0, opaqueGroupRelays = 0, oldestGroup = 0;
      for (const entry of q) {
        oldest = Math.max(oldest, s - entry.queuedAt);
        if (entry.wave && entry.opaque) {
          opaqueRelays++;
          if (entry.p.kind === 'privateFix') opaquePositions++;
          oldestOpaque = Math.max(oldestOpaque, s - entry.queuedAt);
        }
        if (entry.wave && entry.p.text && entry.p.pki) dmRelays++;
        if (entry.p.text && entry.p.group && !entry.p.pki) {
          if (!entry.wave) groupOrigins++;
          else {
            groupRelays++;
            if (entry.opaque) opaqueGroupRelays++;
          }
          oldestGroup = Math.max(oldestGroup, s - entry.queuedAt);
        }
        if (entry.p.kind === 'position' || entry.p.kind === 'privateFix') positions++;
        const m = entry.p.message;
        if (!entry.wave && m && m.start == null) waiting.add(m);
      }
      const bits = membership(id, s);
      for (let i = 0; i < rows.length; i++) {
        if (!(bits & (1 << i))) continue;
        const area = rows[i];
        area.radios++;
        if (!count) continue;
        area.pending += count;
        area.dmRelays += dmRelays;
        area.groupOrigins += groupOrigins;
        area.groupRelays += groupRelays;
        area.opaqueGroupRelays += opaqueGroupRelays;
        area.opaqueRelays += opaqueRelays;
        area.opaquePositions += opaquePositions;
        area.oldestOpaque = Math.max(area.oldestOpaque, oldestOpaque);
        area.oldestGroup = Math.max(area.oldestGroup, oldestGroup);
        area.positions += positions;
        area.queuedRadios++;
        if (count === queueCapacity) area.full++;
        area.maxDepth = Math.max(area.maxDepth, count);
        area.oldest = Math.max(area.oldest, oldest);
      }
    }

    // Attribute text/DM requests to where they were made, even after a
    // walk. A retry can rescue an evicted request. Count one first start,
    // and never count an evicted relay as a dropped original message.
    let kept = 0;
    for (let j = 0; j < messages.length; j++) {
      const m = messages[j];
      const bits = rolling ? (m.areaMask ??= membership(m.from, m.born)) : (textAreas[j] ??= membership(m.from, m.born));
      // An evicted first copy can be between queue attempts. Its radio
      // drop is permanent, but the text still has a chance to go on air.
      const pending = waiting.has(m) || m.retryPending;
      const retire = rolling && (m.start != null || !pending);
      if (rolling && !retire) messages[kept++] = m;
      for (let i = 0; i < rows.length; i++) {
        if (!(bits & (1 << i))) continue;
        const area = retire ? retired[i] : rows[i];
        area.textsOffered++;
        if (m.start != null) {
          area.textsStarted++;
          area.textsWaitMax = Math.max(area.textsWaitMax, m.start - m.born);
        } else if (pending) area.textsPending++;
        else if (m.dropped) area.textsDropped++;
      }
    }
    if (rolling) {
      messages.length = kept;
      rows.forEach((r, i) => {
        const old = retired[i];
        r.textsOffered += old.textsOffered;
        r.textsStarted += old.textsStarted;
        r.textsDropped += old.textsDropped;
        r.textsWaitMax = old.textsWaitMax;
      });
      const result = { network: rows[0], areas: rows.slice(1), depth: depth.slice(), drops: drops.slice() };
      drops.fill(0);
      return result;
    }
    for (let i = 0; i < rows.length; i++) series[i][s] = rows[i];
  }
  return { data, drop, sample };
}
