// Continuous sensitivity mode. All distances use the registered venue map.
// The four-hour cycle includes home dwell so returning to zero is continuous.
import { distribution, stages, slowdown, maxCount } from './audiences.mjs';
import { M } from './map-scale.mjs';
import { walkingLane, clearOfCars } from './walk-avoidance.mjs';
import { markService, serveQueues, waitingGate } from './walk-queues.mjs';
import { random } from './random.mjs';
import { campAccess } from './camp-walk.mjs';
import { clearingAt, mainFloorAt, covered, obstructed, walkable } from './venue-crowd.mjs';

export const festivalCycle = 240 * 60;
const plans = new WeakMap();
export const forgetFestival = base => plans.delete(base);
const service = stages.length;
const serviceName = 'Main Street · camp services';
const stageName = i => i === 3 ? 'Center Stage' : stages[i]?.name;
const isFloor = (stage, p) => stage < 3 ? mainFloorAt(p) === stages[stage].name : clearingAt(stage, p);
const cell = (x, y) => (x >> 3) + (y >> 3) * 256;

function parties(base, c) {
  const sizes = distribution(c, false);
  const people = base.people;
  const owners = new Map(base.nodes.filter(p => !p.beacon).map(p => [p.person, p]));
  const meetup = new Set(base.festivalMeetup?.people);
  const buckets = new Map();
  const groups = [];
  let first = 0;
  for (let area = 0; area < sizes.length; area++) {
    for (let person = first; person < first + sizes[area]; person++) {
      const x = people[2 * person], y = people[2 * person + 1];
      const radio = owners.get(person);
      if (radio?.moved) continue;
      const named = meetup.has(person);
      // Radio crews are persistent identities. Other attendees form small
      // local parties without requiring every nearby stranger to walk together.
      const local = !named && radio?.crewId == null;
      const key = named ? -1 : local ? (area * 1048576 + cell(x, y)) : -2 - radio.crewId;
      let group = buckets.get(key);
      if (!group || (local && group.members.length === 3)) {
        group = { seed: named ? 619 : local ? person + 1101 : 63827 + radio.crewId, named, members: [] };
        buckets.set(key, group);
        groups.push(group);
      }
      const name = area < stages.length ? stageName(area) : radio?.name ?? (area === 7 ? 'Camp' : 'Paths & gates');
      group.members.push({ person, x, y, area, name });
      if (area === 8 && c.moveShare !== 0 && waitingGate(x, y) >= 0) group.initialLine = true;
    }
    first += sizes[area];
  }
  // Cast the explicitly chosen meetup before reserving other floor positions.
  return groups.sort((a, b) => Number(b.named) - Number(a.named));
}

function chooseStage(weights, except, rng) {
  const total = weights.reduce((sum, w, i) => sum + (i === except ? 0 : w), 0);
  if (!total) return (except + 1) % stages.length;
  let ticket = rng() * total;
  for (let i = 0; i < stages.length; i++) if (i !== except && (ticket -= weights[i]) < 0) return i;
}

function nearest(p, points, limit) {
  let best = limit ** 2, id = -1;
  for (let i = 0; i < points.length; i++) {
    const q = points[i], d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    // This terminal part of Main Street overlaps Camp Jimmy's last car row.
    if (q.x === 670 && q.y === 998) continue;
    if (d < best && walkable(p.x, p.y, q.x, q.y)) { best = d; id = i; }
  }
  return id;
}

// Draw adjacent standing spots around a shared meeting landmark. Large crews
// can spread to the edge of the cluster. Reserve only complete itineraries.
function stop(stage, anchor, rng, base, geo) {
  for (let attempt = 0; attempt < 72; attempt++) {
    const a = 2 * Math.PI * rng();
    const r = Math.sqrt(rng()) * (attempt < 36 ? 3 : 6) / M;
    const x = Math.fround(anchor.x + r * Math.cos(a)), y = Math.fround(anchor.y + r * Math.sin(a));
    if (!geo.room.available(x, y)) continue;
    const p = { x, y, area: stage, name: stage === service ? serviceName : stageName(stage) };
    if (obstructed(p)) continue;
    if (stage !== service && (!isFloor(stage, p) || covered(base.floorMask, stage, p))) continue;
    if (stage === service && !walkable(x, y, anchor.x, anchor.y)) continue;
    return p;
  }
}

function access(p, geo) {
  if (p.area < stages.length) return geo.stageAccess(p);
  if (p.area === 7 && p.name !== serviceName) return campAccess(p, geo);
  const id = nearest(p, geo.graph.points, p.name === serviceName ? 35 : 45);
  if (id >= 0) return { id, bends: [] };
}

