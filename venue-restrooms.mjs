import { M } from './map-scale.mjs';

// Each of the eleven blue restroom icons on the 960 x 1200 2026 venue
// guide denotes a service area. Register locally to the neighbouring stage,
// vendors and paths, on clear ground in the canopy grid. Neither the guide
// nor the off-season aerial gives stall counts or exact row orientations.
// One illustrative row per icon keeps people out of the portable cabins.
// No measured material loss is available, so these are not RF blockers.
const pitch = 1.16, standard = 17, wide = 1.68;
function bank(name, pixel, x, y, angle) {
  return { name, pixel, x, y, angle, kind: 'restrooms', width: standard * pitch + wide, depth: 1.72 };
}
export const restroomBanks = [
  bank('Sherwood Court west', [669, 169], 1158, 334, -62),
  bank('Wander Whirled south', [520, 254], 1116, 471, -90),
  bank('Silent Disco west', [507, 300], 1116, 549, -60),
  bank('Sherwood Court southeast', [733, 310], 1263, 485, 155),
  bank('Honeycomb east', [765, 382], 1331, 592, 53),
  bank('The Chapel south', [546, 496], 1197.75, 649, -60),
  bank('Ranch Arena north', [612, 607], 1209, 714, 157),
  bank('Ranch Arena northwest', [443, 658], 1101, 750, -82),
  bank('Venue entrance', [84, 986], 893, 947, -27),
  bank('Tripolee northwest', [148, 952], 921, 939, -26),
  bank('Tripolee south', [194, 1065], 931, 1033, 177),
];

// Reuse one set of cabin shapes, even at street zoom. +y faces the aisle.
// Build lazily so importing the placement data needs no browser globals.
let cabins;
function cabinPaths() {
  const tops = new Path2D(), doors = new Path2D(), trim = new Path2D();
  for (let i = 0; i <= standard; i++) {
    const x = i * pitch, width = i === standard ? wide : pitch;
    const y = i === standard ? 0.07 : 0.29;
    tops.rect(x + 0.06, y, width - 0.12, 1.32 - y);
    doors.rect(x + 0.07, 1.32, width - 0.14, 0.33);
    trim.rect(x + 0.17, y + 0.11, width - 0.34, 0.1);
    trim.rect(x + width - 0.28, 1.42, 0.14, 0.07);
  }
  return [['#b0e4e9', tops], ['#2994b6', doors], ['#fff9dd', trim]];
}
export function drawRestrooms(g, { sx, sy, z, w, h }) {
  if (z < 1) return;
  for (const bank of restroomBanks) {
    const { x, y, width, depth, angle } = bank;
    const r = z * Math.hypot(width, depth) / (2 * M);
    if (sx(x) < -r || sx(x) > w + r || sy(y) < -r || sy(y) > h + r) continue;
    g.save();
    g.translate(x, y);
    g.rotate(angle * Math.PI / 180);
    g.scale(1 / M, 1 / M);
    g.translate(-width / 2, -depth / 2);
    g.fillStyle = '#113846';
    g.fillRect(0, 0, width, depth);
    if (z < 3) {
      g.fillStyle = '#5ec6e5';
      g.fillRect(0, 0, width, 1);
    } else {
      cabins ??= cabinPaths();
      for (const [color, shape] of cabins) {
        g.fillStyle = color;
        g.fill(shape);
      }
    }
    g.restore();
  }
}

// The blue two-person symbol matches the venue guide. At close range
// position it alongside the stalls so the row itself stays visible.
let figures;
export function drawRestroomLabels(g, { sx, sy, z, free, reserve }) {
  if (z < 0.85 || z >= 11) return;
  const r = Math.min(11, 7.5 + z);
  g.save();
  g.globalAlpha *= Math.min(1, (z - 0.85) * 4, 11 - z);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 10px Manrope, sans-serif';
  const labelWidth = z >= 3 ? g.measureText('RESTROOMS').width / 2 + 2 : 0;
  for (const bank of restroomBanks) {
    const x = sx(bank.x), y = sy(bank.y), a = bank.angle * Math.PI / 180;
    const offset = z < 2 ? 0 : r + 3 + z;
    const dx = -Math.sin(a) * offset, dy = Math.cos(a) * offset;
    const side = free(x + dx, y + dy, r, r) ? 1 : -1;
    const u = x + dx * side, v = y + dy * side;
    if (side < 0 && (!offset || !free(u, v, r, r))) continue;
    reserve(u, v, r, r);
    g.save();
    g.translate(u, v);
    g.scale(r / 10, r / 10);
    g.beginPath();
    g.arc(0, 0, 10, 0, 2 * Math.PI);
    g.fillStyle = '#147d9e';
    g.strokeStyle = '#102a2b';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    figures ??= new Path2D(
      'M-5 -2H-1V2H-2V6H-4V2H-5Z M3 -2L6 3H4V6H2V3H0Z' +
      'M-4.6 -4.5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0' +
      'M1.4 -4.5a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0',
    );
    g.fillStyle = '#fffde2';
    g.fill(figures);
    g.restore();
    if (!labelWidth) continue;
    const lx = u + (dx * side < 0 ? -1 : 1) * (r + 4 + labelWidth);
    if (!free(lx, v, labelWidth, 7)) continue;
    reserve(lx, v, labelWidth, 7);
    g.lineWidth = 3;
    g.strokeStyle = '#102a2b';
    g.fillStyle = '#dbfaff';
    g.strokeText('RESTROOMS', lx, v);
    g.fillText('RESTROOMS', lx, v);
  }
  g.restore();
}
