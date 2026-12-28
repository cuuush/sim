import { carryFor, distribution, generate } from './scene.mjs';
import { assignCrews } from './squads.mjs';

// Keep a short history per physical crowd. Moving a retained radio updates
// its object in all sizes. Starting a new crowd releases the old history.
const histories = new WeakMap();

// A previous fleet size can bring back wearers that were temporarily
// absent while the carry mix changed. Update their physical profiles too.
export function applyCarry(base, c) {
  const assign = p => { p.carry = carryFor(p.carryOwner ?? p.person, c.crowdSeed, c.carryMix); };
  for (const p of base.nodes) if (!p.beacon) assign(p);
  histories.get(base.people)?.radios.forEach(assign);
}

// Resize only the handheld fleet. Keep the attendees and mast locations,
// including edits. The old size comes from base, so c.users can be either
// the old size or the target. Beacon indices shift when the fleet changes.
// Scenario participants are current handheld objects, independent of indices.
export function grow(base, c, site, users, keep = []) {
  if (!Number.isInteger(users) || users < 1 || users > c.attendees)
    throw new RangeError('Invalid handheld count');
  const current = base.nodes.filter((p) => !p.beacon);
  const beacons = base.nodes.filter((p) => p.beacon);
  const required = new Set(keep);
  const order = new Map(current.map((p, i) => [p, i]));
  if (required.size > users || [...required].some((p) => !order.has(p)))
    throw new RangeError('Required radios must belong to this crowd and fit in the resized fleet');
  const state = histories.get(base.people) ?? { sizes: new Map(), radios: new Map(), next: 0 };
  histories.set(base.people, state);
  const history = state.sizes;
  // The generator assigns IDs in stage order for a fresh layout. When
  // growing an existing layout its candidates may have different indices.
  // Keep one identity per owner even across nonconsecutive slider stops.
  for (const p of current) {
    state.radios.set(p.person, p);
    state.next = Math.max(state.next, (p.radioId ?? 0) + 1);
  }
  history.set(current.length, current);
  if (history.size > 20) history.delete(history.keys().next().value);
  const previous = history.get(users);
  const prior = new Set(previous);
  const pinned = (p) => required.has(p) || p.moved || p.camper;
  const config = { ...c, users, beacons: 0 };
  const quota = distribution(config);
  const owners = new Set();
  const selected = [];
  function add(p) {
    if (selected.length >= users || owners.has(p.person)) return;
    selected.push(p);
    owners.add(p.person);
    quota[p.group]--;
  }
  function balance() {
    // A small group may force two campers into a layout budgeted for one.
    // Borrow from the largest remaining allocations, not whichever area
    // happens to come last in the generator.
    let extra = quota.reduce((n, q) => n + Math.max(0, -q), 0);
    while (extra-- > 0) quota[quota.indexOf(Math.max(...quota))]--;
  }
  const shrinking = users < current.length;
  if (
    previous &&
    (shrinking
      ? previous.every((p) => order.has(p)) && current.every((p) => !pinned(p) || prior.has(p))
      : current.every((p) => prior.has(p)))
  ) {
    // Restore IDs and any unusual group allocations in a previously cast
    // scenario, but never at the cost of a newly required wearer.
    selected.push(...previous);
  } else if (shrinking) {
    // The generator groups owners by stage. Simply truncating that array
    // would remove entire stages, paths and campgrounds first.
    for (const p of required) add(p);
    for (const p of current) if (p.moved || p.camper) add(p);
    balance();
    for (const p of current) if (quota[p.group] > 0) add(p);
    for (const p of current) add(p);
    selected.sort((a, b) => order.get(a) - order.get(b));
  } else {
    for (const p of current) add(p);
    if (selected.length < users) {
      balance();
      // On a return through intermediate stops, draw from a compatible
      // saved fleet first. A new random sample for each size could add
      // owners outside the original cast and prevent exact restoration.
      let donor;
      for (const roster of history.values()) {
        if (roster.length <= users || (donor && donor.length <= roster.length)) continue;
        const members = new Set(roster);
        if (current.every((p) => members.has(p))) donor = roster;
      }
      if (donor) for (const p of donor) if (quota[p.group] > 0) add(p);
    }
    if (selected.length < users) {
      // Draw from the same people without replacement. Existing wearers
      // may have moved relative to the generated coordinates.
      const candidates = generate({ ...config, nearbySquads: false }, site).nodes;
      const newcomers = [];
      for (const p of candidates) {
        if (quota[p.group] <= 0 || owners.has(p.person)) continue;
        const retained = state.radios.get(p.person);
        if (!retained) {
          p.radioId = state.next++;
          state.radios.set(p.person, p);
          newcomers.push(p);
        }
        add(retained ?? p);
      }
      // New attendees get their own seeded draw. A returning wearer keeps
      // the same private key even after their compact array index changes.
      if (c.nearbySquads && newcomers.length)
        assignCrews(newcomers, c.seed + 7919 * newcomers[0].radioId);
    }
  }
  if (selected.length !== users) throw new Error('Insufficient eligible attendees');
  // Manual edits can have sub-Float32 precision. Keep those coordinates
  // and the cache key intact. Only a changed crowd position (for example
  // following a parking update while a radio was absent) needs syncing.
  for (const p of selected) {
    const x = base.people[p.person * 2],
      y = base.people[p.person * 2 + 1];
    if (Math.fround(p.x) !== x) p.x = x;
    if (Math.fround(p.y) !== y) p.y = y;
  }
  return { ...base, nodes: selected.concat(beacons) };
}
