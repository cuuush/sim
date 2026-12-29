import { M } from './map-scale.mjs';
import { structures } from './structures.mjs';
import { ga, audienceTent, brainery, sunArch, sunBays, givingTree, sunShades, gateWings } from './entrance.mjs';

const fabrics = ['#e64e49', '#ff9737', '#ffd34a', '#e9833d', '#ee6794', '#3d8cf2'];
const ink = '#372d3d';
const barn = structures.find(s => s.name === 'Horse arena · south roof');
const gatehouse = structures.find(s => s.name === 'Horse arena · gatehouse');

// All roof drawing is in metres local to the registered footprint. The
// off-season aerial shows a large pale gable immediately south of the
// horse arena and a smaller green roof at the entrance to Tripolee.
function place(g, s) {
  g.save();
  g.translate(s.x, s.y);
  g.rotate(s.angle * Math.PI / 180);
  g.scale(1 / M, 1 / M);
}
function box(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
function line(g, path, color, width) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke(path);
}
function fill(g, path, color) {
  g.fillStyle = color;
  g.fill(path);
}
function text(g, word, size, x, y) {
  g.fillStyle = '#fff8d2';
  g.font = '900 ' + size + 'px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(word, x, y);
}

let barnDetail;
function rodeo(g, s, z) {
  place(g, s);
  const w = s.width, d = s.depth, big = s === barn;
  const l = -w / 2, t = -d / 2;
  box(g, big ? '#f3f0db' : '#8cc6ac', l, t, w, d);
  box(g, big ? '#adb7c1' : '#3f7b74', l, 0, w, d / 2);
  if (z > 2.2) {
    for (let u = l + 0.7; u < w / 2; u += 1.2)
      box(g, '#52617250', u, t, 0.12, d);
    box(g, big ? '#fffcde' : '#c3e7ba', l, -0.25, w, 0.56);
    box(g, big ? '#8b392f' : '#654537', l, d / 2 - 1.6, w, 1.6);
    for (const u of [-1.54, 0.04]) {
      box(g, '#572926', u, d / 2 - 1.6, 1.5, 1.6);
      g.save();
      g.translate(u, d / 2 - 1.6);
      barnDetail ??= new Path2D('M0 0L1.5 1.6M0 1.6L1.5 0');
      line(g, barnDetail, '#ffe8b7', 0.14);
      g.restore();
    }
    if (big) for (const u of [-7, 7]) {
      box(g, '#7b3d2e', u - 1.1, -0.9, 2.2, 2.2);
      box(g, '#a2c8b1', u - 1.3, -1.2, 2.6, 2.1);
      box(g, '#4f7773', u - 1.3, -0.2, 2.6, 1.2);
    }
  }
  if (z >= 6 && big) {
    box(g, '#662f28', -3.4, -1.1, 6.8, 2.2);
    text(g, 'BARN', 1.55, 0, 0.13);
  }
  g.strokeStyle = ink;
  g.lineWidth = 0.4;
  g.strokeRect(l, t, w, d);
  g.restore();
}

let fabric, facets, ribs;
function shade(g, s, color, z) {
  place(g, s);
  g.scale(s.width, s.depth);
  fabric ??= new Path2D('M-.5 -.5Q0 -.24 .5 -.5Q.22 0 .5 .5Q0 .24 -.5 .5Q-.22 0 -.5 -.5Z');
  facets ??= new Path2D('M-.5 -.5Q0 -.24 .5 -.5L0 0Z M.5 -.5Q.22 0 .5 .5L0 0Z');
  ribs ??= new Path2D('M-.5 -.5L.5 .5 M-.5 .5L.5 -.5');
  g.translate(0.04, 0.07);
  fill(g, fabric, '#201d295e');
  g.translate(-0.04, -0.07);
  fill(g, fabric, color);
  fill(g, facets, '#fff6c749');
  if (z >= 2.3) line(g, ribs, '#57303f5e', 0.011);
  line(g, fabric, '#402442c9', 0.018);
  g.restore();
}

