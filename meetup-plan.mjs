// A friend expects a check-in a minute after the scheduled send. If they
// miss it they retrace up to 30 seconds of the approach, wait 90 seconds,
// then use the agreed meeting spot. The sender cannot infer this from an ACK.
export const checkInGrace = 60;
const wait = 90;

function pointAt(path, at) {
  let i = 5;
  while (i < path.length - 1 && path[i] < at) i += 3;
  const f = (at - path[i - 3]) / (path[i] - path[i - 3]);
  return [path[i - 5] + f * (path[i - 2] - path[i - 5]), path[i - 4] + f * (path[i - 1] - path[i - 4]), at];
}

// Reuse the checked trail in reverse and forward order. Only the first
// arrival changes. Spare time at Ranch absorbs the detour before the crew
// leaves together, preserving later service reservations.
export function fallbackTour(tour, decision) {
  if (!tour) return;
  const [leg, ...later] = tour.legs;
  const { path, duration } = leg;
  const at = decision - tour.starts[0];
  if (at < 5 || at >= duration || leg.stops?.length) return;
  const back = Math.min(30, at), delay = back * 2 + wait;
  if (tour.starts[0] + duration + delay >= tour.starts[1]) return;
  const points = [];
  const add = (x, y, t) => {
    if (!points.length || t - points.at(-1) > 0.001) points.push(x, y, t);
  };
  const middle = [];
  for (let i = 0; i < path.length && path[i + 2] < at; i += 3) {
    add(path[i], path[i + 1], path[i + 2]);
    if (path[i + 2] > at - back) middle.push(i);
  }
  add(...pointAt(path, at));
  for (let j = middle.length - 1; j >= 0; j--) {
    const i = middle[j];
    add(path[i], path[i + 1], 2 * at - path[i + 2]);
  }
  const [x, y] = pointAt(path, at - back);
  add(x, y, at + back);
  add(x, y, at + back + wait);
  for (let i = 0; i < path.length; i += 3)
    if (path[i + 2] > at - back) add(path[i], path[i + 1], path[i + 2] + delay);
  const route = { ...leg, duration: duration + delay, path: Float32Array.from(points),
    checkIn: { turn: at, hold: at + back, resume: at + back + wait } };
  return { ...tour, legs: [route, ...later], original: tour };
}

export function resetCheckIn(plan, scans) {
  if (!plan.changed) return;
  const { person, original } = plan.changed;
  plan.tours[person] = original;
  delete plan.changed;
  for (const frame of scans) frame.release?.();
}

export function checkInOutcome(plan, scans, person, clock, received, away) {
  const reason = !received ? 'undelivered' : away ? 'unnoticed' : 'seen';
  if (reason === 'seen') return { reason, delay: 0 };
  const original = plan.tours[person];
  const changed = fallbackTour(original, clock);
  if (!changed) return { reason, delay: 0 };
  plan.tours[person] = changed;
  plan.changed = { person, original };
  // Live can already have requested the following minute. Drop any future
  // poses and link budgets derived from the former route.
  for (let i = Math.floor(clock / 60) + 1; i < scans.length; i++) scans[i].release?.();
  return { reason, delay: changed.legs[0].duration - original.legs[0].duration };
}
