// See STRUCTURES.md for registration, sources and uncertainty. Positions
// are centers in the same 1.5 m map units as scene.mjs. Dimensions and
// heights are meters. Angles are clockwise from east along the width.
import { M } from './map-scale.mjs';

const roof = (kind) => (name, x, y, width, depth, angle, height) => ({
  name,
  kind,
  x,
  y,
  width,
  depth,
  angle,
  height,
});
const building = roof('building');
const stage = roof('stage');
const vendor = roof('vendor');
const tent = roof('tent');
const food = roof('food');
const truck = roof('truck');

// The local +depth edge faces customers. Put a separate 7.6 × 2.5 m
// box truck behind some rows, leaving a 2.4 m service gap. The shift
// along the row and setback are in meters. These are scenario positions.
function supplied(row, shift = 0) {
  const a = (row.angle * Math.PI) / 180;
  const back = row.depth / 2 + 2.4 + 1.25;
  return [
    row,
    truck(
      row.name + ' · service truck',
      row.x + (shift * Math.cos(a) + back * Math.sin(a)) / M,
      row.y + (shift * Math.sin(a) - back * Math.cos(a)) / M,
      7.6, 2.5, row.angle, 3.6,
    ),
  ];
}

// Anchor one row at each vendor or food symbol. The guide pixels identify
// the source icon, not a global affine transform of the illustrated map.
// Keep all eight canopies adjacent. Retail fronts are 10 ft, food 12 ft.
// Each footprint participates in the RF grid and in the zoomed drawing.
const count = 8;
const feet = 0.3048;
function market(kind, name, guide, pixel, x, y, angle, serviceShift) {
  const pitch = (kind === 'vendor' ? 10 : 12) * feet;
  const row = { ...roof(kind)(name, x, y, count * pitch, 20 * feet, angle, kind === 'vendor' ? 3 : 3.4),
    guide, pixel, count };
  const a = (angle * Math.PI) / 180;
  const booths = Array.from({ length: count }, (_, i) => {
    const delta = ((i - (count - 1) / 2) * pitch) / M;
    return {
      ...roof(kind)(name + ' · booth ' + (i + 1),
        x + delta * Math.cos(a), y + delta * Math.sin(a), pitch, row.depth, angle, row.height),
      row, booth: i + 1,
    };
  });
  if (serviceShift != null) booths.push(supplied(row, serviceShift)[1]);
  return booths;
}

const venue = 'venue', camp = 'camp';

