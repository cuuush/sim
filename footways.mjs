// Approximate public walkways from the 2026 venue guide, registered to
// the stage fronts and booth rows in this simulation (1.5 m / map unit).
// The current crowd sampler and during/end-of-set routes share these
// corridors. Historical turnover follows its own broader routes.
import { M } from './map-scale.mjs';
import { ga, clearQueueRail } from './entrance.mjs';
export const venueGates = [
  [ga.x, ga.y], // Main Street
  [1305, 393], // Sherwood Court, between the east bar and general store
  [1343, 655], // Sherwood Forest, southeast of Honeycomb
  [1326, 718], // North of Ranch, southwest of the Good Life Stage
];

// Three distinct cut-throughs in the 2025 and 2026 guides. Register the
// checks on the venue side using the open approaches in the orthophoto,
// then connect across the verge to the corresponding camping areas.
// The public guides do not give surveyed gate or queue coordinates.
export const goodLifeApproaches = [
  [...venueGates[1], 1328,393, 1347,394, 1361,392, 1372,391],
  [...venueGates[2], 1359,644, 1363,632, 1367,622, 1383,622],
  [...venueGates[3], 1349,719, 1365,722, 1376,738, 1383,738],
];

export const avenueWidth = 9,
  trailWidth = 4.6;

// prettier-ignore
export const avenues = [
  // Follow the concourse from Main Street through Tripolee's sponsor
  // row, across Water Road, then along the south side of Ranch.
  // Pass north of the Brainery and its flanking shade sails.
  [670,998, 711,996, 737,992, 757,991, 778,991.5, 810,994, 835,994, 851,992,
    879,980.74, 904,968, 916,961, 943,957, 970,943, 994,923,
    1027,893, 1057,868, 1086,837, 1115,824, 1147,815, 1181,817],
  [943,957, 959,966, 980,984],
  // West approach past Ranch merchandise and the general store.
  [1086,837, 1092,814, 1096,798, 1103,777, 1113,747, 1117,720, 1115,700],
  // Approach through the back of the Ranch clearing and its north rim.
  [1096,798, 1105,782, 1121,778, 1130,769, 1138,753],
  [1138,753, 1170,746, 1190,734, 1231,720],
  // South clearing to the fork below the Memorial Trees.
  [1115,700, 1135,701, 1146,699, 1160,692, 1199,690],
];

// prettier-ignore
export const trails = [
  // From the food row, through the gap in the tree line into the audience.
  [1181,817, 1191,810, 1194,798, 1192,786],
  // West edge of Sherwood Forest up to Wander Whirled and Center Stage.
  [1115,700, 1119,659, 1135,632, 1141,590, 1134,542, 1129,492, 1128,443, 1129,405, 1126,381],
  // The two north/south paths either side of the Memorial Trees.
  [1190,734, 1199,690, 1187,650, 1180,613, 1186,586, 1185,518, 1181,484],
  [1199,690, 1218,683, 1232,631, 1240,576, 1220,515, 1221,479],
  // The Chapel, Grand Artique, Silent Disco and the Observatory.
  [1135,632, 1154,602, 1173,586, 1186,586, 1212,581, 1240,576],
  [1134,542, 1153,533, 1185,518, 1220,515],
  // South of Sherwood Court, between the forest and the market.
  [1128,443, 1144,456, 1168,462, 1181,484, 1202,476, 1221,479],
  // Keep the return around the west bar on the Wander Whirled side
  // of the audience. The eastern aisle leads to the Sherwood check.
  [1168,462, 1154,432, 1154,397, 1157,369, 1159,357, 1144,356, 1134,366, 1126,381],
  // Follow the narrow gap between the two wooded islands to the lane
  // beside Sherwood's east food row. Leave the open audience floor alone.
  [1221,479, 1227,458, 1233,446, 1240,441, 1255,446, 1271,452, 1281,453,
    1289,438, 1299,415, 1302,397, ...venueGates[1]],
  // Skirt Honeycomb. Two branches from the forest meet in the small
  // clearing before the entrance, just south of the camping bungalows.
  [1240,576, 1262,580, 1275,597, 1277,619, 1283,635, 1302,642, 1320,653],
  [1218,683, 1260,675, 1297,658, 1302,642],
  [1297,658, 1306,662, 1320,653, ...venueGates[2]],
  [1113,747, 1138,753],
  [1231,720, 1257,715, 1274,706, 1291,706, 1316,715, ...venueGates[3]],
  // Good Life food and market aisle to the outside edge of the stage lawn.
  // Connect the forest and Ranch approaches without cutting across a set.
  // Turn around the open ends of both fenced approaches. Joining them
  // halfway up would require a side opening through the entrance queues.
  [1383,622, 1383,641, 1369,642, 1369,669, 1374,679, 1378,695, 1383,716, 1383,738],
  ...goodLifeApproaches,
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
// shows the entrances, not their capacity. Assume twenty GA lanes and two per
// Good Life gate. The waiting line is part of the paths population.
export const entries = venueGates.map(([x, y], i) => {
  const approach = goodLifeApproaches[i - 1];
  const angle = approach ? Math.atan2(y - approach[3], x - approach[2]) : ga.angle * Math.PI / 180;
  return { x, y, angle, lanes: i ? 2 : ga.lanes, pitch: (i ? 1.25 : ga.pitch) / M, length: (i ? 17 : ga.length) / M };
});

function waitingAt(gate, slot, rng) {
  const { x, y, angle, lanes, pitch, length } = entries[gate];
  const lane = slot % lanes;
  // Checkpoints move unevenly. Vary the mean spacing between GA lanes,
  // then jitter individuals around that lane's spacing. The final row of
  // a long queue can spill beyond the modeled capacity and onto the path.
  const spacing = gate ? 0.87 : 0.62 + 0.31 * ((lane * 0.618034) % 1);
  const first = gate ? 3 : ga.depth / 2 + 0.05;
  const along = (first + spacing * Math.floor(slot / lanes) + rng() * (gate ? 0.1 : 0.31)) / M;
  if (along > length) return null;
  const across = (lane - (lanes - 1) / 2 + (rng() - 0.5) * (gate ? 0.2 : 0.56)) * pitch;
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
  return clearQueueRail({ x: s.x + distance * s.dx - side * s.dy,
    y: s.y + distance * s.dy + side * s.dx, name: 'Paths & gates' });
}
