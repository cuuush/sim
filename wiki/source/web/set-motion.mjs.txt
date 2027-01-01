import { distribution, stages, slowdown, maxCount } from './audiences.mjs';
import { avenues, trails } from './footways.mjs';
import { addWalkwayTrips } from './set-walkways.mjs';
import { onWalkway } from './walkway-membership.mjs';
import { M } from './map-scale.mjs';
import { random } from './random.mjs';
import { obstructed, floorPoint, walkable, covered, audienceWeight, clearingPoint, nearbyCorners, audienceTarget } from './venue-crowd.mjs';
import { festivalCycle, festivalPlan, festivalPose, festivalStats, forgetFestival } from './festival-walk.mjs';
import { avoidWalkers, festivalRoom } from './walk-avoidance.mjs';

export const isFestivalWalk = c => c.venue2026 && c.setMotion === 'festival';

function continuous(base, c) {
  return festivalPlan(base, c, () => {
    graph ??= routes();
    return { graph, room: festivalRoom(base.people), count: occupancy(base.people, c.flow),
      floor: (i, rng) => floor(i, rng, base.floorMask, null, 0),
      stageAccess(p) {
        const id = gate(p.x, p.y, p.area, 0, 0, () => 0);
        if (id != null) return { id, bends: [] };
        const turn = detour(p.x, p.y, p.area);
        if (!turn) return;
        const bends = [];
        for (let q = turn; q?.next; q = q.next) bends.push(q);
        return { id: turn.id, bends };
      },
    };
  });
}

// Read-only itineraries for off-device population and travel-time audits.
export { continuous as festivalItineraries };

export function festivalMeetupArrivals(base, c) {
  if (!base.festivalMeetup || !isFestivalWalk(c) || !c.move) return [];
  const { tours } = continuous(base, c);
  return base.festivalMeetup.people.map(person => {
    const tour = tours[person];
    return tour ? tour.starts[0] + tour.legs[0].duration : null;
  });
}

export function motionCell(p) {
  return Math.floor(p.x * M / 10) + 1024 * Math.floor(p.y * M / 10);
}

export function wearerAt(base, c, index, seconds) {
  const p = base.nodes[index];
  if (!isSetMotion(base, c) || seconds <= 0 || p.beacon || p.moved) return p;
  if (isFestivalWalk(c)) return festivalPose(continuous(base, c).tours[p.person], seconds) ?? p;
  const walk = prepare(base, c).walks[p.person];
  return walk && seconds > walk.start ? position(walk, seconds) : p;
}

export function isSetMotion(base, c) {
  if (!c.move) return false;
  if (isFestivalWalk(c)) return true;
  if (c.venue2026 && (base.departingStage != null || c.setMotion === 'all')) return true;
  return base.departingStage == null && (c.setMotion === 'during' || c.setMotion === 'change');
}

export function setMovement(base, c, seconds) {
  if (isFestivalWalk(c)) {
    const plan = continuous(base, c);
    const { tours } = plan, people = base.people.slice();
    avoidWalkers(people, plan, seconds, base.nodes, festivalPose);
    const nodes = base.nodes.map(p => {
      const tour = !p.beacon && tours[p.person];
      return tour ? { ...p, ...festivalPose(tour, seconds), festivalTour: tour } : p;
    });
    return { ...base, nodes, people };
  }
  const { walks, selected } = prepare(base, c);
  const people = base.people.slice();
  // Only owners need a heading and label. Write the rest straight to
  // the packed coordinates consumed by the RF crowd-density grid.
  for (const person of selected) {
    const walk = walks[person];
    if (seconds > walk.start) position(walk, seconds, people, 2 * person);
  }
  const nodes = base.nodes.map((p) => {
    if (p.beacon) return p;
    if (p.moved) {
      people[2 * p.person] = p.x;
      people[2 * p.person + 1] = p.y;
      return p;
    }
    const walk = walks[p.person];
    if (!walk || seconds <= walk.start) return p;
    // A through route depends on the initial lane and reserved endpoints.
    // Send only the owner's path so Live need not rebuild every walk.
    return { ...p, ...position(walk, seconds),
      ...(walk.through ? { walkwayTrip: walk } : { floorDraw: walk.floorDraw }) };
  });
  return { ...base, nodes, people };
}