// One continuous white ridge, with the smaller platform at its south end.
function workshop(g, z) {
  place(g, audienceTent);
  const { width: w, depth: d } = audienceTent;
  box(g, '#f9f7ef', -w / 2, -d / 2, w, d);
  box(g, '#ced9e4', 0, -d / 2, w / 2, d);
  if (z >= 2) {
    for (let j = 1; j < 9; j++) box(g, '#8998a5', -w / 2, -d / 2 + j * d / 9, w, 0.13);
    box(g, '#ffffed', -0.23, -d / 2, 0.46, d);
  }
  g.strokeStyle = ink;
  g.lineWidth = 0.28;
  g.strokeRect(-w / 2, -d / 2, w, d);
  g.restore();
  place(g, brainery);
  g.rotate(Math.PI);
  box(g, '#19415d', -7.5, -4, 15, 8);
  box(g, '#2087ac', -7.2, -3.7, 14.4, 3.9);
  box(g, '#ffbd4c', -7.2, 0, 14.4, 0.36);
  if (z >= 11) text(g, 'BRAINERY', 1.88, 0, 2);
  g.restore();
}

// The Main Street arch is separate from the security towers. The elevated
// photo shows depth through all three spans. Project the barrels in plan,
// with the gold and turquoise fascia facing the approach (+local y).
// https://edmidentity.com/wp-content/uploads/2025/06/SX22106-1024x683.jpg
let crown, feathers, tassels;
function sunlight(g, z) {
  place(g, sunArch);
  const d = sunArch.depth / 2;
  g.lineJoin = 'round';
  // A low side tunnel casts a shorter shadow than the central span.
  for (let i = 0; i < 3; i++) {
    const x = sunBays[i], w = sunBays[i + 1] - x, h = i === 1 ? 2.8 : 1.35;
    box(g, '#251d365c', x + h, -d - h / 2, w, 2 * d);
  }
  for (let i = 0; i < 3; i++) {
    const x = sunBays[i], w = sunBays[i + 1] - x;
    // Crown lighting across the curved roof, with ribs along its depth.
    const gold = g.createLinearGradient(x, 0, x + w, 0);
    gold.addColorStop(0, '#a3481b');
    gold.addColorStop(0.18, '#ffb026');
    gold.addColorStop(0.42, '#fff6ac');
    gold.addColorStop(0.63, '#ffd552');
    gold.addColorStop(0.87, '#ee8a1e');
    gold.addColorStop(1, '#903218');
    box(g, gold, x, -d, w, 2 * d);
    g.strokeStyle = ink;
    g.lineWidth = z < 3 ? 0.55 : 0.18;
    g.strokeRect(x, -d, w, 2 * d);
    if (z >= 3) {
      const count = i === 1 ? 14 : 6;
      for (let j = 1; j < count; j++) {
        const u = x + w * (1 - Math.cos(j * Math.PI / count)) / 2;
        box(g, '#9e451768', u - 0.04, -d, 0.08, 2 * d);
      }
      box(g, '#ac5518', x, -d, w, 0.19);
      box(g, '#fffcdf', x, -d + 0.19, w, 0.11);
      box(g, '#7cdadf', x, d - 0.5, w, 0.44);
    }
  }
  for (const x of sunBays) {
    box(g, '#412d31', x - 0.39, -d - 0.3, 0.78, 2 * d + 0.6);
    box(g, '#a77536', x - 0.23, -d, 0.46, 2 * d);
    for (const y of [-d, d]) {
      box(g, '#f39a23', x - 0.39, y - 0.28, 0.78, 0.56);
      box(g, '#ffd579', x - 0.25, y - 0.17, 0.5, 0.34);
    }
  }
  // The two feather fans and centre plaque are compressed into the
  // approach edge. Their upright silhouette is never laid across the path.
  crown ??= new Path2D('M.6 1.26Q3 0 6.3 -.33Q8.9 .4 10.7 1.84L7.4 2.32Q4.3 1.85 .6 2Z');
  feathers ??= new Path2D('M2.4 1.25L4.9 .2L4 1.22L6.2 -.1L5.7 1.36L7.35 .43L7.18 1.55L8.3 .87L8.8 1.77Z');
  tassels ??= new Path2D('M2.2 1.69L5.8 1.63L7.4 1.95L10.1 1.68');
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    fill(g, crown, '#ffbb39');
    line(g, crown, '#803f26', 0.12);
    fill(g, feathers, '#fffae0');
    line(g, tassels, '#7be6df', 0.35);
    g.restore();
  }
  box(g, '#512820', -2.98, 0.94, 5.96, 1.28);
  box(g, '#b15522', -2.86, 1.03, 5.72, 1.09);
  if (z >= 7) text(g, 'ELECTRIC FOREST', 0.48, 0, 1.62);
  g.restore();
}

