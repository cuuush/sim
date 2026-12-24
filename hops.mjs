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
  const depths = new WeakMap(),
    hops = [],
    at = new WeakMap(),
    times = [];
  for (let id = 0; id < users; id++) {
    if (id === source) continue;
    const radio = trial.forward[id];
    const when = radio?.receivedTx >= 0 ? radio.at : null;
    if (Number.isFinite(when)) times.push(when);
    at.set(nodes[id], when ?? Infinity);
    const depth = Number.isFinite(when) ? (trial.events[radio.receivedTx].wave ?? 0) : Infinity;
    depths.set(nodes[id], depth);
    if (Number.isFinite(depth)) hops.push(depth);
  }
  times.sort((a, b) => a - b);
  hops.sort((a, b) => a - b);
  return {
    at,
    times,
    byHop: { at: depths, times: hops, total: users - Number(source < users), cutoff: Infinity },
    total: users - Number(source < users),
    cutoff: trial.truncated ? trial.observationEnd : Infinity,
  };
}

export function compareReach(before, current, nodes, changes) {
  const keys = Object.keys(changes).filter((k) => changes[k] !== before.changes[k]);
  const label = (values) => (keys.length === 1 ? values[keys[0]] : '');
  const prior = before.signal;
  const pair = (a, b) => ({
    matched: nodes.map((node) => (b.at.has(node) ? a.at.get(node) : undefined)),
    labels: [label(before.changes), label(changes)],
    runs: [a, b],
    cutoff: Math.min(a.cutoff, b.cutoff),
  });
  return { ...pair(prior, current), byHop: { ...pair(prior.byHop, current.byHop), grouped: true } };
}

export const beforeColor = '#ffac8b',
  currentColor = '#79ffcb';

// Live is a short, linear excerpt. Keep absolute timestamps for the map,
// comparison and packet inspector. A late delivery is never scored as a miss.
export function hopOverview(trial, plan, hops) {
  const { events } = plan;
  const start = events[0]?.t ?? plan.duration;
  const groups = hopGroups(trial, hops);
  const senders = groups.map(() => new Map());
  let last = start;
  for (const event of events) {
    const h = event.wave || 0;
    last = Math.max(last, event.end);
    if (event.reply || event.receipt) continue;
    while (groups.length <= h) {
      groups.push([]);
      senders.push(new Map());
    }
    const batch = senders[h];
    if (!batch.has(event.from)) batch.set(event.from, event.t);
  }
  // Stop on the intended delivery (including an actual return ACK). If
  // nobody got it, show progress toward them, even on a failed attempt.
  const until = plan.completeAt ?? plan.lastArrival ?? last;
  const max = start + 10;
  const end = Math.min(plan.duration, Math.max(events[0]?.end ?? start, Math.min(max, until)));
  // Do not spend the end of the excerpt staring at an empty channel.
  let duration = start;
  for (const e of events) if (e.t < end) duration = Math.max(duration, Math.min(end, e.end));
  const partial = duration < until;
  return {
    groups,
    senders: senders.map((batch) => [...batch.values()]),
    start,
    duration,
    partial,
    excerpt: duration < plan.duration,
    speed: 0.5,
    highlight: -1,
    settle: 0,
  };
}

export const trailLength = 0.75;
// Ease both ends so an on-air field can become a trail without a flash.
export function decay(age) {
  const x = Math.max(0, Math.min(1, age / trailLength));
  return 1 - x * x * (3 - 2 * x);
}
