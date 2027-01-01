// Original festival-style cartography, hand aligned to the orthophoto.
// These outlines and landmarks are decorative. Only scene.mjs controls where
// people are placed, and the RF model always uses the measured site grid.
import { camps, clamp, LOW, random, stages, W } from './scene.mjs';
import { traceFootways, entries, venueGates, avenueWidth, trailWidth } from './footways.mjs';
import { maze } from './maze.mjs';
import { M } from './map-scale.mjs';
import { canopyStats } from './trees.mjs';
import { wheelBase } from './entrance.mjs';
import { drawGivingGround } from './giving-art.mjs';

const ink = '#172923';
const path = (d) => new Path2D(d);

// Median open-grass swatches from the 960×1200 2026 venue guide, sampled
// left of Sherwood Forest, west of Ranch and in the northeast meadow.
// The lighter swatch is the concourse from Tripolee to Ranch.
const grass = ['#5b8a01', '#508701', '#4e8901', '#498401'];
const lawn = '#74c102';

// Camp colors follow the 2025 and 2026 guides. Lane centerlines below divide
// contiguous sections. Full resolution paths stay crisp through pinch zoom.
const zones = [
  [
    grass[1],
    'M670 974L863 973Q891 971 904 953L947 929Q992 906 1050 848Q1092 784 1085 704L1101 601Q1087 560 1109 477L1080 379Q1067 307 1115 286L1232 275Q1312 275 1322 342L1331 453L1353 485L1337 552L1345 647L1333 731Q1297 815 1233 826L1162 828Q1105 842 1077 885L1041 925L1060 1030L680 1030Z',
  ],
  [
    '#c14c29',
    'M144 769Q138 758 158 759L430 767Q449 767 449 791L455 825Q457 839 487 840L565 848L565 955L682 964L686 1044L1077 1044L1188 1287Q1198 1314 1163 1313L380 1295Q347 1298 323 1267Q266 1206 251 1152Q205 1037 169 933Z',
  ],
  ['#b62298', 'M558 856L685 858L685 1189L558 1190L561 1046L444 1041L441 958L558 958Z'],
  ['#df751f', 'M684 780L894 785L902 949Q895 971 862 972L684 966Z'],
  ['#eda624', 'M684 931L894 926L886 965L685 967Z'],
  ['#b94230', 'M553 570L666 571L661 766L554 763Z'],
  [
    '#dd5b61',
    'M553 520L949 523L960 553L933 586L926 737L853 735L851 629Q847 604 831 602L667 598L661 579L553 578Z',
  ],
  ['#008783', 'M1353 538L1589 544Q1610 544 1610 564L1608 794L1359 790Z'],
  ['#408ea1', 'M1346 263L1494 264Q1516 263 1517 290L1523 337L1606 346L1608 550L1354 541Z'],
  ['#00b6b4', 'M1349 266L1497 265L1508 341L1349 345Z'],
  ['#099379', 'M1396 1100Q1433 1086 1508 1095L1544 1118L1543 1286L1410 1288L1390 1230Z'],
  [
    '#e4ad24',
    'M577 1370Q589 1326 672 1327L946 1332Q965 1346 960 1384L965 1622Q962 1690 907 1693L660 1635Q635 1630 637 1584L641 1524Q565 1495 577 1370Z',
  ],
].map(([color, d]) => [color, path(d)]);

// Lucky Lake, the marsh east of Ranch, and the edge of the northern pond.
const lakes = [
  'M599 1397Q622 1363 713 1370Q748 1367 751 1397L747 1463Q738 1496 686 1502Q627 1504 616 1472ZM751 1391Q764 1410 783 1408Q804 1410 829 1443Q879 1464 893 1534Q912 1645 886 1653Q869 1666 743 1621Q725 1617 724 1588Q718 1617 687 1603Q660 1593 670 1540Q676 1529 712 1524L749 1493Q773 1488 760 1458Z',
  'M1208 959Q1227 886 1260 883Q1315 843 1351 864Q1416 849 1446 937Q1437 970 1396 991Q1380 1008 1310 1022Q1262 1050 1223 1045Q1198 1013 1208 959Z',
  'M1156 -118Q1186 -174 1237 -133Q1275 -147 1280 -98Q1294 -59 1277 -17Q1271 69 1200 121Q1120 177 1100 147Q1081 126 1132 81Q1162 64 1148 1Q1123 -69 1156 -118Z',
].map(path);

// Water Road at the Tripolee approach follows the pavement in the NAIP
// orthophoto. The corresponding profile is sampled by scripts/water_road.mjs.
const road = path(
  'M848 -900L869 258Q871 282 885 329L991 627Q1014 663 1014 782L1018.75 861Q1020 910.5 1042.2 960L1064 1008L1203 1310Q1224 1349 1243 1371L1910 2334' +
    'M869 259L1493 260Q1517 262 1520 299L1524 326Q1525 340 1549 342L2100 355' +
    'M157 755L1014 785M347 1299L1187 1319L1221 1335L1326 1336Q1343 1333 1380 1303L1504 1287' +
    'M1618 344L1622 810L1648 2117M1368 795L2134 817',
);
const highway = path('M241 -900Q113 -40 63 407Q-4 927 367 1350L1249 2390');
const lanes = path(
  'M285 756L289 951L683 968L882 974M551 518L562 768L563 964L555 1282L559 1300' +
    'M685 777L685 1189M438 959L446 1187L1130 1198M187 1024L449 1039L879 1047L1079 1046' +
    'M880 973L880 1306M357 1185L445 1187M1382 644L1614 654M1348 342L1355 643M1359 733L1359 798',
);
// Cleveland Road and the light-coloured service lanes visible on the
// aerial. The two back lots flank a stand of trees. Keep the rear lane
// separate from pedestrian routes. The last spur ends at a closed gate.
const northLanes = path(
  'M1130 262L1133 280L1129 293L1112 296' +
  'M1133 280L1161 280L1161 303L1191 303L1224 302Q1231 295 1239 292L1268 292' +
  'M1274 263Q1279 281 1273 300L1274 322L1276 337' +
  'M1273 300L1297 313L1306 322M1310 263L1309 300L1312 322L1306 355' +
  'M1161 303L1161 310M1211 302L1211 285',
);
const northLots = path(
  'M1136 279L1179 279L1184 299L1133 299Z' +
  'M1213 274L1268 274L1269 300L1249 300L1231 292L1224 300L1211 300Z' +
  'M1259 312L1277 305L1282 334L1272 350L1261 327Z',
);
const courtVerge = path('M1161 310L1160 335Q1160 348 1159 357');
const avenues = new Path2D();
const trails = new Path2D();
traceFootways(avenues, trails);

