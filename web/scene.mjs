import { visitor } from './footways.mjs';
import { M } from './map-scale.mjs';
import { obstructed, ranchPoint } from './venue-crowd.mjs';
import { energyDefaults } from './energy.mjs';
import { builds } from './firmware.mjs';
import { sampleCamp, campAt } from './camping.mjs';
export { camps } from './camping.mjs';
// Coordinate frame of the 2025 layout over the National Map orthophoto.
// One map unit is 1.5 m. (0,0) is E 549500 N 4820200, NAD83 / UTM 16N.
export { M };
export const LOW = 60,
  HIGH = 1740,
  W = 840;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * M;

export function random(seed) {
  let x = seed | 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Audience ellipses (centre, radii, local angle), plus approximate stage fronts.
export const stages = [
  { name: 'Ranch Arena', x: 1194, y: 786, rx: 54, ry: 39, angle: -0.12, front: [1248, 776] },
  { name: 'Sherwood Court', x: 1199, y: 394, rx: 52, ry: 80, angle: 0.34, front: [1240, 318] },
  { name: 'Tripolee', x: 983, y: 985, rx: 69, ry: 46, angle: -0.3, front: [1042, 1015] },
  { name: 'Carousel Club', x: 1123, y: 350, rx: 24, ry: 34, angle: 0, front: [1123, 314] },
  { name: 'The Observatory', x: 1250, y: 572, rx: 24, ry: 21, angle: 0, front: [1253, 549] },
  { name: 'Honeycomb', x: 1297, y: 618, rx: 18, ry: 21, angle: 0, front: [1304, 597] },
  { name: 'Grand Artique', x: 1173, y: 586, rx: 21, ry: 18, angle: 0, front: [1170, 565] },
];

export const paths = [
  [
    [670, 998],
    [824, 998],
    [890, 982],
    [942, 973],
  ],
  [
    [926, 963],
    [979, 933],
    [1026, 890],
    [1087, 838],
    [1150, 798],
  ],
  [
    [1088, 825],
    [1105, 764],
    [1116, 693],
    [1135, 632],
    [1173, 586],
    [1185, 518],
    [1181, 464],
  ],
  [
    [1190, 734],
    [1221, 668],
    [1240, 576],
    [1220, 515],
    [1210, 456],
  ],
  [
    [1173, 586],
    [1250, 572],
    [1297, 618],
    [1345, 623],
    [1380, 620],
  ],
  [
    [1111, 711],
    [1218, 683],
    [1301, 660],
    [1369, 673],
  ],
  [
    [1126, 381],
    [1129, 437],
    [1187, 486],
    [1237, 474],
    [1281, 508],
    [1358, 485],
  ],
  [
    [1240, 441],
    [1285, 465],
    [1314, 401],
    [1303, 322],
  ],
  [
    [1062, 821],
    [1131, 810],
    [1240, 813],
    [1280, 782],
    [1362, 777],
  ],
];
export const roads = [
  [
    [861, 60],
    [870, 261],
    [1011, 682],
    [1015, 875],
    [1211, 1336],
    [1482, 1740],
  ],
  [
    [871, 260],
    [1514, 260],
    [1526, 342],
    [1740, 345],
  ],
  [
    [128, 752],
    [1015, 781],
  ],
  [
    [350, 1299],
    [1208, 1333],
    [1604, 1338],
  ],
  [
    [1619, 346],
    [1621, 1740],
  ],
  [
    [286, 387],
    [287, 954],
    [559, 963],
    [905, 971],
  ],
  [
    [568, 766],
    [560, 1301],
  ],
  [
    [880, 973],
    [880, 1300],
  ],
  [
    [434, 1040],
    [1160, 1049],
  ],
  [
    [444, 1041],
    [443, 1181],
    [1126, 1193],
  ],
];

export const scenarios = {
  day: { title: 'Afternoon', time: '4:00 PM', stage: 42, camp: 33, split: [33, 24, 21, 9, 6, 4, 3] },
  night: { title: 'Peak night', time: '12:30 AM', stage: 90, camp: 6, split: [43, 30, 27, 0, 0, 0, 0] },
  solo: { title: 'Lone camper', time: '12:30 AM', stage: 90, camp: 6, split: [43, 30, 27, 0, 0, 0, 0] },
};
export const defaults = {
  scene: 'night',
  users: 500,
  attendees: 50000,
  beacons: 5,
  seed: 42,
  crowdSeed: 2025,
  stage: 90,
  camp: 6,
  split: [...scenarios.night.split],
  focus: 0,
  preset: 'MediumFast',
  hops: 3,
  power: 20,
  handheld: 1.22,
  cardGain: -2,
  wear: 5.5,
  carryMix: { clip: 40, pack: 40, pocket: 20 },
  crowdSlope: 1.7,
  crowdCap: 24,
  positionProfile: 'full',
  probeText: '',
  occupancy: 85,
  flow: true,
  mast: 3,
  beaconPower: 24.5,
  campBattery: 10000,
  campIdle: 18,
  departureShare: 0,
  beaconGain: 2,
  forest: 1,
  structures: false,
  squadShare: 65,
  variedSquads: false, // Historic trials partitioned the fleet into groups of five.
  privatePositionShare: 100,
  forestPositions: true,
  forestFirst: false,
  bodies: 1,
  extraNoise: 0,
  shadow: 5,
  relay: 100,
  traffic: 1, // Historical multiplier for old presets and published experiments.
  messagesPerHour: null, // null follows the handheld count until a total is chosen.
  textMix: null, // Optional percentages of new routine messages, excluding surges.
  shortTexts: false,
  deviceTelemetry: false,
  chatSize: 0, // With mixed traffic off, zero selects public background texts.
  burst: 0,
  burstWindow: 5,
  beaconInterval: 10800,
  move: false,
  turnover: false,
  smartTime: 300,
  smartDistance: 200,
  smartEnabled: true,
  positionGate: true,
  keepalive: 1800,
  ...energyDefaults,
  packetSize: 60,
  eventMode: true,
};

// Keep the original defaults and RNG stream available for the published
// comparisons. The interactive layout models simultaneous forest sets.
// The 2025 timetable lists both Honeycomb and The Observatory past midnight:
// https://plursky.com/past/electric-forest-2025/
// These are assumed shares of stage audiences, not venue attendance figures.
const evening = [32, 26, 24, 4, 6, 6, 2];
export const festivalScenarios = {
  day: { ...scenarios.day, festivalLayout: true, split: [25, 20, 19, 9, 11, 10, 6] },
  night: { ...scenarios.night, festivalLayout: true, split: [...evening] },
  solo: { ...scenarios.solo, festivalLayout: true, split: [...evening] },
};
export const festivalDefaults = {
  ...defaults,
  routing: 'auto',
  broadcastAck: false,
  festivalLayout: true,
  split: [...evening],
};

// Keep archived RF timing experiments reproducible while sharing one
// current model between the app, benchmarks, and optional path caches.
export const interactiveDefaults = {
  ...festivalDefaults, ...builds.ef27.defaults, firmware: 'ef27', otherFirmware: null,
  broadcastAck: true, mixedTraffic: true, structures: true, rxInterrupts: true,
};

// The app and current planning studies use ten camp clients. Keep the
// published five-client fixtures reproducible under interactiveDefaults.
export const planningDefaults = { ...interactiveDefaults, beacons: 10, independentBackoff: true };
// The web UI opens on Turbo. Keep the published EF27 reference runs on MediumFast.
export const webDefaults = {
  ...planningDefaults, preset: 'MediumTurbo', venue2026: true,
  carryMix: { clip: 80, pack: 20, pocket: 0 }, squadShare: 100, variedSquads: true,
};

// Largest remainders preserve the exact population, even in small groups.
function divide(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (w * total) / sum),
    counts = raw.map(Math.floor);
  const order = raw.map((x, i) => i).sort((a, b) => raw[b] - counts[b] - (raw[a] - counts[a]));
  for (let n = total - counts.reduce((a, b) => a + b, 0); n > 0; n--) counts[order.shift()]++;
  return counts;
}
export function distribution(c, radios = true) {
  const total = radios ? c.users : c.attendees;
  if (c.scene === 'solo' && radios) {
    const out = Array(9).fill(0);
    out[c.focus] = total - 1;
    out[7] = 1;
    return out;
  }
  const [stage, camp, walk] = divide(total, [c.stage, c.camp, 100 - c.stage - c.camp]);
  return [...divide(stage, c.split), camp, walk];
}

