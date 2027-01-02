import { random } from './random.mjs';
import { M } from './map-scale.mjs';

// A local travel party need not own any radios. These are illustrative
// group sizes, independent of squad membership and radio adoption.
export function localPartySize(seed) {
  const u = random(Math.imul(seed, 0x75a951))();
  return u < 0.14 ? 1 : u < 0.54 ? 2 : u < 0.82 ? 3 : u < 0.95 ? 4 : 5;
}

// Use adjacent tracks in the right-going half of the route. A track
// separates companions by ~1.1 m on an avenue and ~0.5 m on a trail.
// Larger radio crews can use several rows instead of spanning the path.
export function partyLane(seed, size, index) {
  const count = Math.min(5, size), step = 0.15;
  const width = step * (count - 1);
  return -0.4 + random(Math.imul(seed, 0x74f63))() * (0.8 - width) + step * (index % count);
}

// Only pace a group from the same vicinity on the same directed path.
// The first and last public edges identify the intervening shortest
// path. Approaches through camp or a stage may have different bends.
function route(leg) {
  const { edges } = leg;
  let first = 0, last = edges.length;
  while (first < last && !edges[first]) first++;
  if (first === last) return;
  while (!edges[last - 1]) last--;
  return { leg, first, last, previous: 2, time: 0, delay: 0 };
}

function together(a, b) {
  const u = a.leg, v = b.leg;
  if (a.last - a.first !== b.last - b.first || u.edges[a.first] !== v.edges[b.first] ||
      u.edges[a.last - 1] !== v.edges[b.last - 1]) return false;
  const x = u.path, y = v.path;
  return M * Math.hypot(x[0] - y[0], x[1] - y[1]) < 18 &&
    M * Math.hypot(x.at(-3) - y.at(-3), x.at(-2) - y.at(-2)) < 18;
}

function pace(row) {
  const count = row[0].last - row[0].first;
  // The faster companion eases off to let the slower one catch up.
  // Limit added travel time to 30% per segment. Keep bends and never
  // speed up a walker to catch someone already ahead. Queue processing
  // happens after this pass, so companions can still be separated there.
  for (let k = 0; k <= count + 1; k++) {
    let latest = 0;
    for (const member of row) {
      const path = member.leg.path;
      const i = k > count ? path.length - 1 : 3 * (member.first + k) + 2;
      latest = Math.max(latest, path[i] + member.delay);
    }
    for (const member of row) {
      const path = member.leg.path;
      const end = k > count ? path.length - 1 : 3 * (member.first + k) + 2;
      if (end === member.previous) continue;
      const original = path[end], duration = original - member.time;
      const added = Math.min(0.30 * duration, latest - original - member.delay);
      for (let i = member.previous + 3; i < end; i += 3)
        path[i] += member.delay + added * ((path[i] - member.time) / duration);
      member.delay += added;
      path[end] = original + member.delay;
      member.previous = end;
      member.time = original;
    }
  }
  for (const member of row) member.leg.duration = member.leg.path.at(-1);
}

export function paceParty(party) {
  if (party.named || party.members.length < 2) return;
  for (let k = 0; k < 3; k++) {
    const rows = [];
    for (const { legs, lag = 0 } of party.members) {
      const member = route(legs[k]);
      if (!member) continue;
      member.lag = k === 0 ? lag : 0;
      const row = rows.find(r => r.length < 5 && r[0].lag === member.lag && together(r[0], member));
      if (row) row.push(member);
      else rows.push([member]);
    }
    for (const row of rows) if (row.length > 1) pace(row);
  }
}
