import { receivers } from './receivers.mjs';
// Reuse the channel calculations from the simulation. No fresh terrain walks
// are needed to replay a packet, even for a flood with hundreds of senders.
import { LOW, HIGH, clamp } from './scene.mjs';
import { txPower } from './rf.mjs';
import { hopColors } from './hops.mjs';
import { receptionPath, trialEnd } from './forwarding.mjs';

// Reserve negative codes for every sub-threshold sample. Rounding a
// -0.2 dB margin to zero used to light receivers that could not demodulate.
export function marginCode(db) {
  return clamp(db < 0 ? Math.min(-1, Math.round(db)) : Math.round(db), -127, 127);
}

export function pulsePositions(nodes) {
  const points = new Float32Array(nodes.length * 2);
  for (let i = 0; i < nodes.length; i++) {
    points[2 * i] = nodes[i].x;
    points[2 * i + 1] = nodes[i].y;
  }
  return points;
}

export function pulseFields(c, scans, trial, heat, source, frame) {
  const hardware = receivers(c, scans[0].nodes),
    positions = {},
    bySender = [],
    margins = [];
  for (const { from, snapshot, margins: actual } of trial.events) {
    if (actual) {
      margins.push(actual);
      positions[snapshot] ??= pulsePositions(scans[snapshot].nodes);
      continue;
    }
    // A retry or receipt from the same radio on the same waypoint has
    // exactly the same link budgets. Structured clone preserves this alias.
    const rows = (bySender[snapshot] ??= []);
    if (rows[from]) {
      margins.push(rows[from]);
      continue;
    }
    const { nodes, loss } = scans[snapshot],
      n = nodes.length;
    positions[snapshot] ??= pulsePositions(nodes);
    const budget = txPower(c, nodes[from]);
    const values = new Int8Array(n);
    for (let i = 0; i < n; i++) values[i] = marginCode(budget - loss[from * n + i] - hardware.levels[i]);
    rows[from] = values;
    margins.push(values);
  }
  // A full-grid estimate describes a virtual handheld at the first sender's
  // snapshot. Subsequent pulses use link budgets at the actual receivers.
  const first = trial.events[0];
  let raster = null;
  if (heat && first && !first.senderPose && first.from === source && first.snapshot === frame) {
    raster = new Int8Array(heat.length);
    for (let i = 0; i < heat.length; i++) raster[i] = marginCode(heat[i] - hardware.reference);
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
  return { active, relays, snapshot, done: seconds >= trialEnd(trial) };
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
// Fields, badges, event ticks and legends use a single categorical color.
// A radio can transmit different hops or message types during the same run.
export function inkFor(hex) {
  return { hex, rgb: hex.slice(1).match(/../g).map((byte) => parseInt(byte, 16)) };
}
const waveInks = hopColors.map(inkFor);

// A localized display interpolation only. Rasterize receiver observations
// with a compact 42 m kernel, tapering to transparent outside sampled areas.
// No extrapolation to empty parts of the site. Packet outcomes never use it.
function scratchGrid() {
  return { weights: new Float32Array(cells), sums: new Float32Array(cells), touched: new Uint16Array(cells) };
}

export function footprint(points, margin, scratch = scratchGrid(), minimum = -127, grid, sortRows = false) {
  const { weights, sums, touched } = scratch;
  let count = 0;
  // Bilinearly interpolate the worker's median handheld samples in dB.
  // Overlap them with the much more local radio measurements below.
  // Missing pixels at the edges taper off instead of becoming a new ray.
  if (grid) {
    const side = Math.sqrt(grid.length),
      stride = SIZE / side;
    for (let j = 0; j < side; j++) {
      const cy = (j + 0.5) * stride - 0.5;
      for (let i = 0; i < side; i++) {
        const db = grid[j * side + i];
        if (db === -127) continue;
        const cx = (i + 0.5) * stride - 0.5;
        for (let y = Math.max(0, Math.floor(cy - stride) + 1); y < Math.min(SIZE, cy + stride); y++) {
          const wy = 0.52 * (1 - Math.abs(y - cy) / stride);
          for (let x = Math.max(0, Math.floor(cx - stride) + 1); x < Math.min(SIZE, cx + stride); x++) {
            const k = y * SIZE + x,
              w = wy * (1 - Math.abs(x - cx) / stride);
            if (!weights[k]) touched[count++] = k;
            weights[k] += w;
            sums[k] += w * db;
          }
        }
      }
    }
  }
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
  // Visit dense tiles in row order once so later zoomed frames can
  // jump to the first visible row. Sparse fields and queue samples
  // retain the shorter walk over touched cells.
  const ordered = sortRows && count > cells / 6;
  const visits = ordered ? cells : count;
  let used = 0;
  for (let i = 0; i < visits; i++) {
    const k = ordered ? i : touched[i],
      weight = weights[k];
    if (!weight) continue;
    const level = marginCode(sums[k] / weight);
    if (level >= minimum) {
      touched[used] = k;
      power[used] = level;
      alpha[used++] = Math.min(255, weight * 600);
    }
    weights[k] = sums[k] = 0;
  }
  const result = { power: power.slice(0, used), alpha: alpha.slice(0, used), indices: touched.slice(0, used) };
  if (ordered) result.ordered = true;
  return result;
}

function rowStart(tile, row) {
  const first = row * SIZE;
  if (!tile.indices) return first;
  let lo = 0, hi = tile.indices.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (tile.indices[mid] < first) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// A distance sweep of the available RF samples, stretched to fit a
// transmission. It never decides arrivals or produces signal in dead spots.
// Normalize by the farthest usable sample, not a preset radio range.
export function sweepTimes(tile, x, y, coverage, reach) {
  const { power, indices, alpha } = tile;
  const radius = new Float32Array(power.length);
  let max = cellSize;
  for (let i = 0; i < power.length; i++) {
    const k = indices ? indices[i] : i;
    const dx = LOW + ((k % SIZE) + 0.5) * cellSize - x;
    const dy = LOW + (Math.floor(k / SIZE) + 0.5) * cellSize - y;
    // All coordinates are on the festival scale. Reuse each distance
    // for the sweep and the supported angular extents.
    const d = Math.sqrt(dx * dx + dy * dy);
    radius[i] = d;
    if (power[i] < 0 || (alpha && alpha[i] < 10)) continue;
    max = Math.max(max, d);
    if (!coverage) continue;
    coverage[k >>> 5] |= 1 << (k & 31);
    const bin = Math.round((Math.atan2(dy, dx) * sectors) / turn) + sectors;
    const spread = Math.min(6, 1 + Math.floor((cellSize * sectors) / (turn * Math.max(d, 1))));
    for (let j = bin - spread; j <= bin + spread; j++) {
      const slot = j % sectors;
      if (reach[slot] < d) reach[slot] = d;
    }
  }
  if (coverage) tile.radius = max;
  for (let i = 0; i < radius.length; i++) radius[i] /= max;
  return radius;
}

// A thin traveling crest connects the sender to sampled above-threshold
// paths. Keep separate angular extents for every transmitter, so a stronger
// overlapping raster cannot erase a simultaneous relay. The crest is a
// direction cue only. It never adds coverage or determines reception.
const turn = 2 * Math.PI,
  sectors = 180,
  edgeOpacity = 0.35,
  sectorAngle = turn / sectors,
  sectorX = Float32Array.from({ length: sectors }, (_, i) => Math.cos((i + 0.5) * sectorAngle)),
  sectorY = Float32Array.from({ length: sectors }, (_, i) => Math.sin((i + 0.5) * sectorAngle));
export function waveTile(tile, x, y) {
  tile.x = x;
  tile.y = y;
  const reach = (tile.reach = new Float32Array(sectors));
  // The farthest visible sample in a direction says nothing about signal
  // between it and the transmitter. Keep all supported cells, including
  // disconnected islands. One bit per cell covers both sparse and full tiles.
  const coverage = (tile.coverage = new Uint32Array(Math.ceil(cells / 32)));
  tile.times = sweepTimes(tile, x, y, coverage, reach);
  return tile;
}
// Sample at least once per display cell along the arc and group consecutive
// hits into a single stroke. A weak cell or missing sample breaks the crest.
function supportedArcs(ctx, tile, cx, cy, distance, zoom, start, span, minimum) {
  const count = Math.max(minimum, Math.ceil((distance * span) / cellSize));
  const step = span / count;
  let first = -1;
  for (let j = 0; j <= count; j++) {
    if (j < count) {
      const angle = start + (j + 0.5) * step;
      const col = Math.floor((tile.x - LOW + distance * Math.cos(angle)) / cellSize);
      const row = Math.floor((tile.y - LOW + distance * Math.sin(angle)) / cellSize);
      const k = row * SIZE + col;
      if (col >= 0 && col < SIZE && row >= 0 && row < SIZE && tile.coverage[k >>> 5] & (1 << (k & 31))) {
        if (first < 0) first = j;
        continue;
      }
    }
    if (first < 0) continue;
    const radius = distance * zoom;
    const a = start + first * step;
    ctx.moveTo(cx + radius * Math.cos(a), cy + radius * Math.sin(a));
    ctx.arc(cx, cy, radius, a, start + j * step);
    first = -1;
  }
}
function crest(ctx, tile, phase, color, x, y, zoom, width, height, emphasis) {
  const at = phase * tile.radius;
  const r = at * zoom;
  if (r < 5) return;
  const cx = x + (tile.x - LOW) * zoom,
    cy = y + (tile.y - LOW) * zoom;
  // A distant transmitter can still cross the screen. Cull only if the
  // entire 6 px crest is outside or the whole viewport is inside it.
  const dx = Math.max(0, -cx, cx - width), dy = Math.max(0, -cy, cy - height);
  const farX = Math.max(cx, width - cx), farY = Math.max(cy, height - cy);
  if (dx * dx + dy * dy > (r + 4) ** 2 || farX * farX + farY * farY < (r - 4) ** 2) return;
  ctx.beginPath();
  supportedArcs(ctx, tile, cx, cy, at, zoom, 0, turn, sectors);
  const strength = Math.min(1, phase * 6) * emphasis;
  const glow = 1 - phase * phase;
  ctx.globalAlpha = strength * glow;
  ctx.strokeStyle = color + '38';
  ctx.lineWidth = 6;
  ctx.stroke();
  // Fade the traveling highlight into the same hairline left behind
  // it. Fading all the way to zero makes the last arc flash back on.
  ctx.globalAlpha = strength * (edgeOpacity + (0.91 - edgeOpacity) * glow);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.65;
  ctx.stroke();
}

// Leave the last supported arc in each direction. Never bridge a gap
// where an obstacle or a lack of samples kept the crest from reaching.
function traceEdge(ctx, tile, phase, color, x, y, zoom, width, height) {
  const cx = x + (tile.x - LOW) * zoom;
  const cy = y + (tile.y - LOW) * zoom;
  ctx.beginPath();
  for (let j = 0; j < sectors; j++) {
    const d = tile.reach[j], r = d * zoom;
    if (r < 5 || (phase < 1 && d > phase * tile.radius)) continue;
    // Half the arc length bounds its distance from the midpoint. At
    // street zoom most settled edges are entirely beyond the viewport.
    const pad = r * sectorAngle / 2 + 2;
    const mx = cx + r * sectorX[j], my = cy + r * sectorY[j];
    if (mx < -pad || mx > width + pad || my < -pad || my > height + pad) continue;
    supportedArcs(ctx, tile, cx, cy, d, zoom, j * sectorAngle, sectorAngle, 1);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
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
      tile.power.byteLength +
      tile.indices.byteLength +
      tile.alpha.byteLength +
      (tile.times?.byteLength ?? 0) +
      (tile.coverage?.byteLength ?? 0) +
      (tile.reach?.byteLength ?? 0);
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

  sampledTile(e, key, xy, margins) {
    const grid = this.grids?.get(e);
    const previous = this.tiles.get(key);
    if (previous) {
      if (!grid || previous.grid === grid) return previous;
      this.tileBytes -= previous.bytes;
      this.tiles.delete(key);
    }
    const tile = footprint(xy, margins, this.scratch, 0, grid, true);
    tile.grid = grid;
    return this.storeTile(key, waveTile(tile, xy[2 * e.from], xy[2 * e.from + 1]));
  }
  ink(e) {
    return waveInks[e.wave] ?? waveInks[0];
  }
  tile(i) {
    const e = this.trial.events[i];
    const xy = this.fields.walking?.[e.walk] ?? this.fields.positions[e.snapshot];
    const x = xy[2 * e.from],
      y = xy[2 * e.from + 1];
    if (this.fields.raster && this.fields.margins[i] === this.fields.margins[0])
      return (this.initial ??= waveTile({ power: this.fields.raster }, x, y));
    const key = this.fields.margins[i];
    return this.sampledTile(e, key, xy, key);
  }

  paint(ctx, active, time, x, y, extent, width = Infinity, height = Infinity, trails = []) {
    if ((!active.length && !trails.length) || !this.fields) return;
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
    const fronts = [],
      rgba = this.image.data;
    const inspect = this.overview?.inspect;
    rgba.fill(0);
    let lit = false;
    // Strongest opacity wins where transmissions overlap. This keeps a
    // simultaneous burst legible without implying powers add linearly in dB.
    // Keep a dim, shrinking-in-opacity footprint after a sweep. A trail
    // never gets a transmitter gauge or contributes to radio occupancy.
    for (let n = 0; n < active.length + trails.length; n++) {
      const trail = n < active.length ? null : trails[n - active.length];
      const i = trail ? trail.index : active[n];
      const e = this.trial.events[i];
      if (this.overview?.highlight >= 0 && (e.reply || e.receipt || this.overview.highlight !== e.wave))
        continue;
      // Inspection expands only the selected event's real RF samples.
      // Other on-air packets and trails stay visible in the background.
      const selected = i === inspect;
      const emphasis = inspect >= 0 && !selected ? 0.2 : 1;
      const phase = trail || selected
        ? 1
        : (this.overview?.guide?.phase ?? clamp((time - e.t) / (e.end - e.t), 0, 1));
      const { rgb: color, hex } = this.ink(e);
      const tile = this.tile(i);
      tile.painted = this.pass;
      const { power, alpha, indices } = tile;
      fronts.push({ tile, phase, hex, trail, selected, emphasis });
      // Let the moving front soften before the footprint starts to
      // fade. Keeping the same base opacity across packet end prevents
      // a sharp brightness step when several relays finish together.
      const edge = 1 - phase * phase;
      const opacity = selected
        ? 1
        : emphasis * (trail ? trail.level : Math.min(1, phase * 5)) * (0.8 - phase * 0.14);
      const seekRows = clip && (!indices || tile.ordered);
      const start = seekRows ? rowStart(tile, top) : 0;
      const end = seekRows ? rowStart(tile, bottom) : power.length;
      for (let k = start; k < end; k++) {
        const cell = indices ? indices[k] : k;
        if (
          clip &&
          (cell < top * SIZE || cell >= bottom * SIZE || cell % SIZE < left || cell % SIZE >= right)
        )
          continue;
        const p = cell * 4;
        const behind = phase - tile.times[k];
        if (behind < -0.01 || power[k] < 0) continue;
        const front = Math.max(0, 1 - Math.abs(behind) / 0.075);
        const level = clamp(power[k] / 30, 0, 1);
        let intensity = (49 + level * 107 + front * 126 * edge) * opacity;
        if (alpha) intensity *= alpha[k] / 255;
        if (intensity <= rgba[p + 3]) continue;
        lit = true;
        const light = clamp((intensity - 115) / 420, 0, 0.35);
        rgba[p] = color[0] + (255 - color[0]) * light;
        rgba[p + 1] = color[1] + (255 - color[1]) * light;
        rgba[p + 2] = color[2] + (255 - color[2]) * light;
        rgba[p + 3] = intensity;
      }
    }
    // The map clears its effect canvas per frame. Avoid uploading and
    // scaling a fully transparent raster even if a badge or crest is visible.
    if (lit) {
      this.ctx.putImageData(this.image, 0, 0, left, top, right - left, bottom - top);
      ctx.drawImage(this.ctx.canvas, x, y, extent, extent);
    }
    ctx.save();
    ctx.setLineDash([]);
    const zoom = extent / (HIGH - LOW);
    for (const { tile, phase, hex, trail, selected, emphasis } of fronts) {
      // Each sector settles as soon as the sweep reaches its last usable
      // sample, including short paths obstructed early in a transmission.
      ctx.globalAlpha = selected ? 0.85 : emphasis * edgeOpacity * (trail ? trail.level : Math.min(1, phase * 6));
      traceEdge(ctx, tile, phase, hex, x, y, zoom, width, height);
    }
    ctx.globalAlpha = 1;
    for (const { tile, phase, hex, trail, selected, emphasis } of fronts)
      if (!trail && !selected) crest(ctx, tile, phase, hex, x, y, zoom, width, height, emphasis);
    ctx.restore();
  }
}
