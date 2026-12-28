import { receivers } from './receivers.mjs';
import { index, pathLoss } from './rf.mjs';
import { simulate } from './network.mjs';

// RAK13302 datasheet VD. Conducted RF output (not firmware setting) vs
// peak current in mA at 5 V. At intermediate outputs use the next larger
// measured point as a stress case, not an interpolated average.
export const usKit = 24.5;
const draw = [
  [9, 110],
  [12, 170],
  [15, 230],
  [18, 300],
  [21, 410],
  [24, 560],
  [27, 740],
  [30, 1000],
];
export function campEnergy(c, seconds, window = 240) {
  const duty = Math.min(1, Math.max(0, seconds / window));
  const [sample, peak] = draw.find(([dbm]) => dbm >= c.beaconPower) || draw.at(-1);
  const idle = c.campIdle;
  const watts = (5 * (idle + (peak - 12) * duty)) / 1000;
  // 3.7 V-equivalent pack capacity. Allow 20% for conversion and reserve.
  const usableWh = (3.7 * c.campBattery * 0.8) / 1000;
  return { duty, watts, usableWh, peak, sample, hours: usableWh / watts, weekendWh: watts * 96 };
}

export function directCoverage(c, scan, id) {
  const { nodes, terrain, loss } = scan;
  const n = nodes.length,
    p = nodes[id];
  if (!p?.beacon) throw Error('Choose a camp beacon');
  const { levels, camp: threshold } = receivers(c, nodes);
  const rows = [];

  const paths = loss.slice(id * n, id * n + c.users);
  const base = new Float64Array(c.users);
  const reduced = Float64Array.from(paths, (v, i) => {
    const d = pathLoss(terrain, c, p, nodes[i], []);
    base[i] = d.loss;
    // An explicit stress test, not a fitted replacement for the ground term.
    return d.blocked ? v - 0.5 * Math.max(0, d.bounce) : v;
  });
  const height = (mast) => {
    const settings = { ...c, mast };
    return Float64Array.from(
      paths,
      (v, i) => v + pathLoss(terrain, settings, { ...p, radioHeight: mast }, nodes[i]) - base[i],
    );
  };
  function compare(label, values, power, delta = 0) {
    let down = 0,
      up = 0,
      both = 0;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      const out = power - v + delta >= levels[i],
        back = c.power - v + delta >= threshold;
      down += Number(out);
      up += Number(back);
      both += Number(out && back);
    }
    rows.push({ label, down, up, both });
  }
  compare('Current', paths, c.beaconPower);
  compare('At card height', height(c.handheld), c.beaconPower);
  for (const mast of [2.4, 3, 5])
    if (mast !== c.handheld && mast !== (p.radioHeight ?? c.mast))
      compare(mast + ' m mast', height(mast), c.beaconPower);
  compare('Weaker ground loss', reduced, c.beaconPower);
  compare('At card power', paths, c.power);
  compare('At card gain', paths, c.beaconPower, c.cardGain - c.beaconGain);
  if (c.beaconPower !== usKit) compare('RAK · 24.5 dBm', paths, usKit);
  if (c.beaconPower !== 30) compare('1 W test only', paths, 30);
  let unique = 0,
    any = 0;
  for (let i = 0; i < c.users; i++) {
    let count = 0;
    for (let j = c.users; j < n; j++) if (c.power - loss[i * n + j] >= threshold) count++;
    if (count) any++;
    if (count === 1 && c.power - paths[i] >= threshold) unique++;
  }
  return { rows, unique, any, elevation: terrain.ground[index(p.x, p.y)] };
}

// Paired outage tests use background messages only, with no artificial
// probes. Recompute contention, suppression, and position gates each time.
export function* campStudy({ c, beacon, frame, source = 0 }, scans) {
  const scan = scans[frame];
  yield { coverage: directCoverage(c, scan, beacon) };
  const ids = Array.from({ length: c.beacons }, (_, i) => c.users + i);
  const run = (label, offlineBeacons = []) => {
    const r = simulate({ ...c, omitProbes: true, offlineBeacons }, scans, source);
    const stats = r.campStats[beacon - c.users];
    return {
      label,
      stats,
      energy: campEnergy(c, stats.txSeconds),
      texts: r.counts.text ?? 0,
      text: r.text,
      busy: r.busy,
      positions: r.heardOrigins,
      origins: r.publicOrigins,
    };
  };
  yield run('All active');
  yield run('This one off', [beacon]);
  if (ids.length > 1) {
    yield run(
      'Only this one',
      ids.filter((i) => i !== beacon),
    );
    yield run('All off', ids);
  }
}
