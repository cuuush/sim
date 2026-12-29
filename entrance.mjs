// The aerial views show the Main Street sun arch, the separate two-tower
// entry over the queue, and a long bank of white screening tents. Positions
// tie to the existing path and Ferris wheel. No surveyed plan was available.
// All dimensions are metres except x and y (map units). Local +u faces
// into Tripolee, +v crosses the lanes from the lockers towards the wheel.
import { M } from './map-scale.mjs';

export const ga = {
  x: 904, y: 968, angle: -27, lanes: 20, pitch: 1.5, length: 25.5,
  bays: 14, bay: 3.048, depth: 6.096, arch: -29, tower: 10.5,
};
// The tall, open rim is only a landmark. At radio height the aerial
// shows a low steel chassis, plus a separate enclosed service vehicle.
export const wheelBase = { name: 'Ferris wheel · ride trailer', x: 917, y: 1000,
  width: 12, depth: 2.5, angle: 63, height: 1.1, kind: 'truck' };
const a = ga.angle * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
export function gatePosition(u, v) {
  return { x: ga.x + (co * u - si * v) / M, y: ga.y + (si * u + co * v) / M };
}

const { lanes, pitch, length, arch, tower } = ga;
function block(name, kind, u, v, width, depth, angle, height) {
  return { name: 'GA gate · ' + name, kind, ...gatePosition(u, v), width, depth, angle: ga.angle + angle, height };
}
export const gaBuildings = [
  // Only the supports are solid. Visitors can stand under the intervening span.
  block('north tower', 'vendor', arch, -tower, 3.2, 3.2, 90, 7),
  block('south tower', 'vendor', arch, tower, 3.2, 3.2, 90, 7),
  block('assistance', 'tent', -18, -18.2, 4.5, 3.2, 0, 3),
  block('service tents', 'tent', -21, 18.7, 9.15, 3.1, 0, 3),
  block('food drive', 'tent', -30, 17.2, 4.6, 3.05, 0, 3),
];
const open = (name, x, y, width, depth, angle, height, rfClass = 'openCanopy') =>
  ({ name, kind: 'tent', x, y, width, depth, angle, height, rfClass });

export const sunArch = open('Main Street · sun arch', 855, 990.4, 26, 4, 68, 8, 'arch');
export const audienceTent = open('Main Street · workshop canopy', 727.2, 1011.96, 15, 19, 1, 4.5);
export const sunShades = [
  // Fabric over the seating on Main Street, with two smaller orange tents.
  open('Main Street · twin sails west', 702, 1006, 14, 14, 1, 4.5),
  open('Main Street · twin sails east', 712.8, 1006.2, 16, 16, 1, 4.5),
  ...Array.from({length: 6}, (_, i) =>
    open('Main Street · shade ' + (i + 1), 762 + 8 * i, 1005.5 + 0.14 * i, 11, 11, 1, 4.5)),
  open('Tripolee · western shade', 946, 998, 23, 17, 18, 5.5),
  open('Tripolee · eastern shade', 1005, 964, 23, 17, 18, 5.5),
];

const half = lanes * pitch / 2;
// The south wing continues toward the ride. The photo does not show
// the full fence, so only the stretches at the checkpoint are included.
export const gateWings = [-10, 22].map(span => ({
  ...block(span < 0 ? 'north perimeter' : 'south perimeter', 'tent',
    0, Math.sign(span) * ga.bays * ga.bay / 2 + span / 2, Math.abs(span), 0.06, 90, 2),
  rfClass: 'fence', side: Math.sign(span),
}));
export const gateFences = [
  // Internal low queue dividers with taller outer perimeter wings.
  ...Array.from({ length: lanes + 1 }, (_, i) => block('lane rail ' + (i + 1), 'tent',
    -(length + ga.depth / 2) / 2, i * pitch - half, length - ga.depth / 2, 0.05, 0, 1.2)),
  ...gateWings,
].map(s => s.rfClass ? s : { ...s, rfClass: 'fence' });
// RF-only shapes. They cannot be added to the solid walking obstacles.
// Width is the length of a rail, depth its thickness, and height its top.
export const entranceScreens = [
  { ...block('checkpoint tents', 'tent', 0, 0, ga.bays * ga.bay, ga.depth, 90, 4), rfClass: 'openCanopy' },
  { ...block('entry span', 'tent', arch, 0, tower * 2 - 3.2, 2.5, 90, 6), rfClass: 'arch' },
  sunArch, audienceTent, ...sunShades, ...gateFences,
];
