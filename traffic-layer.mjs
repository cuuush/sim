import { trafficLegend, trafficKind } from './message-type.mjs';
export { trafficLegend, trafficKind };
// Live dots sample the walking clock. A transmitting radio's badge and
// receiver samples stay at the RF positions used when that frame started.
import { LOW, HIGH, clamp } from './scene.mjs';
import { figureOpacity } from './people.mjs';
import { dropRings, heatLegend, queueBand, queueGlow, queueSample } from './health-map.mjs';
import { PulseLayer, pulsePositions, inkFor } from './pulse.mjs';
import { roundedRect } from './canvas.mjs';

const turn = 2 * Math.PI,
  size = 840,
  step = (HIGH - LOW) / size;
const inks = Object.fromEntries(Object.entries(trafficLegend).map(([kind, [hex]]) => [kind, inkFor(hex)]));

// Include every second touched by each frame, then test the actual [t,end)
// interval. Seeking both ways preserves exact concurrency and air duration.
export function airtimeIndex(events, earliest = 0) {
  const bins = Object.create(null);
  for (const [i, event] of events.entries()) {
    for (let s = Math.max(earliest, Math.floor(event.t)); s < event.end; s++) (bins[s] ??= []).push(i);
  }
  return (t) => (bins[Math.floor(t)] || []).filter((i) => events[i].t <= t && t < events[i].end);
}

function interpolate(frames, t) {
  const slot = clamp(t / 60, 0, frames.length - 1),
    i = Math.floor(slot);
  return [frames[i], frames[i + 1] || frames[i], slot - i];
}

export function radioPositions(frames, t, out = new Float32Array(frames[0].length * 2)) {
  const [a, b, f] = interpolate(frames, t);
  for (let i = 0; i < a.length; i++) {
    out[2 * i] = a[i].x + (b[i].x - a[i].x) * f;
    out[2 * i + 1] = a[i].y + (b[i].y - a[i].y) * f;
  }
  return out;
}

// Ordered groups of attendees tend to walk together. Bound small batches
// at both endpoints. Their interpolated bounds contain every intermediate
// point, so we can reject offscreen batches without moving any dot or
// changing the original compositing order.
const block = 128 * 2;
function crowdBounds(a, b) {
  const bounds = new Float64Array(Math.ceil(a.length / block) * 8);
  for (let i = 0, j = 0; i < a.length; i += block, j += 8) {
    const last = Math.min(i + block, a.length);
    for (let k = 0; k < 4; k++) {
      const p = k < 2 ? a : b;
      let lo = Infinity,
        hi = -Infinity;
      for (let m = i + (k % 2); m < last; m += 2) {
        lo = Math.min(lo, p[m]);
        hi = Math.max(hi, p[m]);
      }
      bounds[j + k * 2] = lo;
      bounds[j + k * 2 + 1] = hi;
    }
  }
  // Bound the furthest movement of any person in this segment. Only
  // computed when changing waypoints, including on backwards seeks.
  let maxSquared = 0;
  for (let i = 0; i < a.length; i += 2) {
    const dx = a[i] - b[i], dy = a[i + 1] - b[i + 1];
    maxSquared = Math.max(maxSquared, dx * dx + dy * dy);
  }
  return { a, b, bounds, travel: Math.sqrt(maxSquared) };
}

// Reuse the decorative walker layer only while every interpolated anchor
// has moved less than one CSS pixel and the whole viewport is covered.
// Packet fields, queues and radio markers always use the current clock.
function projectWalkers(ctx, tile, map, blocks, f, detail) {
  const { figures, zoom, w, h, cx, cy } = map;
  if (!tile || tile.batch !== figures.lastBatch || tile.blocks !== blocks ||
      Math.abs(f - tile.f) * blocks.travel * zoom >= 1) return false;
  const k = zoom / tile.z;
  if (k > 1.16) return false;
  const { canvas, opacity } = tile.batch;
  const width = canvas.width * k, height = canvas.height * k;
  const x = (w - width) / 2 + (tile.cx - cx) * zoom;
  const y = (h - height) / 2 + (tile.cy - cy) * zoom;
  if (x > 0 || y > 0 || x + width < w || y + height < h) return false;
  ctx.globalAlpha = opacity * detail;
  ctx.drawImage(canvas, x, y, width, height);
  ctx.globalAlpha = 1;
  return true;
}

function dot(ctx, x, y, r, fill, outline, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, turn);
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.lineWidth = width;
    ctx.strokeStyle = outline;
    ctx.stroke();
  }
}

