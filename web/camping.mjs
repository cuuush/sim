// Conservative, disjoint camping interiors in the same 1.5 m coordinates as
// scene.mjs. Hand aligned to the festival guide and aerial. Keep the areas
// inside the illustrated zones, away from mapped roads, paths and open water.
// These are modeling boundaries, not surveyed or approved flagpole sites.
// [name, west, north, east, south]
export const camps = [
  ['Camp AC', 175, 790, 277, 925],
  ['Overdrive', 298, 790, 438, 941],
  ['Distortion', 457, 851, 549, 947],
  ['Reverb', 574, 867, 673, 951],
  ['Camp DC', 453, 970, 548, 1029],
  ['Camp Jimmy', 575, 979, 673, 1030],
  // Broadway crosses the north end of Edison. Use the open southern field.
  ['Edison', 278, 1046, 428, 1169],
  ['Circuit', 457, 1057, 545, 1176],
  ['Gigawatt', 573, 1059, 674, 1177],
  ['Tesla West', 375, 1202, 542, 1281],
  ['Terawatt', 571, 1205, 868, 1285],
  ['Megawatt', 893, 1209, 1118, 1286],
  ['Kilowatt', 698, 1060, 867, 1177],
  ['Camp Bass', 893, 1061, 1044, 1174],
  ['Maplewoods', 699, 798, 820, 920],
  ['Effortless', 703, 936, 861, 955],
  ['Higher Love', 568, 531, 918, 570],
  ['Higher Love', 865, 601, 914, 727],
  ['GA RV', 577, 589, 650, 748],
  ['Good Life', 1383, 568, 1595, 631],
  ['Good Life', 1383, 669, 1595, 759],
  ['Sherwood Tent Only', 1372, 361, 1497, 506],
  ['Good Life Meadow', 1361, 278, 1489, 328],
  ['Back 40', 1410, 1216, 1469, 1252],
  // Use the north and northeast strips clear of the shoreline access loop.
  ['Lucky Lake', 835, 1347, 933, 1384],
  ['Lucky Lake', 922, 1397, 947, 1490],
];

export function campAt(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return camps.find(([, l, t, r, b]) => x >= l && x <= r && y >= t && y <= b)?.[0] ?? null;
}

// Picking a rectangle in proportion to its area, then sampling uniformly
// within it, gives every square metre of supported camp the same probability.
const area = camps.map(([, l, t, r, b]) => (r - l) * (b - t));
const total = area.reduce((a, b) => a + b, 0);

export function sampleCamp(rng) {
  let i = 0,
    pick = rng() * total;
  while (i < area.length - 1 && pick >= area[i]) pick -= area[i++];
  const [name, l, t, r, b] = camps[i];
  return { x: l + (r - l) * rng(), y: t + (b - t) * rng(), name };
}