// Ground-level details come from the willow photo in EDM Identity's
// February 2026 trinkets feature. Cache the painted landmark like the
// pine plates so pendant branches and individual gifts cost one blit.
function willowPlate() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  g.translate(256, 400);
  g.scale(16, 16);
  g.lineJoin = g.lineCap = 'round';
  const bark = '#342a27';
  const trunk = new Path2D('M-3 .8Q-1.2 -.8 -1.5 -5L-4.8 -12L-3.8 -13L-.7 -9L-1 -16L1 -16L1.2 -8L5 -12L5.7 -11L1.7 -5Q1.2 -.4 3 .9Z');
  const leaves = new Path2D('M-11 1Q-10 -10 -8 -15Q-6 -21 -.2 -21Q8 -21 9 -12L11 .7L8.5 -3L8.1 -.8L6 -6L5.3 -3Q4 -10 0 -12Q-4 -10 -5.5 -2L-6 -5L-8 .3L-8 -3Z');
  fill(g, new Path2D('M-9 1Q-3 -3 6 -1L15 3L4 3.8L-7 3Z'), '#17332677');
  line(g, trunk, bark, 0.78);
  fill(g, trunk, '#a16c3f');
  line(g, new Path2D('M-1.25 -.3Q-.4 -3.6 -1 -6L-3 -10M.6 -4L1 -6L3 -9'), '#f2cd9b', 0.43);
  line(g, leaves, '#122f2d', 1.15);
  fill(g, leaves, '#285e3c');
  const sprig = new Path2D('M0 0Q-3 -8 2 -10Q6 -9 4 .7L2.9 -2L2.1 2L1.5 -3Z');
  const glint = new Path2D('M-.1 -3Q-.9 -8 1.6 -8.7M1 -5L1.6 -7.6M3.6 -2.7L3.6 -3.7');
  for (const [x,y,r,s,color] of [
    [-10, -3, .15, 1.28, '#78ab42'], [5, -4, -.09, 1.31, '#468448'],
    [-7, -7, .13, 1.33, '#a2c848'], [1, -9, -.13, 1.19, '#73ae47'],
    [-3.5, -11, .08, 1.17, '#a6c94a'], [-5, -6, .21, 1, '#79a73e'],
    [1.9, -6.5, -.15, 1, '#559143'], [-2, -8.2, -.04, .96, '#83b942'],
  ]) {
    g.save();
    g.translate(x, y);
    g.rotate(r);
    g.scale(s, s);
    line(g, sprig, '#265537', 0.46);
    fill(g, sprig, color);
    line(g, glint, '#f3fba9', 0.24);
    g.restore();
  }
  // Coloured cords around the trunk, log shelves and bead bracelets.
  line(g, new Path2D('M-1.6 -2Q0 -1.8 1.4 -3M-1.6 -6L1.6 -7'), '#71ffd2', 0.26);
  line(g, new Path2D('M1.4 -4L-1.6 -5'), '#ff81cf', 0.23);
  for (const [x,y] of [[-5,0],[1.6,.3],[-1.8,1.7]]) {
    box(g, bark, x, y, 3.4, 1.27);
    box(g, '#d39d5f', x + 0.12, y + .12, 3.16, .57);
    box(g, '#ff6e8c', x + .22, y - .42, .69, .56);
    box(g, '#f9ee77', x + 1.07, y - .72, .68, .82);
    const beads = new Path2D();
    beads.arc(x + 2.52, y - .24, .51, 0, 2 * Math.PI);
    line(g, beads, '#70e8fb', .22);
  }
  return canvas;
}