// Drawn paths share exact junctions. Solve this small graph once, then vary
// the route's access points, lane, destination and pace for each walker.
const laneRadius = 2.2; // map units, just inside the narrowest path half-width
let graph;
function routes() {
  const points = [];
  const edges = [];
  for (const line of [...avenues, ...trails]) {
    let previous;
    for (let i = 0; i < line.length; i += 2) {
      const x = line[i], y = line[i + 1];
      let id = points.findIndex((p) => x === p.x && y === p.y);
      if (id < 0) id = points.push({ x, y }) - 1;
      if (previous != null) {
        const p = points[previous];
        if (walkable(p.x, p.y, x, y, laneRadius)) edges.push([previous, id, Math.hypot(x - p.x, y - p.y)]);
      }
      previous = id;
    }
  }
  const n = points.length;
  const distance = points.map(() => new Float64Array(n).fill(Infinity));
  const next = points.map(() => new Int16Array(n).fill(-1));
  // Give each trail a pair of consecutive directional counters. Zero is
  // reserved for approaches outside the shared corridor graph.
  const corridor = points.map(() => new Uint32Array(n));
  let counterCount = 2;
  for (let i = 0; i < n; i++) distance[i][i] = 0;
  for (const [i, j, length] of edges) {
    distance[i][j] = distance[j][i] = length;
    next[i][j] = j;
    next[j][i] = i;
    corridor[i][j] = counterCount++;
    corridor[j][i] = counterCount++;
  }
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    if (!Number.isFinite(distance[i][k])) continue;
    for (let j = 0; j < n; j++) {
      const via = distance[i][k] + distance[k][j];
      if (via < distance[i][j]) {
        distance[i][j] = via;
        next[i][j] = next[i][k];
      }
    }
  }
  // Path vertices in or just outside each audience ellipse. Footprints
  // on the approach from individual floor positions are checked separately.
  const access = stages.map((s) => {
    const c = Math.cos(s.angle), t = Math.sin(s.angle);
    const ids = [];
    points.forEach((p, i) => {
      const x = p.x - s.x, y = p.y - s.y;
      if (Math.hypot((x * c + y * t) / s.rx, (y * c - x * t) / s.ry) <= 1.35) ids.push(i);
    });
    return ids;
  });
  return { points, access, distance, next, corridor, counterCount, detours: [] };
}

function gate(x, y, stage, dx, dy, rng) {
  let best = Infinity, selected;
  for (const id of graph.access[stage]) {
    const p = graph.points[id];
    const px = p.x + dx, py = p.y + dy;
    // Nearby entrances are alternatives. Avoid sending an entire audience
    // through a single choke point chosen by a fraction of a metre.
    const cost = Math.sqrt((x - px) ** 2 + (y - py) ** 2) + 12 * rng();
    if (cost < best && walkable(x, y, px, py)) {
      best = cost;
      selected = id;
    }
  }
  return selected;
}

// A maze wall or the wing of a building may hide every direct approach.
// Compute a shortest route from each visible corner to a trail junction
// once per stage. Ordinary unobstructed walkers never need this search.
function bends(stage) {
  const paths = graph.access[stage].map(id => ({ ...graph.points[id], cost: 0, id }));
  const pending = nearbyCorners(stages[stage]).map(p => ({ ...p, cost: Infinity }));
  let processed = 0;
  while (pending.length) {
    let best = Infinity, index = -1;
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i];
      for (let j = processed; j < paths.length; j++) {
        const q = paths[j], cost = q.cost + Math.hypot(q.x - p.x, q.y - p.y);
        if (cost < p.cost && walkable(p.x, p.y, q.x, q.y)) {
          p.cost = cost;
          p.next = q;
          p.id = q.id;
        }
      }
      if (p.cost < best) { best = p.cost; index = i; }
    }
    if (index < 0) break;
    processed = paths.length;
    paths.push(pending.splice(index, 1)[0]);
  }
  return paths;
}

function detour(x, y, stage) {
  const choices = graph.detours[stage] ??= bends(stage);
  let best = Infinity, start;
  for (const q of choices) {
    const cost = q.cost + Math.hypot(q.x - x, q.y - y);
    if (cost < best && walkable(x, y, q.x, q.y)) { best = cost; start = q; }
  }
  return start;
}