function inStage(i, rng, uniform = false) {
  const s = stages[i],
    theta = rng() * 2 * Math.PI;
  const r = Math.pow(rng(), uniform ? 0.5 : 0.58);
  const u = s.rx * r * Math.cos(theta),
    v = s.ry * r * Math.sin(theta);
  return {
    x: s.x + u * Math.cos(s.angle) - v * Math.sin(s.angle),
    y: s.y + u * Math.sin(s.angle) + v * Math.cos(s.angle),
    name: s.name,
  };
}
function onPath(rng) {
  const line = paths[Math.floor(rng() * paths.length)];
  const i = Math.floor(rng() * (line.length - 1)),
    a = line[i],
    b = line[i + 1],
    t = rng();
  return {
    x: a[0] + (b[0] - a[0]) * t + 12 * (rng() + rng() - 1),
    y: a[1] + (b[1] - a[1]) * t + 12 * (rng() + rng() - 1),
    name: 'Paths & gates',
  };
}
const sample = (i, rng) => (i < 7 ? inStage(i, rng) : i === 7 ? sampleCamp(rng) : onPath(rng));

// Approximate the visitor area between forest paths. A canopy cell marks
// overhead cover, not a trunk or a guarantee of public access.
function forestPoint(rng, canopy) {
  const x = Math.fround(1130 + 200 * rng());
  const y = Math.fround(490 + 190 * rng());
  if (!canopy[(Math.floor(y) - LOW) * 2 * W + Math.floor(x) - LOW]) return null;
  // Stay inside the west and east edges of the mapped forest corridors.
  if (x < 1185 - 0.32 * (y - 490) || x > 1250 + 0.5 * (y - 490)) return null;
  for (const s of stages) {
    if (Math.hypot(x - s.x, y - s.y) < Math.max(s.rx, s.ry) + 6) return null;
  }
  return { x, y, name: 'Sherwood Forest' };
}

