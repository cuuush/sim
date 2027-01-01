// A short side trip during a shared set. Keep already booked stops, group
// departures and service slots intact. This is an explicit assumption about
// decisions per party, independent of the radio, queue and placement RNGs.
import { random } from './random.mjs';
import { M } from './map-scale.mjs';
import { stages } from './audiences.mjs';
import { mainFloorAt, clearingAt, covered, obstructed, walkable, audienceTarget } from './venue-crowd.mjs';
import { onWalkway } from './walkway-membership.mjs';

function clearSpot(p, stage, room, mask) {
  return room.available(p.x, p.y) && !obstructed(p) && !onWalkway(p.x, p.y, 0.3) &&
    !covered(mask, stage, p) && (stage < 3 ? mainFloorAt(p) === stages[stage].name : clearingAt(stage, p));
}

function destination(tours, chosen, stage, slot, rng, room, mask) {
  const origin = tours[chosen[0]].legs[slot].path;
  for (let n = 0; n < 36; n++) {
    const bearing = 2 * Math.PI * rng(), d = (16 + 24 * rng()) / M;
    const x = origin.at(-3) + Math.cos(bearing) * d, y = origin.at(-2) + Math.sin(bearing) * d;
    const stops = [];
    for (let j = 0; j < chosen.length; j++) {
      const p = { x: Math.fround(x - j * Math.sin(bearing) * 0.65),
        y: Math.fround(y + j * Math.cos(bearing) * 0.65) };
      const path = tours[chosen[j]].legs[slot].path;
      const ox = path.at(-3), oy = path.at(-2);
      if (!clearSpot(p, stage, room, mask) || !walkable(ox, oy, p.x, p.y)) break;
      const meters = Math.hypot(p.x - ox, p.y - oy) * M;
      if (meters < 12 || meters > 45) break;
      stops.push({ ...p, ox, oy, meters });
    }
    if (stops.length === chosen.length) return stops;
  }
}

export function planBreakaway(party, tours, c, room, mask) {
  const members = party.members;
  if (party.named || members.length < 3) return;
  const rng = random(c.crowdSeed ^ Math.imul(members[0].person + 1, 0x3a88147b));
  if (rng() >= 0.20) return;
  const ids = members.map(m => m.person);
  const count = ids.length >= 5 && rng() < 0.6 ? 2 : 1;
  // Choose a minority without always sending the group's leader.
  const first = Math.floor(rng() * ids.length);
  const chosen = Array.from({ length: count }, (_, i) => ids[(first + i) % ids.length]);
  for (const slot of rng() < 0.5 ? [0, 1] : [1, 0]) {
    const name = tours[ids[0]].legs[slot].name;
    const stage = stages.findIndex((s, i) => name === (i === 3 ? 'Center Stage' : s.name));
    if (stage < 0 || !ids.every(id => tours[id].legs[slot].name === name)) continue;
    const ready = Math.max(...ids.map(id => tours[id].starts[slot] + tours[id].legs[slot].duration));
    const leave = Math.min(...ids.map(id => tours[id].starts[slot + 1]));
    // Spend time together before splitting and after rejoining.
    if (leave - ready < 360) continue;
    const stops = destination(tours, chosen, stage, slot, rng, room, mask);
    if (!stops) continue;
    const travel = Math.max(...stops.map(p => p.meters)) / (0.72 + rng() * 0.38);
    const stay = Math.min(120 + rng() * 300, leave - ready - 180 - travel * 2);
    if (stay < 90) continue;
    const start = ready + 90 + rng() * (leave - ready - 180 - stay - travel * 2);
    const out = start + travel, back = out + stay, end = back + travel;
    const lookAt = audienceTarget(stage, stages[stage].front);
    for (const [i, id] of chosen.entries()) {
      const { x, y, ox, oy } = stops[i];
      room.reserve(x, y);
      const path = Float32Array.of(ox, oy, 0, x, y, travel, x, y, back - start, ox, oy, end - start);
      tours[id].breakaway = { start, out, back, end, path, slot, lookAt, name };
    }
    return;
  }
}
