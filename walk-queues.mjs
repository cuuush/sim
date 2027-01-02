// Shared service lines on the mapped approaches. The lane counts and
// processing times are scenario assumptions, not observed festival rates.
import { afterScreening } from './crew-plans.mjs';
import { ga, gatePosition } from './entrance.mjs';
import { entries } from './footways.mjs';
import { M } from './map-scale.mjs';
import { walkable } from './venue-crowd.mjs';
import { Events } from './events.mjs';
import { random } from './random.mjs';

const gateNames = ['GA screening', 'Sherwood Court screening', 'Forest screening', 'Ranch screening'];
const gates = entries.map((g, i) => ({
  ...g, kind: 'gate', name: gateNames[i], dx: Math.cos(g.angle), dy: Math.sin(g.angle),
}));
// Service faces along the north side of the Main Street aisle. A bank
// represents the staff along a section of storefront, not a single booth.
const counters = [721, 741, 761, 781, 801, 821, 841].map((x, i) => ({
  kind: 'vendor', name: 'Main Street counter ' + (i + 1),
  x, y: 987.5, dx: 0, dy: -1, lanes: 8, pitch: 1.05 / M,
}));

export function waitingGate(x, y) {
  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    const vx = x - g.x, vy = y - g.y;
    const behind = -(vx * g.dx + vy * g.dy);
    if (behind > 1 && behind <= g.length && Math.abs(vy * g.dx - vx * g.dy) < g.lanes * g.pitch / 2) return i;
  }
  return -1;
}

// Record inbound crossings only. A trip from the venue out to food or
// camping passes through the same junction in the opposite direction.
export function markService(party, marketName) {
  for (const { legs } of party.members) for (const leg of legs) {
    const path = leg.path;
    for (let i = 3; i < path.length; i += 3) {
      for (const gate of gates) {
        if (Math.abs(path[i] - gate.x) > 1 || Math.abs(path[i + 1] - gate.y) > 1) continue;
        const behind = (gate.x - path[i - 3]) * gate.dx + (gate.y - path[i - 2]) * gate.dy;
        if (behind > 1) (leg.visits ??= []).push({ station: gate, index: i });
      }
    }
    if (leg.name === marketName) {
      const x = path.at(-3);
      const station = counters.reduce((a, b) => Math.abs(x - a.x) < Math.abs(x - b.x) ? a : b);
      (leg.visits ??= []).push({ station, index: path.length - 6 });
    }
    if (leg.visits) party.service = true;
  }
}

function location(station, lane, rank) {
  const side = (lane - (station.lanes - 1) / 2) * station.pitch;
  const distance = rank * 0.8 / M;
  return {
    x: station.x - station.dx * distance - station.dy * side,
    y: station.y - station.dy * distance + station.dx * side,
  };
}

// Each party is scheduled once across the full four-hour horizon. A
// downstream appointment is made only after the previous service ends.
// This also lets the last arrival of a party hold the next departure.
export function serveQueues(parties, seed, cycle) {
  const lines = new Map();
  const visits = [];
  const events = new Events();
  function serve(member, leg, departure, index, added, finish) {
    const request = leg.visits?.[index];
    if (!request) return finish(leg.duration + added);
    const { station, index: i } = request;
    const path = leg.path;
    const gate = station.kind === 'gate';
    const x = path[i], y = path[i + 1];
    const distance = (p, q) => M * Math.hypot(p.x - q.x, p.y - q.y);
    const initial = gate && i === 3 && waitingGate(path[0], path[1]) === gates.indexOf(station);
    // Budget the walk to the counter or the farthest eligible lane before
    // assigning a service slot. People already between rails stay in-lane.
    const approach = gate ? { x: path[i - 3], y: path[i - 2] } : { x, y };
    const travel = gate ? path[i + 2] - path[i - 1] : 0;
    const aisle = distance(approach, station);
    const allowance = initial ? 1 : gate ? station.lanes * station.pitch * M / 2 : 5;
    const extra = Math.max(0, aisle + allowance - travel);
    const arrival = departure + path[i + 2] + added + extra;
    events.add(arrival, () => {
      if (!lines.has(station)) lines.set(station, Array.from({ length: station.lanes }, () => []));
      const lanes = lines.get(station);
      // People already in the rails keep their original lane. Others
      // join the next available lane, alternating ties across the bank.
      const across = (path[1] - station.y) * station.dx - (path[0] - station.x) * station.dy;
      let lane = initial ? Math.floor(across / station.pitch + station.lanes / 2) : member.person % lanes.length;
      if (!initial) for (let j = 0; j < lanes.length; j++) {
        if (Math.max(arrival, lanes[j].at(-1) ?? 0) < Math.max(arrival, lanes[lane].at(-1) ?? 0)) lane = j;
      }
      const line = lanes[lane];
      while (line.length && line[0] <= arrival) line.shift();
      // The next customer steps up when the previous customer leaves.
      const start = line.length ? line.at(-1) + 1 : arrival;
      const rng = random(seed ^ Math.imul(member.person + 1, 0x5e39) ^ Math.floor(arrival));
      // A bag or credential check takes 5–13 seconds. A purchase takes
      // 24–64 seconds, followed by the separate food / rest stop.
      const end = start + (gate ? 5 + 8 * rng() : 24 + 40 * rng());
      const result = { kind: station.kind, station: station.name, person: member.person, arrival, start, end, lane };
      visits.push(result);
      const head = location(station, lane, 0);
      const delay = extra + end - arrival + distance(head, { x, y });
      // A spillback holds at the end of the modeled line. Keep only the
      // last service advances that can fit on the approach, even under
      // extreme demand. Everyone still retains their real place in time.
      const depth = Math.floor((station.length ?? 8) * M / 0.8);
      request.line = line.slice(-depth);
      request.result = result;
      request.added = added;
      request.delay = delay;
      line.push(end);
      serve(member, leg, departure, index + 1, added + delay, finish);
    });
  }
  const late = new Set();
  function scheduleLeg(party, j) {
    const { starts } = party.timing;
    let left = party.members.length, complete = 0;
    for (const member of party.members) {
      const departure = starts[j] + (j === 0 ? member.lag ?? 0 : 0);
      serve(member, member.legs[j], departure, 0, 0, duration => {
        complete = Math.max(complete, departure + duration);
        if (--left) return;
        if (!j && party.radio) complete = afterScreening(party.members, starts[0], complete);
        if (j === 2) {
          if (complete >= cycle - 1) late.add(party);
        } else {
          starts[j + 1] = complete + party.stays[j];
          scheduleLeg(party, j + 1);
        }
      });
    }
  }
  for (const party of parties) if (party.service && party.timing) scheduleLeg(party, 0);
  events.run(Infinity);
  // Do not leave reservations for a party whose itinerary failed to fit.
  if (late.size) {
    for (const party of late) party.timing = null;
    return serveQueues(parties, seed, cycle);
  }
  for (const party of parties) if (party.service && party.timing) {
    for (const { legs, lag = 0 } of party.members) for (const [j, leg] of legs.entries())
      if (leg.visits) insertStops(leg, party.timing.starts[j] + (j === 0 ? lag : 0));
  }
  return visits;
}

