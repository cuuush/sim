// Approximate public walkways from the 2026 venue guide, registered to
// the stage fronts and booth rows in this simulation (1.5 m / map unit).
// These are drawing coordinates. scene.mjs samples *areas* around broader
// corridors and retains separate walking routes for the turnover experiment.
export const venueGates = [
  [904, 968], // Main Street
  [1351, 485], // Sherwood Court
  [1355, 623], // Honeycomb
  [1358, 740], // Ranch
];

export const avenueWidth = 9,
  trailWidth = 4.6;

// prettier-ignore
const avenues = [
  // Follow the concourse from Main Street through Tripolee's sponsor
  // row, across Water Road, then along the south side of Ranch.
  [670,998, 810,998, 851,992, 883,981, 904,968, 916,961, 943,957, 970,943, 994,923,
    1027,893, 1057,868, 1086,837, 1115,824, 1147,815, 1181,817, 1226,811],
  [943,957, 959,966, 980,984],
  // West approach past Ranch merchandise and the general store.
  [1086,837, 1092,814, 1103,777, 1113,747, 1117,720, 1115,700],
  // South clearing, Gingerbread Haus to the fork below the Memorial Trees.
  [1115,700, 1135,701, 1146,699, 1160,692, 1199,690],
];

// prettier-ignore
const trails = [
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
