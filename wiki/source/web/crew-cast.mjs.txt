// Casting chooses which existing festivalgoers brought handhelds. It never
// moves an attendee, creates a person or changes the capacity of an area.
import { M } from './map-scale.mjs';
import { random } from './random.mjs';
import { trafficGroups } from './squads.mjs';
import { waitingGate } from './walk-queues.mjs';
import { onWalkway } from './walkway-membership.mjs';
import { clearOfCars } from './walk-avoidance.mjs';

// Keep survey-sized social groups. A crew can already be in two places
// when the clock starts, especially at night. These are scenario priors.
export function crewCast(c, counts) {
  const rosters = c.users === 1 ? [[0]] : trafficGroups(c.users, 5, c.seed, true);
  const rng = random(c.seed + 78643);
  const rooms = counts.slice(), blocks = counts.map(() => []);
  function place(crew, size, avoid) {
    while (size) {
      const take = Math.min(size, Math.max(...rooms));
      const other = rooms.some((n, i) => n >= take && i !== avoid);
      const weights = rooms.map((n, i) => n < take || (other && i === avoid) ? 0 : n);
      let draw = rng() * weights.reduce((a, b) => a + b);
      const area = weights.findIndex(n => (draw -= n) < 0);
      blocks[area].push({ crew, size: take });
      rooms[area] -= take;
      size -= take;
      avoid = area;
    }
    return avoid;
  }
  // Pack big groups while there is still room. Shuffle each area's
  // blocks afterward so low-numbered handhelds don't always lead big crews.
  for (const ids of rosters.sort((a, b) => b.length - a.length)) {
    const crew = [];
    const split = ids.length > 1 && rng() < (c.scene === 'night' ? 0.24 : 0.12);
    const first = split ? Math.ceil(ids.length / 2) : ids.length;
    const area = place(crew, first);
    if (split) place(crew, ids.length - first, area);
  }
  const members = [];
  for (const row of blocks) {
    for (let k = row.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [row[k], row[j]] = [row[j], row[k]];
    }
    for (const { crew, size } of row) {
      const anchor = members.length;
      for (let k = 0; k < size; k++) {
        const id = members.length;
        crew.push(id);
        members.push({ anchor, crewId: crew[0], crewOrder: crew.length - 1 });
      }
    }
  }
  return members;
}

const cell = (x, y) => Math.floor(x / 16) + 128 * Math.floor(y / 16);
function space(p) {
  const gate = waitingGate(p.x, p.y);
  return gate >= 0 ? gate + 2 : Number(onWalkway(p.x, p.y));
}

// The leader keeps a uniform draw. Companions prefer the nearest free
// neighbors in the same activity, with a preference for the same camp aisle.
// The grid stores original person IDs. Indices change as wearers are drawn.
export function chooseWearers(group, start, area, cast, offset, cars) {
  const grid = new Map(), slots = new Int32Array(group.length);
  for (const [i, p] of group.entries()) {
    slots[i] = i;
    const key = cell(p.x, p.y);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  }
  return (k, fallback) => {
    const leader = cast[offset + k].anchor - offset;
    let slot = fallback;
    if (leader < k) {
      const anchor = group[leader], kind = space(anchor);
      const key = cell(anchor.x, anchor.y);
      let best = Infinity;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const near = grid.get(key + 128 * y + x);
        if (!near) continue;
        for (const id of near) {
          const j = slots[id];
          if (j < k) continue;
          const p = group[j];
          const d2 = ((p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2) * M ** 2;
          if (d2 > 24 ** 2 || d2 >= best || (area === 7 && p.name !== anchor.name) || space(p) !== kind) continue;
          const cost = d2 + (area === 7 && !clearOfCars(cars, anchor.x, anchor.y, p.x, p.y) ? 36 : 0);
          if (cost < best) { best = cost; slot = j; }
        }
      }
    }
    slots[group[k].person - start] = slot;
    slots[group[slot].person - start] = k;
    return slot;
  };
}
