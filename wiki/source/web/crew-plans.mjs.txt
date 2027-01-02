import { random } from './random.mjs';

// Decisions are drawn once per physical crew, before corridor loading,
// gate scheduling and any packet runs. Probabilities are model inputs.
export function campWaves(party, seed) {
  const { members } = party;
  if (members.length < 3) return;
  const rng = random(seed ^ 0x56a12d33);
  if (rng() >= (members.length === 3 ? 0.35 : 0.72)) return;
  const lag = 300 + Math.floor(781 * rng());
  const n = Math.floor(members.length / 2) + (members.length % 2 && rng() < 0.5 ? 1 : 0);
  const shuffled = members.slice();
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor((shuffled.length - i) * rng());
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    shuffled[i].lag = lag;
  }
}

// A few friends can choose another show after the first shared stop.
// Never separate a pair, a scripted meetup, or an existing service trip.
export function otherShow(group, c, first, second, floor) {
  if (!group.radio || group.members.length < 3) return;
  const rng = random(c.crowdSeed ^ group.seed ^ 0x338d72ff);
  if (rng() >= (c.scene === 'night' ? 0.36 : 0.15)) return;
  const possible = c.split.flatMap((weight, i) => weight && i !== first && i !== second ? [i] : []);
  if (!possible.length) return;
  const stage = possible[Math.floor(rng() * possible.length)];
  const anchor = floor(stage, rng);
  if (!anchor) return;
  const count = group.members.length >= 5 && rng() < 0.65 ? 2 : 1;
  return { stage, anchor, count };
}

// The first arrivals ease off just beyond screening. Don't hold up a
// service lane or wait for someone coming in a later wave. Apply only
// after the last checkpoint, before scheduling the shared next leg.
export function afterScreening(members, departure, complete) {
  const exits = new Map();
  for (const member of members) {
    const leg = member.legs[0];
    const visit = leg.visits?.at(-1);
    if (visit?.station.kind !== 'gate' || visit.index + 3 >= leg.path.length) continue;
    const leave = departure + (member.lag ?? 0);
    const at = leave + leg.path[visit.index + 2] + visit.added + visit.delay;
    const key = visit.station.name + '/' + leave;
    if (!exits.has(key)) exits.set(key, []);
    exits.get(key).push({ visit, at, finish: leave + leg.duration + visit.added + visit.delay });
  }
  for (const row of exits.values()) {
    const last = Math.max(...row.map(entry => entry.at));
    for (const { visit, at, finish } of row) {
      visit.regroup = Math.min(45, last - at);
      complete = Math.max(complete, finish + visit.regroup);
    }
  }
  return complete;
}
