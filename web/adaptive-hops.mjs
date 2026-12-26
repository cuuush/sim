// EF27 5741a58, HopScalingModule.{h,cpp}, Default.h:53–68. Only the
// counters affecting radio decisions are modeled. No persisted history,
// trend logging or pre-seeded neighbors. Each radio has its own sample.
import { random } from './scene.mjs';

const capacity = 128;
const windowBits = 0x1fff; // Current hour and the previous twelve.
const routine = new Set(['position', 'privateFix', 'telemetry', 'nodeinfo', 'beacon']);

function identity(seed, node, index) {
  const id = node.radioId ?? node.person ?? index;
  const slot = 2 * id + Number(!!node.beacon);
  // The card serial numbers are unknown. Preserve the synthetic relay
  // byte from next-hop.mjs by rotating the same 32-bit draw.
  const raw = Math.floor(random(seed + 134731 + Math.imul(slot, 0x6d2b79f5))() * 2 ** 32);
  const number = node.nodeNum ?? (raw << 8) | (raw >>> 24);
  return {
    hash: Math.imul(number, 2654435761) >>> 16,
    salt: Math.floor(random(seed + 43889 + Math.imul(slot, 0x6d2b79f5))() * 65536),
  };
}

// HopScalingModule.cpp:342–381. Compact expired samples before halving
// the admitted population. The counting filter can stay tighter for 13 rolls.
function trim(s) {
  let keep = 0;
  for (let i = 0; i < s.count; i++) {
    if (s.history[i] & windowBits) s.history[keep++] = s.history[i];
  }
  s.count = keep;
  if (s.count * 100 < capacity * 80 || s.sample === 128) return;
  s.sample *= 2;
  s.filter = Math.max(s.filter, s.sample);
  s.hold = 13;
  keep = 0;
  for (let i = 0; i < s.count; i++) {
    if (!((s.history[i] >>> 16) & (s.sample - 1))) s.history[keep++] = s.history[i];
  }
  s.count = keep;
}

// HopScalingModule.cpp:180–335. One 32-bit record packs the receiver's
// salted origin hash, most recently observed hop depth and seen-hour bits.
function rollHour(s, pct) {
  const counts = new Uint16Array(8);
  let active = 0;
  for (let i = 0; i < s.count; i++) {
    const entry = s.history[i];
    if (entry & windowBits && !((entry >>> 16) & (s.filter - 1))) {
      counts[(entry >>> 13) & 7] += s.filter;
      active++;
    }
    s.history[i] = (entry & ~windowBits) | ((entry << 1) & windowBits);
  }
  s.direct = counts[0];
  if (active * 100 < capacity * 20 && s.sample > 1) s.sample /= 2;
  if (s.filter > s.sample) {
    if (s.hold) s.hold--;
    if (!s.hold) s.filter = Math.max(s.sample, s.filter / 2);
  }

  // Stop at the first depth covering 40 estimated origins. Permit one
  // extra hop only if the next bucket keeps the cumulative total small.
  const ceiling = pct >= 25 ? 50 : pct >= 20 ? 60 : 80;
  let total = 0;
  for (let hops = 0; hops < 7; hops++) {
    total += counts[hops];
    if (total >= 40) return hops + Number(total + counts[hops + 1] <= ceiling);
  }
  return 7;
}

export function createHopScaling(c, nodes) {
  const radios = nodes.map((node, index) => ({
    ...identity(c.seed ?? 0, node, index),
    history: new Uint32Array(capacity),
    count: 0,
    sample: 1,
    filter: 1,
    hold: 0,
    ticks: 0,
    confirmations: 0,
    congested: false,
    required: 7,
    direct: 0,
  }));

  // NodeDB.cpp:4329–4345. Caller supplies readable RF observations of
  // the original sender. Relaying an opaque packet teaches no identity.
  function observe(id, source, hops) {
    if (id === source) return;
    const s = radios[id];
    const hash = radios[source].hash ^ s.salt;
    if (hash & (s.sample - 1)) return;
    const record = (hash << 16) | (Math.max(0, Math.min(7, hops)) << 13) | 1;
    for (let i = 0; i < s.count; i++) {
      if (s.history[i] >>> 16 === hash) {
        s.history[i] = record | (s.history[i] & windowBits);
        return;
      }
    }
    // As in samplePacketForHistogram, test admission before trimming.
    if (s.count * 100 >= capacity * 80) trim(s);
    if (s.count < capacity) s.history[s.count++] = record;
  }

  // First call ~30 seconds after boot, then every 300 seconds. Congestion
  // can change between rolls but only an hourly roll changes the budget.
  function tick(id, smoothedChannelUtilPct) {
    const s = radios[id];
    const pct = Math.round(Math.fround(smoothedChannelUtilPct));
    const change = s.congested ? pct <= 12 : pct >= 20;
    s.confirmations = change ? s.confirmations + 1 : 0;
    if (s.confirmations === 3) {
      s.congested = !s.congested;
      s.confirmations = 0;
    }
    if (++s.ticks < 13) return;
    s.ticks = 1;
    const suggested = rollHour(s, pct);
    // All modeled radios, including camp beacons, are CLIENTs (floor 0).
    s.required = s.congested ? suggested : Math.min(7, s.required + 1);
  }

  // Router.cpp:631–651. Apply once at the origin, never at a relay.
  function limit(id, kind, configured) {
    return routine.has(kind) ? Math.min(configured, radios[id].required) : configured;
  }
  return { observe, tick, limit, direct: (id) => radios[id].direct };
}