export const legacyStructures = [
  // Likely permanent roofs from NAIP. Use separate wings and leave
  // courtyards, lanes, the pool and the horse arena itself open.
  building('Back 40 · main roof', 1440, 1169, 38, 24, -20, 5),
  building('Back 40 · pool wing', 1481, 1144, 28, 14, -46, 5),
  building('Back 40 · south hall', 1420, 1207, 21, 17, 85, 4),
  building('South of Ranch · lakeside roof', 1139, 872, 24, 11, 0, 6),
  building('Water Road · blue roof south', 1056, 920, 27, 10, 73, 4),
  building('Water Road · blue roof north', 1071, 907, 18, 8, 70, 4),
  building('Water Road · east field', 1128, 1077, 16, 13, 76, 5),
  building('Water Road · Clay junction', 1042, 756, 21, 8, 82, 5),
  building('Water Road · forest edge', 1040, 629, 21, 9, -4, 4),
  building('Horse arena · northeast roof', 989, 863, 20, 17, -3, 4),
  building('Horse arena · south roof', 939, 939, 23, 11, -18, 4),
  building('Horse arena · gatehouse', 928, 969, 10, 9, 40, 7),
  building('Cleveland Road · west roof', 1101, 286, 18, 8, 85, 5),
  building('Cleveland Road · east roof', 1326, 280, 16, 8, 0, 4),
  building('Sherwood Court · north outbuilding', 1297, 300, 10, 8, 0, 4),
  building('Sherwood Court · white roof', 1322, 316, 20, 10, 0, 4),
  building('Clay Road · long roof', 482, 802, 30, 12, 0, 6),
  building('Clay Road · south wing', 474, 814, 17, 7, 88, 5),
  building('Clay Road · east shed', 506, 807, 17, 7, 0, 4),
  building('Clay Road · Maple Street side', 543, 806, 13, 8, 0, 4),
  building('North of Lucky Lake · roof', 598, 1337, 30, 11, -33, 4),

  // The narrow bleacher strips look open from above. Treat them like
  // light covers, separate from the nearby enclosed roof estimates.
  tent('Horse arena · northwest stand', 916, 884, 22, 7, 87, 3),
  tent('Horse arena · southwest stand', 918, 908, 34, 5, 87, 3),
  tent('Horse arena · northeast stand', 957, 881, 24, 5, 87, 3),
  tent('Horse arena · southeast stand', 958, 906, 34, 5, 87, 3),

  // 2026 production cores sit behind the audience-facing stage fronts.
  // Exclude open truss wings, speaker towers and the surrounding crowds.
  stage('Ranch Arena', 1255, 775, 38, 20, 80, 11),
  stage('Sherwood Court', 1243, 312, 36, 19, 28, 11),
  stage('Tripolee', 1048, 1018, 38, 19, -63, 10),
  stage('Center Stage · Wander Whirled', 1123, 309, 20, 13, 0, 7),
  stage('The Observatory', 1253, 545, 15, 10, 7, 6),
  stage('Honeycomb', 1305, 594, 12, 8, 18, 5),
  stage('Grand Artique Trading Post', 1170, 562, 14, 8, -8, 5),
  stage('Good Life Stage', 1350, 706, 18, 11, 86, 6),

  // Main Street. North and south strips leave a continuous walkable aisle.
  vendor('Main Street · west store', 695, 980, 12, 6, 1, 3),
  ...market('food', 'Main Street · north food west', camp, [583, 977], 722, 982, 1, -4),
  tent('Main Street · salon', 744, 982, 9, 6, 1, 3),
  tent('Main Street · brand 1', 763, 982, 13, 8, 1, 4),
  ...market('food', 'Main Street · north food east', camp, [631, 979], 790, 983, 1, 3),
  vendor('Main Street · merchandise', 811, 983, 15, 6, 1, 3),
  tent('Main Street · brand 2', 830, 984, 11, 7, 1, 4),
  tent('Main Street · Brainery', 746, 1009, 18, 10, 1, 4),
  ...market('vendor', 'Main Street · south market west', camp, [572, 1016], 710, 1021, 181, 5),
  ...market('vendor', 'Main Street · south market east', camp, [648, 1018], 802, 1023, 181, -3),
  tent('Main Street · brand 3', 842, 1024, 13, 8, 1, 4),
  tent('GA gate · medical', 863, 964, 9, 6, -10, 3),
  vendor('GA gate · lockers', 885, 963, 11, 5, -20, 3),
  tent('GA gate · box office', 915, 1018, 10, 6, 0, 3),

  // Tripolee to Ranch. Follow the two edges of the diagonal concourse.
  vendor('Tripolee · west bar', 932, 950, 12, 5, -29, 3),
  tent('Tripolee · brands 4 and 5', 951, 941, 10, 6, -29, 4),
  ...market('food', 'Tripolee · food', venue, [209, 928], 962, 928, -31, 2),
  tent('Tripolee · medical', 974, 918, 8, 6, -37, 3),
  tent('Tripolee · brands 6 to 8', 983, 911, 18, 7, -41, 4),
  vendor('Tripolee · north bar', 1011, 929, 12, 5, -41, 3),
  vendor('Tripolee · east bar', 1034, 941, 10, 5, 45, 3),
  vendor('Tripolee · south bar', 949, 1035, 12, 5, 180, 3),
  ...market('vendor', 'Ranch approach · lower market', venue, [314, 874], 1030, 876, -40, 0),
  vendor('Ranch approach · west bar', 1047, 853, 12, 5, -40, 3),
  ...market('vendor', 'Ranch approach · upper market', venue, [379, 788], 1061, 838, -40),
  ...supplied(vendor('Ranch · merchandise', 1075, 805, 18, 8, -25, 4), -3),
  tent('Ranch · medical', 1112, 792, 9, 6, -21, 3),
  tent('Ranch · brands 9 and 10', 1105, 844, 14, 7, -22, 4),
  ...market('vendor', 'Ranch · south market', venue, [448, 784], 1122, 836, 161, 0),
  tent('Ranch · brands 11 to 13', 1167, 837, 18, 7, -12, 4),
  ...market('food', 'Ranch · south food', venue, [484, 752], 1146, 830, 166, 1),
  vendor('Ranch · south bar', 1185, 837, 13, 5, 171, 3),
  vendor('Ranch · north bar', 1166, 738, 15, 5, -15, 3),

  // Forest clearings and both sides of Sherwood Court.
  vendor('Ranch north · general store', 1126, 742, 10, 6, -31, 3),
  tent('Ranch north · brand 14', 1144, 721, 12, 7, -28, 3),
  food('Gingerbread Haus', 1099, 708, 12, 8, -10, 4),
  vendor('Forest south · lockers', 1131, 693, 10, 5, -15, 3),
  ...market('food', 'Forest south · food', venue, [533, 584], 1150, 710, 165),
  vendor('Forest south · bar', 1180, 701, 13, 5, 165, 3),
  tent('Uplift Lounge', 1155, 681, 13, 9, -14, 4),
  tent('Forest · medical', 1196, 631, 9, 6, -10, 3),
  tent('The Chapel', 1165, 621, 15, 8, -14, 5),
  tent('Silent Disco · equipment', 1166, 538, 10, 6, -7, 3),
  tent('Wander Whirled · medical', 1109, 455, 8, 6, 0, 3),
  ...market('food', 'Wander Whirled · food', venue, [503, 230], 1117, 420, -92, 2),
  vendor('Wander Whirled · bar', 1139, 434, 13, 5, 22, 3),
  vendor('Sherwood Court · southwest bar', 1155, 470, 13, 5, 19, 3),
  ...market('vendor', 'Sherwood Court · southwest market', venue, [599, 252], 1159, 490, 167),
  ...market('food', 'Sherwood Court · south food', venue, [639, 268], 1204.5, 505, 179, 2),
  ...market('vendor', 'Sherwood Court · south market', venue, [650, 248], 1241, 463, -5),
  vendor('Sherwood Court · west bar', 1144, 373, 14, 5, -70, 3),
  tent('Sherwood Court · brand 15', 1151, 346, 10, 6, -62, 4),
  vendor('Sherwood Court · east bar', 1292, 377, 15, 5, 82, 3),
  vendor('Sherwood Court · east store', 1294, 408, 10, 6, 83, 3),
  ...market('food', 'Sherwood Court · east food', venue, [752, 273], 1282, 441, 83, -2),

  // Good Life Village and camp service points. Each pod represents one
  // short service core. The entire camping plot remains permeable.
  tent('Good Life · Sherwood pod', 1364, 401, 12, 6, 88, 3),
  tent('Good Life · Cleveland pod', 1450, 338, 12, 6, 0, 3),
  tent('Good Life · village north pod', 1373, 576, 12, 6, 88, 3),
  vendor('Good Life · general store', 1374, 602, 11, 6, 88, 3),
  tent('Good Life · medical', 1375, 635, 9, 6, 88, 3),
  ...market('food', 'Good Life · food', camp, [1125, 703], 1375, 657, 88, 1),
  ...supplied(food('Good Life · Woodland Kitchen & Bar', 1368, 688, 17, 8, 87, 4), -3),
  ...market('vendor', 'Good Life · village market', camp, [1147, 707], 1374, 709, 86),
  tent('Good Life · Electric Avenue pod', 1372, 761, 12, 6, 88, 3),
  tent('Good Life · village east pod', 1602, 605, 12, 6, 88, 3),
  tent('Good Life · RV pod', 1654, 703, 12, 6, 88, 3),
  tent('Higher Love · Deer pod', 699, 585, 13, 6, 1, 3),
  ...supplied(vendor('Higher Love · store', 714, 585, 9, 5, 1, 3)),
  tent('Higher Love · medical', 686, 585, 9, 6, 1, 3),
  tent('Forest Lane · Bear pod', 435, 949, 13, 6, 2, 3),
  vendor('Forest Lane · store', 420, 948, 9, 5, 2, 3),
  ...supplied(food('Behind the Barn Concessions', 537, 751, 13, 6, 1, 3.4)),
  tent('Air Strip Avenue · Tiger pod', 537, 1195, 13, 6, 2, 3),
  vendor('Air Strip Avenue · store', 551, 1196, 9, 5, 2, 3),
  tent('Golden Road · Lion pod', 896, 1200, 13, 6, 1, 3),
  ...supplied(vendor('Golden Road · store', 911, 1200, 9, 5, 181, 3)),
  tent('Lucky Lake · service pod', 954, 1416, 13, 6, 87, 3),
  tent('Lucky Lake · medical', 953, 1402, 9, 6, 87, 3),
];