// The illustrated guide links successive lawns with a broad strip of
// lighter grass. Separate that wash from the actual walkable route widths.
const lawns = path(
  // Tripolee, its north vendor row and the slope up to Ranch.
  'M902 969Q919 946 949 940Q990 917 1044 865L1081 830L1096 847Q1027 902 1022 930L1057 1017L1039 1029L931 1021Q901 1011 902 969Z' +
    // Ranch, open to the west between the two approaches.
    'M1074 846Q1091 791 1115 752L1171 742L1227 727Q1259 716 1269 761L1261 803Q1248 827 1198 826L1143 824Q1111 827 1074 846Z' +
    // Sherwood Court and the field beside it.
    'M1092 378Q1082 331 1109 307L1141 297L1151 312L1174 312L1221 308L1233 299L1264 326Q1292 348 1286 367Q1265 413 1271 456Q1247 482 1195 476L1139 453Z',
);
const fields = path(
  'M938 963Q978 944 1007 925L1047 1002Q1022 1024 969 1022L933 1006Z' +
    'M1114 787Q1180 744 1238 741L1248 791L1220 811L1147 813Q1111 812 1114 787Z' +
    'M1144 403Q1154 350 1193 315L1242 309L1274 342L1257 383Q1239 439 1190 456Q1146 454 1144 403Z',
);
function drawLawns(ctx) {
  fill(ctx, lawns, lawn);
  stroke(ctx, lawns, '#74c10242', 6);
  fill(ctx, fields, '#afcc1522');
  stroke(ctx, avenues, '#95d7355c', avenueWidth + 17);
}

export function drawFootways(ctx, z, aerial = false, gates) {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // Keep the aerial readable at street zoom. On the festival map use
  // a continuous grass wash, with a wider apron around the main aisle.
  const main = aerial ? Math.min(6, 5 / z) : avenueWidth;
  const forest = aerial ? Math.min(4, 3 / z) : trailWidth;
  const edge = Math.min(1.6, 1.8 / z);
  if (!aerial) {
    stroke(ctx, avenues, '#d4e87759', main + 6);
    stroke(ctx, trails, '#b2df6759', forest + 4);
  }
  stroke(ctx, avenues, '#4d482674', main + edge);
  stroke(ctx, trails, '#4d482674', forest + edge);
  stroke(ctx, avenues, aerial ? '#ffe6ab96' : '#bfdf6e', main);
  stroke(ctx, trails, aerial ? '#ffe6ab96' : '#cbe983', forest);
  if (!aerial && z > 1) {
    stroke(ctx, avenues, '#ffe9b360', main * 0.65);
    stroke(ctx, trails, '#fff2be47', forest * 0.6);
  }
  if (gates && z >= 1.55) for (const gate of entries) drawEntrance(ctx, gate, gates);
  ctx.restore();
}

// Keep the arch legible at overview scale. At walking scale show the
// individual entries parallel to the actual waiting lines. The open
// dividers have no separate radio screen.
function drawEntrance(ctx, { x, y, angle, pitch, lanes, length }, { sx, sy, z, w, h }) {
  const radius = (length + 8) * z;
  if (sx(x) < -radius || sy(y) < -radius || sx(x) > w + radius || sy(y) > h + radius) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const half = pitch * lanes / 2;
  ctx.fillStyle = '#bfa5568a';
  ctx.fillRect(-length, -half, length, half * 2);
  ctx.fillStyle = '#282d34';
  ctx.fillRect(-1.4, -half - 0.6, 2.8, 2 * half + 1.2);
  ctx.fillStyle = lanes > 2 ? '#f7cc68' : '#78f0d2';
  ctx.fillRect(-1.3, -half - 0.45, 0.35, 2 * half + 0.9);
  ctx.fillRect(0.95, -half - 0.45, 0.35, 2 * half + 0.9);
  for (let k = 0; k <= lanes; k++) {
    const y = k * pitch - half;
    const outer = !k || k === lanes;
    ctx.fillStyle = '#393f40';
    ctx.fillRect(-length, y - 0.055, length - 1, 0.11);
    ctx.fillStyle = outer ? '#fcda84' : '#ecefcd';
    ctx.fillRect(-length, y - 0.05, length - 1, 0.05);
    ctx.fillRect(-0.8, y - 0.14, 1.6, 0.28);
    if (k && z >= 4) {
      ctx.fillStyle = '#95fcb8';
      ctx.fillRect(-0.13, y - pitch * 0.69, 0.26, pitch * 0.38);
    }
  }
  ctx.restore();
}

