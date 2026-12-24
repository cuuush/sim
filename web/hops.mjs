// Upper bound in a sorted array of times. A reception at exactly t counts.
export function through(times, t) {
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function replayScale(simulated, viewed) {
  function convert(t, from, to) {
    if (t <= from[0]) return to[0];
    if (t >= from.at(-1)) return to.at(-1);
    const i = through(from, t) - 1;
    return to[i] + (to[i + 1] - to[i]) * ((t - from[i]) / (from[i + 1] - from[i]));
  }
  return {
    toView: (t) => convert(t, simulated, viewed),
    fromView: (t) => convert(t, viewed, simulated),
  };
}

// The configured limit counts rebroadcasts. A direct reception uses zero
// relays. A later attempt can reach a radio at a different depth.
export const hopColors = [
  '#b6ff91',
  '#61dfff',
  '#cca0ff',
  '#ffbf57',
  '#ff9bcb',
  '#7bf5ce',
  '#92afff',
  '#ff997d',
];
export const hopName = (wave) => (wave ? 'Hop ' + wave : 'Direct');
export const hopColor = (wave) => hopColors[wave] ?? hopColors[0];

// Count each physical radio once, even if it cannot read the payload.
// Delivery to the selected audience is tracked separately by replayPlan.
export function hopGroups(trial, configured = 0) {
  const groups = Array.from({ length: configured + 1 }, () => []);
  for (const radio of trial.forward) {
    if (radio?.at == null || !(radio.receivedTx >= 0)) continue;
    const tx = trial.events[radio.receivedTx];
    if (!tx || tx.reply || tx.receipt) continue;
    const hop = tx.wave || 0;
    while (groups.length <= hop) groups.push([]);
    groups[hop].push(radio.at);
  }
  return groups.map((g) => g.sort((a, b) => a - b));
}

// Compare at the same elapsed time since the user's request, including
// queueing. Keep only first-decode times for handhelds. A resized crowd can
// reuse an index for someone else, so mark differences by object identity.
export function handheldReach(trial, nodes, users, source) {
  const at = new WeakMap(),
    times = [];
  for (let id = 0; id < users; id++) {
    if (id === source) continue;
    const radio = trial.forward[id];
    const when = radio?.receivedTx >= 0 ? radio.at : null;
    if (Number.isFinite(when)) times.push(when);
    at.set(nodes[id], when ?? Infinity);
  }
  times.sort((a, b) => a - b);
  return {
    at,
    times,
    total: users - Number(source < users),
    cutoff: trial.truncated ? trial.observationEnd : Infinity,
  };
}

export function compareReach(before, current, nodes, changes) {
  const keys = Object.keys(changes).filter((k) => changes[k] !== before.changes[k]);
  const label = (values) => (keys.length === 1 ? values[keys[0]] : '');
  const prior = before.signal;
  const matched = nodes.map((node) => (current.at.has(node) ? prior.at.get(node) : undefined));
  return {
    labels: [label(before.changes), label(changes)],
    runs: [prior, current],
    matched,
    cutoff: Math.min(prior.cutoff, current.cutoff),
  };
}

export const beforeColor = '#ffac8b',
  currentColor = '#79ffcb';

// Long floods can keep repeating the same packet for minutes. Preserve
// real ordering (including overlapping hop depths) and spend the viewing
// time on copies that reach new radios. Nothing here affects radio timing.
function highlightClock(events, start, duration) {
  const intro = Math.min(duration, start + 0.8);
  const spans = [{ end: intro, weight: (intro - start) * 2 }];
  let air = 0,
    gaps = 0;
  function add(end, active) {
    const seconds = end - spans.at(-1).end;
    if (seconds <= 0) return;
    const weight = active ? seconds * 2 : Math.min(seconds * 2, 0.45);
    if (active) air += weight;
    else gaps += weight;
    spans.push({ end, weight, active });
  }
  for (const e of events) {
    if (e.t >= duration) break;
    if (e.reply || e.receipt || !e.received?.length || e.end <= intro) continue;
    add(e.t, false);
    add(Math.min(e.end, duration), true);
  }
  add(duration, false);
  const real = [start],
    view = [0];
  for (const span of spans) {
    const factor = span.active == null ? 1 : span.active ? Math.min(1, 11 / air) : Math.min(1, 3 / gaps);
    real.push(span.end);
    view.push(view.at(-1) + span.weight * factor);
  }
  return replayScale(real, view);
}

export function hopOverview(trial, plan, hops) {
  const { events, start, duration: end, lastArrival, completeAt } = plan;
  const groups = hopGroups(trial, hops);
  // Stop at the last intended delivery. For an incomplete audience show
  // how far the flood got. The full trace still determines misses, cutoffs
  // and any later ACK. An entirely unsent request goes straight to Review.
  const lastDecode = Math.max(start, ...groups.map((g) => g.at(-1) ?? start));
  const finish = completeAt != null ? lastArrival : Math.max(lastDecode, events[0]?.end ?? start);
  const duration = Math.min(end, finish);
  const auto = duration - start > 9;
  return {
    groups,
    start,
    duration,
    speed: auto ? 'auto' : 0.5,
    highlight: -1,
    settle: 0,
    ...highlightClock(events, start, duration),
  };
}

// Visual trails never count as active transmissions. Scale the fade clock
// with the compact highlight reel so important flashes survive short gaps.
export function fadeClock(overview, time) {
  return overview?.speed === 'auto' ? overview.toView(time) / 2 : time;
}
export const trailLength = 0.75;
// Ease both ends so an on-air field can become a trail without a flash.
export function decay(age) {
  const x = Math.max(0, Math.min(1, age / trailLength));
  return 1 - x * x * (3 - 2 * x);
}