// Keep the original indices for published studies. Extend the shop fronts
// between guide icons, leaving breaks for access and the Brainery.
function arcade(name, left, right, north, y) {
  return vendor('Main Street · ' + name, (left + right) / 2, y, (right - left) * M, 6.1,
    north ? 1 : 181, 3);
}

// Approximate loading apron behind each main stage. Neither the trucks
// nor their precise positions can be inferred from the public guide.
const mainStages = legacyStructures.filter(s => s.kind === 'stage').slice(0, 3);
function backstage(s) {
  const angle = s.angle + (s.name === 'Tripolee' ? 180 : 0);
  const a = angle * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  function behind(along, back) {
    return [s.x + (along * cos + back * sin) / M, s.y + (along * sin - back * cos) / M];
  }
  return [
    tent(s.name + ' · production', ...behind(-10, 18), 13, 7, angle, 4),
    truck(s.name + ' · loading 1', ...behind(6, 19), 7.6, 2.5, angle - 90, 3.6),
    truck(s.name + ' · loading 2', ...behind(11, 19), 7.6, 2.5, angle - 90, 3.6),
  ];
}
export const structures = [
  ...legacyStructures,
  arcade('storefronts', 699.4, 711.8, true, 981),
  arcade('northwest arcade', 732.05, 740.7, true, 982),
  arcade('salon arcade', 747.3, 758.4, true, 982),
  arcade('north arcade', 767.7, 779.9, true, 982.5),
  arcade('merchandise arcade', 800.1, 805.7, true, 983),
  arcade('northeast arcade', 816.3, 826, true, 983.5),
  arcade('southwest arcade', 718.5, 741, false, 1021.4),
  arcade('south arcade', 741.4, 762, false, 1021.8),
  arcade('south central arcade', 766.5, 793.5, false, 1022.4),
  arcade('southeast arcade', 810.5, 837.3, false, 1023.5),
  ...mainStages.flatMap(backstage),
];

