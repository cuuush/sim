// Continuous sensitivity mode. All distances use the registered venue map.
// At the four-hour boundary, everyone reaches their original coordinates.
import { distribution, stages, slowdown, maxCount } from './audiences.mjs';
import { audienceTarget } from './venue-crowd.mjs';
import { campWaves, otherShow } from './crew-plans.mjs';
import { planBreakaway } from './breakaways.mjs';
import { M } from './map-scale.mjs';
import { walkingLane, clearOfCars } from './walk-avoidance.mjs';
import { markService, serveQueues, waitingGate } from './walk-queues.mjs';
import { onWalkway } from './walkway-membership.mjs';
import { walkwayGate } from './walkway-access.mjs';
import { vehicles } from './vehicles.mjs';
import { random } from './random.mjs';
import { campAccess } from './camp-walk.mjs';
import { forestVisit } from './forest-visits.mjs';
import { venueGates } from './footways.mjs';
import { localPartySize, partyLane, paceParty } from './party-walk.mjs';
import { clearingAt, mainFloorAt, covered, obstructed, walkable } from './venue-crowd.mjs';

export const festivalCycle = 240 * 60;
const plans = new WeakMap();
export const forgetFestival = base => plans.delete(base);
const service = stages.length;
const serviceName = 'Main Street · camp services';
const stageName = i => i === 3 ? 'Center Stage' : stages[i]?.name;
const isFloor = (stage, p) => stage < 3 ? mainFloorAt(p) === stages[stage].name : clearingAt(stage, p);
const cell = (x, y) => (x >> 3) + (y >> 3) * 256;

