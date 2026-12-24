// Movement is interpolated for display. Reception still uses the discrete
// snapshot chosen by the radio engine when each frame went on air.
import { LOW, HIGH, clamp } from './scene.mjs';
import { PulseLayer, footprint } from './pulse.mjs';

const turn = 2 * Math.PI,
  size = 420,
  step = (HIGH - LOW) / size;
const colors = {
  text: [182, 255, 145],
  position: [120, 230, 255],
  relay: [255, 191, 87],
  other: [215, 181, 255],
};

export function trafficKind(event) {
  if (event.wave > 0) return 'relay';
  if (event.kind === 'text' || event.kind === 'dm' || event.kind === 'probe') return 'text';
  if (event.kind === 'position' || event.kind === 'privateFix') return 'position';
  return 'other';
}

// Include every second touched by each frame, then test the actual [t,end)
// interval. Seeking both ways preserves exact concurrency and air duration.
export function airtimeIndex(events) {
  const bins = [];
  for (const [i, event] of events.entries()) {
    for (let s = Math.max(0, Math.floor(event.t)); s < event.end; s++) (bins[s] ??= []).push(i);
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
  return { a, b, bounds };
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
function emitter(ctx, x, y, event, t) {
  const kind = trafficKind(event),
    rgb = colors[kind],
    color = 'rgb(' + rgb.join(',') + ')';
  const r = kind === 'text' ? 11 : 9;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 2.5);
  glow.addColorStop(0, color);
  glow.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
  dot(ctx, x, y, r * 2.5, glow);
  dot(ctx, x, y, r, '#04111c', '#f4f8ff75', 1.4);
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, (turn * (t - event.t)) / (event.end - event.t) - Math.PI / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = color;
  if (kind === 'text') {
    ctx.beginPath();
    ctx.roundRect(x - 6, y - 5, 12, 8, 2);
    ctx.moveTo(x - 4, y + 2);
    ctx.lineTo(x - 4, y + 6);
    ctx.lineTo(x + 1, y + 2);
    ctx.fill();
  } else if (kind === 'relay') {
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
  } else dot(ctx, x, y, 4, color);
}

export class TrafficLayer extends PulseLayer {
  constructor({ frames, load, people }) {
    super({ events: load.transmissions }, load.margins);
    this.frames = frames;
    this.load = load;
    this.people = people;
    this.air = airtimeIndex(load.transmissions);
    this.xy = radioPositions(frames, 0);
    // A frame's start positions are sampled separately from the current
    // playhead. The footprint copies its output before the next start.
    if (frames.length > 1) this.startXY = new Float32Array(this.xy.length);
  }
  ink(e) {
    return colors[trafficKind(e)];
  }
  dispose() {
    super.dispose();
    if (this.grid) this.grid.canvas.width = 0;
  }
  tile(i) {
    const e = this.load.transmissions[i],
      n = this.frames[0].length;
    const key = this.startXY ? i : e.from;
    if (!this.tiles.has(key)) {
      const margins = this.fields[e.snapshot].subarray(e.from * n, (e.from + 1) * n);
      const xy = this.startXY ? radioPositions(this.frames, e.t, this.startXY) : this.xy;
      return this.storeTile(key, footprint(xy, margins, this.scratch, -7));
    }
    return this.tiles.get(key);
  }

  crowd(ctx, sx, sy, z, w, h) {
    const [a, b, f] = interpolate(this.people, this.time);
    // At walking zoom, draw individual attendees. At venue zoom, use a
    // six-metre density grid refreshed every quarter simulation second.
    if (z > 2) {
      const r = Math.max(0.65, 0.14 * z);
      ctx.fillStyle = '#ffd3a262';
      if (this.blocks?.a !== a || this.blocks.b !== b) this.blocks = crowdBounds(a, b);
      const { bounds } = this.blocks;
      const at = (i) => bounds[i] + (bounds[i + 4] - bounds[i]) * f;
      for (let start = 0, j = 0; start < a.length; start += block, j += 8) {
        if (sx(at(j)) > w || sx(at(j + 1)) < 0 || sy(at(j + 2)) >= h || sy(at(j + 3)) < 0) continue;
        const last = Math.min(start + block, a.length);
        for (let i = start; i < last; i += 2) {
          const x = sx(a[i] + (b[i] - a[i]) * f);
          if (x < 0 || x > w) continue;
          const y = sy(a[i + 1] + (b[i + 1] - a[i + 1]) * f);
          if (y >= 0 && y < h) ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      return;
    }
    if (!this.grid) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      this.grid = canvas.getContext('2d');
      this.im = this.grid.createImageData(size, size);
    }
    const tick = this.people.length > 1 ? Math.floor(this.time * 4) : 0;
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
        data[k + 3] = Math.min(120, data[k + 3] + 9);
      }
      this.grid.putImageData(this.im, 0, 0);
    }
    ctx.drawImage(this.grid.canvas, sx(LOW), sy(LOW), (HIGH - LOW) * z, (HIGH - LOW) * z);
  }
  draw({ effect: ctx, w, h, zoom: z, cx, cy, ratio, layers }, force = false) {
    const t = this.time,
      active = this.air(t);
    // A static, silent map has no evolving pixels. Render the first quiet
    // frame to erase any previous emitter and always honor map invalidation.
    const idle = this.frames.length === 1 && !active.length;
    if (!force && idle && this.idle) return;
    this.idle = idle;
    const sx = (x) => (x - cx) * z + w / 2,
      sy = (y) => (y - cy) * z + h / 2;
    const xy = this.startXY ? radioPositions(this.frames, t, this.xy) : this.xy;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050b1a52';
    ctx.fillRect(0, 0, w, h);
    if (this.people?.length && layers.people) this.crowd(ctx, sx, sy, z, w, h);
    this.paint(ctx, active, t, sx(LOW), sy(LOW), (HIGH - LOW) * z, w, h);
    const radius = clamp(1.5 + z, 1.8, 6),
      radios = this.frames[0];
    ctx.beginPath();
    for (let i = 0; i < radios.length; i++) {
      if (radios[i].beacon || !layers.users) continue;
      const x = sx(xy[2 * i]),
        y = sy(xy[2 * i + 1]);
      if (x < -8 || x > w + 8 || y < -8 || y > h + 8) continue;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, turn);
    }
    ctx.fillStyle = '#c8e0ea';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0c2233ee';
    ctx.stroke();
    for (let i = 0; i < radios.length; i++) {
      if (!radios[i].beacon) continue;
      const x = sx(xy[2 * i]),
        y = sy(xy[2 * i + 1]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#322b25';
      ctx.strokeStyle = '#ffbf57';
      ctx.lineWidth = 1.7;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
    for (const i of active) {
      const e = this.load.transmissions[i],
        x = sx(xy[2 * e.from]),
        y = sy(xy[2 * e.from + 1]);
      if (x >= -28 && x <= w + 28 && y >= -28 && y <= h + 28) emitter(ctx, x, y, e, t);
    }
  }
}
