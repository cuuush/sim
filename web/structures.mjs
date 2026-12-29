// See STRUCTURES.md for registration, sources and uncertainty. Positions
// are centers in the same 1.5 m map units as scene.mjs. Dimensions and
// heights are meters. Angles are clockwise from east along the width.
import { M } from './map-scale.mjs';
import { paintMix, paintShade } from './field-art.mjs';
import { brainery, gaBuildings, wheelBase } from './entrance.mjs';
import { forestFloors, forestStructures, isForestStage, drawForestStages } from './forest-stages.mjs';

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
  forestFloors[4].roof,
  forestFloors[5].roof,
  forestFloors[6].roof,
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
// The east lane runs through a break in the trees. Align each complete
// row (including its service truck) to the public side of that clearing.
const court = new Map([
  vendor('Sherwood Court · east bar', 1313, 377, 15, 5, 82, 3),
  vendor('Sherwood Court · east store', 1311, 408, 10, 6, 83, 3),
  ...market('food', 'Sherwood Court · east food', venue, [752, 273], 1300, 438, 83, -2),
  ...market('vendor', 'Sherwood Court · south market', venue, [650, 248], 1210, 458, -5),
].map(s => [s.name, s]));
// The camp aerial shows two entrances flanking Good Life Live. Face the
// booths into the aisle north of the stage and keep the village lawn clear.
// The 2026 camp map gives the order of the buildings, not surveyed extents.
const village = new Map([
  ...market('vendor', 'Good Life · village market', camp, [1147, 707], 1363, 658, -94),
  ...supplied(food('Good Life · Woodland Kitchen & Bar', 1364, 679, 17, 8, -93, 4), -3),
].map(s => [s.name, s]));
// Preserve the archived footprint IDs. The Main Street overhead shows
// long continuous awnings with service trucks behind them. The workshop
// platform sits in the southern frontage, with shade out over its apron.
const mainStreet = new Map([
  brainery,
  vendor('GA gate · lockers', 878, 965, 11, 5, -20, 3),
].map(s => [s.name, s]));
export const structures = [
  ...legacyStructures.filter(s => s.name !== 'Gingerbread Haus')
    .map(s => court.get(s.name) ?? village.get(s.name) ?? mainStreet.get(s.name) ?? s),
  tent('Silent Disco · headphones', 1151, 546, 6, 3, -97, 3),
  ...gaBuildings,
  arcade('west awnings', 682, 690.7, true, 980),
  arcade('storefronts', 699.4, 711.8, true, 981),
  arcade('northwest arcade', 732.05, 740.7, true, 982),
  arcade('salon arcade', 747.3, 758.4, true, 982),
  arcade('north arcade', 767.7, 779.9, true, 982.5),
  arcade('merchandise arcade', 800.1, 805.7, true, 983),
  arcade('northeast arcade', 816.3, 826, true, 983.5),
  arcade('east awnings', 834, 846, true, 984),
  arcade('south end', 687, 701.55, false, 1020.6),
  arcade('backstage store', 718.4, 732, false, 1021.2),
  arcade('southwest arcade', 732.3, 741, false, 1021.4),
  arcade('south arcade', 741.4, 761.75, false, 1021.8),
  arcade('south central arcade', 772.25, 793.5, false, 1022.4),
  arcade('southeast arcade', 810.5, 837.3, false, 1023.5),
  arcade('southeast end', 846.6, 853, false, 1024.1),
  truck('Main Street · north delivery 1', 701, 974, 7.6, 2.5, 1, 3.6),
  truck('Main Street · north delivery 2', 747, 976, 7.6, 2.5, -89, 3.6),
  truck('Main Street · north delivery 3', 771, 976, 7.6, 2.5, 1, 3.6),
  truck('Main Street · north delivery 4', 822, 978, 7.6, 2.5, 1, 3.6),
  truck('Main Street · south delivery 1', 730, 1028, 7.6, 2.5, 91, 3.6),
  truck('Main Street · south delivery 2', 767, 1028, 7.6, 2.5, 181, 3.6),
  truck('Main Street · south delivery 3', 833, 1030, 7.6, 2.5, 181, 3.6),
  // On the overhead, short service vans cluster behind the long roofs,
  // especially on the food side. Keep breaks for service access.
  ...[[694, 974, -85], [729, 975, -78], [733, 975, -89], [775, 977, -100],
    [799, 977, -90], [844, 978, -75], [712, 1026, 84], [777, 1028, 90],
    [829, 1029, 81]].map(([x, y, a], i) =>
    truck('Main Street · service van ' + (i + 1), x, y, 5.4, 2.1, a, 2.3)),
  wheelBase,
  truck('Ferris wheel · service trailer', 910, 1003, 7.6, 2.5, wheelBase.angle, 3.6),
  ...mainStages.flatMap(backstage),
  // A sparse service yard on the two open lots north of the gravel
  // lane. This is an assumed event fit-out, not a permanent inventory.
  tent('North lot · west canopy', 1147, 289, 13, 7, 1, 3.7),
  tent('North lot · crew tent', 1169, 289, 16, 9, 1, 4),
  tent('North lot · gate booth', 1155, 307, 3, 3, 0, 2.8),
  tent('North lot · stage support', 1237, 281, 18, 8, 0, 4),
  truck('North lot · west van', 1156, 290, 5.4, 2.1, 88, 2.3),
  truck('North lot · east trailer', 1217, 293, 7.6, 2.5, 0, 3.6),
  truck('North lot · stage delivery', 1225, 293, 7.6, 2.5, 0, 3.6),
  ...forestStructures,

  // The Ranch booth sits on the pale pad in the 2022 NAIP aerial.
  // Estimate the other mixing desks at the visible centre of each crowd,
  // ~45–50 m from the stage face. Only the covered technical core is off
  // limits. The barrel, pyramid and ridged roofs reflect the aerial photos.
  { ...tent('Ranch Arena · sound booth', 1217, 777.5, 8, 10.2, 80, 4.5), rfClass: 'foh', profile: 'barrel' },
  { ...tent('Sherwood Court · sound booth', 1224.4, 347, 10, 10, 28, 4.7), rfClass: 'foh', profile: 'peak' },
  { ...tent('Tripolee · sound booth', 1014.6, 1001, 12, 8, 117, 4), rfClass: 'foh', profile: 'ridge' },
  // A continuous field-side concession line against the eastern tree
  // island, in addition to the short vendors on the Good Life approach.
  vendor('Sherwood Court · field stalls', 1252, 347, 59, 6.1, 132, 3),
  { ...tent('Sherwood Court · west shade', 1188, 416, 19, 19, 28, 6), rfClass: 'openCanopy', walkThrough: true },
  { ...tent('Sherwood Court · east shade', 1204, 425, 19, 19, 28, 6), rfClass: 'openCanopy', walkThrough: true },
];

