import { M } from './map-scale.mjs';
import { structures } from './structures.mjs';
import { ga, audienceTent, sunArch, sunShades, gateWings } from './entrance.mjs';

const fabrics = ['#e64e49', '#ff9737', '#ffd34a', '#e9833d', '#ee6794', '#3d8cf2'];
const ink = '#372d3d';
const brainery = structures.find(s => s.name === 'Main Street · Brainery');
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

// A smaller, side-facing presentation platform with covered seating.
function workshop(g, z) {
  place(g, audienceTent);
  const { width: w, depth: d } = audienceTent;
  box(g, '#f9f7ef', -w / 2, -d / 2, w, d);
  box(g, '#ced9e4', 0, -d / 2, w / 2, d);
  if (z >= 2) {
    for (let j = 1; j < 6; j++) box(g, '#8998a5', -w / 2, -d / 2 + j * d / 6, w, 0.13);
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

// The golden sun gate is distinct from the double tower at the queue.
// The 2025 photo shows gold wings, pale blue trim and a central sign.
// https://edmidentity.com/wp-content/uploads/2025/06/SX22106-1024x683.jpg
let arch, wing, trim, halo;
function sunlight(g, z) {
  place(g, sunArch);
  arch ??= new Path2D('M-12.8 2Q-11 -5 -6 2Q0 -12 6 2Q11 -5 12.8 2');
  trim ??= new Path2D('M-6 2Q0 -10 6 2');
  wing ??= new Path2D('M5 .7Q5 -5.2 2 -8.2Q8 -6.8 9 -1.4L7.5 -2L8.8 -1L6.1 .8Z');
  halo ??= new Path2D('M2.7 -7.7Q7 -5.6 7.2 -1.1M4 -6Q6 -4 6.1 -1');
  line(g, arch, ink, 2.8);
  line(g, arch, '#ffb43e', 2.15);
  line(g, trim, '#83e3d8', 0.78);
  for (const dir of [1, -1]) {
    g.save();
    g.scale(dir, 1);
    fill(g, wing, '#ffd354');
    line(g, wing, '#ad6029', 0.23);
    if (z > 2) line(g, halo, '#fff4d0', 0.59);
    g.restore();
  }
  box(g, '#994b22', -4.4, -5.8, 8.8, 1.75);
  if (z >= 8) text(g, 'ELECTRIC FOREST', 0.83, 0, -4.86);
  g.restore();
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
  if (visible(brainery, 20)) workshop(g, z);
  if (visible(barn, 12)) rodeo(g, barn, z);
  if (visible(gatehouse, 9)) rodeo(g, gatehouse, z);
  for (let i = 0; i < sunShades.length; i++) {
    const s = sunShades[i];
    if (!visible(s, 13)) continue;
    shade(g, s, i < 2 ? '#ec7130' : i < 8 ? fabrics[i - 2] : '#7ad3d9c7', z);
  }
  if (z >= 0.85) {
    if (visible(sunArch, 15)) sunlight(g, z);
    if (visible(ga, 30)) arrival(g, z);
  }
  g.restore();
  if (z < 1.8 || sx(680) > w || sx(854) < 0 || sy(978) > h) return;
  // Small alternating pennants, batched across the two shop rows.
  if (!eaves) {
    eaves = new Path2D();
    flags = fabrics.map(() => new Path2D());
    for (let k = 0; k < 2; k++) for (let j = 0; j < 8; j++) {
      if (k && j === 2) continue; // The Brainery occupies this bay.
      const x = 683 + j * 20 + k * 6, y = 986 + j * 0.33 + k * 28;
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