let willow;
export function drawLandmarks(g, { sx, sy, z, w, h }, arch, tree) {
  if (arch && z >= 0.85 && sx(sunArch.x - 15) < w && sx(sunArch.x + 15) > 0 &&
      sy(sunArch.y - 15) < h && sy(sunArch.y + 15) > 0) sunlight(g, z);
  if (!tree) return;
  const { x, y } = givingTree;
  const side = Math.min(32, 20 + 12 / z, 260 / z);
  if (z < 0.52 || sx(x - side / 2) > w || sx(x + side / 2) < 0 ||
      sy(y - side) > h || sy(y + side / 4) < 0) return;
  willow ??= willowPlate();
  g.drawImage(willow, x - side / 2, y - side * 25 / 32, side, side);
}

// From the elevated view down Main Street the multicolour pennants
// follow the perimeter and the last part of the approach. They are
// decoration on the fence, without a second RF penalty for the fabric.
let trusses, canopyBays, ribsGA, rail, banner;
function gateBanner(g, x, y, color) {
  banner ??= new Path2D('M0 -3.25L1.25 -3.25V-0.9L0.64 -1.28L0 -0.9Z');
  g.save();
  g.translate(x, y);
  box(g, '#332639', -0.1, -3.43, 0.2, 3.48);
  fill(g, banner, color);
  line(g, banner, '#361e39', 0.11);
  box(g, '#ffeeb2', 0.24, -2.72, 0.74, 0.24);
  box(g, '#ffeeb2', 0.42, -2.28, 0.38, 0.38);
  g.restore();
}
function arrival(g, z) {
  place(g, ga);
  const { lanes, pitch, tower, length, arch: u, depth, bays, bay } = ga;
  const half = lanes * pitch / 2, roof = bays * bay;
  // The gate approach faces east. Internal queue rails end at the roof.
  if (!rail) {
    rail = new Path2D();
    for (let i = 0; i <= lanes; i++) {
      const y = i * pitch - half;
      rail.moveTo(-length, y);
      rail.lineTo(-depth / 2, y);
    }
  }
  if (z >= 1.3) {
    line(g, rail, '#2e4147', 0.23);
    line(g, rail, '#cee7d2', 0.11);
  }
  for (const wing of gateWings) {
    const dir = wing.side;
    box(g, '#343242', -0.2, dir < 0 ? -roof / 2 - wing.width : roof / 2, 0.4, wing.width);
    if (z >= 2.2) {
      for (let i = 0; i < wing.width; i += 3) {
        const v = dir * (roof / 2 + i);
        box(g, '#271f28', -0.31, v - 0.14, 0.62, 0.28);
        if (i % 6 === 0) gateBanner(g, 0, v, fabrics[(i / 3 + 1) % fabrics.length]);
      }
      for (let i = 0; i < 4; i++)
        gateBanner(g, u - i * 5, dir * (half + 0.7), fabrics[(i + (dir < 0 ? 2 : 0)) % fabrics.length]);
    }
  }

  g.translate(u, 0);
  g.rotate(Math.PI / 2);
  box(g, '#57332d', -tower, -1.4, 2 * tower, 2.8);
  box(g, '#ffca62', -tower, -0.8, 2 * tower, 1.6);
  if (z >= 2.2) {
    if (!trusses) {
      trusses = new Path2D();
      for (let j = -9; j < 9; j += 1.5) {
        trusses.moveTo(j, 0.8);
        trusses.lineTo(j + 0.75, -0.8);
        trusses.lineTo(j + 1.5, 0.8);
      }
    }
    line(g, trusses, '#703a35', 0.2);
  }
  for (const x of [-tower, tower]) {
    box(g, '#3e272e', x - 1.64, -1.64, 3.28, 3.28);
    box(g, '#ffa93d', x - 1.34, -1.34, 2.68, 2.68);
    box(g, '#6e2928', x - 0.85, -0.85, 1.7, 1.7);
    box(g, '#92daae', x - 0.47, -0.47, 0.94, 0.94);
  }
  if (z >= 5) {
    box(g, '#673332', -6, -1.14, 12, 2.28);
    text(g, 'ELECTRIC FOREST', 1.18, 0, 0.15);
  }
  g.translate(0, u);
  // Transverse marquee, with fourteen uninterrupted peaked bays.
  if (!canopyBays) {
    canopyBays = new Path2D();
    ribsGA = new Path2D();
    for (let i = 0; i < bays; i++) {
      const x = -roof / 2 + i * bay;
      canopyBays.moveTo(x, depth / 2);
      canopyBays.lineTo(x + bay / 2, 0);
      canopyBays.lineTo(x + bay, depth / 2);
      canopyBays.closePath();
      ribsGA.moveTo(x, -depth / 2);
      ribsGA.lineTo(x, depth / 2);
    }
  }
  box(g, '#453743', -roof / 2 - 0.26, -depth / 2 - 0.28, roof + 0.52, depth + 0.56);
  box(g, '#fffcf5', -roof / 2, -depth / 2, roof, depth);
  fill(g, canopyBays, '#ccd9e2');
  if (z > 2) {
    line(g, ribsGA, '#a4b9bd', 0.16);
    box(g, '#387d81', -roof / 2, depth / 2 - 0.4, roof, 0.38);
  }
  g.restore();
}

