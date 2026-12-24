// Reuse the channel calculations from the simulation. No fresh terrain walks
// are needed to replay a packet, even for a flood with hundreds of senders.
import { LOW, HIGH, clamp } from './scene.mjs';
import { modem, txPower } from './rf.mjs';
import { receptionPath } from './forwarding.mjs';

// Reserve negative codes for every sub-threshold sample. Rounding a
// -0.2 dB margin to zero used to light receivers that could not demodulate.
export function marginCode(db) {
  return clamp(db < 0 ? Math.min(-1, Math.round(db)) : Math.round(db), -127, 127);
}

export function pulseFields(c, scans, trial, heat, source, frame) {
  const threshold = modem(c).threshold,
    positions = {},
    margins = [];
  for (const { from, snapshot } of trial.events) {
    const { nodes, loss } = scans[snapshot],
      n = nodes.length;
    if (!positions[snapshot]) {
      const points = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        points[2 * i] = nodes[i].x;
        points[2 * i + 1] = nodes[i].y;
      }
      positions[snapshot] = points;
    }
    const budget = txPower(c, nodes[from]) - threshold;
    const values = new Int8Array(n);
    for (let i = 0; i < n; i++) values[i] = marginCode(budget - loss[from * n + i]);
    margins.push(values);
  }
  // A full-grid estimate describes a virtual handheld at the first sender's
  // snapshot. Subsequent pulses use link budgets at the actual receivers.
  const first = trial.events[0];
  let raster = null;
  if (heat && first && first.from === source && first.snapshot === frame) {
    raster = new Int8Array(heat.length);
    for (let i = 0; i < heat.length; i++) raster[i] = marginCode(heat[i] - threshold);
  }
  return { raster, margins, positions };
}

export function groupReach(result, audience, friend) {
  if (friend >= 0 || !audience?.length || !result.probes) return null;
  return (100 * audience.reduce((n, id) => n + result.reach[id], 0)) / (audience.length * result.probes);
}

// Derive the scene from the playhead rather than keeping mutable playback
// state. Jumping backwards must hide every later receipt, relay and ACK.
export function atTime(trial, seconds) {
  const active = [],
    relays = [];
  let snapshot = trial.snapshot;
  for (let i = 0; i < trial.events.length; i++) {
    const event = trial.events[i];
    if (event.t > seconds) break;
    snapshot = event.snapshot;
    if (event.parent >= 0) relays.push(event);
    if (event.end > seconds) active.push(i);
  }
  return { active, relays, snapshot, done: seconds >= trial.end };
}
export function decoded(summary, time) {
  return summary?.at != null && summary.at <= time;
}
export function transmitted(summary, events, time) {
  return summary?.tx >= 0 && events[summary.tx]?.t <= time;
}

// Expose the path only once this particular recipient has decoded the
// full packet. The ACK has an independent route on the same clock.
export function decodedPath(trial, id, time, reply = false) {
  const status = (reply ? trial.backward : trial.forward)?.[id];
  return decoded(status, time) ? receptionPath(trial, id, reply) : [];
}

const SIZE = 210,
  cells = SIZE * SIZE,
  cellSize = (HIGH - LOW) / SIZE;
const inks = [
  [175, 255, 125],
  [79, 227, 255],
  [255, 185, 74],
];

// A localized display interpolation only. Rasterize receiver observations
// with a compact 42 m kernel, tapering to transparent outside sampled areas.
// No extrapolation to empty parts of the site. Packet outcomes never use it.
function scratchGrid() {
  return { weights: new Float32Array(cells), sums: new Float32Array(cells), touched: new Uint16Array(cells) };
}

export function footprint(points, margin, scratch = scratchGrid()) {
  const { weights, sums, touched } = scratch;
  let count = 0;
  for (let i = 0; i < margin.length; i++) {
    if (margin[i] === -127) continue;
    const cx = (points[2 * i] - LOW) / cellSize - 0.5,
      cy = (points[2 * i + 1] - LOW) / cellSize - 0.5;
    for (let y = Math.max(0, Math.ceil(cy - 3.5)); y <= Math.min(SIZE - 1, cy + 3.5); y++)
      for (let x = Math.max(0, Math.ceil(cx - 3.5)); x <= Math.min(SIZE - 1, cx + 3.5); x++) {
        const r2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (r2 >= 12.25) continue;
        const w = (1 - r2 / 12.25) ** 2 / (0.4 + r2),
          k = y * SIZE + x;
        if (!weights[k]) touched[count++] = k;
        weights[k] += w;
        sums[k] += w * margin[i];
      }
  }
  const power = new Int8Array(count),
    alpha = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const k = touched[i],
      weight = weights[k];
    power[i] = marginCode(sums[k] / weight);
    alpha[i] = Math.min(255, weight * 600);
    weights[k] = sums[k] = 0;
  }
  return { power, alpha, indices: touched.slice(0, count) };
}

