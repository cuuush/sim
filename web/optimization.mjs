import { receivers } from './receivers.mjs';
// A bounded site search, followed by a paired packet experiment. Nothing
// here changes the live geometry, mast heights, radio roles or RNG state.
import { recipients } from './audience.mjs';
import { camps } from './camping.mjs';
import { simulate } from './network.mjs';
import { snapshot } from './paths.mjs';
import { scorePlan, siteCandidate } from './planning.mjs';
import { antennaHeight, pathLoss } from './rf.mjs';

// Count two-way direct links with the same fixed pair shadow and sensitivity
// as the network. A connected component describes RF links, not a guarantee
// that firmware will forward a message or have enough hops left.
export function placementCoverage(c, { loss, nodes }) {
  const n = nodes.length,
    hardware = receivers(c, n);
  let covered = 0,
    redundant = 0,
    connected = 0;
  for (let i = 0; i < c.users; i++) {
    let links = 0;
    for (let j = c.users; j < n; j++)
      if (loss[i * n + j] <= Math.min(c.power - hardware.camp, c.beaconPower - hardware.levels[i])) links++;
    if (links) covered++;
    if (links >= 2) redundant++;
  }
  const seen = new Set();
  for (let i = c.users; i < n; i++) {
    if (seen.has(i)) continue;
    const component = [i];
    seen.add(i);
    for (const a of component) {
      for (let b = c.users; b < n; b++) {
        if (!seen.has(b) && c.beaconPower - loss[a * n + b] >= hardware.camp) {
          component.push(b);
          seen.add(b);
        }
      }
    }
    connected = Math.max(connected, component.length);
  }
  return { covered, redundant, connected };
}

// Approximate P(shadow <= margin) under the model's normal pair shadow.
// Integrating it out avoids choosing sites to exploit lucky draws on a
// particular device ID. The paired verification below uses the actual draws.
function probability(margin, sigma) {
  if (!sigma) return Number(margin >= 0);
  const z = margin / sigma;
  // Logistic approximation to the standard normal CDF (Bowling et al., 2009).
  return 1 / (1 + Math.exp(-1.5976 * z - 0.07056 * z * z * z));
}

// Include even the smallest camp areas. Two offset grid points per rectangle
// vary along the long axis. The normal placement rules keep them off cars.
function candidateSites(terrain) {
  const sites = [];
  for (const [, l, t, r, b] of camps) {
    const wide = r - l > b - t;
    for (const f of [0.25, 0.75]) {
      const p = siteCandidate(terrain, {
        x: l + (r - l) * (wide ? f : 0.5),
        y: t + (b - t) * (wide ? 0.5 : f),
      });
      if (p) sites.push(p);
    }
  }
  return sites;
}

// With all beacons except the one being moved, find the probability of
// zero or exactly one link for each sampled person. The marginal gain is
// then additive, so evaluating a swap is linear in the sample size.
function marginal(layout, slot, backup) {
  const weights = new Float64Array(layout[slot].links.length);
  for (let i = 0; i < weights.length; i++) {
    let none = 1,
      one = 0;
    for (let j = 0; j < layout.length; j++) {
      if (j === slot) continue;
      const p = layout[j].links[i];
      one = one * (1 - p) + none * p;
      none *= 1 - p;
    }
    weights[i] = none + backup * one;
  }
  return weights;
}

function gain(weights, links) {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) sum += weights[i] * links[i];
  return sum;
}

function better(a, b) {
  return (
    a.covered > b.covered ||
    (a.covered === b.covered &&
      (a.redundant > b.redundant || (a.redundant === b.redundant && a.connected > b.connected)))
  );
}

// Improvements over the incumbent are available as one-radio fallbacks.
// A rearrangement with excellent direct coverage may still disrupt the
// selected conversation because relay suppression or contention changes.
function moves(c, layout, slot, options, backup) {
  const weights = marginal(layout, slot, backup);
  const incumbent = gain(weights, layout[slot].links);
  const available = options.get(antennaHeight(c, layout[slot].p));
  const choices = [];
  for (const row of available) {
    const delta = gain(weights, row.links) - incumbent;
    if (delta <= 0 || layout.some(({ p }) => p.x === row.p.x && p.y === row.p.y)) continue;
    choices.push({ slot, row, delta });
  }
  return choices.sort((a, b) => b.delta - a.delta);
}

