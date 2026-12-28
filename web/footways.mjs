// Approximate public walkways from the 2026 venue guide, registered to
// the stage fronts and booth rows in this simulation (1.5 m / map unit).
// The current crowd sampler and during/end-of-set routes share these
// corridors. Historical turnover follows its own broader routes.
import { M } from './map-scale.mjs';
export const venueGates = [
  [904, 968], // Main Street
  [1351, 485], // Sherwood Court
  [1355, 623], // Honeycomb
  [1358, 740], // Ranch
];

export const avenueWidth = 9,
  trailWidth = 4.6;

// prettier-ignore
export const avenues = [
  // Follow the concourse from Main Street through Tripolee's sponsor
  // row, across Water Road, then along the south side of Ranch.
  [670,998, 810,998, 851,992, 883,981, 904,968, 916,961, 943,957, 970,943, 994,923,
    1027,893, 1057,868, 1086,837, 1115,824, 1147,815, 1181,817, 1226,811],
  [943,957, 959,966, 980,984],
  // West approach past Ranch merchandise and the general store.
  [1086,837, 1092,814, 1096,798, 1103,777, 1113,747, 1117,720, 1115,700],
  // Approach through the back of the Ranch clearing and its north rim.
  [1096,798, 1105,782, 1121,778, 1130,769, 1138,753],
  [1130,769, 1154,756, 1190,746, 1231,720],
  // South clearing, Gingerbread Haus to the fork below the Memorial Trees.
  [1115,700, 1135,701, 1146,699, 1160,692, 1199,690],
];

// prettier-ignore
export const trails = [
  // West edge of Sherwood Forest up to Wander Whirled and Center Stage.
  [1115,700, 1119,659, 1135,632, 1141,590, 1134,542, 1129,492, 1128,443, 1129,405, 1126,381],
  // The two north/south paths either side of the Memorial Trees.
  [1190,734, 1199,690, 1187,650, 1180,613, 1186,586, 1185,518, 1181,484],
  [1199,690, 1218,683, 1232,631, 1240,576, 1220,515, 1221,479],
  // The Chapel, Grand Artique, Silent Disco and the Observatory.
  [1135,632, 1154,602, 1173,586, 1186,586, 1212,581, 1240,576],
  [1134,542, 1153,533, 1185,518, 1220,515],
  // South of Sherwood Court and the approach to the east food row.
  [1128,443, 1144,456, 1168,462, 1181,484, 1221,479, 1241,474, 1266,465, 1300,463, 1351,485],
  [1168,462, 1154,432, 1154,397, 1160,369],
  [1266,465, 1270,443, 1280,411, 1283,380],
  // Honeycomb and Good Life. Pass the audience area and
  // continue to the middle gate, with a second entrance north of Ranch.
  [1351,485, 1362,489, 1379,489],
  [1355,623, 1365,620, 1378,620],
  [1358,740, 1376,740, 1386,744],
  [1240,576, 1262,580, 1280,600, 1297,618, 1321,625, 1355,623],
  [1218,683, 1260,675, 1297,658, 1302,642, 1297,618],
  [1113,747, 1138,753, 1170,746, 1190,734, 1231,720, 1270,718, 1302,731, 1358,740],
];

// Round only the corners. Short bends preserve the position of junctions
// and the aisles between narrow stalls. Build both paths once for all zooms.
function drawLine(path, line) {
  path.moveTo(line[0], line[1]);
  for (let i = 2; i + 2 < line.length; i += 2) {
    const x = line[i],
      y = line[i + 1];
    const dx = line[i - 2] - x,
      dy = line[i - 1] - y;
    const ex = line[i + 2] - x,
      ey = line[i + 3] - y;
    const a = Math.min(0.35, 8 / Math.hypot(dx, dy));
    const b = Math.min(0.35, 8 / Math.hypot(ex, ey));
    path.lineTo(x + a * dx, y + a * dy);
    path.quadraticCurveTo(x, y, x + b * ex, y + b * ey);
  }
  path.lineTo(line[line.length - 2], line[line.length - 1]);
}
export function traceFootways(main, forest) {
  for (const line of avenues) drawLine(main, line);
  for (const line of trails) drawLine(forest, line);
}

// The queue and its rails share an origin and heading. The illustrated guide
// shows the entrances, not their capacity. Assume ten GA lanes and two per
// Good Life gate. The waiting line is part of the paths population.
export const entries = venueGates.map(([x, y], i) => {
  const angle = [-27, 200, 165, 180][i] * Math.PI / 180;
  return { x, y, angle, lanes: i ? 2 : 10, pitch: 1.25 / M, length: (i ? 17 : 51) / M };
});

function waitingAt(gate, slot, rng) {
  const { x, y, angle, lanes, pitch, length } = entries[gate];
  const along = (3 + 0.87 * Math.floor(slot / lanes) + rng() * 0.1) / M;
  if (along > length) return null;
  const across = (slot % lanes - (lanes - 1) / 2 + (rng() - 0.5) * 0.2) * pitch;
  return { x: x - along * Math.cos(angle) - across * Math.sin(angle),
    y: y - along * Math.sin(angle) + across * Math.cos(angle), name: 'Paths & gates' };
}

// Sample a corridor in proportion to walkable area, so adding a vertex
// to round a bend doesn't create an artificial concentration of people.
let area = 0;
const segments = [];
for (const [lines, width] of [[avenues, avenueWidth], [trails, trailWidth]]) {
  for (const line of lines) for (let i = 2; i < line.length; i += 2) {
    const x = line[i - 2], y = line[i - 1], dx = line[i] - x, dy = line[i + 1] - y;
    const length = Math.hypot(dx, dy);
    area += width * length;
    segments.push({ x, y, dx, dy, area, spread: width / length });
  }
}

export function visitor(rng, k, afternoon) {
  // Every fifth daytime visitor explores the forest separately. Stagger
  // queue slots to keep those same visitors out of all four lines.
  const cadence = afternoon ? 25 : 200;
  const index = k % (cadence * 10);
  const gate = index % cadence === 1 ? 0 : index === 2 ? 1 : index === 3 ? 2 : index === 4 ? 3 : -1;
  if (gate >= 0) {
    const person = waitingAt(gate, Math.floor(k / (gate ? cadence * 10 : cadence)), rng);
    if (person) return person;
  }
  const pick = rng() * area;
  const s = segments.find(s => pick < s.area);
  const distance = rng(), side = (rng() - 0.5) * s.spread;
  return { x: s.x + distance * s.dx - side * s.dy, y: s.y + distance * s.dy + side * s.dx, name: 'Paths & gates' };
}