const gates = [
  ...venueGates,
  [1218, 1333],
  [1619, 803],
  [669, 766],
];
const roadNames = [
  [808, 778, 0.036, 'Clay Road'],
  [1023, 1315, 0.014, 'Wilke Road'],
  [943, 501, 1.24, 'Water Road'],
  [1117, 1117, 1.15, 'Water Road'],
  [1026, 260, 0, 'Cleveland Road'],
  [1618, 522, -Math.PI / 2, '80th Avenue'],
  [377, 954, 0.04, 'Forest Lane'],
  [586, 1042, 0.028, 'Broadway'],
  [555, 1124, -1.54, 'Maple Street'],
  [782, 1192, 0.02, 'Air Strip Ave'],
  [882, 1107, -1.57, 'Golden Road'],
];
const names = [
  // x, y, multiline name, minimum and maximum zoom, desired map width.
  [390, 1081, 'GA CAMPING', 0, 0.68, 269],
  [790, 554, 'HIGHER LOVE', 0.215, 3.6, 193],
  [1483, 660, 'GOOD LIFE', 0.35, 3.4, 191],
  [763, 837, 'MAPLEWOODS', 0.48, 3.4, 142],
  [727, 993, 'MAIN STREET', 0.54, 3.4, 150],
  [780, 1556, 'LUCKY LAKE', 0, 5, 175],
  [1312, 985, 'WILDWOOD LAKE', 0.38, 5, 179],
  [1200, 1390, 'SOUTH\nENTRANCE', 0.45, 4, 116],
  [1640, 842, 'GL CAMP\nCHECK-IN', 0.68, 4, 106],
  [607, 714, 'GA RV', 0.4, 5, 72],
  [1425, 429, 'SHERWOOD\nTENT ONLY', 0.68, 5, 113],
];
for (const [label, l, t, r, b] of camps) {
  if (names.some((n) => n[2].replace('\n', ' ') === label.toUpperCase())) continue;
  const text = label.toUpperCase().replace('CAMP ', 'CAMP\n');
  names.push([(l + r) / 2, (t + b) / 2, text, Math.max(0.68, (text.length * 6) / (r - l)), 8, r - l - 4]);
}

function canvas(size) {
  const a = document.createElement('canvas');
  a.width = a.height = size;
  return a.getContext('2d');
}
function stroke(ctx, p, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(p);
}
function fill(ctx, p, color) {
  ctx.fillStyle = color;
  ctx.fill(p);
}

// Tileable stipple and watercolor wash, generated once per map.
function paper() {
  const ctx = canvas(512),
    rng = random(114);
  const im = ctx.createImageData(512, 512);
  for (let i = 0; i < im.data.length; i += 4) {
    const bright = rng() > 0.47;
    im.data[i] = bright ? 245 : 30;
    im.data[i + 1] = bright ? 238 : 16;
    im.data[i + 2] = bright ? 39 : 5;
    im.data[i + 3] = Math.floor(19 * rng() ** 2);
  }
  ctx.putImageData(im, 0, 0);
  for (let i = 0; i < 2400; i++) {
    const x = rng() * 512,
      y = rng() * 512,
      r = 2 + 27 * rng();
    const color = rng() < 0.5 ? '#131f04' : '#d0e833';
    const wash = ctx.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, color + '09');
    wash.addColorStop(1, color + '00');
    ctx.fillStyle = wash;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return ctx.canvas;
}

// Four evergreen plates, lit from the northwest. Heights and sites are
// sampled from LiDAR. Symbols represent groves rather than individual trees.
function pine(i) {
  const ctx = canvas(192);
  ctx.scale(6, 6);
  ctx.lineJoin = ctx.lineCap = 'round';
  // Long, broken shadow beyond the trunk, like the painted guide.
  fill(ctx, path('M8 30L15 25L20 26L24 24L23 26L31 27L26 29L24 28L19 31Z'), '#11392483');
  const trunk = path('M11 30L11.7 13L12.7 13L13 30L14 31L10 31Z');
  stroke(ctx, trunk, '#162d20', 1.1);
  fill(ctx, trunk, '#a96234');
  stroke(ctx, path('M11.6 30L12 21'), '#ffd88b', 0.7);
  const colors = ['#549c53', '#4e9775', '#8eb34c', '#69a444'];
  const lights = ['#bcde78', '#a9dead', '#e2e88a', '#c8eb8a'];
  const foliage = path(
    'M12 0L14 7L13.4 6.6L15.7 12L14.6 11.7L17.4 17L15.8 16.7L18.6 21L17 20.6L19.6 25.3' +
    'L16.4 24.5L16.8 26L13.7 25L12.1 26.8L10.4 25L7 26L7.6 24.4L4.3 25L7.5 19.7L5.3 20.6L8.6 15.7L6.6 16.3L9.3 11.8L8.3 12L10.8 6.5L10.1 7Z',
  );
  stroke(ctx, foliage, '#102c20', 1.45);
  fill(ctx, foliage, colors[i]);
  fill(ctx, path(
    'M12 1L14 7L13 6.6L15.7 12L14.6 11.7L17.4 17L15.8 16.7L18.6 21L17 20.6L19.6 25.3' +
    'L16 24L16.8 26L13.7 25L12.1 26.8L10 25L7 26L7.6 24.4L4.3 25L9.8 21L9.4 23L12.9 19.2L10 20L13.3 15L11 16L13.2 12.2L11.3 12.8L12.5 9.6Z',
  ), '#104d37');
  stroke(ctx, path(
    'M9.6 10L11.5 8L10.8 10.2M8.2 14.4L10.7 12.5L10.4 14M7.5 18.5L10.3 16L9.7 17.8L11.2 16.9' +
    'M6.7 22.5L9.6 19.4L9 21.5M11 23L12.7 21L13.8 22M13.6 16L15 18M12.6 7L13.2 8',
  ), lights[i], 0.9);
  stroke(ctx, path('M11 5.7L12 2.6M10.7 8.8L11.6 7.3M9 14L10.6 11.7M7.3 18.5L8.9 16.6'), '#fffad4', 0.68);
  return ctx.canvas;
}