// A distance sweep of the available RF samples, stretched to fit a
// transmission. It never decides arrivals or produces signal in dead spots.
// Normalize by the farthest usable sample, not a preset radio range.
export function sweepTimes(tile, x, y) {
  const { power, indices } = tile;
  const radius = new Float32Array(power.length);
  let max = cellSize;
  for (let i = 0; i < power.length; i++) {
    const k = indices ? indices[i] : i;
    const d = Math.hypot(
      LOW + ((k % SIZE) + 0.5) * cellSize - x,
      LOW + (Math.floor(k / SIZE) + 0.5) * cellSize - y,
    );
    radius[i] = d;
    if (power[i] >= 0) max = Math.max(max, d);
  }
  for (let i = 0; i < radius.length; i++) radius[i] /= max;
  return radius;
}

export class PulseLayer {
  constructor(trial, fields) {
    this.trial = trial;
    this.fields = fields;
    this.tiles = new Map();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(SIZE, SIZE);
    this.palette = new Uint8Array(256);
    this.scratch = scratchGrid();
  }

  tile(i) {
    if (i === 0 && this.fields.raster) return (this.initial ??= { power: this.fields.raster });
    if (!this.tiles.has(i)) {
      const e = this.trial.events[i];
      const tile = footprint(this.fields.positions[e.snapshot], this.fields.margins[i], this.scratch);
      // Keep long private floods bounded on phones. A backward seek can
      // rebuild an evicted visual tile from the original RF observations.
      if (this.tiles.size >= 96) this.tiles.delete(this.tiles.keys().next().value);
      this.tiles.set(i, tile);
    }
    return this.tiles.get(i);
  }

  ink(e) {
    return inks[e.reply ? 2 : e.wave ? 1 : 0];
  }

  paint(ctx, active, time, x, y, extent) {
    if (!active.length || !this.fields) return;
    const rgba = this.image.data;
    rgba.fill(0);
    // Strongest opacity wins where transmissions overlap. This keeps a
    // simultaneous burst legible without implying powers add linearly in dB.
    for (const i of active) {
      const e = this.trial.events[i],
        phase = clamp((time - e.t) / (e.end - e.t), 0, 1);
      const color = this.ink(e);
      const tile = this.tile(i);
      const { power, alpha, indices } = tile;
      const xy = this.fields.positions?.[e.snapshot];
      if (xy && !tile.times) tile.times = sweepTimes(tile, xy[e.from * 2], xy[e.from * 2 + 1]);
      // Only traffic uses the signal-margin palette. The packet replay
      // computes a distance sweep directly from each sampled cell.
      if (!tile.times) {
        const sweep = 52 * (1 - phase);
        const base = 76 + 50 * Math.sin(phase * Math.PI);
        for (let m = -127; m <= 127; m++) {
          const level = clamp((m + 8) / 17, 0, 1);
          const contour = Math.max(0, 1 - Math.abs(m - sweep) / 7);
          this.palette[m + 127] = level * (base + 120 * contour);
        }
      }
      for (let k = 0; k < power.length; k++) {
        const p = (indices ? indices[k] : k) * 4;
        let intensity;
        if (tile.times) {
          const behind = phase * 1.08 - tile.times[k];
          if (behind < -0.01 || power[k] < 0) continue;
          const front = Math.max(0, 1 - Math.abs(behind) / 0.067);
          const level = clamp(power[k] / 30, 0, 1);
          intensity = Math.min(255, 55 + level * 64 + front * 155);
        } else intensity = this.palette[power[k] + 127];
        if (alpha) intensity *= alpha[k] / 255;
        if (intensity <= rgba[p + 3]) continue;
        const light = clamp((intensity - 115) / 150, 0, 1);
        rgba[p] = color[0] + (255 - color[0]) * light;
        rgba[p + 1] = color[1] + (255 - color[1]) * light;
        rgba[p + 2] = color[2] + (255 - color[2]) * light;
        rgba[p + 3] = intensity;
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
    ctx.drawImage(this.ctx.canvas, x, y, extent, extent);
  }
}