// Small, upright guide symbols, based on the silhouettes in the 2025 and
// 2026 illustrated maps. These are map keys, not additional obstructions.
// Build the paths lazily so the model and RF workers don't need a canvas.
const stages = legacyStructures.filter(s => s.kind === 'stage');
const ink = '#241e34', gold = '#ffdc87', mint = '#bcf7da';
const symbols = {
  'Ranch Arena': [
    [null, gold, 'M-23 -8L-32 -14M-24 -3L-36 -5M-24 2L-34 5M-23 7L-31 13M-16 -14L-21 -22M-9 -16L-10 -24M0 -17V-27M9 -16L12 -23', 1.8],
    ['#6e2233', ink, 'M-19 -8L-10 -18H17L22 -8V14L-16 17L-21 12Z'],
    ['#ef5333', ink, 'M-21 -7L-15 -17L-8 -20H16L22 -9L4 -6Z'],
    ['#a62a2e', ink, 'M-21 -6L6 -5L4 15L-21 12Z'],
    [ink, null, 'M-17 11V1L-12 -2H-3L1 1V13Z'],
    ['#ff8546', null, 'M-14 11L-9 1L-8 11ZM-7 11L-4 3L-1 12Z'],
    [null, gold, 'M-20 -7L5 -6L21 -9M-15 -16L-9 -18H15M-20 13L4 16L21 13', 1.8],
  ],
  'Sherwood Court': [
    ['#8d3943', ink, 'M-25 15V-11L-15 -13V-16L0 -19L15 -16V-13L25 -11V15Z'],
    ['#d77143', ink, 'M-26 -8V-13L-15 -15L0 -20L15 -15L26 -13V-8L14 -9L0 -13L-14 -9Z'],
    [ink, null, 'M-13 14V-5Q0 -16 13 -5V14ZM-23 12V-4H-17V12ZM17 12V-4H23V12Z'],
    ['#c594ea', null, 'M-10 13L-7 -3L-2 13ZM2 13L7 -3L10 13Z'],
    [null, gold, 'M-24 -9L-14 -11L0 -15L14 -11L24 -9M-14 12V-6Q0 -17 14 -6V12M-23 14H23', 1.8],
    [gold, null, 'M0 -7L4 -2L0 3L-4 -2Z'],
  ],
  Tripolee: [
    ['#567e93', ink, 'M-24 -3L6 -20L24 -11V7L-6 23L-24 14Z'],
    [ink, null, 'M-20 1L7 -14L20 -8V3L-6 16L-20 10Z'],
    ['#219b98', ink, 'M-24 11L6 -6L24 3L-6 19Z'],
    [mint, ink, 'M-24 -4L6 -21L24 -12L-6 5ZM-13 -4L-6 -1L13 -12L6 -15Z'],
    [null, mint, 'M-22 -1V11M-6 5V18M22 -11V3M6 -13V-6M-4 17L20 4M-16 6L-2 -2', 2],
  ],
  'Center Stage · Wander Whirled': [
    ['#128057', ink, 'M-26 15V-4Q-27 -17 -13 -15Q-7 -26 0 -24Q8 -26 13 -15Q27 -17 26 -4V15Z'],
    ['#10244a', gold, 'M-19 14V-2Q-9 -21 0 -12Q9 -21 19 -2V14ZM-25 16H25', 2.5],
    ['#94e257', null, 'M-25 6Q-27 -7 -17 -9L-17 3ZM25 6Q27 -7 17 -9L17 3Z'],
    ['#f4ac36', null, 'M0 -18L5 -7L15 -9L10 0L15 6L4 5L0 13L-4 5L-15 6L-10 0L-15 -9L-5 -7Z'],
    ['#fffbd3', null, 'M0 -12L3 -4L10 -1L3 2L0 9L-3 2L-10 -1L-3 -4Z'],
  ],
  'The Observatory': [
    ['#7755ae', ink, 'M-23 16V7H-20Q-19 -17 0 -17Q19 -17 20 7H23V16Z'],
    [ink, gold, 'M-20 6H20M-13 16V8Q0 -14 13 8V16Z'],
    [gold, null, 'M1 -26L4 -17L12 -14L4 -11L1 -3L-2 -11L-10 -14L-2 -17Z'],
  ],
  Honeycomb: [
    ['#f8ad39', ink, 'M0 -23L20 -11V12L0 23L-20 12V-11Z'],
    [ink, gold, 'M0 -11L10 -5V6L0 11L-10 6V-5Z'],
    [null, ink, 'M0 -11V-21M-10 6L-19 11M10 6L19 11', 3],
  ],
  'Grand Artique Trading Post': [
    ['#b36440', ink, 'M-22 16V-10H-13V-17H13V-10H22V16Z'],
    [ink, null, 'M-7 16V1H7V16ZM-19 10V1H-11V10ZM11 10V1H19V10Z'],
    [gold, ink, 'M-25 1L-21 -7H21L25 1Z'],
  ],
  'Good Life Stage': [
    ['#ce4c42', ink, 'M-22 14V-5L0 -20L22 -5V14Z'],
    [ink, gold, 'M-11 15V0L0 -8L11 0V15Z'],
    [null, gold, 'M-21 -4L0 -18L21 -4M-21 14H21', 2.5],
  ],
};
const stagePaths = new Map();
function drawLandmarks(ctx, z, { sx, sy, w, h }) {
  ctx.save();
  ctx.globalAlpha *= Math.min(1, (1.6 - z) * 2.5);
  ctx.lineCap = 'round';
  for (const s of stages) {
    const scale = Math.min(0.85, 0.26 + 0.42 * z) * (s.width > 30 ? 1 : 0.62);
    const r = 40 * scale;
    if (sx(s.x) < -r || sy(s.y) < -r || sx(s.x) > w + r || sy(s.y) > h + r) continue;
    if (!stagePaths.has(s)) stagePaths.set(s, symbols[s.name].map(([fill, stroke, path, width = 3]) =>
      ({ fill, stroke, shape: new Path2D(path), width })));
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(scale / z, scale / z);
    for (const { fill, stroke, shape, width } of stagePaths.get(s)) {
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(shape);
      }
      if (stroke) {
        ctx.lineWidth = width;
        ctx.strokeStyle = stroke;
        ctx.stroke(shape);
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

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
const stageCanopy = {
  'Ranch Arena': ['#be392e', '#ffc364'],
  'Sherwood Court': ['#903c57', '#ffcf81'],
  Tripolee: ['#267881', '#86f7d0'],
  'The Observatory': ['#7252ad', '#c5e9ff'],
  Honeycomb: ['#c9802a', '#ffec7c'],
  'Grand Artique Trading Post': ['#914c39', '#fcd69a'],
  'Good Life Stage': ['#bd4842', '#fbc0a0'],
};
const foodCanvas = ['#b84131', '#d76031', '#b54752'];
const shopCanvas = ['#226e70', '#308f86', '#305974'];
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
  if (s.rfClass === 'foh') return paintMix(s, level, box, polygon, disc);
  if (s.rfClass === 'openCanopy' && s.name.startsWith('Sherwood Court')) return paintShade(s, level, polygon, disc);
  if (s === wheelBase) {
    if (!level) return box('#bc4131', 0, 0, w, d);
    if (level === 1) {
      box('#713435', 0.3, 0.3, w - 0.6, d - 0.6);
      box('#f6bb68', 0.3, d / 2 - 0.13, w - 0.6, 0.26);
    } else {
      for (const u of [0.45, 2, w - 2.5, w - 0.95]) box('#e0402a', u, 0, 0.5, d);
      for (const v of [0.38, d - 0.38]) disc('#ffd89d', w / 2, v, 0.29);
    }
    return;
  }
  if (kind === 'truck' && w < 6) {
    if (!level) return box('#c9d8dd', 0, 0, w, d);
    if (level === 1) {
      box('#465669', 0, 0, w, d);
      box('#e8e8db', 0.12, 0.08, w - 1.42, d - 0.16);
      box('#eef3ed', w - 0.77, 0.19, 0.68, d - 0.38);
    } else {
      for (let i = 1; i < 5; i++) box('#bbc2c2', 0.4, d * i / 5, w - 2, 0.06);
      for (const v of [0.15, d - 0.35]) box('#d93f30', 0, v, 0.12, 0.2);
    }
    return;
  }
  const canopy = (s.name.startsWith('Main Street · ') && kind !== 'truck') || s.name === 'Sherwood Court · field stalls';
  if (!level) return box(canopy ? '#f0f3ed' : colors[kind], 0, 0, w, d);

  // An illustrated garden pavilion inside the 20 × 13 m production
  // footprint. Carry the guide's flower and green arches down to the
  // individual roof panels, speaker stacks and lights of the scaled view.
  if (s.name === 'Center Stage · Wander Whirled') {
    const green = '#077052', leaf = '#7ac859', honey = '#ffc758', petals = '#fffad0';
    const point = (angle, r) => [w / 2 + Math.cos(angle) * r, d * 0.425 + Math.sin(angle) * r];
    if (level === 1) {
      box('#11283c', 0, 0, w, d);
      for (const x of [3.5, w - 3.5]) {
        disc(green, x, 4, 3.38);
        disc(leaf, x, 4, 2.83);
        disc('#2b954c', x, 4.7, 2.1);
      }
      disc(honey, w / 2, d * 0.425, 5.48);
      disc('#093a47', w / 2, d * 0.425, 5.07);
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        polygon('#ef932a', ...point(a - 0.43, 1.95), ...point(a, 4.86),
          ...point(a + 0.43, 1.95), w / 2, d * 0.425);
        polygon(petals, ...point(a - 0.4, 1.96), ...point(a, 4.73),
          ...point(a, 2.5), w / 2, d * 0.425);
      }
      disc('#5c2357', w / 2, d * 0.425, 1.57);
      disc('#ffe594', w / 2, d * 0.425, 1.15);
      box('#c78e42', 0.25, d - 0.88, w - 0.5, 0.62);
    } else {
      for (const x of [3.5, w - 3.5]) {
        for (let j = 0; j < 7; j++) {
          const a = (j + 0.5) * 2 * Math.PI / 7;
          const u = x + 2.6 * Math.cos(a), v = 4 + 2.6 * Math.sin(a);
          disc('#067147', u, v, 0.58);
          disc(petals, u, v, 0.27);
        }
        box('#030b26', x - 1.95, 7.5, 3.9, 4.02);
        for (let j = 0; j < 3; j++) {
          box('#425467', x - 1.7, 7.8 + j * 1.2, 3.4, 0.91);
          box('#0f1e33', x - 1.56, 7.95 + j * 1.2, 3.12, 0.68);
        }
      }
      for (let j = 0; j < 12; j++) disc(j % 2 ? petals : '#ffb285', 1.2 + j * 1.6, d - 0.56, 0.22);
    }
    return;
  }
  if (kind === 'stage') {
    const ranch = s.name === 'Ranch Arena';
    const sherwood = s.name === 'Sherwood Court';
    const truss = s.name === 'Tripolee';
    const [shell, accent] = stageCanopy[s.name];
    const top = sherwood ? 0.18 : 0.13;
    if (level === 1) {
      // Central production deck, screen wings and a folded roof. The
      // apron is inside the RF footprint, ahead of the equipment.
      box('#192635', 0, 0, w, d);
      box('#45414e', w * 0.18, 0, w * 0.64, d * 0.94);
      if (truss) {
        box('#91c8c6', w * 0.14, d * 0.04, w * 0.72, d * 0.76);
        box('#152332', w * 0.16, d * 0.09, w * 0.68, d * 0.66);
        box(shell, w * 0.22, d * 0.22, w * 0.56, d * 0.4);
        box('#415361', w * 0.25, d * 0.27, w * 0.5, d * 0.3);
      } else {
        polygon(shell, w * 0.16, d * top, w * 0.5, 0, w * 0.84, d * top,
          w * 0.88, d * 0.76, w * 0.5, d * 0.83, w * 0.12, d * 0.76);
        polygon('#ffe8bc48', w * 0.16, d * top, w * 0.5, 0, w * 0.5, d * 0.83, w * 0.12, d * 0.76);
        polygon('#4d112e50', w * 0.12, d * 0.76, w * 0.5, d * 0.43,
          w * 0.88, d * 0.76, w * 0.5, d * 0.83);
      }
      // Keep the visual motifs of the guide symbols on the scale roofs.
      if (ranch || s.name === 'The Observatory') {
        disc(ink, w / 2, d * 0.42, d * 0.21);
        disc(accent, w / 2, d * 0.42, d * 0.16);
      } else if (!truss) {
        polygon(ink, w / 2, d * 0.13, w * 0.65, d * 0.41, w / 2, d * 0.69, w * 0.35, d * 0.41);
        polygon(accent, w / 2, d * 0.21, w * 0.6, d * 0.41, w / 2, d * 0.61, w * 0.4, d * 0.41);
      }
      for (const u of [w * 0.025, w * 0.875]) {
        box(shell, u, d * 0.18, w * 0.1, d * 0.57);
        box(accent, u, d * 0.76, w * 0.1, d * 0.065);
      }
      box(accent, w * 0.19, d * 0.84, w * 0.62, d * 0.036);
    } else {
      if (truss) {
        for (const v of [d * 0.09, d * 0.64]) {
          for (let i = 0; i < 16; i++) {
            const pitch = w * 0.68 / 16, u = w * 0.16 + i * pitch, dv = d * 0.11;
            const start = v + (i % 2 ? dv : 0), end = v + (i % 2 ? 0 : dv);
            polygon('#b3cece', u, start, u + 0.24, start, u + pitch, end, u + pitch - 0.24, end);
          }
          box('#d6ebec', w * 0.16, v + d * 0.1, w * 0.68, 0.14);
        }
        box('#192635', w * 0.4, d * 0.35, w * 0.2, d * 0.15);
      } else {
        for (const sign of [-1, 1]) {
          for (let j = 0; j < 3; j++) {
            const u = (0.18 + j * 0.064) * sign;
            polygon('#fff1d045', w * (0.5 + u), d * top, w * (0.5 + u) + 0.11, d * top,
              w * (0.5 + u * 1.14) + 0.11, d * 0.76, w * (0.5 + u * 1.14), d * 0.76);
          }
        }
        if (ranch) {
          for (let i = 0; i < 16; i++) {
            const a = (i * Math.PI) / 8;
            const x = Math.cos(a) * d, y = Math.sin(a) * d, r = i % 2 ? 0.27 : 0.35;
            polygon(accent, w / 2 + x * 0.22 + y * 0.02, d * 0.42 + y * 0.22 - x * 0.02,
              w / 2 + x * r, d * 0.42 + y * r,
              w / 2 + x * 0.22 - y * 0.02, d * 0.42 + y * 0.22 + x * 0.02);
          }
        }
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
    const n = s.row ? 1 : Math.max(1, Math.round(w / (canopy ? 3.048 : 4.2)));
    const bay = w / n;
    // Batches draw in first-use order. Reserve all the fabric colors
    // below the common folds and stripes, even for a mixed market row.
    if (level === 1 && !batch.has(foodCanvas[0]))
      for (const color of [...foodCanvas, ...shopCanvas]) layer(batch, color);
    for (let i = 0; i < n; i++) {
      const left = i * bay;
      if (level === 1) {
        const variation = (s.booth ?? i) % 3;
        const stripe = (kitchen ? foodCanvas : shopCanvas)[variation];
        const panel = (bay - 0.2) / 7;
        const back = d * (kitchen ? 0.32 : 0.035);
        const right = left + bay - 0.1, peak = left + bay * 0.5;
        const ridge = (back + d * 0.6) / 2;
        box('#532f2f7a', left, 0, 0.16, d);
        box('#5b403982', left + 0.08, d * 0.68, bay - 0.16, d * 0.12);
        if (canopy) {
          // Main Street and Sherwood's photos show long white tent rows.
          // Keep color in the counters and small front valances.
          box('#e2ebef', left + 0.1, back, bay - 0.2, d * 0.61 - back);
          box(stripe, left + 0.1, d * 0.61, bay - 0.2, d * 0.12);
        } else box(stripe, left + 0.1, back, bay - 0.2, d * 0.73 - back);
        polygon('#fff5cb62', left + 0.1, back, right, back, peak, ridge);
        polygon('#fff5cb27', left + 0.1, back, peak, ridge, left + 0.1, d * 0.6);
        polygon('#2716325a', right, back, right, d * 0.6, peak, ridge);
        for (let j = 1; j < 7; j += 2)
          box('#fff1ca', left + 0.1 + j * panel, d * 0.59, panel, d * 0.14);
      } else {
        box('#ffedd078', left + 0.1, d * 0.58, bay - 0.2, d * 0.018);
        box('#54272b49', left + 0.1, d * 0.68, bay - 0.2, d * 0.05);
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
const generic = structures.filter(s => !isForestStage(s) && !forestStructures.includes(s));
const layouts = [legacyStructures, generic].map(members => ({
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
  if (venue2026) drawForestStages(ctx, z, viewport);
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
  if (viewport && viewport.festival !== false && z < 1.6) drawLandmarks(ctx, z, viewport);
  ctx.restore();
}