function forest(site) {
  const icons = Array.from({ length: 4 }, (_, i) => pine(i));
  const ctx = canvas(2 * W), rows = [],
    rng = random(1897);
  for (let y = 8; y < 2 * W; y += 15) {
    const row = [];
    rows.push({ y: LOW + y, row });
    for (let x = 8; x < 2 * W; x += 14) {
      const ix = x + rng() * 14 - 7,
        iy = y + rng() * 15 - 7;
      const height =
        site.canopy?.[Math.floor(iy) * 2 * W + Math.floor(ix)] ?? site.trees[(iy >> 1) * W + (ix >> 1)];
      if (!height || rng() > 0.78) continue;
      const size = clamp(14 + height * 0.53 + rng() * 10, 18, 40);
      const image = icons[Math.floor(rng() * icons.length)];
      const margin = Math.min(ix, iy, 2 * W - ix, 2 * W - iy);
      // Feather near the outer scan boundary. The venue stays at full density.
      const edge = ix < 160 || iy < 190 || ix > 1540 || iy > 1540;
      if (margin < 26 || (edge && rng() ** 0.65 > margin / 190)) continue;
      row.push({ image, x: LOW + ix, y: LOW + iy, size });
      ctx.drawImage(image, ix - 0.375 * size, iy - 0.92 * size, size, size);
    }
  }
  // Trail-scale anchors use a separate random stream. Defer the thousands
  // of neighbourhood samples until the first zoom that shows them.
  let detail;
  return { overview: ctx.canvas, rows, get detail() { return detail ??= trailPines(site, rows, icons); } };
}

function trailPines(site, rows, icons) {
  // At trail scale distinguish closed stands from park-like edges. Only
  // add anchors on actual canopy cells. A nearby crown can shade an open
  // path, so avoid filling gaps merely because the neighbourhood is dense.
  const detail = [], jitter = random(91235);
  if (site.canopy) {
    for (let y = 433; y <= 820; y += 7) {
      const row = [];
      for (let x = 1055; x <= 1360; x += 7) {
        const px = x + jitter() * 4 - 2, py = y + jitter() * 4 - 2;
        if (!site.canopy[(Math.floor(py) - LOW) * 2 * W + Math.floor(px) - LOW]) continue;
        const { cover, height } = canopyStats(site, px, py);
        if (cover < 0.5 || jitter() > cover) continue;
        const index = Math.round((py - LOW - 8) / 15);
        if (rows[index].row.some(t => (px - t.x) ** 2 + (py - t.y) ** 2 < 24)) continue;
        const size = clamp(9 + height * 0.44 + jitter() * 4, 12, 25);
        row.push({ x: px, y: py, image: icons[Math.floor(jitter() * icons.length)], size });
      }
      if (row.length) detail.push({ row, y });
    }
  }
  return detail;
}

// Reuse four pine stamps on visible rows. The zoomed symbols keep the
// registered anchors while leaving room for the paths and radios above.
function drawPines(ctx, trees, { w, h, sx, sy, z }) {
  if (z <= 1.1) {
    ctx.drawImage(trees.overview, LOW, LOW);
    return;
  }
  const scale = Math.max(0.43, 1 / (1 + (z - 1.1) * 0.4));
  // A grove sign should stay crisp without covering a whole phone at
  // individual-radio zoom. The canopy tint retains the real ground scale.
  const limit = 192 / z;
  const margin = 48 * z;
  const opacity = ctx.globalAlpha;
  for (const rows of [trees.detail, trees.rows]) {
    ctx.globalAlpha = rows === trees.detail ? opacity * clamp((z - 1.1) / 1.1, 0, 1) : opacity;
    drawPineRows(ctx, rows, sx, sy, w, h, scale, limit, margin);
  }
}
function drawPineRows(ctx, rows, sx, sy, w, h, scale, limit, margin) {
  for (const { row, y } of rows) {
    const py = sy(y);
    if (py < -margin) continue;
    if (py > h + margin) break;
    for (const tree of row) {
      const px = sx(tree.x);
      if (px < -margin) continue;
      if (px > w + margin) break;
      const size = Math.min(tree.size * scale, limit);
      ctx.drawImage(tree.image, tree.x - size * 0.375, tree.y - size * 0.92, size, size);
    }
  }
}

// Guide art, not additional RF obstacles. Like the overlaid stage signs,
// the wheel and compass are enlarged for a legible park-wide view.
// Paint once at close-up resolution so gestures cost one blit per symbol.
function plate(paint, resolution = 3) {
  const ctx = canvas(96 * resolution);
  ctx.translate(48 * resolution, 48 * resolution);
  ctx.scale(resolution, resolution);
  ctx.lineJoin = ctx.lineCap = 'round';
  paint(ctx);
  return ctx.canvas;
}
function ring(radius) {
  const p = new Path2D();
  p.arc(0, 0, radius, 0, Math.PI * 2);
  return p;
}

function compass(ctx) {
  const point = path('M-5 -6L0 -37L5 -6L0 0Z');
  const side = path('M0 0L5 -6L0 -37Z');
  fill(ctx, ring(17), '#efcc56');
  stroke(ctx, ring(17), ink, 1.4);
  stroke(ctx, ring(14), '#754427', 1.1);
  for (let i = 0; i < 8; i++) {
    ctx.save();
    if (i % 2) ctx.scale(0.8, 0.8);
    stroke(ctx, point, ink, 2.4);
    fill(ctx, point, '#fff29b');
    fill(ctx, side, '#cf8d2e');
    ctx.restore();
    ctx.rotate(Math.PI / 4);
  }
  fill(ctx, ring(4.6), '#84432e');
  stroke(ctx, ring(4.6), ink, 1);
  fill(ctx, ring(2.5), '#ffe184');
  ctx.font = 'bold 10px serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineWidth = 2;
  ctx.fillStyle = '#fff4c1';
  for (const [name, x, y] of [['N', 0, -42], ['E', 42, 0], ['S', 0, 43], ['W', -42, 0]]) {
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  }
}

