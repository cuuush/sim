import { groves } from './public-spaces.mjs';

// The purple hammock symbols on the 2026 guide belong to the woodland,
// separate from the green stage markers. Let existing labels win ties.
let sign, sling, stripe, cords;
export function drawGroveLabels(g, { sx, sy, z, free, reserve }) {
  if (z < 1.25 || z > 9) return;
  sign ??= new Path2D('M-7-3Q0 3 7-3Q2 8-4 3Z M-8-5L-5 6 M8-5L5 6');
  g.save();
  g.globalAlpha *= Math.min(1, (z - 1.25) * 3, 9 - z);
  g.font = '800 10px Manrope, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  for (const [u, v] of groves) {
    const x = sx(u), y = sy(v);
    if (!free(x, y, 10, 10)) continue;
    reserve(x, y, 10, 10);
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.arc(0, 0, 9.5, 0, Math.PI * 2);
    g.fillStyle = '#953d9f';
    g.strokeStyle = '#271735';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    g.fillStyle = g.strokeStyle = '#fff3d4';
    g.lineWidth = 1;
    g.stroke(sign);
    g.fill(sign);
    g.restore();
    if (z < 4 || !free(x, y + 20, 34, 7)) continue;
    reserve(x, y + 20, 34, 7);
    g.strokeStyle = '#28162f';
    g.fillStyle = '#fff7da';
    g.lineWidth = 3;
    g.strokeText('HAMMOCKS', x, y + 20);
    g.fillText('HAMMOCKS', x, y + 20);
  }
  g.restore();
}

const fabrics = ['#ff9973', '#61d4d0', '#b99af4', '#f7cd6a', '#ee7ab3'];
export function drawHammocks(g, { people, hammocks }, { sx, sy, w, h, z }, detail) {
  if (!detail || !hammocks?.length || sx(1110) > w || sx(1330) < 0 || sy(525) > h || sy(700) < 0) return;
  sling ??= new Path2D('M-1.18 0 Q-0.28 -0.91 1.18 0 Q0.04 1.03 -1.18 0Z');
  stripe ??= new Path2D('M-1.04 0 Q0.04 0.75 1.04 0');
  cords ??= new Path2D('M-1.54 0 H-1.02 M1.54 0 H1.02');
  const scale = Math.max(z, 4.4), margin = 1.65 * scale;
  g.save();
  g.globalAlpha *= detail;
  for (let i = 0; i < hammocks.length; i += 4) {
    const id = hammocks[i], px = hammocks[i + 1], py = hammocks[i + 2];
    const x = sx(px), y = sy(py);
    if (x < -margin || y < -margin || x > w + margin || y > h + margin) continue;
    // A manually moved wearer leaves the hammock behind.
    if (px !== people[2 * id] || py !== people[2 * id + 1]) continue;
    g.save();
    g.translate(x, y);
    g.rotate(hammocks[i + 3]);
    g.scale(scale, scale);
    g.lineWidth = Math.max(0.07, 0.95 / scale);
    g.strokeStyle = '#182a27';
    g.stroke(cords);
    g.fillStyle = fabrics[(i / 4) % fabrics.length];
    g.fill(sling);
    g.stroke(sling);
    g.lineWidth = 0.08;
    g.strokeStyle = '#fff3c7';
    g.stroke(stripe);
    g.beginPath();
    g.arc(-0.49, -0.01, 0.185, 0, Math.PI * 2);
    g.fillStyle = '#392537';
    g.fill();
    if (z >= 8) {
      g.beginPath();
      g.arc(-0.43, 0.01, 0.125, 0, Math.PI * 2);
      g.fillStyle = '#e1a876';
      g.fill();
      g.beginPath();
      g.ellipse(0.07, 0, 0.36, 0.18, 0, 0, Math.PI * 2);
      g.fillStyle = '#1b4654';
      g.fill();
    }
    g.restore();
  }
  g.restore();
}

// Main Street has shop fronts on both sides of the pedestrian corridor.
// Give the shaded aprons and the landmark tent their own colors at scale.
let lane, stalls, eaves, flags, tent, panels;
export function drawMarket(g, { sx, sy, w, h, z }, foreground) {
  if (z < 0.46 || sx(685) > w || sx(853) < 0 || sy(974) > h || sy(1028) < 0) return;
  g.save();
  if (!foreground) {
    lane ??= new Path2D('M688 981L835 984L853 1023L693 1021Z');
    stalls ??= new Path2D('M693 986L833 989 M701 1015L846 1018');
    g.fillStyle = '#d5ba6f53';
    g.fill(lane);
    g.lineWidth = 5.5;
    g.strokeStyle = '#ffe1a16b';
    g.stroke(stalls);
    g.restore();
    return;
  }
  // The Brainery's ochre roof and open front face the main aisle.
  g.translate(746, 1009);
  g.rotate(Math.PI / 180);
  tent ??= new Path2D('M-6 -3.33H6V3.33H-6Z');
  panels ??= new Path2D('M-6 -3.33L-2 0L-6 3.33Z M6 -3.33L2 0L6 3.33Z M-2 0L-6 3.33H6L2 0Z');
  g.fillStyle = '#ffc451';
  g.fill(tent);
  g.fillStyle = '#e57829';
  g.fill(panels);
  g.lineWidth = 0.26;
  g.strokeStyle = '#623826';
  g.stroke(tent);
  g.fillStyle = '#602958';
  g.fillRect(-2.9, -3.5, 5.8, 1.1);
  if (z >= 9) {
    g.fillStyle = '#ffe391';
    g.font = 'bold 0.76px sans-serif';
    g.textAlign = 'center';
    g.fillText('BRAINERY', 0, -2.66);
  }
  g.restore();
  if (z < 1.8) return;
  // Small alternating pennants, batched across the two shop rows.
  if (!eaves) {
    eaves = new Path2D();
    flags = fabrics.map(() => new Path2D());
    for (let k = 0; k < 2; k++) for (let j = 0; j < 7; j++) {
      const x = 693 + j * 20 + k * 8, y = 987 + j * 0.33 + k * 27;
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
  g.strokeStyle = '#472b38';
  g.lineWidth = 0.13;
  g.stroke(eaves);
  flags.forEach((p, i) => { g.fillStyle = fabrics[i]; g.fill(p); });
  g.restore();
}
