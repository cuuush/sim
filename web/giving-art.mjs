// The reference photos show bare upper limbs, a thinning willow canopy,
// cords of light and a patch of worn grass open to the Water Road walk.
// Keep illustration separate from the surveyed height grid and RF fence.
import { givingTree, givingClearing } from './entrance.mjs';
import { random } from './random.mjs';

function plate(size, span, x, y) {
  const image = document.createElement('canvas');
  image.width = image.height = size;
  const g = image.getContext('2d');
  g.scale(size / span, size / span);
  g.translate(x, y);
  g.lineCap = g.lineJoin = 'round';
  return g;
}

function ink(g, path, color, width) {
  if (width) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(path);
  } else {
    g.fillStyle = color;
    g.fill(path);
  }
}

// The gap between the two end posts leads straight out to the avenue.
// Render underneath the approach path, fence and crowd. No additional
// tree sampling or frame-by-frame layout of grass, pebbles or trinkets.
function grassPlate() {
  const g = plate(384, 32, 16, 16);
  const rng = random(4563);
  const outline = new Path2D();
  const { x, y } = givingTree;
  const pts = givingClearing;
  outline.moveTo(pts[0] - x - 2, pts[1] - y - 3);
  for (let j = 0; j < pts.length; j += 2) outline.lineTo(pts[j] - x, pts[j + 1] - y);
  outline.lineTo(pts.at(-2) - x - 2, pts.at(-1) - y - 3);
  outline.closePath();
  g.clip(outline);
  const soil = g.createRadialGradient(-1, -1, 1, -2, -2, 14);
  soil.addColorStop(0, '#dac485');
  soil.addColorStop(.29, '#d3be78');
  soil.addColorStop(.59, '#a9bd4e');
  soil.addColorStop(1, '#82a528');
  ink(g, outline, soil);
  ink(g, new Path2D('M-9 -11Q-3 -7 0 -2L2 .5Q4 4 -1 4Q-5 4 -5 -1L-13 -8Z'), '#f5db994d');
  ink(g, outline, '#345e2388', 2);
  for (let j = 0; j < 1100; j++) {
    const u = 24 * rng() - 10, v = 24 * rng() - 13;
    const turf = Math.hypot(u + 1, v + 1) > 4 + rng() * 3;
    g.fillStyle = turf ? (rng() < .5 ? '#3d6c2288' : '#d7e574a0') :
      (rng() < .5 ? '#a278475e' : '#fff6ca75');
    g.fillRect(u, v, .09 + rng() * .19, turf ? .12 + rng() * .23 : .09);
  }
  // A broken shadow falls away from the gifts, under the visitors.
  ink(g, new Path2D('M-.9 0Q0 -1 2 -.4L6 -1L8 1L7 1.7L11 3L8 5L5.5 4.5L4 6L1.4 4L1 1.5Z'), '#22473355');
  return g.canvas;
}

// Foliage hangs in separate tufts. Each frond follows its own long
// curve, leaving gaps through which people under the branches stay visible.
function fronds(g, rng, x, y, span, length, lit) {
  const dark = new Path2D(), green = new Path2D(), glints = new Path2D();
  for (let i = 0; i < 12; i++) {
    const horizontal = (i / 11 - .5) * span;
    const u = x + horizontal, v = y + length * (.48 + .52 * rng());
    const top = y - .8 + rng(), q = u + horizontal * .48;
    dark.moveTo(x, top);
    dark.quadraticCurveTo(q, top + .4, u, v);
    green.moveTo(x, top);
    green.quadraticCurveTo(q, top + .4, u, v - .6);
    // Alternate glints along selected hanging strands.
    if (i % 3 === 1) {
      glints.moveTo(x, top);
      glints.quadraticCurveTo(q, top + .6, u, v - 1.3);
      glints.moveTo(u - .09, v);
      glints.lineTo(u + .03, v + .45);
    }
  }
  ink(g, dark, '#173a2d', .67);
  ink(g, green, lit ? '#88b640' : '#477a3d', .41);
  ink(g, glints, lit ? '#e6ee85' : '#a6c95a', .18);
}