// Divide the full projected length of each main floor into equal thirds.
// The mapped stage front gives the direction, not necessarily the boundary.
const floorAxes = stages.slice(0, 3).map(({x,y,front,angle,rx,ry}) => {
  const dx = front[0] - x, dy = front[1] - y;
  const width = Math.hypot(rx * (dx * Math.cos(angle) + dy * Math.sin(angle)),
    ry * (dy * Math.cos(angle) - dx * Math.sin(angle)));
  return { x: dx / width, y: dy / width };
});
export function floorThird(i, p) {
  const axis = floorAxes[i], stage = stages[i];
  const depth = (p.x - stage.x) * axis.x + (p.y - stage.y) * axis.y;
  return depth > 1/3 ? 0 : depth < -1/3 ? 2 : 1;
}
// Relative draw weights before enforcing torso separation and clearings.
const floorWeights = [1, 0.26, 0.09];

// Carry assumptions relative to the height and body loss controls.
// The directional term reverses for a front pocket. A side pocket has
// weaker front/back dependence. No additional absorption for bag contents.
export const carries = [
  { name: 'Backpack clip', offset: 0, wear: 1, facing: 0.5 },
  { name: 'Inside backpack', offset: -0.17, wear: 1.25, facing: 0.4 },
  { name: 'Front pocket', offset: -0.37, wear: 1.5, facing: -0.4 },
  { name: 'Side pocket', offset: -0.32, wear: 1.35, facing: 0.1 },
];
// A fixed quantile per owner keeps fleet resizing and carrying assumptions
// independent of the crowd RNG. Exterior sleeves share the clip model.
// The historical split within clothing pockets is 3:1 front to side.
export function carryFor(person, seed, mix = defaults.carryMix) {
  const u = 100 * random(seed ^ Math.imul(person + 1, 0x45d9f3b))();
  if (u < mix.clip) return 0;
  if (u < mix.clip + mix.pack) return 1;
  return u < 100 - 0.25 * mix.pocket ? 2 : 3;
}