// All finer details stay inside the RF footprint. They illustrate a type
// of structure without adding extra obstacles to the propagation model.
const colors = {
  building: '#a8bed8aa',
  stage: '#d1726ec9',
  vendor: '#f9c370dc',
  food: '#ff925ee8',
  truck: '#f4f5eef2',
  tent: '#f2ebc89e',
};
function layer(batch, color) {
  if (!batch.has(color)) batch.set(color, new Path2D());
  return batch.get(color);
}

// Local coordinates run from the back left corner in meters. Stamp the
// geometry once per zoom band and batch all booths of each color together.
function paint(s, batch, level) {
  const { kind, width: w, depth: d } = s;
  // The footprint is unchanged by a half turn. Aim the fascia at the
  // audience for the two stages whose local +depth side faces backstage.
  const reverse = s.name === 'Tripolee' || s.name === 'Good Life Stage';
  const a = ((s.angle + (reverse ? 180 : 0)) * Math.PI) / 180;
  const c = Math.cos(a) / M, t = Math.sin(a) / M;
  const x = s.x - (w * c - d * t) / 2;
  const y = s.y - (w * t + d * c) / 2;
  function polygon(color, ...points) {
    const path = layer(batch, color);
    for (let i = 0; i < points.length; i += 2) {
      const u = points[i], v = points[i + 1];
      const px = x + u * c - v * t, py = y + u * t + v * c;
      if (i) path.lineTo(px, py);
      else path.moveTo(px, py);
    }
    path.closePath();
  }
  const box = (color, u, v, width, depth) =>
    polygon(color, u, v, u + width, v, u + width, v + depth, u, v + depth);
  function disc(color, u, v, radius) {
    const path = layer(batch, color);
    const px = x + u * c - v * t, py = y + u * t + v * c;
    path.moveTo(px + radius / M, py);
    path.arc(px, py, radius / M, 0, Math.PI * 2);
    path.closePath();
  }
  if (!level) return box(colors[kind], 0, 0, w, d);

  if (kind === 'stage') {
    const ranch = s.name === 'Ranch Arena';
    const sherwood = s.name === 'Sherwood Court';
    const shell = ranch ? '#ac4235' : sherwood ? '#70467d' : '#287985';
    const accent = ranch ? '#ffbc67' : sherwood ? '#eac0ff' : '#74f6dc';
    const top = sherwood ? 0.18 : 0.13;
    if (level === 1) {
      // Central production deck, screen wings and a folded roof. The
      // apron is inside the RF footprint, ahead of the equipment.
      box('#192635', 0, 0, w, d);
      box('#45414e', w * 0.18, 0, w * 0.64, d * 0.94);
      polygon(shell, w * 0.16, d * top, w * 0.5, 0, w * 0.84, d * top,
        w * 0.88, d * 0.76, w * 0.5, d * 0.83, w * 0.12, d * 0.76);
      polygon('#fef0cf51', w * 0.16, d * top, w * 0.5, 0, w * 0.5, d * 0.83, w * 0.12, d * 0.76);
      for (const u of [w * 0.025, w * 0.875]) {
        box(shell, u, d * 0.18, w * 0.1, d * 0.57);
        box(accent, u, d * 0.76, w * 0.1, d * 0.065);
      }
      box(accent, w * 0.19, d * 0.84, w * 0.62, d * 0.036);
    } else {
      const beams = sherwood ? 7 : ranch ? 5 : 4;
      for (let i = 0; i < beams; i++) {
        const u = (i + 0.5) / beams - 0.5;
        polygon('#fbf7d477', w * (0.5 + u * 0.62), d * 0.16, w * (0.5 + u * 0.62) + 0.13, d * 0.16,
          w * (0.5 + u * 0.73) + 0.13, d * 0.76, w * (0.5 + u * 0.73), d * 0.76);
      }
      for (let i = 0; i < 10; i++) disc('#fffbd2', w * (0.23 + 0.06 * i), d * 0.92, Math.min(d * 0.02, 0.22));
      for (const u of [w * 0.025, w * 0.875]) {
        for (let j = 0; j < 3; j++) box('#080d1a', u, d * (0.4 + j * 0.11), w * 0.1, d * 0.09);
      }
    }
  } else if (kind === 'truck') {
    if (level === 1) {
      // Cargo body, narrower cab and a wraparound windshield facing +width.
      box('#425464', 5.3, 0, w - 5.3, d);
      box('#ebf0ea', 5.5, 0.16, 1.95, d - 0.32);
      polygon('#294458', 6.43, 0.17, 6.97, 0.41, 6.97, d - 0.41, 6.43, d - 0.17);
      box('#b5c6c9', 0.12, d - 0.26, 5.18, 0.26);
    } else {
      box('#d2e0df', 0.12, 0.12, 5.05, 0.13);
      box('#90b4b8', 6.82, 0.49, 0.08, d - 0.98);
      for (const v of [0, d - 0.15]) {
        box('#283238', 1.06, v, 0.78, 0.15);
        box('#283238', 6.1, v, 0.68, 0.15);
      }
      for (const v of [0.27, d - 0.54]) {
        box('#b44136', 0, v, 0.17, 0.27);
        box('#ffd977', w - 0.19, v, 0.15, 0.27);
      }
      box('#84999e', 3.56, 0.55, 1.23, 1.4);
      box('#d9e4e2', 3.6, 0.59, 1.09, 1.23);
      for (let i = 0; i < 4; i++) box('#81969b', 3.78, 0.76 + i * 0.24, 0.72, 0.1);
    }
  } else if (kind === 'food' || kind === 'vendor') {
    const kitchen = kind === 'food';
    const n = s.row ? 1 : Math.max(1, Math.round(w / 4.2));
    const bay = w / n;
    for (let i = 0; i < n; i++) {
      const left = i * bay;
      if (level === 1) {
        // Draw adjacent fabric panels without overlaps so batching by
        // color preserves the stripe order for both types of stall.
        const variation = (s.booth ?? i) % 3;
        const stripe = kitchen ? ['#b84131', '#cb622f', '#b54752'][variation]
          : ['#226e70', '#237c7f', '#275973'][variation];
        const panel = (bay - 0.2) / 7;
        box('#532f2f7a', left, 0, 0.16, d);
        box('#5b403982', left + 0.08, d * 0.68, bay - 0.16, d * 0.12);
        box(stripe, left + 0.1, d * 0.35, bay - 0.2, d * 0.37);
        polygon('#fff5cb55', left + 0.1, d * 0.35, left + bay - 0.1, d * 0.35,
          left + bay * 0.5, d * 0.53, left + 0.1, d * 0.72);
        for (let j = 1; j < 7; j += 2)
          box('#fff1ca', left + 0.1 + j * panel, d * 0.59, panel, d * 0.13);
      } else {
        box('#ffedd078', left + 0.1, d * 0.35, bay - 0.2, d * 0.08);
        box('#54272b49', left + 0.1, d * 0.64, bay - 0.2, d * 0.08);
        // Display tables at the front, steel counters and griddles at the back.
        box('#583e35', left + bay * 0.11, d * 0.82, bay * 0.78, d * 0.15);
        box(kitchen ? '#dde9e5' : '#ffe3a6', left + bay * 0.11, d * 0.8, bay * 0.78, d * 0.12);
        if (kitchen) {
          box('#365463', left + bay * 0.17, d * 0.82, 0.4, 0.33);
          for (let j = 0; j < 3; j++) disc('#ae5736', left + bay * 0.68 + 0.23 * j, d * 0.86, 0.09);
          box('#8c9b9c', left + 0.22, 0.3, bay - 0.44, 1.35);
          box('#e0e8e6', left + 0.22, 0.3, bay - 0.52, 1.19);
          box('#45474a', left + 0.32, 0.4, bay * 0.45, 0.98);
          if ((s.booth ?? i) % 2) {
            for (let j = 0; j < 5; j++)
              box('#929493', left + 0.42 + j * bay * 0.084, 0.48, 0.06, 0.82);
          } else {
            for (const burner of [0.12, 0.33]) {
              disc('#afbbba', left + 0.32 + bay * burner, 0.89, 0.31);
              disc('#313e42', left + 0.32 + bay * burner, 0.89, 0.21);
            }
          }
        } else {
          for (let j = 0; j < 3; j++)
            box(j === 1 ? '#934e38' : '#765436', left + bay * (0.16 + j * 0.24), d * 0.82, bay * 0.17, d * 0.075);
        }
      }
    }
  } else {
    // Hipped canvas and gabled permanent roofs.
    const inset = kind === 'tent' ? Math.min(d * 0.42, w * 0.4) : 0;
    if (level === 1) {
      polygon('#fff7df50', 0, 0, w, 0, w - inset, d / 2, inset, d / 2);
      polygon('#341e3939', 0, d, inset, d / 2, w - inset, d / 2, w, d);
      if (inset) polygon('#4d354734', w - inset, d / 2, w, 0, w, d);
    } else {
      box('#fbf2d58a', inset, d / 2 - 0.09, w - 2 * inset, 0.18);
      if (kind === 'building') {
        box('#516276', w * 0.67, d * 0.15, 2.2, 1.8);
        box('#d7e1e7', w * 0.67 + 0.1, d * 0.15, 1.95, 1.57);
        disc('#4b5962', w * 0.67 + 1.04, d * 0.15 + 0.77, 0.57);
        disc('#9ba5ac', w * 0.67 + 1.04, d * 0.15 + 0.77, 0.18);
        for (let u = 2; u < w - 0.5; u += 2) box('#35446345', u, 0, 0.11, d);
      }
    }
  }
}

