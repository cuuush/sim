// Original festival-style cartography, hand aligned to the orthophoto.
// These outlines and landmarks are decorative. Only scene.mjs controls where
// people are placed, and the RF model always uses the measured site grid.
import { camps, clamp, LOW, random, stages, W } from './scene.mjs';
import { traceFootways, entries, venueGates, avenueWidth, trailWidth } from './footways.mjs';

const ink = '#172923';
const path = (d) => new Path2D(d);

// Broad zones follow the 2025 guide's colors. Lane centerlines below divide
// contiguous sections. Full resolution paths stay crisp through pinch zoom.
const zones = [
  [
    '#89ad32',
    'M670 974L863 973Q903 968 941 924L1055 842L1089 744L1095 524L1112 267L1325 268L1350 532L1340 739Q1322 790 1250 816L1111 847L1068 917L1060 1030L680 1030Z',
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

const road = path(
  'M848 -900L869 258Q871 282 885 329L991 627Q1014 663 1014 782L1018 861Q1021 906 1067 1008L1203 1310Q1224 1349 1243 1371L1910 2334' +
    'M869 259L1493 260Q1517 262 1520 299L1524 326Q1525 340 1549 342L2100 355' +
    'M157 755L1014 785M347 1299L1187 1319L1221 1335L1326 1336Q1343 1333 1380 1303L1504 1287' +
    'M1618 344L1622 810L1648 2117M1368 795L2134 817',
);
const highway = path('M241 -900Q113 -40 63 407Q-4 927 367 1350L1249 2390');
const lanes = path(
  'M285 756L289 951L683 968L882 974M551 518L562 768L563 964L555 1282L559 1300' +
    'M685 777L685 1189M438 959L446 1187L1130 1198M187 1024L449 1039L879 1047L1079 1046' +
    'M880 973L880 1306M357 1185L445 1187M1245 258L1233 319M1358 643L1614 654M1348 342L1359 798',
);
const avenues = new Path2D();
const trails = new Path2D();
traceFootways(avenues, trails);

export function drawFootways(ctx, z, aerial = false, gates) {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // Keep the aerial readable at street zoom. On the festival map use
  // a continuous grass wash, with a wider apron around the main aisle.
  const main = aerial ? Math.min(6, 5 / z) : avenueWidth;
  const forest = aerial ? Math.min(4, 3 / z) : trailWidth;
  const edge = Math.min(1.6, 1.8 / z);
  if (!aerial) stroke(ctx, avenues, '#d4e87740', main + 7);
  stroke(ctx, avenues, '#26341977', main + edge);
  stroke(ctx, trails, '#26341977', forest + edge);
  stroke(ctx, avenues, aerial ? '#ffe6ab96' : '#c4d675', main);
  stroke(ctx, trails, aerial ? '#ffe6ab96' : '#c4d675', forest);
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
  [770, 1001, 'MAIN STREET', 0.54, 3.4, 150],
  [780, 1556, 'LUCKY LAKE', 0, 5, 175],
  [1312, 985, 'WILDWOOD LAKE', 0.38, 5, 179],
  [1209, 658, 'SHERWOOD\nFOREST', 0.3, 3.5, 158],
  [905, 954, 'GA ENTRY', 1.3, 9, 43],
  [1334, 495, 'GOOD LIFE · SHERWOOD', 1.5, 9, 71],
  [1339, 611, 'GOOD LIFE · HONEYCOMB', 1.5, 9, 74],
  [1343, 752, 'GOOD LIFE · RANCH', 1.5, 9, 60],
  [1200, 1390, 'SOUTH\nENTRANCE', 0.45, 4, 116],
  [1640, 842, 'GOOD LIFE\nENTRANCE', 0.68, 4, 106],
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
    im.data[i + 2] = bright ? 139 : 40;
    im.data[i + 3] = Math.floor(32 * rng() ** 2);
  }
  ctx.putImageData(im, 0, 0);
  for (let i = 0; i < 2400; i++) {
    const x = rng() * 512,
      y = rng() * 512,
      r = 2 + 27 * rng();
    const color = rng() < 0.5 ? '#131c39' : '#ffe381';
    const wash = ctx.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, color + '0c');
    wash.addColorStop(1, color + '00');
    ctx.fillStyle = wash;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return ctx.canvas;
}

// Four evergreen plates, lit from the northwest. Heights and sites are
// sampled from LiDAR. Symbols represent groves rather than individual trees.
function pine(i) {
  const ctx = canvas(96);
  ctx.scale(3, 3);
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#17341661';
  ctx.beginPath();
  ctx.ellipse(16, 23, 15, 10, -0.62, 0, Math.PI * 2);
  ctx.fill();
  fill(ctx, path('M12 30L21 24L20 28L31 30L23 31Z'), '#18251595');
  const trunk = path('M11 30L12 15L13 30Z');
  stroke(ctx, trunk, '#222a1a', 1.4);
  fill(ctx, trunk, '#d5a15a');
  const colors = ['#54843f', '#3f7e57', '#83a445', '#659746'];
  for (let n = 0; n < 4; n++) {
    const r = 7 - n * 1.3,
      y = 24 - n * 5;
    const edge = path(
      'M12 ' +
        (y - r * 1.8 - 2) +
        'l' +
        -r +
        ' ' +
        r * 2 +
        'l2 -0.7l-2 2q' +
        r +
        ' 2 ' +
        r * 2 +
        ' 0l-2 -2l2 .7Z',
    );
    stroke(ctx, edge, '#142d20', 1.8);
    fill(ctx, edge, colors[i]);
    fill(
      ctx,
      path('M12 ' + (y - r * 1.8 - 2) + 'l' + r + ' ' + r * 2 + 'l-2 -.7l2 2l' + -r + ' .3Z'),
      '#184936c5',
    );
    stroke(ctx, path('M' + (12 - r + 1) + ' ' + y + 'l' + r * 0.66 + ' ' + -r * 1.4), '#eaf392', 0.75);
  }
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
  return { overview: ctx.canvas, rows };
}

// Reuse four pine stamps on visible rows. The zoomed symbols keep the
// registered anchors while leaving room for the paths and radios above.
function drawPines(ctx, trees, { w, h, sx, sy, z }) {
  if (z <= 1.1) {
    ctx.drawImage(trees.overview, LOW, LOW);
    return;
  }
  const scale = Math.max(0.43, 1 / (1 + (z - 1.1) * 0.4));
  const margin = 48 * z;
  for (const { row, y } of trees.rows) {
    const py = sy(y);
    if (py < -margin) continue;
    if (py > h + margin) break;
    for (const tree of row) {
      const px = sx(tree.x);
      if (px < -margin) continue;
      if (px > w + margin) break;
      const size = tree.size * scale;
      ctx.drawImage(tree.image, tree.x - size * 0.375, tree.y - size * 0.92, size, size);
    }
  }
}

const ripple = path('M-6 0q3 3 6 0q3 3 6 0');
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
function drawLakes(ctx, { sx, sy, w, h }) {
  // Conservative bounds include the stroked shoreline and the creature.
  const nearby = (l, t, r, b) => sx(r) >= 0 && sx(l) <= w && sy(b) >= 0 && sy(t) <= h;
  if (!nearby(580, 1340, 930, 1680) && !nearby(1180, 820, 1460, 1070) && !nearby(1070, -190, 1310, 190))
    return;
  for (const p of lakes) {
    stroke(ctx, p, '#eff4a170', 10);
    stroke(ctx, p, '#20381f', 6);
    fill(ctx, p, '#1e8290');
    ctx.save();
    ctx.clip(p);
    stroke(ctx, p, '#58c9ba', 14);
    stroke(ctx, p, '#b6f1c7', 3);
    ctx.restore();
  }
  ctx.save();
  ctx.clip(water);
  fill(ctx, water, '#13376277');
  stroke(ctx, waterMarks, '#8ee3ec73', 1.6);
  ctx.restore();
  // A little lake resident behind Ranch Arena.
  ctx.save();
  ctx.translate(1326, 939);
  const creature = path(
    'M-26 12Q-30 -2 -39 3Q-33 -8 -24 -3Q-15 -10 -8 1C5 14 -5 -31 9 -35C24 -44 33 -25 29 -23Q26 -18 10 -23C3 -14 22 9 7 12Q-7 17 -26 12Z',
  );
  stroke(ctx, creature, '#092c47', 4);
  fill(ctx, creature, '#b7e6da');
  stroke(ctx, path('M-34 13Q-20 8 -10 13Q0 16 12 12T31 14M-23 21Q-10 19 1 22'), '#81cec1', 2.4);
  fill(ctx, path('M15 -31a2.6 2.6 0 1 0 .1 0'), '#082c38');
  ctx.restore();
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

const gateFrame = path('M-15 9V-8L0 -14L15 -8V9M-15 -4H15');
const gateFlags = path('M-16 -10L-16 -21L-27 -16ZM16 -10L16 -21L27 -16Z');
function drawGate(ctx, x, y, { sx, sy, w, h, z }) {
  const size = clamp(0.53 / z, 0.7, 1.4);
  const radius = 30 * size * z;
  if (sx(x) < -radius || sy(y) < -radius || sx(x) > w + radius || sy(y) > h + radius) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  stroke(ctx, gateFrame, ink, 7);
  stroke(ctx, gateFrame, '#fcda84', 3.5);
  stroke(ctx, gateFlags, ink, 3);
  fill(ctx, gateFlags, '#ed5b46');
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
    const pitches = name !== 'Maplewoods' && name !== 'Effortless' && name !== 'Sherwood Tent Only';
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
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const visible = (x, y) => sx(x) > -100 && sx(x) < w + 100 && sy(y) > -100 && sy(y) < h + 100;
  for (const [x, y, name, min, max, width] of names) {
    if (skip?.has(name)) continue;
    if (z < min || z > max || !visible(x, y)) continue;
    const chars = Math.max(...name.split('\n').map((s) => s.length));
    const size = clamp((width * z) / (chars * 0.76), z < 0.3 ? 8.6 : 9.7, 15);
    ctx.save();
    ctx.translate(sx(x), sy(y));
    const type = name.includes('LAKE') ? '#d1f7ff' : name.includes('ENTRANCE') ? '#ffdf86' : '#f2ffb3';
    label(ctx, name, size, type, '#142414f2');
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
  if (z < 0.48 || z > 7) return;
  for (const [i, [x, y, angle, name]] of roadNames.entries()) {
    if (!visible(x, y) || (i > 5 && z < 0.95)) continue;
    ctx.save();
    ctx.translate(sx(x), sy(y));
    ctx.rotate(angle);
    label(ctx, name.toUpperCase(), clamp(10 * z, 8.7, 13), '#f8ead3', '#232619');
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
    this.forest = forest(site);
    this.paper = paper();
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
      meadow.addColorStop(0, '#859d27');
      meadow.addColorStop(0.52, '#688728');
      meadow.addColorStop(0.78, '#405f2b');
      meadow.addColorStop(1, '#25462e');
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
        stroke(ctx, p, '#35232880', 3);
        stroke(ctx, p, '#fff2a14f', 1.2);
      }
    }
    drawLakes(ctx, viewport);
    ctx.restore();
    this.texture ??= ctx.createPattern(this.paper, 'repeat');
    const texture = this.texture;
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
      ctx.globalAlpha = clamp(1.18 - z * 0.14, 0.64, 1);
      drawPines(ctx, this.forest, viewport);
      ctx.globalAlpha = 1;
    }
    if (layers.camps) {
      stroke(ctx, highway, '#4a452c', 23);
      stroke(ctx, highway, '#a19a58', 15);
      stroke(ctx, highway, '#443d2f', 5);
      stroke(ctx, road, '#dbcb813f', 13);
      stroke(ctx, road, '#27251f', 8);
      stroke(ctx, lanes, '#482d28ad', 5);
      stroke(ctx, lanes, '#f6cf83ac', 2.8);
      drawFootways(ctx, z, false, viewport.venue2026 && viewport);
      if (z > 0.34) {
        ctx.globalAlpha = clamp(z * 0.3, 0.17, 0.45);
        drawTents(ctx, viewport);
        ctx.globalAlpha = 1;
      }
      for (const [i, [x, y]] of gates.entries()) {
        if (viewport.venue2026 && i < entries.length && z >= 1.55) continue;
        drawGate(ctx, x, y, viewport);
      }
      // At street zoom the rotated production roof replaces the guide icon.
      const roofs = viewport.stageRoofs && layers.structures;
      if (z < 1.6 || !roofs) {
        ctx.globalAlpha = roofs ? clamp((1.6 - z) * 2, 0, 1) : 1;
        for (let i = 0; i < stages.length; i++) drawStage(ctx, i, viewport);
      }
    }
    ctx.restore();
    ctx.restore();
  }
}
