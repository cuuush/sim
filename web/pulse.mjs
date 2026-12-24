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
    bySender = [],
    margins = [];
  for (const { from, snapshot } of trial.events) {
    // A retry or receipt from the same radio on the same waypoint has
    // exactly the same link budgets. Structured clone preserves this alias.
    const rows = (bySender[snapshot] ??= []);
    if (rows[from]) {
      margins.push(rows[from]);
      continue;
    }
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
    rows[from] = values;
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

export function footprint(points, margin, scratch = scratchGrid(), minimum = -127) {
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
  // For replay, cells below sensitivity can never light up. For traffic
  // the palette fades to zero at −8 dB. Filter *after* interpolation so
  // weak receivers influence the result exactly as before.
  const power = (scratch.power ??= new Int8Array(cells)),
    alpha = (scratch.alpha ??= new Uint8Array(cells));
  let used = 0;
  for (let i = 0; i < count; i++) {
    const k = touched[i],
      weight = weights[k];
    const level = marginCode(sums[k] / weight);
    if (level >= minimum) {
      touched[used] = k;
      power[used] = level;
      alpha[used++] = Math.min(255, weight * 600);
    }
    weights[k] = sums[k] = 0;
  }
  return { power: power.slice(0, used), alpha: alpha.slice(0, used), indices: touched.slice(0, used) };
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
    this.tileBytes = 0;
    this.pass = 0;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(SIZE, SIZE);
    this.palette = new Uint8Array(256);
  }

  get scratch() {
    return (this.gridScratch ??= scratchGrid());
  }
  dispose() {
    this.ctx.canvas.width = 0;
    this.tiles.clear();
  }

  // Large, spread-out crowds touch more cells. Bound by actual storage,
  // not only event count. During a burst, keep the already-visible tiles
  // and stream any overflow instead of evicting every tile every frame.
  storeTile(key, tile) {
    tile.bytes =
      tile.power.byteLength + tile.indices.byteLength + tile.alpha.byteLength + (tile.times?.byteLength ?? 0);
    while (this.tiles.size && (this.tiles.size >= 96 || this.tileBytes + tile.bytes > 2 * 1024 * 1024)) {
      const first = this.tiles.keys().next().value;
      const previous = this.tiles.get(first);
      if (previous.painted === this.pass) return tile;
      this.tileBytes -= previous.bytes;
      this.tiles.delete(first);
    }
    this.tiles.set(key, tile);
    this.tileBytes += tile.bytes;
    return tile;
  }

  tile(i) {
    if (i === 0 && this.fields.raster) return (this.initial ??= { power: this.fields.raster });
    const key = this.fields.margins[i];
    if (!this.tiles.has(key)) {
      const e = this.trial.events[i];
      const xy = this.fields.positions[e.snapshot];
      const tile = footprint(xy, key, this.scratch, 0);
      tile.times = sweepTimes(tile, xy[e.from * 2], xy[e.from * 2 + 1]);
      return this.storeTile(key, tile);
    }
    return this.tiles.get(key);
  }

  ink(e) {
    return inks[e.reply ? 2 : e.wave ? 1 : 0];
  }

  paint(ctx, active, time, x, y, extent, width = Infinity, height = Infinity) {
    if (!active.length || !this.fields) return;
    // At walking zoom only a handful of raster samples can be visible.
    // Keep two source pixels of padding for bilinear filtering. The sweep
    // still uses the full set of observations, including offscreen radios.
    const scale = SIZE / extent;
    const left = Math.max(0, Math.floor(-x * scale) - 2);
    const top = Math.max(0, Math.floor(-y * scale) - 2);
    const right = Math.min(SIZE, Math.ceil((width - x) * scale) + 2);
    const bottom = Math.min(SIZE, Math.ceil((height - y) * scale) + 2);
    if (left >= right || top >= bottom) return;
    const clip = left > 0 || top > 0 || right < SIZE || bottom < SIZE;
    this.pass++;
    const rgba = this.image.data;
    rgba.fill(0);
    // Strongest opacity wins where transmissions overlap. This keeps a
    // simultaneous burst legible without implying powers add linearly in dB.
    for (const i of active) {
      const e = this.trial.events[i],
        phase = clamp((time - e.t) / (e.end - e.t), 0, 1);
      const color = this.ink(e);
      const tile = this.tile(i);
      tile.painted = this.pass;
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
        const cell = indices ? indices[k] : k;
        if (
          clip &&
          (cell < top * SIZE || cell >= bottom * SIZE || cell % SIZE < left || cell % SIZE >= right)
        )
          continue;
        const p = cell * 4;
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
    this.ctx.putImageData(this.image, 0, 0, left, top, right - left, bottom - top);
    ctx.drawImage(this.ctx.canvas, x, y, extent, extent);
  }
}