// Fan through the open span of the two-tower arch, then enter the
// assigned lane from its tail. A diagonal directly to the queue can cut
// through a support or cross dividers. Keep both bends in the cross
// aisle between the tower faces and rail ends, in local gate metres.
function approachGA(x, y, lane, join, reach) {
  const along = M * ((x - ga.x) * gates[0].dx + (y - ga.y) * gates[0].dy);
  if (along >= -ga.length - 1.1) return; // Already inside the queue.
  const offset = lane - (ga.lanes - 1) / 2;
  const arch = gatePosition(-ga.length - 1.1, offset * 0.84);
  const tail = gatePosition(-ga.length - 0.4, offset * ga.pitch);
  const a = Math.hypot(arch.x - x, arch.y - y);
  const b = a + Math.hypot(arch.x - tail.x, arch.y - tail.y);
  const d = b + Math.hypot(tail.x - join.x, tail.y - join.y);
  if (d * M > reach || !walkable(x, y, arch.x, arch.y) ||
      !walkable(arch.x, arch.y, tail.x, tail.y) || !walkable(tail.x, tail.y, join.x, join.y)) return;
  return { arch, tail, first: a / d, second: b / d };
}

function insertStops(leg, departure) {
  const { path, visits } = leg;
  const points = [];
  const stops = [];
  let first = 0, delta = 0;
  for (const { station, index, result, line, added, delay, regroup } of visits) {
    const gate = station.kind === 'gate';
    const { lane, arrival, start, end } = result;
    const anchor = { x: path[index], y: path[index + 1] };
    const approach = gate ? index - 3 : index;
    for (let i = first; i <= approach; i += 3)
      points.push(path[i], path[i + 1], path[i + 2] + delta);
    // A short approach can join a long line midway. Bound the distance
    // by the available walking time so that nobody runs backwards to it.
    const reach = Math.max(0, arrival - departure - points.at(-1)) * 1.5;
    let join = location(station, lane, line.length);
    while (line.length && M * Math.hypot(join.x - path[approach], join.y - path[approach + 1]) > reach) {
      line.shift();
      join = location(station, lane, line.length);
    }
    const head = location(station, lane, 0);
    const bends = station === gates[0] && approachGA(path[approach], path[approach + 1], lane, join, reach);
    const clear = (bends || walkable(path[approach], path[approach + 1], join.x, join.y)) &&
      walkable(join.x, join.y, head.x, head.y) && walkable(head.x, head.y, anchor.x, anchor.y);
    // If a mapped obstruction blocks a counter approach, hold at the last
    // reachable aisle position. Keep the assigned service slot and delay.
    function push(p, t) {
      if (t - departure <= points.at(-1) + 0.001) return;
      points.push(clear ? p.x : anchor.x, clear ? p.y : anchor.y, t - departure);
    }
    if (bends && clear) {
      const from = departure + points.at(-1);
      push(bends.arch, from + (arrival - from) * bends.first);
      push(bends.tail, from + (arrival - from) * bends.second);
    }
    push(join, arrival);
    for (let j = 0; j < line.length; j++) {
      push(location(station, lane, line.length - j), line[j]);
      push(location(station, lane, line.length - j - 1), line[j] + 1);
    }
    push(head, end);
    delta = added + delay;
    push(anchor, departure + path[index + 2] + delta);
    // The added time slows the first segment beyond the exit. Service
    // ends at the originally booked time and frees its lane immediately.
    if (regroup) delta += regroup;
    first = index + 3;
    stops.push({ name: station.name, fx: station.dx, fy: station.dy,
      arrival: arrival - departure, start: start - departure, end: end - departure });
  }
  for (let i = first; i < path.length; i += 3)
    points.push(path[i], path[i + 1], path[i + 2] + delta);
  leg.path = new Float32Array(points);
  leg.duration = leg.path.at(-1);
  leg.stops = stops;
  delete leg.visits;
}