let lane, stalls, eaves, flags;
export function drawMarket(g, { sx, sy, w, h, z }, foreground) {
  if (z < 0.46 || sx(679) > w || sx(1020) < 0 || sy(926) > h || sy(1036) < 0) return;
  const visible = (s, pad) => sx(s.x - pad) <= w && sx(s.x + pad) >= 0 &&
    sy(s.y - pad) <= h && sy(s.y + pad) >= 0;
  g.save();
  if (!foreground) {
    lane ??= new Path2D('M682 980L846 984L857 1024L687 1021Z');
    stalls ??= new Path2D('M682 986L844 989 M688 1015L853 1018');
    fill(g, lane, '#d5ba6f53');
    line(g, stalls, '#ffe1a16b', 5.5);
    g.restore();
    return;
  }
  if (visible(audienceTent, 17)) workshop(g, z);
  if (visible(barn, 12)) rodeo(g, barn, z);
  if (visible(gatehouse, 9)) rodeo(g, gatehouse, z);
  for (let i = 0; i < sunShades.length; i++) {
    const s = sunShades[i];
    if (!visible(s, 13)) continue;
    shade(g, s, i < 2 ? '#ec7130' : i < 8 ? fabrics[i - 2] : '#7ad3d9c7', z);
  }
  if (z >= 0.85) {
    if (visible(ga, 30)) arrival(g, z);
  }
  g.restore();
  if (z < 1.8 || sx(680) > w || sx(854) < 0 || sy(978) > h) return;
  // Small alternating pennants, batched across the two shop rows.
  if (!eaves) {
    eaves = new Path2D();
    flags = fabrics.map(() => new Path2D());
    for (let k = 0; k < 2; k++) for (let j = 0; j < 8; j++) {
      const x = 683 + j * 20 + k * 6, y = 986 + j * 0.33 + k * 28;
      if (k && Math.abs(x + 10 - audienceTent.x) < 10 + audienceTent.width / (2 * M)) continue;
      eaves.moveTo(x, y);
      eaves.quadraticCurveTo(x + 10, y + 2.5, x + 20, y + 0.33);
      for (let i = 1; i < 10; i++) {
        const p = flags[(j + k + i) % fabrics.length], t = i / 10;
        const px = x + i * 2, py = y + 5 * t * (1 - t) + 0.33 * t * t;
        p.moveTo(px - 0.55, py);
        p.lineTo(px, py + 0.94);
        p.lineTo(px + 0.55, py);
      }
    }
  }
  g.save();
  line(g, eaves, '#472b38', 0.13);
  flags.forEach((p, i) => fill(g, p, fabrics[i]));
  g.restore();
}
