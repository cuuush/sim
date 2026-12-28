// Seeed's Meshtastic consumption workbooks, US915. Current is in mA, capacity in mAh.
// T1000-E cells B2, C4, B7:B8, B15. MeshTracker X1 cells B2:B3, C5, B8:B9.
// The fleet split, usable fraction and interval between fixes are scenario assumptions.
export const energyDefaults = {
  battery: 700,
  idle: 12.05,
  tx: 148.53,
  x1Battery: 1100,
  x1Idle: 8.55,
  x1Tx: 123,
  x1Share: 50,
  gpsSeconds: 120,
};

// Give each radio a stable rank independent of traffic, placement and beacon count.
// A larger X1 share upgrades more radios without changing earlier assignments.
export function deviceOrder(users, seed) {
  const ids = Array.from({ length: users }, (_, i) => i);
  let state = seed ^ 0x68bc21eb || 1;
  for (let i = users - 1; i > 0; --i) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const j = Math.floor(((state >>> 0) / 4294967296) * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

// Preserve the fresh seeded permutation. Attach its percentile to the
// wearer so removing a different radio leaves their receiver unchanged.
export function assignHardware(nodes, users, seed) {
  const order = deviceOrder(users, seed);
  for (let i = 0; i < users; i++) nodes[order[i]].deviceRank = (i + 0.5) / users;
}

// Numeric-only fixtures and archived studies retain compact-index ordering.
export function cardModels(c, nodes, length = c.users) {
  const models = new Uint8Array(length);
  if (nodes?.[0]?.deviceRank != null) {
    const share = c.x1Share / 100;
    for (let i = 0; i < c.users; i++) models[i] = Number(nodes[i].deviceRank <= share);
  } else {
    const count = Math.round(c.users * c.x1Share / 100);
    const order = deviceOrder(c.users, c.seed);
    for (let k = 0; k < count; k++) models[order[k]] = 1;
  }
  return models;
}

function median(sorted) {
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Project the scored interval's TX duty per handheld. GPS draws additional current
// during acquisition. Cap at continuous acquisition for very short fix intervals.
export function fleet(c, txTime, end, models = cardModels(c)) {
  if (!(end > 0) || c.users > txTime.length) throw new RangeError('Incomplete fleet observation');
  const { users, battery, idle, tx, x1Battery, x1Idle, x1Tx, gpsSeconds } = c;
  const oldHours = [],
    newHours = [];
  const gps = (mA, seconds) => (gpsSeconds > 0 ? mA * Math.min(1, seconds / gpsSeconds) : 0);
  const oldGPS = gps(53.26, 5),
    newGPS = gps(15.796, 15);
  for (let i = 0; i < users; ++i) {
    const duty = Math.max(0, Math.min(1, txTime[i] / end));
    const isX1 = models[i];
    const current = isX1
      ? x1Idle * (1 - duty) + x1Tx * duty + newGPS
      : idle * (1 - duty) + tx * duty + oldGPS;
    const usable = (isX1 ? x1Battery : battery) * 0.85;
    (isX1 ? newHours : oldHours).push(usable / current);
  }
  const byRuntime = (a, b) => a - b;
  const hours = oldHours.concat(newHours).sort(byRuntime);
  return {
    life: median(hours),
    life10: hours[Math.floor((users - 1) / 10)] ?? null,
    below48: hours.filter((h) => h < 48).length,
    oldCount: oldHours.length,
    newCount: newHours.length,
    oldLife: median(oldHours.sort(byRuntime)),
    newLife: median(newHours.sort(byRuntime)),
  };
}