function ferrisWheel(ctx) {
  fill(ctx, path('M-23 39L7 30L41 33L27 40Z'), '#11231973');
  const rim = ring(32);
  stroke(ctx, rim, ink, 6);
  fill(ctx, rim, '#d84c3599');
  stroke(ctx, rim, '#ffbd42', 3.5);
  stroke(ctx, ring(24), '#ffea8c', 1.6);
  const beam = path('M0 -32L0 0L12 -30');
  const cabin = path('M-4 -35H4L3 -29H-3Z');
  for (let i = 0; i < 16; i++) {
    stroke(ctx, beam, '#652c3d', 2.1);
    stroke(ctx, beam, '#ffeea7', 0.8);
    stroke(ctx, cabin, ink, 2.2);
    fill(ctx, cabin, ['#ff604a', '#56d4bf', '#ffb231', '#ce6899'][i % 4]);
    ctx.rotate(Math.PI / 8);
  }
  const legs = path('M-20 38L0 0L20 38M-24 38H24');
  stroke(ctx, legs, ink, 6.2);
  stroke(ctx, legs, '#ffd464', 2.6);
  fill(ctx, ring(7), '#de3438');
  stroke(ctx, ring(7), ink, 2);
  fill(ctx, ring(3), '#fff0b4');
}

// Use the walking and RF polylines for the artificial grass panels.
// Work in local coordinates so the install rotates as a single piece.
let garden;
function gardenPaths() {
  const spine = new Path2D(), seams = new Path2D(), tips = new Path2D();
  for (const line of maze.walls) {
    spine.moveTo(line[0], line[1]);
    for (let i = 2; i < line.length; i += 2) {
      const x = line[i], y = line[i + 1], dx = line[i - 2] - x, dy = line[i - 1] - y;
      spine.lineTo(x, y);
      const n = Math.ceil(Math.hypot(dx, dy) * M / 3.05);
      for (let j = 0; j < n; j++) {
        const u = x + dx * j / n, v = y + dy * j / n;
        const a = dx ? 0 : 0.17, b = dy ? 0 : 0.17;
        seams.moveTo(u - a, v - b);
        seams.lineTo(u + a, v + b);
      }
    }
    for (const i of [0, line.length - 2]) {
      tips.moveTo(line[i] + 0.22, line[i + 1]);
      tips.arc(line[i], line[i + 1], 0.22, 0, 2 * Math.PI);
    }
  }
  const lawn = path('M-40 24Q-40 9 -26 -9Q-19 -23 -10 -32Q1 -39 14 -32L31 -32Q43 -33 41 -20' +
    'Q40 11 19 23Q-6 34 -32 28Q-40 28 -40 24Z');
  // Worn entrance between the southern fence ends joins the approach
  // from the forest, without projecting another trail through the crowd.
  const entry = path('M-6 32Q1 29 -1 19Q-2 13 4 11Q8 15 7 19Q5 25 8 28Z');
  return { lawn, entry, spine, seams, tips };
}
export function drawGarden(ctx, { sx, sy, z, w, h }) {
  if (sx(maze.x + 54) < 0 || sy(maze.y + 54) < 0 || sx(maze.x - 54) > w || sy(maze.y - 54) > h) return;
  garden ??= gardenPaths();
  const { lawn, spine, seams, tips } = garden;
  const width = Math.max(maze.thickness, Math.min(2.5, 3.5 / z));
  ctx.save();
  ctx.translate(maze.x, maze.y);
  ctx.rotate(maze.angle * Math.PI / 180);
  fill(ctx, lawn, '#e3d76973');
  stroke(ctx, lawn, '#def57a60', 1.2);
  fill(ctx, garden.entry, '#ebd689a1');
  stroke(ctx, garden.entry, '#f8dc8c64', 1.3);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'square';
  // Dark vertical face under a slim edge of illuminated green turf.
  ctx.translate(0, 0.54);
  stroke(ctx, spine, '#24492266', width + 0.36);
  ctx.translate(0, -0.54);
  stroke(ctx, spine, '#103e31', width + 0.28);
  stroke(ctx, spine, '#318351', width);
  ctx.translate(0, -0.075);
  stroke(ctx, spine, '#a5d651', width * 0.46);
  if (z >= 3.5) {
    stroke(ctx, seams, '#284d3f', 0.085);
    stroke(ctx, tips, '#193328', 0.13);
    fill(ctx, tips, '#f3bc62');
  }
  ctx.restore();
}
const art = [
  { x: 1124, y: 962, width: 84, paint: compass },
  { x: wheelBase.x, y: wheelBase.y, width: 44, paint: ferrisWheel },
];
function drawGuideArt(ctx, viewport) {
  const { sx, sy, w, h, z } = viewport;
  for (const icon of art) {
    let width = icon.width;
    if (icon.paint === ferrisWheel) width = clamp(40 / z, 21, width);
    if (icon.paint === compass) width = Math.min(100 / z, width);
    const half = width * 0.5;
    // Anchor the illustration by its feet at street zoom, exposing the
    // low trailer. The open spokes above it have no wall footprint.
    const y = icon.paint === ferrisWheel && viewport.venue2026
      ? icon.y - width * 0.37 * clamp((z - 1) / 2, 0, 1) : icon.y;
    if (sx(icon.x + half) < 0 || sy(y + half) < 0 || sx(icon.x - half) > w || sy(y - half) > h) continue;
    if (icon.paint === compass && z > 3) {
      if (z >= 5) continue;
      ctx.globalAlpha = (5 - z) / 2;
    }
    icon.image ??= plate(icon.paint);
    ctx.drawImage(icon.image, icon.x - half, y - half, width, width);
    ctx.globalAlpha = 1;
  }
}

const ripple = path('M-6 0q3 -3 6 0q3 -3 6 0');
const waterMarks = new Path2D(),
  water = new Path2D();
