import { distribution, generate } from './scene.mjs';

// Keep a short history per physical crowd. Moving a retained radio updates
// its object in all sizes. Starting a new crowd releases the old history.
const histories = new WeakMap();

// Resize only the handheld fleet. Keep the attendees and mast locations,
// including edits. The old size comes from base, so c.users can be either
// the old size or the target. Beacon indices shift when the fleet changes.
export function grow(base, c, site, users) {
  if (!Number.isInteger(users) || users < 1 || users > c.attendees)
    throw new RangeError('Invalid handheld count');
  const current = base.nodes.filter((p) => !p.beacon);
  const beacons = base.nodes.filter((p) => p.beacon);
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
  if (users < current.length) {
    // The generator groups owners by stage. Simply truncating that array
    // would remove entire stages, paths and campgrounds first.
    for (const p of current) if (p.moved || p.camper) add(p);
    for (const p of current) if (quota[p.group] > 0) add(p);
    for (const p of current) add(p);
    const order = new Map(current.map((p, i) => [p, i]));
    selected.sort((a, b) => order.get(a) - order.get(b));
  } else {
    for (const p of current) add(p);
    // Restore an earlier slider stop including original IDs when possible.
    if (previous && current.every((p) => previous.includes(p))) {
      selected.splice(0, selected.length, ...previous);
    } else if (selected.length < users) {
      // Draw from the same people without replacement. Existing wearers
      // may have moved relative to the generated coordinates.
      const candidates = generate(config, site).nodes;
      for (const p of candidates) {
        if (quota[p.group] <= 0 || owners.has(p.person)) continue;
        const retained = state.radios.get(p.person);
        if (!retained) {
          p.radioId = state.next++;
          state.radios.set(p.person, p);
        }
        add(retained ?? p);
      }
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