const stageTargets = new Map(stages.map((s, i) => [stageName(i), audienceTarget(i, s.front)]));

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
      // 'Paths & gates' also includes the forest and shaded gathering
      // places. Test the actual origin, including any stage-floor overlap.
      const line = c.moveShare !== 0 && waitingGate(x, y) >= 0;
      const through = c.moveShare !== 0 && (line || onWalkway(x, y));
      // Respect a prior commitment in the Friday cast. Only that person
      // stays. A party member already on a path can still keep walking.
      const stayUntil = !through && base.festivalProgram ? radio?.stayUntil ?? 0 : 0;
      const local = !named && radio?.crewId == null && !stayUntil;
      // Don't pull a settled spectator into a nearby stream of walkers
      // or pair somebody in the entry rails with a passing pedestrian.
      const space = line ? 2 : through ? 1 : 0;
      const key = stayUntil ? radio : named ? -1 :
        local ? (area * 3 + space) * 1048576 + cell(x, y) : -2 - (3 * radio.crewId + space);
      // One person on a public path must not start the walk for a
      // distant friend still at their tent. Keep their radio key intact.
      let group = buckets.get(key);
      if (!group || (local && group.members.length === group.capacity)) {
        const seed = named ? 619 : local || stayUntil ? person + 1101 : 63827 + radio.crewId;
        group = { stayUntil, seed, named, radio: !local && !named && !stayUntil, members: [] };
        if (local) group.capacity = localPartySize(group.seed ^ c.crowdSeed);
        buckets.set(key, group);
        groups.push(group);
      }
      const name = area < stages.length ? stageName(area) : radio?.name ?? (area === 7 ? 'Camp' : 'Paths & gates');
      group.members.push({ person, x, y, area, name, through, line });
      if (through) group.through = true;
    }
    first += sizes[area];
  }
  // Reserve places first for scripted meetups and people already en
  // route. Others still have a standing spot if a venue fills up.
  return groups.sort((a, b) => Number(b.named) - Number(a.named) || Number(!!b.through) - Number(!!a.through));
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
function stop(stage, anchor, rng, base, geo, companion = false) {
  for (let attempt = 0; attempt < 72; attempt++) {
    const a = 2 * Math.PI * rng();
    const radius = companion ? (attempt < 48 ? 1.6 : 4) : (attempt < 36 ? 3 : 6);
    const r = Math.sqrt(rng()) * radius / M;
    const x = Math.fround(anchor.x + r * Math.cos(a)), y = Math.fround(anchor.y + r * Math.sin(a));
    // The room reservation must cover a stop outside the pedestrian lane.
    if (!geo.room.available(x, y) || onWalkway(x, y, 0.3)) continue;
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

// The unrestricted shortest route can cross out of the Forest gate,
// use the Good Life market aisle, then enter again at Ranch or vice
// versa. Keep journeys between the two venue gates on the public side.
function venueRoute(graph, from, to) {
  const { graph: { distance: d }, forest, ranch, fork } = graph;
  const via = Math.min(d[from][forest] + d[ranch][to], d[from][ranch] + d[forest][to]);
  return Math.abs(d[from][to] - via - d[forest][ranch]) < 1e-6 ? fork : to;
}

function leg(start, end, geo, speed, lane) {
  let i = start.gate.id;
  const j = end.gate.id;
  if (!Number.isFinite(geo.graph.distance[i][j])) return;
  let goal = venueRoute(geo, i, j);
  const xy = [start, ...start.gate.bends];
  for (;;) {
    const point = geo.graph.points[i];
    xy.push({ x: point.x, y: point.y, junction: i });
    if (i === j) break;
    if (i === goal) goal = j;
    i = geo.graph.next[i][goal];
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

// Walkers seen on the path at the opening are partway through a trip.
// Split the wait between the two stops so a return to the opening point
// coincides with the next cycle. Vary the number of trips across parties
// and keep service appointments on the full four-hour clock.
const intervals = [1440, 1600, 1800, 2400, 2880, 3600, 4800, 7200, festivalCycle];

function schedule(party) {
  const maxima = [0, 0, 0];
  for (const { legs, lag = 0 } of party.members)
    legs.forEach((l, j) => { maxima[j] = Math.max(maxima[j], l.duration + (j === 0 ? lag : 0)); });
  const total = maxima.reduce((x, y) => x + y, party.stays[0] + party.stays[1]);
  if (total + party.stayUntil > festivalCycle - 60) {
    // A very long route can still fit if the crew goes together.
    if (!party.members.some(m => m.lag)) return;
    for (const member of party.members) member.lag = 0;
    return schedule(party);
  }
  // Leave time for a full set after exploring. Avoid repeating a short
  // attraction loop many times in a single afternoon.
  const minimum = party.visit ? festivalCycle / 2 : 0;
  if (party.through && !party.named) {
    const period = party.service ? festivalCycle : intervals.find(t => t >= minimum && t >= total + 60);
    const spare = period - total;
    // Spend spare time at the show, not at a short forest stop.
    const firstStay = party.stays[0] + (party.visit ? 0 : spare * (0.2 + party.fraction * 0.6));
    return { period, starts: [0, maxima[0] + firstStay, period - maxima[2]] };
  }
  const period = party.service ? festivalCycle :
    [4800, 7200, festivalCycle].find(seconds => seconds >= Math.max(minimum, party.minimum) && seconds > total + party.stayUntil + 60);
  if (!period) return;
  // Leave a reserve for screening and orders.
  const window = Math.max(0, period - total - party.stayUntil - (party.service ? 1200 : 2));
  const departure = party.named ? 12 + party.fraction * 30 : party.stayUntil + party.fraction * window;
  return { period, starts: [departure, departure + maxima[0] + party.stays[0],
    departure + maxima[0] + party.stays[0] + maxima[1] + party.stays[1]] };
}

// A first pass estimates when travelers enter each corridor. The second adds
// a bounded delay using simultaneous directional counts and keeps a party's
// next departure after its last arrival. The coefficients are scenario inputs.
function corridorDelays(parties, counterCount) {
  const bins = Array.from({ length: festivalCycle / 120 }, () => new Uint32Array(counterCount));
  function visit(counting) {
    for (const party of parties) for (const { legs, lag = 0 } of party.members) {
      for (const [j, l] of legs.entries()) {
        const { starts, period } = party.timing;
        const original = l.path;
        let added = 0, previous = 0;
        for (let i = 0; i < l.edges.length; i++) {
          const from = 2 + 3 * i, end = original[from + 3];
          const t = starts[j] + (j === 0 ? lag : 0) + previous, edge = l.edges[i];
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
  const junction = ([x, y]) => geo.graph.points.findIndex(p => p.x === x && p.y === y);
  geo.forest = junction(venueGates[2]);
  geo.ranch = junction(venueGates[3]);
  geo.fork = junction([1218, 683]);
  const tours = new Array(base.people.length / 2), selected = [];
  const traveling = [];
  // moveShare is the chance of deciding to leave during ten minutes.
  // In a four-hour window there are 24 opportunities for a first trip.
  // Condition departure on enough time for the route and both stays.
  const share = Math.min(1, Math.max(0, (c.moveShare ?? 5) / 100));
  const participation = 1 - (1 - share) ** (festivalCycle / 600);
  const origins = [0, 0, 0], sampled = [0, 0, 0], connected = [0, 0, 0];
  const zone = p => p.area < 7 ? 0 : p.area - 6;
  // The vendor counter is on the north frontage. Cross the aisle after
  // receiving an order to eat in the open area on the opposite side.
  const market = rng => ({ x: 711 + rng() * 140, y: 1002 + rng() * 6 });
  for (const group of parties(base, c)) {
    const rng = random(c.crowdSeed ^ Math.imul(group.seed, 0x51af31));
    for (const home of group.members) origins[zone(home)]++;
    if (group.stayUntil >= festivalCycle || (rng() >= participation && !group.named && !group.through)) continue;
    for (const home of group.members) sampled[zone(home)]++;
    const homeArea = group.members[0].area;
    const first = group.named ? base.festivalMeetup.stage : chooseStage(c.split, homeArea, rng);
    if (!stages[first]) continue;
    // A return from camp services would require another inbound screening
    // at the end of a through route. Keep these parties inside after entry.
    const second = rng() < 0.30 && !group.through ? service : chooseStage(c.split, first, rng);
    const a = geo.floor(first, rng);
    const b = second === service ? market(rng) : geo.floor(second, rng);
    if (!a || !b) continue;
    const entryA = access({ ...a, area: first }, geo);
    const entryB = access({ ...b, area: second, name: second === service ? serviceName : undefined }, geo);
    const speed = (1.1 + 0.4 * rng()) * (1 - 0.035 * Math.min(3, group.members.length - 1));
    const stays = [600 + 1200 * rng(), second === service ? 240 + 480 * rng() : 600 + 1200 * rng()];
    const fraction = rng(), cadence = rng(), members = [];
    const visit = !group.named && second !== service ? forestVisit(group, geo) : null;
    if (visit) stays[0] = visit.seconds;
    const alternatives = [];
    // When a small woodland show fills up, people already passing through
    // should continue to a reachable open floor. Keep alternate landmarks
    // common to the party and keep the two stops at different stages.
    const alternate = (slot, other, from) => {
      if (!alternatives[slot] || alternatives[slot].stage === other) {
        const options = [0, 1, 2].filter(i => i !== other && i !== from);
        const stage = options[Math.floor(rng() * options.length)];
        alternatives[slot] = { stage, anchor: geo.floor(stage, rng) };
      }
      return alternatives[slot];
    };
    // Use actual reserved destinations as the group's anchors, including
    // a party that had to move from a full clearing to another floor.
    const separate = second === service || visit ? null : otherShow(group, c, first, second, geo.floor);
    let leader, separateLeader;
    for (const [index, home] of group.members.entries()) {
      const road = home.through && !home.line;
      if (road && (home.x < 700 || home.x >= 1383))
        geo.cars ??= vehicles(c.occupancy, c.crowdSeed, false).heights;
      const meet = leader && !home.through && !leader.home.through && home.area === leader.home.area &&
        home.area < stages.length && M * Math.hypot(home.x - leader.home.x, home.y - leader.home.y) < 18;
      home.gate = meet ? partyAccess(home, leader.home.gate, geo) : access(home, geo);
      if (!home.gate && !road) continue;
      if (home.gate) connected[zone(home)]++;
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
      const redirect = (slot, other, from) => {
        if (!home.through || group.named) return;
        const { stage, anchor } = alternate(slot, other, from);
        if (anchor) return pick(stage, anchor);
      };
      const nearby = slot => leader && stop(leader[slot].area, leader[slot], own, base, geo, true);
      const p = visit?.points[index] ?? nearby('p') ?? pick(first, a) ?? redirect(0, second, home.area);
      if (!p) continue;
      // Let a minority take the alternate route only after enough of
      // the main party have secured complete itineraries.
      const away = separate && index >= group.members.length - separate.count &&
        members.length >= separate.count + 1 && separate.stage !== p.area;
      const side = away && ((separateLeader && stop(separate.stage, separateLeader, own, base, geo, true))
        ?? pick(separate.stage, separate.anchor));
      const q = side || nearby('q') || pick(second, b) || redirect(1, p.area, home.area);
      if (!q) continue;
      p.gate ??= partyAccess(p, leader?.p.gate ?? (p.area === first ? entryA : null), geo);
      q.gate = partyAccess(q, side ? separateLeader?.gate : leader?.q.gate ?? (q.area === second ? entryB : null), geo);
      if (!p.gate || !q.gate) continue;
      const lane = group.named || group.members.length === 1 ? (own() - 0.5) * 0.8 :
        partyLane(group.seed ^ c.crowdSeed, group.members.length, index);
      let end = home;
      if (road) {
        const entry = walkwayGate(home.x, home.y, geo.graph, p.gate.id, geo.cars);
        const exit = walkwayGate(home.x, home.y, geo.graph, q.gate.id, geo.cars);
        if (!home.gate && entry != null) connected[zone(home)]++;
        if (entry != null) home.gate = { id: entry, bends: [] };
        else if (home.x < 700 && clearOfCars(geo.cars, home.x, home.y, 670, 995.5)) {
          // Connect to Main Street through the open Camp Jimmy aisle.
          const id = geo.graph.points.findIndex(p => p.x === 711 && p.y === 996);
          if (id >= 0) home.gate = { id, bends: [{ x: 670, y: 995.5 }] };
        }
        if (exit != null) end = { ...home, gate: { id: exit, bends: [] } };
      }
      if (!home.gate) continue;
      const points = [home, p, q, end], legs = [];
      for (let j = 0; j < 3; j++) {
        const trip = leg(points[j], points[j + 1], geo, speed, lane)
          ?? leg(points[j], points[j + 1], geo, speed, 0);
        if (!trip) break;
        legs.push(trip);
      }
      if (legs.length < 3) continue;
      if (side) separateLeader ??= q;
      if (!group.named && !leader) leader = { home, p, q };
      geo.room.reserve(p.x, p.y);
      geo.room.reserve(q.x, q.y);
      members.push({ person: home.person, through: home.through, legs, ...(side && { otherShow: true }) });
    }
    if (!members.length) continue;
    const minimum = cadence < 0.35 ? 4800 : cadence < 0.8 ? 7200 : festivalCycle;
    const party = { stayUntil: group.stayUntil, named: group.named, through: group.through, visit, members, fraction, stays, minimum };
    if (group.radio) {
      party.radio = true;
      if (!party.through && group.members.every(m => m.area === 7))
        campWaves(party, group.seed ^ c.crowdSeed);
    }
    markService(party, serviceName);
    party.timing = schedule(party);
    if (party.timing) traveling.push(party);
  }
  if (c.flow) corridorDelays(traveling, geo.graph.counterCount);
  for (const party of traveling) {
    paceParty(party);
    party.timing = schedule(party);
    if (party.timing && party.through && !party.named && party.service) {
      // The queue solver shifts the next departure from the actual last
      // arrival. Preserve the staggered dwell at the first off-road stop.
      const longest = party.members.reduce((t, m) => Math.max(t, m.legs[0].duration), 0);
      party.stays[0] = party.timing.starts[1] - longest;
    }
  }
  const queues = serveQueues(traveling, c.crowdSeed, festivalCycle);
  for (const party of traveling) {
    const { timing } = party;
    if (!timing) continue;
    // First member is a stable numeric identity for this physical party.
    const partyId = party.members[0].person;
    for (const { person, legs, through, lag, otherShow } of party.members) {
      // Drop temporary routing fields in one pass. Deleting properties
      // in place puts leg records in V8's slow dictionary layout, which
      // is particularly expensive when revisiting every tour each minute.
      for (let i = 0; i < legs.length; i++) {
        const { path, duration, name, stops } = legs[i];
        legs[i] = stops ? { path, duration, name, stops } : { path, duration, name };
      }
      if (party.visit) legs[0].lookAt = party.visit.lookAt;
      const tour = tours[person] = { ...timing, legs, partyId };
      if (lag) tour.starts = [timing.starts[0] + lag, timing.starts[1], timing.starts[2]];
      if (otherShow) tour.otherShow = true;
      // Members may have different distances back to the opening point.
      // Keep their first two departures together, then leave the last
      // stop at the time required to continue straight into the next lap.
      // Never move a gate appointment already assigned on the final leg.
      if (through && !legs[2].stops)
        tour.starts = [timing.starts[0], timing.starts[1], timing.period - legs[2].duration];
      selected.push(person);
    }
    if (!party.members.some(m => m.otherShow)) planBreakaway(party, tours, c, geo.room, base.floorMask);
  }
  return { tours, selected, cars: geo.cars, origins, sampled, connected, queues };
}

export function festivalPlan(base, c, geometry) {
  const old = plans.get(base);
  if (old && old.seed === c.crowdSeed && old.share === c.moveShare && old.flow === c.flow && old.occupancy === c.occupancy &&
      old.stage === c.stage && old.camp === c.camp && old.meetup === base.festivalMeetup && old.program === base.festivalProgram &&
      old.split.every((v, i) => v === c.split[i])) return old;
  const plan = { ...build(base, c, geometry), seed: c.crowdSeed, share: c.moveShare, flow: c.flow, occupancy: c.occupancy,
    stage: c.stage, camp: c.camp, meetup: base.festivalMeetup, program: base.festivalProgram, split: [...c.split] };
  plans.set(base, plan);
  return plan;
}

export function festivalPose(tour, seconds, out, offset, moving) {
  if (!tour || seconds <= 0) return;
  if (tour.original && seconds >= tour.period) tour = tour.original;
  const t = seconds % tour.period;
  const k = t < tour.starts[1] ? 0 : t < tour.starts[2] ? 1 : 2;
  const split = tour.breakaway;
  if (split) seconds %= festivalCycle;
  const away = split && seconds >= split.start && seconds < split.end;
  const elapsed = away ? seconds - split.start : t - tour.starts[k];
  if (elapsed < 0) return;
  const leg = away ? split : tour.legs[k];
  if (k === 2 && elapsed >= leg.duration) return;
  const resting = away && seconds >= split.out && seconds < split.back;
  if (moving && (away ? !resting : elapsed < leg.duration)) moving[offset / 2] = away ? 4 : k + 1;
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
  const { checkIn: check, stops, name } = leg;
  const stop = stops?.find(s => elapsed >= s.arrival && elapsed < s.end);
  const checking = check && elapsed >= check.turn && elapsed < check.resume;
  const label = away ? (resting ? 'Watching separately · ' + name :
    seconds < split.out ? 'Leaving friends briefly' : 'Rejoining friends') :
    checking ? (elapsed < check.hold ? 'Returning to check for friend' : 'Waiting for missed check-in') :
    stop ? (elapsed < stop.start ? 'Queue · ' : 'Service · ') + stop.name :
    settled ? name : 'Walking to ' + name;
  // A backpack still has a front/back pattern during a stationary wait.
  // Face the service lane, the performance or the installation. Otherwise
  // keep the last approach bearing through a zero-length holding segment.
  const target = (settled || resting) && (leg.lookAt ?? stageTargets.get(name));
  let hx = stop?.fx ?? (target ? target[0] - x : dx);
  let hy = stop?.fy ?? (target ? target[1] - y : dy);
  for (let j = i; !hx && !hy && j >= 5; j -= 3) {
    hx = path[j - 2] - path[j - 5];
    hy = path[j - 1] - path[j - 4];
  }
  const length = Math.hypot(hx, hy) || 1;
  return { x, y, fx: hx / length, fy: hy / length, name: label };
}

export function festivalStats(plan, nodes, seconds) {
  let departed = 0, enRoute = 0;
  const clock = seconds % festivalCycle;
  for (const p of nodes) {
    let tour = !p.beacon && plan.tours[p.person];
    if (!tour) continue;
    if (tour.original && seconds >= tour.period) tour = tour.original;
    const t = seconds % tour.period;
    if (seconds >= tour.starts[0]) departed++;
    const split = tour.breakaway;
    if ((split && ((clock >= split.start && clock < split.out) ||
        (clock >= split.back && clock < split.end))) ||
        tour.legs.some((l, i) => t >= tour.starts[i] && t < tour.starts[i] + l.duration)) enRoute++;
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