export function* optimizePlacement(
  { c, source, friend, dm, isolated, audience, frame = 0 },
  scans,
  baseline,
) {
  if (!c.beacons) throw Error('Add at least one camp beacon first');
  const scan = scans[frame],
    { nodes, terrain } = scan;
  const original = nodes.slice(c.users);
  const ids = recipients(c.users, source, audience);
  const run = (paths) => simulate(c, paths, source, friend, dm, false, isolated);
  function evaluate(coverage, result) {
    const { n, hits, total, airtime, confirmed } = scorePlan(result, ids);
    return { ...coverage, trials: n, hits, total, airtime, confirmed };
  }
  yield { progress: 0, status: 'Checking the current layout' };
  const before = evaluate(placementCoverage(c, scan), baseline ?? run(scans));
  const heights = [...new Set(original.map((p) => antennaHeight(c, p)))];
  const sites = candidateSites(terrain);
  // Share the costly rays across equal-height beacons. On larger fleets
  // stratify across the group-ordered roster. Finalists use every person.
  const count = Math.min(c.users, Math.max(32, Math.floor(26000 / (sites.length * heights.length))));
  const hardware = receivers(c, nodes.length);
  const sample = Array.from({ length: count }, (_, i) => {
    const id = Math.floor(((i + 0.5) * c.users) / count);
    const budget = Math.min(c.power - hardware.camp, c.beaconPower - hardware.levels[id]);
    return { person: nodes[id], budget };
  });
  const trace = (p) =>
    Float64Array.from(sample, ({ person, budget }) =>
      probability(budget - pathLoss(terrain, c, p, person), c.shadow),
    );
  const options = new Map();
  let traced = 0;
  for (const radioHeight of heights) {
    const rows = [];
    for (const p of sites) {
      const pole = { ...p, radioHeight };
      rows.push({ p: pole, links: trace(pole) });
      traced++;
      if (traced % Math.ceil(256 / count)) continue;
      yield {
        progress: 0.05 + (0.54 * traced) / (heights.length * sites.length),
        status: 'Tracing ' + sites.length + ' camp sites',
      };
    }
    options.set(radioHeight, rows);
  }
  const initial = [];
  for (const p of original) {
    yield { progress: 0.6 + (0.05 * initial.length) / original.length, status: 'Comparing current sites' };
    initial.push({ p, links: trace(p) });
  }
  const alternatives = new Map();
  const add = (layout) => {
    const plan = layout.map(({ p }, i) => ({ ...original[i], x: p.x, y: p.y, name: p.name }));
    alternatives.set(JSON.stringify(plan), plan);
  };
  // Coordinate exchange from the existing layout, in both directions.
  // Prioritize the first two-way link, with a secondary search giving
  // a backup link 1/10 of the weight of reaching another person.
  for (const backup of [0, 0.1]) {
    const layout = initial.slice();
    const order = layout.map((_, i) => i);
    if (backup) order.reverse();
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const slot of order) {
        const best = moves(c, layout, slot, options, backup)[0];
        if (best) {
          layout[slot] = best.row;
          changed = true;
        }
      }
      if (!changed) break;
    }
    if (layout.some((p, i) => p !== initial[i])) add(layout);
  }
  const fullPlans = alternatives.size;
  const singles = initial.flatMap((_, i) => moves(c, initial, i, options, 0));
  for (const { slot, row } of singles.sort((a, b) => b.delta - a.delta)) {
    const layout = initial.slice();
    layout[slot] = row;
    add(layout);
    if (alternatives.size === fullPlans + 3) break;
  }
  let after = before,
    rejected = null,
    placements = original;
  // Verify the two full layouts first, then try up to three smaller changes
  // only if needed. Test RF coverage before tracing any other waypoints.
  const plans = [...alternatives.values()];
  for (const [i, plan] of plans.entries()) {
    if (i >= fullPlans && after !== before) break;
    const status = 'Testing layout ' + (i + 1) + ' of ' + plans.length;
    const updated = [];
    const progress = (j) => 0.65 + (0.34 * (i + j / (scans.length + 1))) / plans.length;
    const retrace = (old) => snapshot(old.terrain, c, old.nodes.slice(0, c.users).concat(plan), old);
    yield { progress: progress(0), status };
    updated[frame] = retrace(scan);
    const coverage = placementCoverage(c, updated[frame]);
    if (!better(coverage, after)) continue;
    let tracedFrames = 1;
    for (const [j, old] of scans.entries()) {
      if (j === frame) continue;
      yield { progress: progress(tracedFrames++), status };
      updated[j] = retrace(old);
    }
    yield {
      progress: progress(scans.length),
      status: 'Replaying the same messages',
    };
    const candidate = evaluate(coverage, run(updated));
    if (
      candidate.connected < before.connected ||
      candidate.hits < before.hits ||
      (dm && candidate.confirmed < before.confirmed)
    ) {
      if (!rejected || better(candidate, rejected)) rejected = candidate;
      continue;
    }
    after = candidate;
    placements = plan;
  }
  yield {
    progress: 1,
    status: 'Search complete',
    result: {
      before,
      after,
      rejected: after === before ? rejected : null,
      placements,
      tested: sites.length,
      frame,
      users: c.users,
      improved: after !== before,
    },
  };
}