// Keep the registry usable in workers without a DOM. The overview uses
// one batch per color. At street scale only submit nearby groups of roofs,
// retaining each contiguous market row in a single path.
const layouts = [legacyStructures, structures].map(members => ({
  overview: [{ members, batches: [] }],
}));
function groupStructures(structures) {
  const tiles = new Map();
  for (const s of structures) {
    const { x, y } = s.row ?? s;
    const key = Math.floor(x / 80) + 32 * Math.floor(y / 80);
    if (!tiles.has(key))
      tiles.set(key, { members: [], batches: [], l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
    const group = tiles.get(key);
    group.members.push(s);
    // The circumscribed radius covers every rotation. One extra map unit
    // includes the 0.5-unit shadow, outline and a pixel of edge smoothing.
    const radius = Math.hypot(s.width, s.depth) / (2 * M) + 1;
    group.l = Math.min(group.l, s.x - radius);
    group.t = Math.min(group.t, s.y - radius);
    group.r = Math.max(group.r, s.x + radius);
    group.b = Math.max(group.b, s.y + radius);
  }
  return [...tiles.values()];
}

function paths({ members, batches }, level) {
  if (!batches[level]) {
    const batch = new Map();
    for (const s of members) paint(s, batch, level);
    batches[level] = batch;
  }
  return batches[level];
}
export function drawStructures(ctx, z = 1, viewport, venue2026 = false) {
  const layout = layouts[venue2026 ? 1 : 0];
  let groups = layout.overview;
  if (viewport && z >= 1.6) {
    const { sx, sy, w, h } = viewport;
    layout.clusters ??= groupStructures(layout.overview[0].members);
    groups = layout.clusters.filter(({ l, t, r, b }) => sx(r) >= 0 && sy(b) >= 0 && sx(l) <= w && sy(t) <= h);
    if (!groups.length) return;
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.min(0.65, 1.3 / z);
  ctx.strokeStyle = '#302534b5';
  if (z >= 1.6) {
    ctx.save();
    ctx.translate(0.35, 0.5);
    ctx.fillStyle = '#15142a50';
    for (const group of groups) for (const shape of paths(group, 0).values()) ctx.fill(shape);
    ctx.restore();
  }
  const detail = z >= 5 ? 2 : z >= 1.6 ? 1 : 0;
  for (let level = 0; level <= detail; level++) {
    for (const group of groups) {
      for (const [color, shape] of paths(group, level)) {
        ctx.fillStyle = color;
        ctx.fill(shape);
      }
    }
  }
  for (const group of groups) for (const shape of paths(group, 0).values()) ctx.stroke(shape);
  ctx.restore();
}