// Center badges are tied to active frames only. The arc tracks elapsed airtime.
function emitter(ctx, x, y, event, t, dropping) {
  const kind = trafficKind(event);
  const { hex: color, rgb } = inks[kind];
  const chat = kind === 'text' || kind === 'group' || kind === 'dm';
  const r = chat && !event.wave ? 11 : 9;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 2.5);
  glow.addColorStop(0, color);
  glow.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
  dot(ctx, x, y, r * 2.5, glow);
  // An active badge covers the radio dot. Carry any recent drop ring
  // around the badge so starting a transmission cannot hide that loss.
  if (dropping) dot(ctx, x, y, r + 4, '#310f28', heatLegend[4][0], 2.5);
  dot(ctx, x, y, r, '#04111c', '#f4f8ff75', 1.4);
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, (turn * (t - event.t)) / (event.end - event.t) - Math.PI / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = color;
  if (chat && !event.wave) {
    ctx.beginPath();
    roundedRect(ctx, x - 6, y - 5, 12, 8, 2);
    ctx.moveTo(x - 4, y + 2);
    ctx.lineTo(x - 4, y + 6);
    ctx.lineTo(x + 1, y + 2);
    ctx.fill();
  } else if (event.wave) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const dx of [-4, 0]) {
      ctx.moveTo(x + dx, y - 4);
      ctx.lineTo(x + dx + 4, y);
      ctx.lineTo(x + dx, y + 4);
    }
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else if (kind === 'position') {
    dot(ctx, x, y - 1.5, 4, color);
    ctx.beginPath();
    ctx.moveTo(x - 3.6, y);
    ctx.lineTo(x, y + 6);
    ctx.lineTo(x + 3.6, y);
    ctx.fill();
    dot(ctx, x, y - 1.5, 1.6, '#04111c');
  } else if (kind === 'ack') {
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x - 1, y + 4);
    ctx.lineTo(x + 5, y - 4);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
  } else dot(ctx, x, y, 4, color);
}

export class TrafficLayer extends PulseLayer {
  constructor({ frames, load, people, heatmap = false, wearerAt }) {
    super({ events: load.transmissions }, load.margins);
    this.frames = frames;
    this.load = load;
    this.people = people;
    this.heatmap = heatmap;
    this.air = airtimeIndex(load.transmissions);
    this.xy = radioPositions(frames, 0);
    if (wearerAt) {
      this.wearerAt = wearerAt;
      this.movers = [];
      this.moving = new Uint8Array(frames[0].length);
      this.seenFrames = 1;
      this.trackWearers();
    }
  }
  ink(event) {
    return inks[trafficKind(event)];
  }
  dispose() {
    super.dispose();
    this.walkers = null;
    if (this.grid) this.grid.canvas.width = 0;
    if (this.glow) this.glow.canvas.width = 0;
  }
  // The worker selects the walkers. Live appends one minute at a time,
  // including after a stationary start. Compare positions across worker
  // messages since structured cloning can change object identity.
  trackWearers() {
    if (!this.wearerAt || this.seenFrames === this.frames.length) return;
    const base = this.frames[0];
    while (this.seenFrames < this.frames.length) {
      const frame = this.frames[this.seenFrames++];
      for (let i = 0; i < base.length; i++) {
        const p = base[i];
        if (this.moving[i] || p.beacon || p.moved) continue;
        if (frame[i].x === p.x && frame[i].y === p.y) continue;
        this.movers.push(i);
        this.moving[i] = 1;
      }
    }
    this.renderedWalk = this.txWalk = undefined;
  }
  sampleRadios(time, out) {
    if (!this.wearerAt) return radioPositions(this.frames, time, out);
    this.trackWearers();
    for (const i of this.movers) {
      const p = this.wearerAt(i, time);
      out[i * 2] = p.x;
      out[i * 2 + 1] = p.y;
    }
    return out;
  }
  // Keep the five-second RF sample separate from the current display
  // clock and queue measurement. A pan or hold can reuse the same buffers.
  packetPositions(snapshot, walk) {
    if (this.frames.length === 1) return this.xy;
    if (this.wearerAt && walk != null) {
      this.trackWearers();
      if (this.txWalk !== walk) {
        this.sampleRadios(walk, (this.txXY ??= this.xy.slice()));
        this.txWalk = walk;
      }
      return this.txXY;
    }
    const positions = (this.rfPositions ??= []);
    return (positions[snapshot] ??= pulsePositions(this.frames[snapshot]));
  }
  tile(i) {
    const e = this.load.transmissions[i],
      n = this.frames[0].length;
    const corrected = this.wearerAt && e.walk != null;
    // One five-second pose can straddle two different minute density grids.
    const id = e.snapshot * n + e.from;
    const key = corrected ? id + '@' + e.walk : id;
    const cached = this.tiles.get(key);
    if (cached && cached.grid === this.grids?.get(e)) return cached;
    const margins = e.margins ?? this.fields[e.snapshot].subarray(e.from * n, (e.from + 1) * n);
    const xy = this.packetPositions(e.snapshot, e.walk);
    return this.sampledTile(e, key, xy, margins);
  }