function partyAccess(p, shared, geo) {
  if (shared) {
    const next = shared.bends[0] ?? geo.graph.points[shared.id];
    if (Math.hypot(p.x - next.x, p.y - next.y) < 55 && walkable(p.x, p.y, next.x, next.y)) return shared;
  }
  return access(p, geo);
}

function leg(start, end, geo, speed, lane) {
  let i = start.gate.id;
  const j = end.gate.id;
  if (!Number.isFinite(geo.graph.distance[i][j])) return;
  const xy = [start, ...start.gate.bends];
  for (;;) {
    const point = geo.graph.points[i];
    xy.push({ x: point.x, y: point.y, junction: i });
    if (i === j) break;
    i = geo.graph.next[i][j];
  }
  xy.push(...end.gate.bends.slice().reverse(), end);
  walkingLane(xy, geo.graph.points, lane);
  const data = new Float32Array(xy.length * 3), edges = [];
  data[0] = start.x;
  data[1] = start.y;
  let cursor = 3;
  let time = 0;
  for (let k = 1; k < xy.length; k++) {
    const a = xy[k - 1], b = xy[k];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    if (!walkable(a.x, a.y, b.x, b.y)) return;
    // The public paths near camp can graze parking. Retry the centreline
    // if a lane shift would walk through a vehicle. The camp flood has
    // already checked the inside of every field.
    if ((a.junction != null || b.junction != null) && (a.x < 700 || b.x < 700 || a.x >= 1383 || b.x >= 1383) &&
        !clearOfCars(geo.cars, a.x, a.y, b.x, b.y)) return;
    // Integrate the snapshot's density along the actual route in at most
    // 12 m pieces. A dense destination can slow a walker after an empty trail.
    const steps = Math.ceil(length * M / 12);
    for (let s = 0; s < steps; s++) {
      const f = (s + 0.5) / steps;
      const occupants = geo.count[cell(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f)];
      const factor = Math.max(0.35, 1 - slowdown[Math.min(occupants, maxCount)]);
      time += length * M / (steps * speed * factor);
    }
    data[cursor++] = b.x;
    data[cursor++] = b.y;
    data[cursor++] = time;
    edges.push(a.junction == null || b.junction == null ? 0 : geo.graph.corridor[a.junction][b.junction]);
  }
  if (cursor < 6) return;
  const path = cursor === data.length ? data : data.slice(0, cursor);
  return { path, duration: time, name: end.name, edges };
}

function schedule(party) {
  const maxima = [0, 0, 0];
  for (const { legs } of party.members)
    legs.forEach((l, j) => { maxima[j] = Math.max(maxima[j], l.duration); });
  const total = maxima.reduce((x, y) => x + y, party.stays[0] + party.stays[1]);
  if (total > festivalCycle - 60) return;
  const period = party.service ? festivalCycle :
    [4800, 7200, festivalCycle].find(seconds => seconds >= party.minimum && seconds > total + 60);
  if (!period) return;
  // Leave a reserve for screening and orders. Members already in a
  // gate queue approach the checkpoint from their starting positions.
  const window = Math.max(0, period - total - (party.service ? 1200 : 2));
  const departure = party.named ? 12 + party.fraction * 30 : party.initialLine ? 0 : party.fraction * window;
  return { period, starts: [departure, departure + maxima[0] + party.stays[0],
    departure + maxima[0] + party.stays[0] + maxima[1] + party.stays[1]] };
}

// A first pass estimates when travelers enter each corridor. The second adds
// a bounded delay using simultaneous directional counts and keeps a party's
// next departure after its last arrival. The coefficients are scenario inputs.
function corridorDelays(parties, counterCount) {
  const bins = Array.from({ length: festivalCycle / 120 }, () => new Uint32Array(counterCount));
  function visit(counting) {
    for (const party of parties) for (const { legs } of party.members) {
      for (const [j, l] of legs.entries()) {
        const { starts, period } = party.timing;
        const original = l.path;
        let added = 0, previous = 0;
        for (let i = 0; i < l.edges.length; i++) {
          const from = 2 + 3 * i, end = original[from + 3];
          const t = starts[j] + previous, edge = l.edges[i];
          if (edge) {
            let delay = 0, repeats = 0;
            for (let shift = 0; shift < festivalCycle; shift += period) {
              const bin = bins[Math.floor((t + shift) / 120) % bins.length];
              if (counting) bin[edge]++;
              else {
                const same = bin[edge], opposite = bin[edge ^ 1];
                delay += Math.min(0.30, Math.max(0, same + opposite - 12) / 180 + Math.min(same, opposite) / 90);
                repeats++;
              }
            }
            if (!counting) added += delay / repeats * (end - previous);
          }
          if (added) original[from + 3] = end + added;
          previous = end;
        }
        if (!counting) l.duration = original[original.length - 1];
      }
    }
  }
  visit(true);
  visit(false);
}