for (const lake of lakes) water.addPath(lake);
{
  const rng = random(412);
  for (const [x, y, w, h] of [
    [600, 1360, 300, 300],
    [1190, 830, 260, 236],
    [1090, -40, 200, 200],
  ]) {
    for (let i = 0; i < 58; i++) {
      const xx = x + rng() * w,
        yy = y + rng() * h;
      waterMarks.addPath(ripple, new DOMMatrix().translate(xx, yy));
    }
  }
}
function drawLakes(ctx, { sx, sy, w, h, z }) {
  // Conservative bounds include the stroked shoreline and the creature.
  const nearby = (l, t, r, b) => sx(r) >= 0 && sx(l) <= w && sy(b) >= 0 && sy(t) <= h;
  if (!nearby(580, 1340, 930, 1680) && !nearby(1180, 820, 1460, 1070) && !nearby(1070, -190, 1310, 190))
    return;
  for (const p of lakes) {
    stroke(ctx, p, '#f5e69b9e', 8);
    stroke(ctx, p, '#184843', 5.5);
    fill(ctx, p, '#11547a');
    ctx.save();
    ctx.clip(p);
    stroke(ctx, p, '#092a5466', 66);
    stroke(ctx, p, '#0a305b', 28);
    stroke(ctx, p, '#2e918e', 10);
    stroke(ctx, p, '#9de0c1', 2);
    ctx.restore();
  }
  ctx.save();
  ctx.clip(water);
  stroke(ctx, waterMarks, '#071f4773', 1.65);
  ctx.translate(0, 1.3);
  stroke(ctx, waterMarks, '#abf1dc57', 0.95);
  ctx.restore();
  if (nearby(1270, 883, 1382, 995)) {
    // Keep the map symbol crisp on a 2x display. At walking zoom it
    // still fits on screen without taking over the whole lake.
    const width = Math.min(112, 284 / z);
    lakeArt ??= plate(lakeResident, 6);
    ctx.drawImage(lakeArt, 1326 - width / 2, 939 - width / 2, width, width);
  }
}

// Wildwood Lake's long-necked visitor. The 2025 and 2026 maps show
// opposite profiles. This one looks west, as in the 2026 venue guide.
let lakeArt;
function lakeResident(ctx) {
  const outline = '#062b3e';
  const wake = path('M-37 18Q-49 25 -31 31M-23 35Q-10 39 10 35M23 34Q46 31 42 23' +
    'M-28 15Q-43 18 -35 24M-26 30Q-20 32 -10 32M13 31Q42 28 36 20M-43 31Q-41 34 -36 35');
  stroke(ctx, wake, '#061d3866', 2.2);
  stroke(ctx, wake, '#69bdc295', 0.7);
  fill(ctx, path('M-30 23Q-35 30 -2 30C24 30 40 24 27 19Q16 11 -19 15Z'), '#071d3caa');
  const fins = path('M9 11L13 5L17 10L22 5L24 12L29 10L26 16L12 16Z');
  stroke(ctx, fins, outline, 1.8);
  fill(ctx, fins, '#297d83');
  const body = path('M4 -16C9 -5 -7 0 -15 9Q-28 22 -19 25Q-12 28 0 25' +
    'C9 22 28 27 30 20Q32 15 25 8Q20 5 24 12C25 16 17 10 13 10Q7 9 5 11' +
    'C1 8 18 -3 16 -18C16 -31 -5 -31 -12 -22Q-18 -14 -6 -14Q0 -13 4 -16Z');
  stroke(ctx, body, outline, 2.5);
  const skin = ctx.createLinearGradient(-8, -25, 4, 25);
  skin.addColorStop(0, '#bdedd3');
  skin.addColorStop(0.6, '#86d1bf');
  skin.addColorStop(1, '#5caaaf');
  fill(ctx, body, skin);
  fill(ctx, path('M4 -16C9 -6 -7 1 -15 9Q-26 20 -20 24L-16 24' +
    'C-16 14 -5 11 0 4Q12 -10 8 -17Z'), '#def3cc');
  fill(ctx, path('M11 -18C15 -6 -3 5 1 14Q10 10 13 12T24 15Q30 16 25 10' +
    'Q30 16 29 20C26 25 10 22 0 25Q-14 28 -20 24Q-15 22 -11 17C-7 11 12 -4 11 -18Z'), '#24728973');
  stroke(ctx, path('M-16 12L-10 15M-20 17L-15 20M-11 7L-5 10M-6 3L-1 5M-1 -1L4 1M2 -5L7 -4M5 -10L9 -9'), '#417e7894', 0.85);
  stroke(ctx, path('M-11 -18Q-3 -15 6 -19M-2 20Q-1 15 5 11M7 12Q13 10 18 13'), outline, 1.15);
  stroke(ctx, path('M-9 -21h0.2M-5 -21.7h0.2'), outline, 1.45);
  for (const [x, y, r] of [[8,-29,6.7], [-3,-29.5,6.2]]) {
    ctx.save();
    ctx.translate(x, y);
    fill(ctx, ring(r), '#fff9de');
    stroke(ctx, ring(r), outline, 1.7);
    ctx.translate(-1.6, 0.6);
    fill(ctx, ring(3.1), '#0a2f3f');
    ctx.translate(-0.8, -1.2);
    fill(ctx, ring(0.92), '#fffef0');
    ctx.restore();
  }
  const spots = path('M11 -10h0.1M9 -5h0.1M6 0h0.1M2 5h0.1M-2 10h0.1M-5 16h0.1' +
    'M-8 20h0.1M5 16h0.1M9 14h0.1M14 15h0.1M18 18h0.1M24 17h0.1');
  stroke(ctx, spots, '#368b8d', 2.3);
  stroke(ctx, path('M-29 24Q-18 29 -7 26T9 25M12 24Q26 25 33 21M-10 29Q0 27 8 28'), '#9fddd8', 1.3);
}