function willowPlate() {
  const g = plate(640, 40, 20, 34);
  const rng = random(9814);
  for (const [x,y,w,d] of [[-10,-17,6,11], [6,-20,8,14], [1,-24,7,12], [11,-12,5,7]])
    fronds(g, rng, x,y,w,d,false);
  const trunk = new Path2D(
    'M-3 .5Q-1 -1 -1.8 -8L-4 -17L-9 -20L-11 -25L-8 -22L-3.5 -20L-3.2 -26L-1 -21L-1.4 -15' +
    'L.1 -12L2 -18L7 -23L10 -29L9 -24L8 -21L4 -17L2 -10L7 -13L12 -14L15 -17L13 -13L8 -11' +
    'L2 -7Q.8 -1 3 .3L1.8 .8L.4 .2L-1.4 1Z');
  ink(g, trunk, '#1c2422', 1.2);
  ink(g, trunk, '#69503a');
  ink(g, new Path2D('M-1 -.7Q-.2 -5 -2 -11L-3 -17L-8 -21M.8 -10L4 -17L6 -19M4 -10L8 -12'),
    '#bf8956', .53);
  // Broken boughs with a few exposed twigs at the edge of the crown.
  const limb = new Path2D('M-10 -23L-14 -26L-16 -30M-14 -26L-18 -27M-3 -23L-2 -28L-4 -31' +
    'M-2 -28L.5 -31M7 -22L13 -24L16 -28M10 -28L9 -31M-3 -13L-10 -16L-14 -20L-17 -21');
  ink(g, limb, '#2f2b26', .78);
  ink(g, new Path2D('M-15 -28L-18 -30M-16 -29L-15 -32M-4 -31L-7 -32M-3 -30L-2 -33' +
    'M-17 -27L-19 -29M-13 -19L-13 -22M14 -25L18 -26M15 -27L15 -30M9 -31L11 -33'), '#332f29', .31);
  for (const [x,y,w,d,lit] of [
    [-8,-21,6,8,1], [-13,-17,4,10,1], [-6,-14,7,11,0], [7,-16,8,11,0],
    [10,-23,4,6,1], [-.4,-24,5,8,1], [3,-19,6,11,1], [-3,-11,3,6,1], [13,-12,4,8,1],
  ]) fronds(g, rng, x,y,w,d,lit);
  // Neon loops echo the photographed cords, with open gaps at the crown.
  for (const [color, line] of [
    ['#ff62cc', 'M-2 -3Q0 -4 -1 -9Q-4 -13 -4 -17Q-6 -24 -9 -21L-13 -24'],
    ['#65fff3', 'M.5 -7Q3 -8 5 -11Q7 -14 8 -11T11 -13L15 -16'],
    ['#aa91ff', 'M-1 -6Q3 -7 2 -12Q0 -17 4 -17T8 -22L10 -27'],
    ['#ffbd70', 'M-2 -2L1 -3M-.8 -18Q-3 -23 -2 -26'],
  ]) {
    const cord = new Path2D(line);
    ink(g, cord, '#352137', .79);
    ink(g, cord, color, .46);
    ink(g, cord, '#fff3d3', .11);
  }
  return g.canvas;
}

// The two log shelves stay beside the trunk in plan even when the crown
// reaches its icon-size limit. Individual beads resolve at walking zoom.
function giftsPlate() {
  const g = plate(288, 32, 16, 16);
  const colors = ['#65fcff', '#ff738d', '#f6ec75', '#c997ff'];
  for (const [x, y, yaw] of [[-8, 2, .26], [7, 5, -.34]]) {
    g.save();
    g.translate(x, y);
    g.rotate(yaw);
    g.fillStyle = '#584030';
    g.fillRect(-6, -2, 12, 5);
    g.fillStyle = '#ce8b4e';
    g.fillRect(-5.7, -1.7, 11.4, 2.9);
    for (let k = 0; k < 3; k++) {
      const beads = new Path2D();
      beads.arc(k * 3.4 - 3.4, -.45, 1.1, 0, Math.PI * 2);
      ink(g, beads, '#452d3a', .98);
      ink(g, beads, colors[k + (yaw > 0)], .67);
    }
    g.restore();
  }
  return g.canvas;
}

let lawn, willow, gifts;

export function drawGivingGround(g, { sx, sy, w, h }) {
  const { x, y } = givingTree;
  if (sx(x - 16) > w || sx(x + 16) < 0 || sy(y - 16) > h || sy(y + 16) < 0) return;
  lawn ??= grassPlate();
  g.drawImage(lawn, x - 16, y - 16, 32, 32);
}

export function drawGivingTree(g, { sx, sy, z, w, h }) {
  const { x, y } = givingTree;
  const side = Math.min(296 / z, 32, 16 + 12 / z);
  const base = Math.min(215 / z, 3.4 + 6 / z);
  const width = Math.max(side, base) / 2;
  if (sx(x - width) > w || sx(x + width) < 0 ||
      sy(y - side * .85) > h || sy(y + Math.max(side * .15, base / 2)) < 0) return;
  willow ??= willowPlate();
  g.drawImage(willow, x - side / 2, y - side * .85, side, side);
  if (z > 1.2) {
    gifts ??= giftsPlate();
    g.drawImage(gifts, x - base / 2, y - base / 2, base, base);
  }
}