function build(base, c, geometry) {
  const geo = geometry();
  geo.config = c;
  const tours = new Array(base.people.length / 2), selected = [];
  const traveling = [];
  // moveShare is the chance of deciding to leave during ten minutes.
  // In a four-hour window there are 24 opportunities for a first trip.
  // Condition departure on enough time for the route and both stays.
  const share = Math.min(1, Math.max(0, (c.moveShare ?? 5) / 100));
  const participation = 1 - (1 - share) ** (festivalCycle / 600);
  const origins = [0, 0, 0], sampled = [0, 0, 0], connected = [0, 0, 0];
  const zone = p => p.area < 7 ? 0 : p.area - 6;
  // Distribute waiting areas along the frontage. Counter service has
  // separate physical lanes and times, before the food/rest stop.
  const market = rng => ({ x: 711 + rng() * 140, y: 989 + rng() * 8 });
  for (const group of parties(base, c)) {
    const rng = random(c.crowdSeed ^ Math.imul(group.seed, 0x51af31));
    for (const home of group.members) origins[zone(home)]++;
    if (rng() >= participation && !group.named && !group.initialLine) continue;
    for (const home of group.members) sampled[zone(home)]++;
    const homeArea = group.members[0].area;
    const first = group.named ? base.festivalMeetup.stage : chooseStage(c.split, homeArea, rng);
    if (!stages[first]) continue;
    const second = rng() < 0.30 ? service : chooseStage(c.split, first, rng);
    const a = geo.floor(first, rng);
    const b = second === service ? market(rng) : geo.floor(second, rng);
    if (!a || !b) continue;
    const entryA = access({ ...a, area: first }, geo);
    const entryB = access({ ...b, area: second, name: second === service ? serviceName : undefined }, geo);
    const speed = (1.1 + 0.4 * rng()) * (1 - 0.035 * Math.min(3, group.members.length - 1));
    const stays = [600 + 1200 * rng(), second === service ? 240 + 480 * rng() : 600 + 1200 * rng()];
    const fraction = rng(), cadence = rng(), members = [];
    for (const home of group.members) {
      home.gate = access(home, geo);
      if (!home.gate) continue;
      connected[zone(home)]++;
      const own = random(c.crowdSeed ^ Math.imul(home.person + 1, 0x39a211));
      // The front of a clearing can be full while the rear has space.
      // Retry on the same floor before abandoning a selected trip.
      const pick = (stage, anchor) => {
        let spot = stop(stage, anchor, own, base, geo);
        for (let i = 0; i < 2 && !spot; i++) {
          const alternate = stage === service ? market(own) : geo.floor(stage, own);
          if (alternate) spot = stop(stage, alternate, own, base, geo);
        }
        return spot;
      };
      const p = pick(first, a);
      if (!p) continue;
      const q = pick(second, b);
      if (!q) continue;
      p.gate = partyAccess(p, entryA, geo);
      q.gate = partyAccess(q, entryB, geo);
      if (!p.gate || !q.gate) continue;
      const lane = (own() - 0.5) * 0.8;
      const points = [home, p, q, home], legs = [];
      for (let j = 0; j < 3; j++) {
        const trip = leg(points[j], points[j + 1], geo, speed, lane)
          ?? leg(points[j], points[j + 1], geo, speed, 0);
        if (!trip) break;
        legs.push(trip);
      }
      if (legs.length < 3) continue;
      geo.room.reserve(p.x, p.y);
      geo.room.reserve(q.x, q.y);
      members.push({ person: home.person, legs });
    }
    if (!members.length) continue;
    const minimum = cadence < 0.35 ? 4800 : cadence < 0.8 ? 7200 : festivalCycle;
    const party = { named: group.named, initialLine: group.initialLine, members, fraction, stays, minimum };
    markService(party, serviceName);
    party.timing = schedule(party);
    if (party.timing) traveling.push(party);
  }
  if (c.flow) corridorDelays(traveling, geo.graph.counterCount);
  for (const party of traveling) party.timing = schedule(party);
  const queues = serveQueues(traveling, c.crowdSeed, festivalCycle);
  for (const party of traveling) {
    const { timing } = party;
    if (!timing) continue;
    for (const { person, legs } of party.members) {
      // Drop temporary routing fields in one pass. Deleting properties
      // in place puts leg records in V8's slow dictionary layout, which
      // is particularly expensive when revisiting every tour each minute.
      for (let i = 0; i < legs.length; i++) {
        const { path, duration, name, stops } = legs[i];
        legs[i] = stops ? { path, duration, name, stops } : { path, duration, name };
      }
      tours[person] = { ...timing, legs };
      selected.push(person);
    }
  }
  return { tours, selected, cars: geo.cars, origins, sampled, connected, queues };
}