const arch = path('M-25 14V-8L0 -23L25 -8V14Z');
const awning = path('M-26 -7L0 -26L26 -7L13 -11L0 -6L-13 -11Z');
const trim = path('M-24 -6L0 -24L24 -6M-24 14H24');
const truss = path('M-20 11L-16 -5L-12 11M20 11L16 -5L12 11M0 -23V-33');
const flag = path('M1 -34L15 -30L1 -26Z');
const glow = path('M-8 9Q0 -12 8 9ZM-3 8V0H3V8Z');
const burst = path(
  'M-22 -12L-36 -25M-27 -7L-45 -10M-15 -21L-22 -33M22 -12L36 -25M27 -7L45 -10M15 -21L22 -33',
);
function drawStage(ctx, i, { sx, sy, w, h, z }) {
  const [x, y] = stages[i].front;
  const size = clamp(0.48 / z, 0.62, 1.26) * (i > 2 ? 0.59 : 1);
  const radius = 48 * size * z;
  if (sx(x) < -radius || sy(y) < -radius || sx(x) > w + radius || sy(y) > h + radius) return;
  const color = ['#ed3b37', '#9558db', '#098a94', '#c62ebb', '#3494df', '#ffa305', '#edd130'][i];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  stroke(ctx, burst, '#f6d05a', 2);
  stroke(ctx, arch, '#23193e', 5);
  fill(ctx, arch, '#302149');
  stroke(ctx, truss, '#dcc672', 2.5);
  fill(ctx, flag, '#f6bf37');
  stroke(ctx, awning, '#39194a', 4);
  fill(ctx, awning, color);
  stroke(ctx, trim, '#ffdc8e', 2);
  fill(ctx, glow, color);
  ctx.restore();
}