  crowd(ctx, sx, sy, z, w, h, map) {
    const [a, b, f] = interpolate(this.people, this.walk ?? this.time);
    // Fade the three-metre density raster into the same pre-rendered
    // figures used in stationary views, at the same camera scale.
    const detail = figureOpacity(z);
    if (detail < 1) {
      ctx.globalAlpha = 1 - detail;
      this.density(ctx, sx, sy, z, a, b, f);
      ctx.globalAlpha = 1;
    }
    if (detail > 0) {
      const { figures } = map;
      if (this.blocks?.a !== a || this.blocks.b !== b) this.blocks = crowdBounds(a, b);
      const cache = map.gesturing && z <= 24 && w * h <= 700000;
      if (cache && projectWalkers(ctx, this.walkers, map, this.blocks, f, detail)) return;
      this.walkers = null;
      const px = cache ? Math.ceil(w * 0.09) : 0, py = cache ? Math.ceil(h * 0.09) : 0;
      if (cache) {
        ctx.save();
        ctx.translate(-px, -py);
      }
      figures.begin(ctx, z, h + 2 * py, map.scene, map.c, a.length / 2, w + 2 * px);
      const marginX = figures.margin + px, marginY = figures.margin + py;
      const { bounds } = this.blocks;
      const at = (i) => bounds[i] + (bounds[i + 4] - bounds[i]) * f;
      for (let start = 0, j = 0; start < a.length; start += block, j += 8) {
        if (sx(at(j)) > w + marginX || sx(at(j + 1)) < -marginX ||
            sy(at(j + 2)) > h + marginY || sy(at(j + 3)) < -marginY) continue;
        const last = Math.min(start + block, a.length);
        for (let i = start; i < last; i += 2) {
          const dx = b[i] - a[i], ax = a[i] + dx * f, x = sx(ax);
          if (x < -marginX || x > w + marginX) continue;
          const dy = b[i + 1] - a[i + 1], ay = a[i + 1] + dy * f, y = sy(ay);
          if (y >= -marginY && y <= h + marginY) figures.add(i / 2, x + px, y + py, ax, ay, dx, dy, f);
        }
      }
      if (detail < 1) ctx.globalAlpha = detail;
      figures.finish();
      if (cache) {
        ctx.restore();
        if (figures.lastBatch) this.walkers = {
          batch: figures.lastBatch, blocks: this.blocks, f, z, cx: map.cx, cy: map.cy,
        };
      }
      if (detail < 1) ctx.globalAlpha = 1;
    }
  }
  density(ctx, sx, sy, z, a, b, f) {
    if (!this.grid) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      this.grid = canvas.getContext('2d');
      this.im = this.grid.createImageData(size, size);
    }
    const tick = this.people.length > 1 ? Math.floor((this.walk ?? this.time) * 4) : 0;
    if (tick !== this.tick) {
      this.tick = tick;
      const data = this.im.data;
      data.fill(0);
      for (let i = 0; i < a.length; i += 2) {
        const x = Math.floor((a[i] + (b[i] - a[i]) * f - LOW) / step);
        const y = Math.floor((a[i + 1] + (b[i + 1] - a[i + 1]) * f - LOW) / step);
        const k = (x + y * size) * 4;
        data[k] = 255;
        data[k + 1] = 196;
        data[k + 2] = 129;
        data[k + 3] = Math.min(120, data[k + 3] + 36);
      }
      this.grid.putImageData(this.im, 0, 0);
    }
    ctx.drawImage(this.grid.canvas, sx(LOW), sy(LOW), (HIGH - LOW) * z, (HIGH - LOW) * z);
  }
  queueField(ctx, sample, x, y, extent) {
    if (!this.glow) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = this.image.width;
      this.glow = canvas.getContext('2d');
    }
    if (this.glowSecond !== sample.second) {
      // Sample walkers at the measurement instant. Never depend on the
      // first animation frame that happened to land in this second.
      const xy =
        this.frames.length > 1
          ? this.sampleRadios(this.load.walk ?? sample.second, (this.queueXY ??= this.xy.slice()))
          : this.xy;
      queueGlow(this.image.data, xy, sample.depth, this.scratch);
      this.glow.putImageData(this.image, 0, 0);
      this.glowSecond = sample.second;
    }
    ctx.drawImage(this.glow.canvas, x, y, extent, extent);
  }
  draw(map, force = false) {
    const { effect: ctx, w, h, zoom: z, cx, cy, ratio, layers } = map;
    if (this.load.stream && this.trial.events !== this.load.transmissions) {
      this.trial.events = this.load.transmissions;
      this.air = airtimeIndex(this.trial.events);
    }
    const t = this.time,
      active = this.air(t);
    // A silent, stationary map changes only at queue sample boundaries.
    // Erase the previous emitter and always honor map invalidation.
    const idle = this.frames.length === 1 && !active.length;
    const health = this.heatmap && this.load.health;
    const second = health ? (health.stream ? Math.floor(t) : clamp(Math.floor(t), 0, health.duration)) : -1;
    if (!force && idle && this.idle && this.healthSecond === second) return;
    this.idle = idle;
    this.healthSecond = second;
    if (health && this.sample?.second !== second) this.sample = queueSample(health, second);
    const sample = health && this.sample;
    const sx = (x) => (x - cx) * z + w / 2,
      sy = (y) => (y - cy) * z + h / 2;
    const xy = this.xy, walk = this.walk ?? t;
    this.trackWearers();
    if (this.frames.length > 1 && this.renderedWalk !== walk) {
      this.sampleRadios(walk, xy);
      this.renderedWalk = walk;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050b1a52';
    ctx.fillRect(0, 0, w, h);
    if (this.people?.length > 1 && layers.people) this.crowd(ctx, sx, sy, z, w, h, map);
    if (sample && z <= 2) this.queueField(ctx, sample, sx(LOW), sy(LOW), (HIGH - LOW) * z);
    this.paint(ctx, active, t, sx(LOW), sy(LOW), (HIGH - LOW) * z, w, h);
    const radius = clamp(1.5 + z, 1.8, 6),
      radios = this.frames[0];
    // Draw the busiest queues last, keeping them visible in dense crowds.
    for (let b = 0; layers.users && b < (sample ? sample.bands.length : 1); b++) {
      const ids = sample && sample.bands[b];
      if (ids && !ids.length) continue;
      const r = sample && b ? radius + 0.8 : radius;
      ctx.beginPath();
      for (let j = 0; j < (ids ? ids.length : radios.length); j++) {
        const i = ids ? ids[j] : j;
        if (radios[i].beacon) continue;
        const x = sx(xy[2 * i]),
          y = sy(xy[2 * i + 1]);
        if (x < -8 || x > w + 8 || y < -8 || y > h + 8) continue;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, turn);
      }
      ctx.fillStyle = sample ? heatLegend[b][0] : '#c8e0ea';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#0c2233ee';
      ctx.stroke();
    }
    for (let i = 0; i < radios.length; i++) {
      if (!radios[i].beacon) continue;
      const x = sx(xy[2 * i]),
        y = sy(xy[2 * i + 1]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = sample ? heatLegend[queueBand(sample.depth[i])][0] : '#322b25';
      ctx.strokeStyle = '#ffbf57';
      ctx.lineWidth = 1.7;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
    if (sample) dropRings(ctx, sample.lost, xy, sx, sy, radius, w, h, radios, layers.users);
    for (const i of active) {
      const e = this.load.transmissions[i],
        at = this.packetPositions(e.snapshot, e.walk),
        x = sx(at[2 * e.from]),
        y = sy(at[2 * e.from + 1]);
      if (x < -28 || x > w + 28 || y < -28 || y > h + 28) continue;
      // A drop belongs to the moving radio. Only carry its ring onto
      // the packet badge when the badge would obscure the radio.
      const dropping =
        sample &&
        health.drops[(health.stream ? 0 : second * health.n) + e.from] &&
        Math.hypot(sx(xy[2 * e.from]) - x, sy(xy[2 * e.from + 1]) - y) < 10;
      // Leave the queue colors visible in crowds at festival zoom.
      if (sample && z < 1) {
        ctx.save();
        ctx.translate(x, y);
        const scale = clamp(0.65 + z * 0.35, 0.7, 1);
        ctx.scale(scale, scale);
        emitter(ctx, 0, 0, e, t, dropping);
        ctx.restore();
      } else emitter(ctx, x, y, e, t, dropping);
    }
  }
}