// The legacy layout clears 7.5 m around each stage marker. The updated
// layout checks the entire stage footprint and rail. Tree crowns over
// forest stages can shade people, so only the main stages reject canopy.
function festivalPoint(i, rng, site, occupied, lone, population, explore, venue, k) {
  const stage = stages[i];
  const spacing = 0.4 / M; // Assumed torso separation in the starting snapshot.
  const attempts = stage && population > 2 * Math.PI * stage.rx * stage.ry * M * M ? 24 : 192;
  let fallback;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const p = explore ? forestPoint(rng, site.canopy)
      : venue && i === 0 ? ranchPoint(rng)
      : venue && i === 8 ? visitor(rng, attempt < 4 ? k : -1, venue.scene === 'day')
      : lone ? { x: 175, y: 796, name: 'Camp AC' } : stage ? inStage(i, rng, true) : sample(i, rng);
    if (!p) continue;
    p.x = Math.fround(p.x);
    p.y = Math.fround(p.y);
    if (parked(site, p) || (venue && obstructed(p))) continue;
    if (stage) {
      const [x, y] = stage.front;
      if (!venue && (p.x - x) ** 2 + (p.y - y) ** 2 < 25) continue;
      const dx = x - stage.x,
        dy = y - stage.y;
      const depth = ((p.x - stage.x) * dx + (p.y - stage.y) * dy) / (dx * dx + dy * dy);
      if (rng() > (i < 3 ? floorWeights[floorThird(i, p)] : 0.72 + 0.28 * depth)) continue;
      if (i < 3 && site?.canopy?.[(Math.floor(p.y) - LOW) * 2 * W + Math.floor(p.x) - LOW]) continue;
    }
    // A grid of torso-sized cells bounds neighbor lookups independently of
    // population. Keep custom, impossibly dense stress layouts finite.
    fallback = p;
    const key = Math.floor(p.x / spacing) + 8192 * Math.floor(p.y / spacing);
    if (occupied.has(key)) continue;
    let clear = true;
    for (let row = -1; row <= 1 && clear; row++) {
      for (let col = -1; col <= 1; col++) {
        const q = occupied.get(key + row * 8192 + col);
        if (q && (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < spacing * spacing) {
          clear = false;
          break;
        }
      }
    }
    if (clear) {
      occupied.set(key, p);
      return p;
    }
  }
  return fallback ?? sample(i, rng);
}

