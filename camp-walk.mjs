// Approximate camp-to-road connectors in map units. The last point is on
// a public footway. Follow the gaps between camp blocks to Main Street,
// or the corresponding east-side entrance for Good Life / Sherwood.
import { camps } from './camping.mjs';
import { vehicles } from './vehicles.mjs';
import { walkable } from './venue-crowd.mjs';

// The western approach crosses Camp Jimmy. Follow the open vehicle
// aisle to its far edge, then join Main Street at the next junction.
// The mapped street endpoint (670,998) overlaps the last parking row.
const main = [[560, 995.5], [670, 995.5], [711, 996]];
const west = [[560, 963], ...main];
const south = [[560, 1040], ...main];
const east = [[880, 1040], [880, 1008], [851, 992]];
const north = [[560, 766], ...west];
const maple = [[689, 963], [680, 963], [680, 998], [711, 996]];
const approaches = new Map([
  ['Camp AC', [[286, 925], [286, 959], ...west]],
  ['Overdrive', [[438, 959], ...west]],
  ['Distortion', [[549, 963], ...west]],
  ['Reverb', west],
  ['Camp DC', main],
  ['Camp Jimmy', main],
  ['Edison', [[444, 1040], ...south]],
  ['Circuit', south],
  ['Gigawatt', south],
  ['Tesla West', [[560, 1192], ...south]],
  ['Terawatt', [[560, 1192], ...south]],
  ['Megawatt', [[880, 1192], ...east]],
  ['Kilowatt', east],
  ['Camp Bass', east],
  ['Maplewoods', [[689, 929], ...maple]],
  ['Effortless', maple],
  ['GA RV', north],
  ['Good Life Meadow', [[1361, 330], [1361, 358], [1372, 391]]],
  ['Sherwood Tent Only', [[1372, 391]]],
]);

// One reverse flood per occupied camp. A step joins adjacent 0.75 m car
// raster centres. Compress straight runs only, so a shortcut cannot cross
// the corner of a vehicle. The field is temporary during trip generation.
function flood(rect, geo) {
  const [name, left, top, right, bottom] = rect;
  let route = approaches.get(name);
  if (name === 'Good Life') route = [[1383, top < 650 ? 622 : 738]];
  if (name === 'Higher Love') route = top < 600 ? [[560, 570], ...north] : [[865, 766], ...north];
  if (!route) return;
  const bends = route.map(([x, y]) => ({ x, y }));
  const port = bends.at(-1);
  const id = geo.graph.points.findIndex(p => p.x === port.x && p.y === port.y);
  if (id < 0) return;
  const width = (right - left) * 2, height = (bottom - top) * 2;
  const cell = i => ({ x: left + (i % width) / 2 + 0.25, y: top + Math.floor(i / width) / 2 + 0.25 });
  const cars = geo.cars ??= vehicles(geo.config.occupancy, geo.config.crowdSeed, false).heights;
  const offset = (top - 60) * 2 * 3360 + (left - 60) * 2;
  const occupied = i => cars[offset + Math.floor(i / width) * 3360 + i % width];
  const next = new Int32Array(width * height).fill(-1);
  const queue = new Int32Array(next.length);
  const target = bends[0];
  let first = 0, last = 0;
  // Several exits spread people along the same open edge of a field.
  for (let i = 0; i < next.length; i++) {
    const col = i % width;
    if (i >= width && i < next.length - width && col && col !== width - 1) continue;
    if (occupied(i)) continue;
    const p = cell(i);
    const facing = (!col && target.x <= left) || (col === width - 1 && target.x >= right) ||
      (i < width && target.y <= top) || (i >= next.length - width && target.y >= bottom);
    if (!facing || Math.hypot(p.x - target.x, p.y - target.y) > 35) continue;
    if (!walkable(p.x, p.y, target.x, target.y)) continue;
    next[i] = i;
    queue[last++] = i;
  }
  function add(i, from) {
    if (next[i] !== -1 || occupied(i)) return;
    next[i] = from;
    queue[last++] = i;
  }
  while (first < last) {
    const i = queue[first++];
    if (i >= width) add(i - width, i);
    if (i + width < next.length) add(i + width, i);
    if (i % width) add(i - 1, i);
    if (i % width !== width - 1) add(i + 1, i);
  }
  return p => {
    let i = Math.floor((p.y - top) * 2) * width + Math.floor((p.x - left) * 2);
    if (next[i] < 0) return;
    const path = [];
    let step = 0;
    while (next[i] !== i) {
      if (next[i] - i !== step) path.push(cell(i));
      step = next[i] - i;
      i = next[i];
    }
    path.push(cell(i), ...bends);
    return { id, bends: path };
  };
}

export function campAccess(p, geo) {
  const rect = camps.find(([, l, t, r, b]) => p.x >= l && p.x < r && p.y >= t && p.y < b);
  if (!rect) return;
  const fields = geo.fields ??= new Map();
  if (!fields.has(rect)) fields.set(rect, flood(rect, geo));
  return fields.get(rect)?.(p);
}
