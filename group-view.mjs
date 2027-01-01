import { M } from './map-scale.mjs';

// Find a real planned trip, without changing a single random draw, timing
// or position. The viewer works for edited layouts with no split as well.
export function exampleParty({ tours, selected }) {
  let first;
  for (const person of selected) {
    const trip = tours[person].breakaway;
    if (!trip) continue;
    first ??= person;
    if (trip.back - trip.out < 170 && trip.out - trip.start < 28) {
      first = person;
      break;
    }
  }
  if (first == null) return;
  const { partyId, breakaway: trip } = tours[first];
  const ids = selected.filter(id => tours[id].partyId === partyId);
  const away = ids.filter(id => tours[id].breakaway);
  const { slot, start, end, out, back, path } = trip;
  const ready = Math.max(...ids.map(id => tours[id].starts[slot] + tours[id].legs[slot].duration));
  const leave = Math.min(...ids.map(id => tours[id].starts[slot + 1]));
  return { ids, away, start, end, out, back, ready, leave,
    x: (path[0] + path[3]) / 2, y: (path[1] + path[4]) / 2,
    span: Math.hypot(path[3] - path[0], path[4] - path[1]) + 15 / M };
}

// The shared link, the camera menu and the precomputed opening must start
// on the same second. Never race through the intervening time.
export const partyStart = (value, party) =>
  Math.max(0, Math.floor((value === 'friends' ? party.start : party.back) - 8));

export function partyLabel(party, seconds) {
  if (!party || seconds < party.ready || seconds >= party.leave) return;
  const count = party.away.length;
  if (seconds < party.start || seconds >= party.end) return party.ids.length + ' together';
  if (seconds >= party.back) return count + ' returning';
  if (seconds < party.out) return count + ' heading out';
  return (party.ids.length - count) + ' stayed · ' + count + ' away';
}