// Sample handhelds *from* the crowd. A new radio seed leaves the physical crowd unchanged.
export function parked(site, p) {
  if (!site?.cars) return false;
  return site.cars[Math.floor(2 * (p.y - LOW)) * 4 * W + Math.floor(2 * (p.x - LOW))] > 0;
}
// An occupancy increase may put a newly filled space under a person or
// mast. Shift only those directly affected and preserve named camp boundaries.
export function clearSpot(site, p, maxRadius = 12) {
  if (!parked(site, p)) return p;
  const camp = campAt(p.x, p.y);
  for (let radius = 0.5; radius <= maxRadius; radius += 0.5)
    for (let i = 0; i < 16; i++) {
      const q = {
        x: p.x + radius * Math.cos((i * Math.PI) / 8),
        y: p.y + radius * Math.sin((i * Math.PI) / 8),
      };
      if (campAt(q.x, q.y) === camp && !parked(site, q)) return q;
    }
  return null;
}
export function clearParking(base, site) {
  function clear(p) {
    const q = clearSpot(site, p);
    if (!q) throw Error('No space beside a parked vehicle');
    return q;
  }
  const xy = base.people;
  for (let i = 0; i < xy.length; i += 2) {
    const p = clear({ x: xy[i], y: xy[i + 1] });
    xy[i] = p.x;
    xy[i + 1] = p.y;
  }
  for (const p of base.nodes) {
    if (p.beacon) Object.assign(p, clear(p));
    else if (parked(site, p)) {
      p.x = xy[2 * p.person];
      p.y = xy[2 * p.person + 1];
    }
  }
}
export function generate(c, site) {
  const people = new Float32Array(c.attendees * 2),
    nodes = [];
  const counts = distribution(c),
    pop = distribution(c, false);
  const occupied = c.festivalLayout ? new Map() : null;
  const yaw = random(c.seed + 205);
  const crowd = random(c.crowdSeed),
    placements = random(c.seed),
    anchors = random((c.beaconSeed ?? c.seed) + 10719);
  let offset = 0;
  for (let i = 0; i < 9; i++) {
    const group = [],
      start = offset / 2;
    for (let k = 0; k < pop[i]; k++) {
      const lone = c.scene === 'solo' && i === 7 && k === 0;
      // Assume one fifth of afternoon path visitors explore off the main
      // paths. Keep the same population and sample their radios normally.
      const explore = i === 8 && c.scene === 'day' && site?.canopy && k % 5 === 0;
      let p = occupied ? festivalPoint(i, crowd, site, occupied, lone, pop[i], explore) : sample(i, crowd);
      // Outdoor dance floors predominantly occupy clearings. Other groups
      // (especially in Sherwood Forest) can legitimately be under the canopy.
      if (!occupied && site?.canopy && i < 3) {
        for (let attempt = 0; attempt < 12; attempt++) {
          const cell = (Math.floor(p.y) - LOW) * 2 * W + Math.floor(p.x) - LOW;
          if (!site.canopy[cell]) break;
          p = sample(i, crowd);
        }
      }
      if (i === 7) while (parked(site, p)) p = sampleCamp(crowd);
      if (lone) Object.assign(p, { x: 175, y: 796, name: 'Camp AC' });
      people[offset++] = p.x;
      people[offset++] = p.y;
      p.person = start + k;
      group.push(p);
    }
    if (c.venue2026 && occupied) {
      // Finish the historical draws first. Keep conflict repairs and the
      // new Ranch and path geometry on their own stream per audience.
      const adjust = random(c.crowdSeed + 104729 + 8191 * i);
      const moved = [];
      for (let k = 0; k < group.length; k++) {
        const p = group[k];
        const explore = p.name === 'Sherwood Forest';
        if (i !== 0 && (i !== 8 || explore) && !obstructed(p)) continue;
        const spacing = 0.4 / M;
        occupied.delete(Math.floor(p.x / spacing) + 8192 * Math.floor(p.y / spacing));
        moved.push(k);
      }
      for (const k of moved) {
        const explore = group[k].name === 'Sherwood Forest';
        const p = festivalPoint(i, adjust, site, occupied, false, pop[i], explore, c, k);
        p.person = start + k;
        people[2 * p.person] = p.x;
        people[2 * p.person + 1] = p.y;
        group[k] = p;
      }
    }
    for (let k = 0; k < counts[i]; k++) {
      const solo = c.scene === 'solo' && i === 7;
      const r = solo ? 0 : k + Math.floor(placements() * (group.length - k));
      [group[k], group[r]] = [group[r], group[k]];
      const f = stages[i]?.front,
        p = group[k];
      const angle = f ? Math.atan2(f[1] - p.y, f[0] - p.x) + (yaw() + yaw() - 1) * 1.4 : yaw() * 2 * Math.PI;
      nodes.push({
        ...p,
        ...(occupied && { carry: carryFor(p.person, c.crowdSeed, c.carryMix) }),
        radioId: nodes.length,
        group: i,
        camper: solo,
        beacon: false,
        fx: Math.cos(angle),
        fy: Math.sin(angle),
      });
    }
  }
  for (let i = 0; i < c.beacons; i++) {
    let p = sampleCamp(anchors);
    while (parked(site, p)) p = sampleCamp(anchors);
    nodes.push({ ...p, radioId: i, group: 7, beacon: true });
  }
  return { people, nodes };
}

// Deliberately extreme set turnover. Follow broad corridors between audience areas,
// carrying each attendee's radio with them. Keep the offset within the group so
// thousands of walkers don't collapse onto one vertex of the polyline.
const routes = [
  [
    [1160, 695],
    [1200, 595],
    [1193, 491],
    [1199, 394],
  ],
  [
    [1165, 503],
    [1145, 599],
    [1111, 742],
    [1071, 841],
    [984, 939],
    [983, 985],
  ],
  [
    [1015, 902],
    [1088, 819],
    [1194, 786],
  ],
];
// Follow the mapped forest junctions. Send the Observatory crowd north to
// Sherwood Court and Honeycomb south to Ranch, avoiding a single artificial
// bottleneck at the Grand Artique. These are modeled routes, not a GPS trace.
const festivalRoutes = [
  ...routes,
  [
    [1126, 381],
    [1129, 437],
    [1187, 486],
    [1199, 394],
  ],
  [
    [1240, 576],
    [1220, 515],
    [1210, 456],
    [1199, 394],
  ],
  [
    [1301, 660],
    [1218, 683],
    [1190, 734],
    [1194, 786],
  ],
  [
    [1135, 632],
    [1116, 693],
    [1105, 764],
    [1088, 825],
    [983, 985],
  ],
];
// The density and velocity formula uses an integer count in each 12 m
// square. At 5.4 people/m² the slow-down reaches 1 for any larger count.
const maxCount = Math.ceil(144 * 5.4);
const slowdown = Array.from({ length: maxCount + 1 }, (_, occupants) => {
  const rho = occupants / 144;
  return rho ? Math.exp(-1.913 * Math.max(0, 1 / rho - 1 / 5.4)) : 0;
});