export function festivalPlan(base, c, geometry) {
  const old = plans.get(base);
  if (old && old.seed === c.crowdSeed && old.share === c.moveShare && old.flow === c.flow && old.occupancy === c.occupancy &&
      old.stage === c.stage && old.camp === c.camp && old.meetup === base.festivalMeetup &&
      old.split.every((v, i) => v === c.split[i])) return old;
  const plan = { ...build(base, c, geometry), seed: c.crowdSeed, share: c.moveShare, flow: c.flow, occupancy: c.occupancy,
    stage: c.stage, camp: c.camp, meetup: base.festivalMeetup, split: [...c.split] };
  plans.set(base, plan);
  return plan;
}

export function festivalPose(tour, seconds, out, offset, moving) {
  if (!tour || seconds <= 0) return;
  if (tour.original && seconds >= tour.period) tour = tour.original;
  const t = seconds % tour.period;
  const k = t < tour.starts[1] ? 0 : t < tour.starts[2] ? 1 : 2;
  const elapsed = t - tour.starts[k];
  if (elapsed < 0) return;
  const leg = tour.legs[k];
  if (k === 2 && elapsed >= leg.duration) return;
  if (moving && elapsed < leg.duration) moving[offset / 2] = k + 1;
  const path = leg.path;
  const settled = elapsed >= path[path.length - 1];
  if (settled && out) {
    out[offset] = path[path.length - 3];
    out[offset + 1] = path[path.length - 2];
    return;
  }
  let i = 5;
  while (i < path.length - 1 && path[i] < elapsed) i += 3;
  const fraction = settled ? 1 : (elapsed - path[i - 3]) / (path[i] - path[i - 3]);
  const dx = path[i - 2] - path[i - 5], dy = path[i - 1] - path[i - 4];
  const x = Math.fround(path[i - 5] + dx * fraction), y = Math.fround(path[i - 4] + dy * fraction);
  if (out) { out[offset] = x; out[offset + 1] = y; return; }
  const length = Math.hypot(dx, dy) || 1;
  const { checkIn: check, stops, name } = leg;
  if (check && elapsed >= check.turn && elapsed < check.resume)
    return { x, y, fx: dx / length, fy: dy / length,
      name: elapsed < check.hold ? 'Returning to check for friend' : 'Waiting for missed check-in' };
  const stop = stops?.find(s => elapsed >= s.arrival && elapsed < s.end);
  const label = stop ? (elapsed < stop.start ? 'Queue · ' : 'Service · ') + stop.name :
    settled ? name : 'Walking to ' + name;
  return { x, y, fx: dx / length, fy: dy / length, name: label };
}

export function festivalStats(plan, nodes, seconds) {
  let departed = 0, enRoute = 0;
  for (const p of nodes) {
    let tour = !p.beacon && plan.tours[p.person];
    if (!tour) continue;
    if (tour.original && seconds >= tour.period) tour = tour.original;
    const t = seconds % tour.period;
    if (seconds >= tour.starts[0]) departed++;
    if (tour.legs.some((l, i) => t >= tour.starts[i] && t < tour.starts[i] + l.duration)) enRoute++;
  }
  // Arrival events are sorted. A difference array avoids visiting every
  // gate and counter reservation on each live sample.
  const t = Math.floor(seconds % festivalCycle);
  if (!plan.waiting) {
    const waiting = { gate: new Int32Array(festivalCycle + 1), vendor: new Int32Array(festivalCycle + 1) };
    for (const { arrival, start, kind } of plan.queues) {
      waiting[kind][Math.ceil(arrival)]++;
      waiting[kind][Math.ceil(start)]--;
    }
    for (const counts of Object.values(waiting))
      for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    plan.waiting = waiting;
  }
  return { departed, enRoute, travelers: plan.selected.length,
    gate: plan.waiting.gate[t], vendor: plan.waiting.vendor[t], changes: Number(!!plan.changed) };
}

export function festivalReport(plan) {
  function station(kind) {
    const waits = plan.queues.filter(q => q.kind === kind).map(q => q.start - q.arrival).sort((a, b) => a - b);
    return { visits: waits.length, delayed: waits.filter(w => w > 0).length,
      p90: waits[Math.floor((waits.length - 1) * 0.9)] ?? 0, max: waits.at(-1) ?? 0 };
  }
  return { travelers: plan.selected.length, origins: plan.origins, sampled: plan.sampled, connected: plan.connected,
    gate: station('gate'), vendor: station('vendor') };
}