// A bucket may contain several standing people, including a manually moved
// wearer. Reserve the starting crowd and only the endpoints of feasible trips.
function standingRoom(people) {
  const spacing = 0.4 / M;
  const buckets = new Map();
  const departures = new Float64Array(people.length / 2).fill(Infinity);
  const key = (x, y) => Math.floor(x / spacing) + 8192 * Math.floor(y / spacing);
  function reserve(x, y, person = -1) {
    const cell = key(x, y), occupants = buckets.get(cell);
    if (occupants) occupants.push(x, y, person);
    else buckets.set(cell, [x, y, person]);
  }
  for (let i = 0; i < people.length; i += 2) reserve(people[i], people[i + 1], i / 2);
  return {
    reserve, departures,
    available(x, y, earliest) {
      const cell = key(x, y);
      for (let row = -1; row <= 1; row++) for (let col = -1; col <= 1; col++) {
        const occupants = buckets.get(cell + row * 8192 + col);
        if (!occupants) continue;
        for (let i = 0; i < occupants.length; i += 3) {
          const person = occupants[i + 2];
          if (person >= 0 && earliest > departures[person]) continue;
          if ((x - occupants[i]) ** 2 + (y - occupants[i + 1]) ** 2 < spacing ** 2) return false;
        }
      }
      return true;
    },
  };
}

function floor(stage, rng, mask, available, firstDraw) {
  for (let i = 0; i < 1024; i++) {
    const p = stage < 3 ? floorPoint(stage, rng) : clearingPoint(stage, rng);
    if (!p) continue;
    p.x = Math.fround(p.x);
    p.y = Math.fround(p.y);
    if (obstructed(p) || covered(mask, stage, p)) continue;
    if (stage < 3 && rng() > audienceWeight(stage, p)) continue;
    if (i < firstDraw || (available && !available(p, i))) continue;
    p.draw = i;
    return p;
  }
}

function route(x, y, from, to, rng, mask, available, firstDraw) {
  const a = 2 * Math.PI * rng(), r = laneRadius * Math.sqrt(rng());
  const dx = r * Math.cos(a), dy = r * Math.sin(a);
  let first = gate(x, y, from, dx, dy, rng);
  const out = first == null ? detour(x, y, from) : null;
  first ??= out?.id;
  if (first == null) return;
  const end = floor(to, rng, mask, available, firstDraw);
  if (!end) return;
  let last = gate(end.x, end.y, to, dx, dy, rng);
  const entry = last == null ? detour(end.x, end.y, to) : null;
  last ??= entry?.id;
  if (last == null || !Number.isFinite(graph.distance[first][last])) return;
  // Store distances in map units for random access from playback or GPS.
  const data = [x, y, 0];
  function add(ex, ey) {
    const d = Math.sqrt((ex - x) ** 2 + (ey - y) ** 2);
    if (d === 0) return;
    data.push(ex, ey, data.at(-1) + d);
    x = ex;
    y = ey;
  }
  for (let p = out; p; p = p.next) add(p.x, p.y);
  for (;;) {
    const p = graph.points[first];
    add(p.x + dx, p.y + dy);
    if (first === last) break;
    first = graph.next[first][last];
  }
  if (entry) {
    const tail = [];
    for (let p = entry; p; p = p.next) tail.push(p);
    for (const p of tail.reverse()) add(p.x, p.y);
  }
  add(end.x, end.y);
  return { path: Float32Array.from(data), floorDraw: end.draw };
}

function destination(stage, weights, draw) {
  let total = 0;
  for (let i = 0; i < stages.length; i++) if (stage !== i) total += weights[i];
  if (!total) return (stage + 1) % stages.length;
  let ticket = draw * total;
  for (let i = 0; i < stages.length; i++) if (stage !== i && (ticket -= weights[i]) < 0) return i;
}

// Conditional on being selected, the set-change pulse starts at zero,
// peaks at 90 seconds and tapers to zero at 5 minutes (triangular CDF).
function leaveAt(u) {
  return u < 0.3 ? Math.sqrt(u * 300 * 90) : 300 - Math.sqrt((1 - u) * 300 * 210);
}

// Half of each randomly generated floor uses a shared neighborhood
// choice. The rest make independent choices. No radio ID enters the
// model, so adding radios or changing chat settings cannot move people.
function choice(seed, people, stage, person) {
  const group = person % 2 ? ~person : stage * 1048576 +
    motionCell({ x: people[person * 2], y: people[person * 2 + 1] });
  return random(seed ^ Math.imul(group + 1, 0x3ac13535));
}

const plans = new WeakMap();
export function invalidateMotion(base) {
  plans.delete(base.people);
  forgetFestival(base);
}