export function movement(base, c, seconds) {
  if (!seconds) return base;
  const people = base.people.slice(),
    counts = distribution(c, false);
  const speed = random(c.crowdSeed + 33);
  // One staggered decision per stage attendee, following the normal-set
  // 15-minute cadence and 80% stay assumption in efsim/crowd.py. Treat
  // every reconsideration as a stage switch here. This is a sensitivity
  // test, not observed visitor behavior. Draw by person, before selecting
  // any radio, so resizing the fleet cannot change the physical crowd.
  const staggered = c.turnover === true && c.move === true && base.departingStage == null;
  const decisions = staggered ? random(c.crowdSeed + 95399) : null;
  const stationary = 255;
  // At departure a dense audience moves more slowly. Approximate the local
  // speed-density relation over 12 m squares, relaxing toward walking speed
  // as the groups disperse. A stress toggle starts everyone at free speed.
  const count = new Uint16Array(256 * 256);
  if (c.flow)
    for (let i = 0; i < people.length; i += 2) count[(people[i] >> 3) + (people[i + 1] >> 3) * 256]++;

  // All walkers at a stage follow the same route. Store one leg number
  // per person, then calculate headings for actual radio owners only.
  const leg = new Uint8Array(people.length / 2);
  const paths = [];
  const relaxation = 1 - Math.exp(-seconds / 120);
  const leaving = (s) => base.departingStage == null || s === base.departingStage;
  let k = 0;
  for (let s = 0; s < 7; s++) {
    if (!leaving(s)) {
      k += 2 * counts[s];
      continue;
    }
    const stage = stages[s],
      waypoints = (c.festivalLayout ? festivalRoutes : routes)[s] || [
        [1180, 648],
        [1194, 786],
      ];
    const destination = stages.find((p) => p.x === waypoints.at(-1)[0] && p.y === waypoints.at(-1)[1]);
    const legs = waypoints.map(([ex, ey], i) => {
      const [x, y] = i ? waypoints[i - 1] : [stage.x, stage.y];
      const dx = ex - x,
        dy = ey - y;
      return { x, y, dx, dy, d: Math.hypot(dx, dy) };
    });
    paths[s] = { legs, destination };
    for (let j = 0; j < counts[s]; j++, k += 2) {
      const velocity = 1 + speed() * 0.5;
      let walking = seconds;
      if (decisions) {
        walking -= decisions() * 900;
        if (decisions() >= 0.2 || walking <= 0) {
          leg[k >> 1] = stationary;
          continue;
        }
      }
      const ox = people[k] - stage.x,
        oy = people[k + 1] - stage.y;
      const n = count[(people[k] >> 3) + (people[k + 1] >> 3) * 256];
      const recovery = decisions ? 1 - Math.exp(-walking / 120) : relaxation;
      const elapsed = walking - slowdown[Math.min(n, maxCount)] * 120 * recovery;
      let left = (elapsed * velocity) / M;
      let i = 0;
      while (i < legs.length && left >= legs[i].d) left -= legs[i++].d;
      const part = legs[i];
      const last = waypoints[waypoints.length - 1];
      leg[k >> 1] = i;
      people[k] = (part ? part.x + (part.dx * left) / part.d : last[0]) + ox;
      people[k + 1] = (part ? part.y + (part.dy * left) / part.d : last[1]) + oy;
    }
  }
  const nodes = base.nodes.map((p) => {
    if (p.beacon || p.group >= 7 || !leaving(p.group)) return p;
    if (p.moved) {
      people[2 * p.person] = p.x;
      people[2 * p.person + 1] = p.y;
      return p;
    }
    if (leg[p.person] === stationary) return p;
    const x = people[2 * p.person],
      y = people[2 * p.person + 1];
    const { legs, destination } = paths[p.group];
    const part = legs[leg[p.person]];
    const vx = part ? part.dx : destination ? destination.front[0] - x : 0;
    const vy = part ? part.dy : destination ? destination.front[1] - y : 0;
    const len = part ? part.d : Math.hypot(vx, vy) || 1;
    const name = part ? 'Walking to ' + destination.name : destination.name;
    return { ...p, x, y, fx: Math.fround(vx / len), fy: Math.fround(vy / len), name };
  });
  return { nodes, people };
}
