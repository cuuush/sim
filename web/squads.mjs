import { random } from './random.mjs';
import { M } from './map-scale.mjs';
import { motionCell } from './set-motion.mjs';

// Dundee City Council, Radio 1 Big Weekend 2023, Q3a (3,819 attendees).
// These rounded percentages describe *people*. Divide by size to sample
// whole squads without overrepresenting big parties. Condition on 2+,
// representing the open 10+ bin by 13 (recovers the reported mean of 4.3).
// This is a proxy for EF radio adoption. See SQUADS.md.
const frequencies = [[2,34], [3,13], [4,20], [5,7], [6,8], [7,3], [8,4], [9,1], [13,7]]
  .map(([size, share]) => [size, share / size]);

function squadSize(left, draw) {
  // Keep an exact partition even for a tiny fleet. A pair or trio can
  // always complete a remainder of at least two.
  let total = 0;
  for (const [size, weight] of frequencies)
    if (size <= left && size !== left - 1) total += weight;
  let cursor = draw * total;
  for (const [size, weight] of frequencies) {
    if (size > left || size === left - 1) continue;
    cursor -= weight;
    if (cursor < 0) return size;
  }
  throw RangeError('A squad needs a peer');
}

// The traffic scenario assumes disjoint squads with no camp radios. Group size
// includes the sender. Keep a leftover user in the last squad so they can chat.
// Use a separate RNG so a key change cannot change who asks to send or when.
export function trafficGroups(users, size, seed, varied = false) {
  if (!Number.isInteger(users) || users < 2 || !Number.isInteger(size) || size < 2)
    throw new RangeError('A private chat needs at least two handhelds');
  const rng = random(seed + 98191);
  const ids = Array.from({ length: users }, (_, i) => i);
  for (let i = users - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return partition(ids, size, varied ? random(seed + 63551) : null);
}

export function partition(ids, size, draw) {
  const users = ids.length;
  const groups = [];
  for (let i = 0; i < users; i += size) {
    if (draw) size = squadSize(users - i, draw());
    if (i && i === users - 1) groups.at(-1).push(ids[i]);
    else groups.push(ids.slice(i, i + size));
  }
  return groups;
}

// Explicit controlled audiences take precedence over the festival mix.
export const variableSizes = c => !!c.variedSquads && !c.chatSize;

// Cast the social network only when creating new wearers. The 50% chance
// to seek one local partner per squad is a sensitivity assumption. Avoid
// collapsing whole parties onto a point or moving a wearer to force a match.
// Draw in random squad order. Only trade members with later, uncast groups.
export function assignCrews(nodes, seed) {
  const people = nodes.filter(p => !p.beacon);
  if (!people.length) return;
  const groups = people.length === 1 ? [[0]] : trafficGroups(people.length, 5, seed, true);
  const seek = random(seed + 78643);
  for (let i = 0; i < groups.length; i++) {
    const ids = groups[i];
    const anchor = people[ids[0]];
    if (ids.length > 1 && seek() < 0.5) {
      const cell = motionCell(anchor);
      let best = Infinity, row, slot;
      for (let j = i; j < groups.length; j++) {
        for (let k = j === i ? 1 : 0; k < groups[j].length; k++) {
          const p = people[groups[j][k]];
          if (p.group !== anchor.group) continue;
          const d2 = ((p.x - anchor.x) ** 2 + (p.y - anchor.y) ** 2) * M ** 2;
          if (d2 > 100) continue;
          // Prefer a shared 10 m movement cell, then the shortest separation.
          const cost = d2 + (motionCell(p) === cell ? 0 : 101);
          if (cost < best) { best = cost; row = groups[j]; slot = k; }
        }
      }
      if (row) [ids[1], row[slot]] = [row[slot], ids[1]];
    }
    for (const [order, id] of ids.entries()) {
      people[id].crewId = anchor.radioId;
      people[id].crewOrder = order;
    }
  }
}

// Physical identities survive index compression, map edits and motion.
// Keep the original tags even when a crew temporarily has just one radio.
// Such wearers share a temporary key so there is always someone to text.
// Restoring the missing radios restores the original groups and DM order.
export function squadRosters(c, nodes) {
  if (!c.nearbySquads || !variableSizes(c) || nodes?.[0]?.crewId == null)
    return trafficGroups(c.users, c.chatSize || 5, c.seed, variableSizes(c));
  const crews = new Map();
  for (let i = 0; i < c.users; i++) {
    const id = nodes[i].crewId;
    if (id == null || nodes[i].beacon) throw Error('Expected a squad for every handheld');
    if (!crews.has(id)) crews.set(id, []);
    crews.get(id).push(i);
  }
  const groups = [], singles = [];
  for (const ids of crews.values()) {
    if (ids.length === 1) singles.push(ids[0]);
    else groups.push(ids.sort((a, b) => nodes[a].crewOrder - nodes[b].crewOrder));
  }
  if (singles.length === 1 && groups.length)
    groups.reduce((a, b) => a.length <= b.length ? a : b).push(singles[0]);
  else if (singles.length > 1) {
    // Compact indices follow stage order. Partitioning that order directly
    // would create a spurious burst of same-stage squads on every shrink.
    singles.sort((i, j) => nodes[i].radioId - nodes[j].radioId);
    for (const ids of trafficGroups(singles.length, 5, c.seed + 89651, true))
      groups.push(ids.map(i => singles[i]));
  }
  else if (singles.length) groups.push(singles);
  return groups;
}

export function squadPeers(c, nodes, source) {
  if (source < 0 || source >= c.users || c.users < 2) return [];
  return squadRosters(c, nodes).find(ids => ids.includes(source)).filter(id => id !== source);
}
