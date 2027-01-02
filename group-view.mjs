import { gatePosition } from './entrance.mjs';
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
  Math.max(0, Math.floor((party.event ?? (value === 'friends' ? party.start : party.back)) - 8));

export function partyLabel(party, seconds) {
  if (!party || seconds < party.ready || seconds >= party.leave) return;
  const count = party.away.length;
  if (party.kind === 'screening') {
    if (seconds < party.event) return 'Approaching gate';
    return seconds < party.cleared ? 'At screening' : 'Through screening';
  }
  if (party.kind === 'camp') {
    if (seconds < party.first) return party.ids.length + ' at camp';
    if (seconds < party.second) return (party.ids.length - count) + ' left · ' + count + ' at camp';
    if (seconds < party.end) return 'Both waves left';
    return party.ids.length + ' at the show';
  }
  if (party.kind === 'shows') return seconds < party.start ? 'One crew' : count + ' to another show';
  if (seconds < party.start || seconds >= party.end) return party.ids.length + ' together';
  if (seconds >= party.back) return count + ' returning';
  if (seconds < party.out) return count + ' heading out';
  return (party.ids.length - count) + ' stayed · ' + count + ' away';
}

export const isPartyView = name => ['friends', 'rejoin', 'crew', 'second', 'screening', 'regroup', 'shows'].includes(name);

// Frame actual waypoints, never a synthetic trip. The camp links
// always refer to one crew. The two-show example can be a different crew.
function camera(plans, camp) {
  const paths = plans.map(t => t.legs[0].path);
  const xx = paths.map(p => camp ? p[0] : p.at(-3));
  const yy = paths.map(p => camp ? p[1] : p.at(-2));
  const x = (Math.min(...xx) + Math.max(...xx)) / 2;
  const y = (Math.min(...yy) + Math.max(...yy)) / 2;
  const span = Math.max(Math.max(...xx) - Math.min(...xx), Math.max(...yy) - Math.min(...yy));
  return { x, y, span: span + 28 / M };
}

export function partyViews(plan, nodes) {
  const friends = exampleParty(plan);
  const views = friends ? { friends, rejoin: friends } : {};
  const groups = new Map();
  for (const node of nodes) {
    if (node.beacon || node.crewId == null) continue;
    if (!groups.has(node.crewId)) groups.set(node.crewId, []);
    groups.get(node.crewId).push(node);
  }
  let best = Infinity;
  for (const crew of groups.values()) {
    if (crew.length < 3) continue;
    const ids = crew.map(p => p.person);
    const trips = ids.map(id => plan.tours[id]);
    if (!trips[0] || trips.some(t => t?.partyId !== trips[0].partyId)) continue;
    const together = Math.max(...trips.map(t => t.starts[0] + t.legs[0].duration));
    const next = trips[0].starts[1];
    const venue = camera(trips, false);
    if (venue.span > 36 / M || together >= next) continue;
    const off = ids.filter(id => plan.tours[id].otherShow);
    if (off.length && !views.shows)
      views.shows = { ...venue, ids, away: off, ready: together, leave: trips[0].starts[2],
        start: next, end: trips[0].starts[2], event: next, kind: 'shows' };
    if (crew.some(p => p.group !== 7)) continue;
    const times = [...new Set(trips.map(t => t.starts[0]))].sort((a, b) => a - b);
    if (times.length !== 2) continue;
    const [first, second] = times;
    const away = ids.filter(id => plan.tours[id].starts[0] === second);
    const camp = camera(trips, true);
    // Favor a legible two-and-two example, including the screening stop.
    const score = 10 * Math.abs(crew.length - 4) + camp.span + (trips.every(t => t.legs[0].stops) ? 0 : 50);
    if (score >= best) continue;
    best = score;
    const common = { ids, away, first, second, ready: 0, leave: next, start: 0, end: together, kind: 'camp' };
    views.crew = { ...common, ...camp, event: first };
    views.second = { ...common, ...camp, event: second };
    views.regroup = { ...common, ...venue, event: together };
  }
  // Follow the first wave at the real GA service slots, including the
  // different finish times. Other entrances don't use this camera.
  if (views.crew) {
    const { first, ids, away } = views.crew;
    const wave = ids.filter(id => !away.includes(id));
    const stops = wave.map(id => plan.tours[id].legs[0].stops?.[0]);
    if (stops.every(stop => stop?.name === 'GA screening')) {
      const event = first + Math.min(...stops.map(stop => stop.arrival));
      const cleared = first + Math.max(...stops.map(stop => stop.end));
      views.screening = { ...views.crew, ...gatePosition(-4, 0), span: 36 / M,
        event, cleared, kind: 'screening', ready: first, leave: views.crew.end };
    }
  }
  return views;
}