const gateFrame = path('M-15 9V-5Q0 -23 15 -5V9M-15 -4Q0 -14 15 -4');
const gateFlags = path('M-16 -10L-16 -21L-27 -16ZM16 -10L16 -21L27 -16Z');
function drawGate(ctx, x, y, { sx, sy, w, h, z }, goodLife) {
  // The three two-lane checks sit right next to performance areas.
  // Use smaller teal flags to distinguish them from road check-in.
  const size = goodLife ? Math.min(0.48 / z, 1.25) : Math.min(0.77 / z, 1.4);
  const radius = 30 * size * z;
  if (sx(x) < -radius || sy(y) < -radius || sx(x) > w + radius || sy(y) > h + radius) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  stroke(ctx, gateFrame, ink, goodLife ? 9 : 7);
  stroke(ctx, gateFrame, '#ffda7d', goodLife ? 4.5 : 3.5);
  stroke(ctx, gateFlags, ink, 3);
  fill(ctx, gateFlags, goodLife ? '#78f0d2' : '#ef7350');
  ctx.restore();
}
const tent = path('M-9 4L-3 -5L4 -6L9 3L3 5Z');
const fly = path('M-3 -5L-1 4L4 4Z');
function drawTents(ctx, { sx, sy, z, w, h, layers }) {
  // These oversized guide symbols mark camping areas on the overview.
  // At street scale let the actual pitch sprites take over, except in
  // walk-in areas without individual shelters in the parking layer.
  const fade = layers.cars ? clamp((1.4 - z) / 0.8, 0, 1) : 1;
  for (const [name, l, t, r, b] of camps) {
    if (sx(r) < 0 || sy(b) < 0 || sx(l) > w || sy(t) > h) continue;
    if (name === 'Effortless') continue; // Scale pre-set tents are drawn in the foreground.
    const pitches = name !== 'Maplewoods' && name !== 'Sherwood Tent Only';
    if (pitches && !fade) continue;
    const rows = Math.floor((b - t) / 32),
      cols = Math.floor((r - l) / 25);
    ctx.save();
    if (pitches) ctx.globalAlpha *= fade;
    ctx.translate(l + (r - l) / 2, t + (b - t) / 2);
    for (let j = 0; j < rows; j++) {
      const y = 32 * (j - (rows - 1) / 2), py = sy(y + (t + b) / 2);
      if (py < -7 * z) continue;
      if (py > h + 7 * z) break;
      for (let i = 0; i < cols; i++) {
        const x = 25 * (i - (cols - 1) / 2), px = sx(x + (l + r) / 2);
        if (px < -7 * z) continue;
        if (px > w + 7 * z) break;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(0.55, 0.55);
        stroke(ctx, tent, '#2e281e', 2);
        fill(ctx, tent, (i + j) % 2 ? '#ffc580' : '#eecfb8');
        fill(ctx, fly, '#352c25');
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

function label(ctx, text, size, color, edge) {
  ctx.font = '800 ' + size + 'px Manrope, sans-serif';
  ctx.strokeStyle = edge;
  ctx.fillStyle = color;
  ctx.lineWidth = clamp(size * 0.34, 2.7, 5);
  const lines = text.split('\n');
  for (const [i, line] of lines.entries()) {
    const y = (i - (lines.length - 1) / 2) * (size + 1);
    ctx.strokeText(line, 0, y);
    ctx.fillText(line, 0, y);
  }
}
export function drawNames(ctx, { sx, sy, z, w, h, skip }) {
  const visible = (x, y) => sx(x) > -100 && sx(x) < w + 100 && sy(y) > -100 && sy(y) < h + 100;
  const crossing = z >= 3.2 && z <= 23 && visible(1020, 880);
  if (z > 8 && !crossing) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const [x, y, name, min, max, width] of names) {
    if (skip?.has(name)) continue;
    if (z < min || z > max || !visible(x, y)) continue;
    const chars = Math.max(...name.split('\n').map((s) => s.length));
    const size = clamp((width * z) / (chars * 0.76), z < 0.3 ? 8.6 : 9.7, 15);
    const half = chars * size * 0.34;
    if (sx(x) < half || sx(x) > w - half) continue;
    ctx.save();
    ctx.translate(sx(x), sy(y));
    const type = name.includes('LAKE') ? '#cdf9f5' : name.includes('ENTRANCE') ? '#ffdc84' : '#fff1cb';
    label(ctx, name, size, type, '#112e29f7');
    ctx.restore();
  }
  if (z > 0.26 && z < 6 && visible(57, 600)) {
    const x = 57,
      y = 600;
    ctx.save();
    ctx.translate(sx(x), sy(y));
    ctx.fillStyle = '#faf0ba';
    ctx.strokeStyle = '#253125';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, clamp(18 * z, 10, 17), 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    label(ctx, '31', clamp(16 * z, 9, 15), '#253125', '#faf0ba');
    ctx.restore();
  }
  if (z >= 0.48 && z <= 7) {
    for (const [i, [x, y, angle, name]] of roadNames.entries()) {
      if (!visible(x, y) || (i > 5 && z < 0.95)) continue;
      ctx.save();
      ctx.translate(sx(x), sy(y));
      ctx.rotate(angle);
      label(ctx, name.toUpperCase(), clamp(10 * z, 8.7, 13), '#fff1d3', '#263325');
      ctx.restore();
    }
  }
  // Just north of the Giving Tree. On the detailed view follow the bend
  // of the pavement, keeping the crossing and the path clear.
  if (crossing) {
    ctx.save();
    ctx.translate(sx(1020), sy(880));
    ctx.rotate(1.465);
    label(ctx, 'WATER ROAD', Math.min(13, 2.5 * z), '#fff1d3', '#263325');
    ctx.restore();
  }
  ctx.restore();
}

// Inside an opaque camping or venue polygon the entire ground gradient
// can be occluded. A disk enclosing the viewport plus each outline must
// fit inside the polygon. Checking corners alone misses concave edges.
function solidGround(ctx, { sx, sy, w, h, z, layers }) {
  if (!layers.camps || z < 2 || !ctx.isPointInStroke) return -1;
  const x = (w / 2 - sx(0)) / z, y = (h / 2 - sy(0)) / z;
  ctx.save();
  ctx.resetTransform();
  ctx.lineWidth = Math.hypot(w, h) / z + 5;
  let solid = -1;
  for (let i = zones.length - 1; i >= 0; i--) {
    const p = zones[i][1];
    if (ctx.isPointInPath(p, x, y) && !ctx.isPointInStroke(p, x, y)) {
      solid = i;
      break;
    }
  }
  ctx.restore();
  return solid;
}

export class Festival {
  constructor(site) {
    // Site installation also starts the RF worker. Don't block that
    // request on artwork for a map which hasn't been drawn yet.
    this.site = site;
  }
  textureFor(ctx) {
    return this.texture ??= ctx.createPattern(paper(), 'repeat');
  }
  pines() {
    return this.forest ??= forest(this.site);
  }
  draw(ctx, viewport) {
    const { sx, sy, z, w, h, layers } = viewport;
    const x = sx(0),
      y = sy(0);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const solid = solidGround(ctx, viewport);
    if (solid < 0) {
      const meadow = ctx.createRadialGradient(sx(960), sy(810), 0, sx(960), sy(810), z * 1600);
      meadow.addColorStop(0, grass[0]);
      meadow.addColorStop(0.52, grass[1]);
      meadow.addColorStop(0.78, grass[2]);
      meadow.addColorStop(1, grass[3]);
      ctx.fillStyle = meadow;
    } else ctx.fillStyle = zones[solid][0];
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(z, z);
    if (layers.camps) {
      for (let i = solid + 1; i < zones.length; i++) {
        const [color, p] = zones[i];
        fill(ctx, p, color);
        if (i === 0) continue;
        stroke(ctx, p, '#35232880', 3);
        stroke(ctx, p, '#fff2a14f', 1.2);
      }
      if (sx(1380) > 0 && sx(650) < w && sy(1040) > 0 && sy(260) < h) drawLawns(ctx);
      if (viewport.venue2026 && sx(1320) > 0 && sx(1090) < w && sy(358) > 0 && sy(258) < h) {
        fill(ctx, northLots, '#a497537d');
        stroke(ctx, northLanes, '#4d492ebe', 5.2);
        stroke(ctx, northLanes, '#b1a376', 4.35);
        stroke(ctx, northLanes, '#e3d4ac6b', 3.05);
        stroke(ctx, courtVerge, '#b1e35277', 8);
        stroke(ctx, courtVerge, '#f3d77e72', 3.1);
        if (z > 2.3) {
          ctx.save();
          ctx.setLineDash([0.75, 2.5]);
          stroke(ctx, northLanes, '#9980528a', 0.3);
          ctx.restore();
        }
      }
    }
    drawLakes(ctx, viewport);
    ctx.restore();
    const texture = this.textureFor(ctx);
    texture.setTransform(new DOMMatrix().translate(x, y).scale(clamp(z, 0.35, 1.8)));
    ctx.fillStyle = texture;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(z, z);
    if (layers.trees) {
      // Surveyed canopy remains the RF boundary at every zoom.
      if (viewport.canopy) {
        ctx.globalAlpha = 0.66;
        ctx.drawImage(viewport.canopy, LOW, LOW, W * 2, W * 2);
      }
      ctx.globalAlpha = 1;
      drawPines(ctx, this.pines(), viewport);
      if (viewport.venue2026) drawGivingGround(ctx, viewport);
    }
    if (layers.camps) {
      stroke(ctx, highway, '#4a452c', 23);
      stroke(ctx, highway, '#a19a58', 15);
      stroke(ctx, highway, '#443d2f', 5);
      stroke(ctx, road, '#e8dc9b78', 11);
      stroke(ctx, road, '#383f2d', 8);
      stroke(ctx, road, '#544f3a', 5);
      stroke(ctx, lanes, '#482d28ad', 5);
      stroke(ctx, lanes, '#f6cf83ac', 2.8);
      drawGuideArt(ctx, viewport);
      if (viewport.venue2026) drawGarden(ctx, viewport);
      drawFootways(ctx, z, false, viewport.venue2026 && viewport);
      if (z > 0.34) {
        ctx.globalAlpha = clamp(z * 0.3, 0.17, 0.45);
        drawTents(ctx, viewport);
        ctx.globalAlpha = 1;
      }
      for (const [i, [x, y]] of gates.entries()) {
        if (i === 0 && viewport.venue2026 && viewport.stageRoofs && layers.structures && z >= 0.85) continue;
        if (viewport.venue2026 && i < entries.length && z >= 5) continue;
        drawGate(ctx, x, y, viewport, i > 0 && i < entries.length);
      }
      // The structures layer owns the landmarks at every zoom.
      const roofs = viewport.stageRoofs && layers.structures;
      if (!roofs) {
        for (let i = 0; i < stages.length; i++) drawStage(ctx, i, viewport);
      }
    }
    ctx.restore();
    ctx.restore();
  }
}