function sameSplit(a, b) {
  for (let i = 0; i < stages.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function occupancy(people, flow) {
  const count = new Uint16Array(256 * 256);
  if (flow) for (let i = 0; i < people.length; i += 2) count[(people[i] >> 3) + (people[i + 1] >> 3) * 256]++;
  return count;
}

// A site-wide ending uses the same pulse as an individual set, once per
// audience. The explicit Ranch exit instead releases only that audience.
function endingAt(c, stage) {
  return c.setMotion === 'all' ? !c.turnover : c.setMotion === 'change' && stage === (c.setStage ?? 1);
}

function planWalker(c, base, count, person, stage, room, firstDraw = 0) {
  const { people, floorMask, departingStage } = base;
  const x = people[person * 2], y = people[person * 2 + 1];
  const party = choice(c.crowdSeed, people, stage, person);
  party(); // Already used for the departure rank.
  const to = departingStage != null ? 1 : destination(stage, c.split, party());
  const start = departingStage != null ? 0 : endingAt(c, stage) ? leaveAt(party()) :
    (c.setMotion === 'all' ? 900 : 600) * party();
  const speed = 1.09 + 0.5 * party();
  const rng = random(c.crowdSeed ^ Math.imul(person + 1, 0x71f59cb9));
  const available = room && ((p, attempt) => {
    // Prefer empty spots. On a crowded floor, also try accepted walkers'
    // spots when even a straight, free-speed trip would arrive after they left.
    const earliest = attempt < 512 ? -Infinity : start + Math.hypot(p.x - x, p.y - y) * M / speed;
    return (!c.venue2026 || !onWalkway(p.x, p.y, 0.3)) && room.available(p.x, p.y, earliest);
  });
  const trip = route(x, y, stage, to, rng, floorMask, available, firstDraw);
  if (!trip) return;
  if (room) {
    room.reserve(trip.path.at(-3), trip.path.at(-2));
    room.departures[person] = start;
  }
  const density = count[(x >> 3) + (y >> 3) * 256];
  return { to, start, speed, ...trip, slow: slowdown[Math.min(maxCount, density)] };
}

// Display only. TrafficLayer identifies active walkers from the worker's
// returned frames before calling this function. Reconstruct only their
// routes, never the full crowd, when a live view opens on the main thread.
export function mapWearerAt(base, c) {
  const { people, nodes } = base;
  if (isFestivalWalk(c)) {
    const tours = [];
    return (i, seconds, waypoint) => {
      if (waypoint?.festivalTour) tours[i] = waypoint.festivalTour;
      return festivalPose(tours[i], seconds) ?? nodes[i];
    };
  }
  const walks = [];
  let count;
  return (index, seconds, waypoint) => {
    const p = nodes[index];
    if (seconds <= 0 || p.beacon || p.moved) return p;
    if (waypoint?.walkwayTrip) walks[index] = waypoint.walkwayTrip;
    if (walks[index]?.through) return position(walks[index], seconds);
    if (p.group >= stages.length) return p;
    if (waypoint?.floorDraw == null) return wearerAt(base, c, index, seconds);
    graph ??= routes();
    count ??= occupancy(people, c.flow);
    const walk = walks[index] ??= planWalker(c, base, count, p.person, p.group, null, waypoint.floorDraw);
    return walk && seconds > walk.start ? position(walk, seconds) : p;
  };
}

function prepare(base, c) {
  const { moveShare = 5, departShare = 40, setStage = 1 } = c;
  const { people } = base;
  const cached = plans.get(people);
  // Stage partitions belong to the initial people array. In-place edits
  // (parking and pinning) invalidate it separately.
  if (cached && cached.seed === c.crowdSeed && cached.flow === c.flow &&
      cached.occupancy === c.occupancy && cached.venue2026 === c.venue2026 &&
      cached.mode === c.setMotion && cached.setStage === setStage &&
      cached.turnover === c.turnover && cached.departingStage === base.departingStage &&
      cached.moveShare === moveShare && cached.departShare === departShare &&
      cached.stage === c.stage && cached.camp === c.camp && sameSplit(cached.split, c.split)) return cached;
  graph ??= routes();
  const count = occupancy(people, c.flow);
  const groups = distribution(c, false);
  const walks = new Array(people.length / 2), selected = [];
  const pinned = new Set(base.nodes.filter(p => p.moved && !p.beacon).map(p => p.person));
  const waiting = [];
  let room;
  if (c.venue2026 && moveShare > 0 && base.departingStage == null) {
    room = standingRoom(people);
    addWalkwayTrips(base, c, graph, walks, selected, pinned, room, count, floor);
  }
  function assign(person, stage, retry = true) {
    if (pinned.has(person)) return;
    room ??= standingRoom(people);
    const walk = planWalker(c, base, count, person, stage, room);
    if (!walk) {
      if (retry) waiting.push([person, stage]);
      return;
    }
    walks[person] = walk;
    selected.push(person);
  }
  const additional = [];
  let end = 0;
  for (let stage = 0; stage < stages.length; stage++) {
    const share = base.departingStage != null ? (stage === base.departingStage ? 100 : 0)
      : endingAt(c, stage) ? departShare : c.setMotion === 'all' ? 20 : moveShare;
    const n = groups[stage], offset = end;
    end += n;
    if (!share) continue;
    // Rank independently per floor, with stable ties. A slider change
    // adds/removes walkers without changing existing people's plans.
    const order = new Float64Array(n);
    let eligible = 0;
    for (let j = 0; j < n; j++) {
      // Those already walking past a stage are not departing spectators.
      if (walks[offset + j]) continue;
      // The seeded RNG yields a 32-bit fraction. Pack rank then index
      // into an exact integer for a fast sort without per-person objects.
      const rank = choice(c.crowdSeed, people, stage, offset + j)() * 2 ** 32;
      order[eligible++] = rank * n + j;
    }
    const total = Math.min(eligible, Math.round(eligible * share / 100));
    order.subarray(0, eligible).sort();
    // Give the usual trickle first choice. Increasing only the ending
    // stage's pulse preserves the plans already assigned on other floors.
    const ordinary = Math.round(eligible * moveShare / 100);
    for (let j = 0; j < total; j++) {
      const person = offset + (order[j] % n);
      if (j < ordinary) assign(person, stage);
      else additional.push([person, stage]);
    }
  }
  for (const [person, stage] of additional) assign(person, stage);
  // Later plans may have released old standing spots on dense floors.
  // Keep anyone who still cannot find a feasible route at their origin.
  for (const [person, stage] of waiting) assign(person, stage, false);
  const plan = {
    seed: c.crowdSeed, flow: c.flow, occupancy: c.occupancy, venue2026: c.venue2026,
    mode: c.setMotion, setStage, moveShare, departShare,
    turnover: c.turnover, departingStage: base.departingStage,
    stage: c.stage, camp: c.camp, split: [...c.split], walks, selected,
  };
  plans.set(people, plan);
  return plan;
}

// The departure window limits starts. Let all chosen routes finish, even
// if the furthest walkers are still crossing the venue at ten minutes.
function distanceAt(walk, elapsed) {
  return walk.speed * (elapsed - walk.slow * 120 * (1 - Math.exp(-elapsed / 120))) / M;
}

export function routeMinutes(base, c) {
  if (isFestivalWalk(c)) return festivalCycle / 60;
  const { walks, selected } = prepare(base, c);
  let minutes = 10;
  for (const person of selected) {
    const walk = walks[person];
    while (distanceAt(walk, 60 * minutes - walk.start) < walk.path.at(-1)) minutes++;
  }
  return minutes;
}

export function radioMovement(base, c, seconds) {
  if (isFestivalWalk(c)) return festivalStats(continuous(base, c), base.nodes, seconds);
  let departed = 0, enRoute = 0;
  if (seconds > 0) {
    const { walks } = prepare(base, c);
    for (const p of base.nodes) {
      if (p.beacon || p.moved) continue;
      const w = walks[p.person];
      if (!w || seconds <= w.start) continue;
      departed++;
      if (distanceAt(w, seconds - w.start) < w.path.at(-1)) enRoute++;
    }
  }
  return { departed, enRoute };
}

function position(walk, seconds, people, offset) {
  const { start, to, path } = walk;
  const distance = distanceAt(walk, seconds - start);
  const destination = stages[to];
  let i = 5;
  while (i < path.length && path[i] <= distance) i += 3;
  const arrived = i >= path.length;
  const x = arrived ? path.at(-3) : path[i - 5], y = arrived ? path.at(-2) : path[i - 4];
  const target = audienceTarget(to, destination.front);
  const dx = (arrived ? target[0] : path[i - 2]) - x;
  const dy = (arrived ? target[1] : path[i - 1]) - y;
  const frac = arrived ? 0 : (distance - path[i - 3]) / (path[i] - path[i - 3]);
  if (people) {
    people[offset] = x + frac * dx;
    people[offset + 1] = y + frac * dy;
    return;
  }
  const length = Math.sqrt(dx * dx + dy * dy) || 1;
  return {
    x: Math.fround(x + frac * dx), y: Math.fround(y + frac * dy),
    fx: Math.fround(dx / length), fy: Math.fround(dy / length),
    name: arrived ? destination.name : 'Walking to ' + destination.name,
  };
}
