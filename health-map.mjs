// Queue depth counts packets waiting at each radio. A drop is a separate
// observation: the radio can be empty now and still have dropped a packet.
import { footprint } from './pulse.mjs';
import { queueCapacity } from './health.mjs';

export const heatLegend = [
  ['#54dfbf', 'Empty'],
  ['#ffe177', '1–7'],
  ['#ff994b', '8–15'],
  ['#ff536b', 'Full'],
  ['#ff98ea', 'Drop'],
];
const rgb = heatLegend.map(([hex]) =>
  hex
    .slice(1)
    .match(/../g)
    .map((byte) => parseInt(byte, 16)),
);
export const queueBand = (depth) =>
  depth === 0 ? 0 : depth < queueCapacity / 2 ? 1 : depth < queueCapacity ? 2 : 3;

// Depth is sampled at each integer second. Drops refer to the preceding
// completed second. These views never read a future sample while scrubbing.
export function queueSample(health, second) {
  const offset = health.stream ? 0 : second * health.n;
  const depth = health.depth.subarray(offset, offset + health.n);
  const bands = [[], [], [], []],
    lost = [];
  for (let id = 0; id < depth.length; id++) {
    bands[queueBand(depth[id])].push(id);
    if (health.drops[offset + id]) lost.push(id);
  }
  return { second, depth, bands, lost };
}

// Reuse the RF overlay's compact 42 m kernel, with one measurement per
// radio. 'power' here is the rounded distance-weighted mean queue depth.
// Only the background glow is smoothed. Markers always use the exact sample.
export function queueGlow(pixels, xy, depth, scratch) {
  const { indices, power, alpha } = footprint(xy, depth, scratch);
  pixels.fill(0);
  for (let i = 0; i < indices.length; i++) {
    const k = indices[i] * 4,
      band = queueBand(power[i]);
    const color = rgb[band];
    pixels[k] = color[0];
    pixels[k + 1] = color[1];
    pixels[k + 2] = color[2];
    pixels[k + 3] = alpha[i] * (band ? 0.56 : 0.3);
  }
}

// Outline the radios that dropped a packet regardless of their current
// queue depth. Batch both strokes so a surge costs just two canvas paths.
export function dropRings(ctx, ids, xy, sx, sy, radius, w, h, radios, users) {
  if (!ids.length) return;
  ctx.beginPath();
  for (const id of ids) {
    if (!users && !radios[id].beacon) continue;
    const x = sx(xy[2 * id]),
      y = sy(xy[2 * id + 1]);
    if (x < -14 || x > w + 14 || y < -14 || y > h + 14) continue;
    const r = radios[id].beacon ? 9 : radius + 3;
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#310f28';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.strokeStyle = heatLegend[4][0];
  ctx.stroke();
}
