import { trafficLegend, trafficKind } from './message-type.mjs';
export { trafficLegend, trafficKind };
// Live dots sample the walking clock. A transmitting radio's badge and
// receiver samples stay at the RF positions used when that frame started.
import { LOW, HIGH, clamp } from './scene.mjs';
import { figureOpacity, paintPopulation } from './people.mjs';
import { WalkSpace } from './walk-avoidance.mjs';
import { dropRings, heatLegend, queueBand, queueGlow, queueSample } from './health-map.mjs';
import { PulseLayer, pulsePositions, inkFor } from './pulse.mjs';
import { roundedRect } from './canvas.mjs';

const turn = 2 * Math.PI,
  size = 840;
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

function interpolate(frames, t, step = 60) {
  const slot = clamp(t / step, 0, frames.length - 1),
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
  const tolerance = map.mobile && (map.gesturing || map.live?.compactPulses) ? 3 : 1;
  if (!tile || tile.batch !== figures.lastBatch || tile.blocks !== blocks ||
      Math.abs(f - tile.f) * blocks.travel * zoom >= tolerance) return false;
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

// Each segment belongs to the walking clock, independent of the packet
// timer. Live can be 11 s ahead at 24× (6 s lead + a 5 s worker pull).
// Four 5 s segments cover the playhead, even when it falls just before
// a boundary. A route edit can replace an already-buffered segment.
export function rememberCrowd(recent, segment) {
  const replaced = recent.findIndex(item => item.start === segment.start);
  if (replaced !== -1) recent.splice(replaced, 1);
  recent.push(segment);
  if (recent.length > 4) recent.shift();
}

export const crowdEnd = segment => segment.start + (segment.people.length - 1) * segment.step;
export function crowdAt(recent, walk, includeEnd = true) {
  for (let i = (recent?.length ?? 0) - 1; i >= 0; i--) {
    const segment = recent[i];
    const end = crowdEnd(segment);
    if (walk >= segment.start && (walk < end || (includeEnd && walk === end))) return segment;
  }
}

// Replay and Live paint people on the moving overlay. Never leave a
// second copy of the same people in the stationary map underneath.
export class WalkingLayer extends PulseLayer {
  draw(map) {
    const { effect: ctx, w, h, zoom: z, cx, cy } = map;
    const ratio = map.effectRatio ?? map.ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!map.layers.people || !this.segment) return;
    const space = this.crowd(ctx, x => (x - cx) * z + w / 2, y => (y - cy) * z + h / 2, z, w, h, map, this.segment);
    const group = this.party;
    if (!group || this.walk < group.ready || this.walk >= group.leave) return;
    const { people, start, step } = this.segment;
    const [a, b, f] = interpolate(people, this.walk - start, step);
    // Follow the sidestep painted in this batch. Offscreen and overview
    // positions must never read an old close-up from the reusable buffer.
    const at = i => space?.moving[i >> 1] ? space.people[i] : a[i] + (b[i] - a[i]) * f;
    ctx.save();
    for (const id of group.ids) {
      const x = (at(id * 2) - cx) * z + w / 2, y = (at(id * 2 + 1) - cy) * z + h / 2;
      const away = group.away.includes(id) && this.walk >= group.start && this.walk < group.end;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(7, z * 0.49), 0, turn);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#10222a';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = away ? '#ffbd58' : '#bbff99';
      ctx.stroke();
    }
    ctx.restore();
  }
  dispose() {
    super.dispose();
    this.walkers = this.walkSpace = this.waitingFigures = this.visiblePeople = null;
    if (this.grid) this.grid.canvas.width = 0;
  }
  crowd(ctx, sx, sy, z, w, h, map, segment, walk = this.walk ?? this.time) {
    const [a, b, f] = segment
      ? interpolate(segment.people, walk - segment.start, segment.step)
      : interpolate(this.people, walk);
    // Fade the three-metre density raster into the same pre-rendered
    // figures used in stationary views, at the same camera scale.
    if (this.blocks?.a !== a || this.blocks.b !== b) this.blocks = crowdBounds(a, b);
    const detail = figureOpacity(z);
    if (detail < 1) {
      ctx.globalAlpha = 0.86 * (1 - detail);
      this.density(ctx, sx, sy, z, a, b, f, map, walk);
      ctx.globalAlpha = 1;
    }
    if (detail > 0) {
      const { figures } = map;
      // At stage scale, thousands of people can share the screen while
      // advancing a fraction of a pixel per frame. Limit reuse by actual
      // travel, as for a pinch. Only a gesture needs off-screen padding.
      const cache = (map.gesturing || z <= 5) && z <= 24 && w * h <= 700000;
      if (cache && projectWalkers(ctx, this.walkers, map, this.blocks, f, detail)) return this.walkers.space;
      this.walkers = null;
      const pad = cache && map.gesturing;
      const px = pad ? Math.ceil(w * 0.09) : 0, py = pad ? Math.ceil(h * 0.09) : 0;
      if (cache) {
        ctx.save();
        ctx.translate(-px, -py);
      }
      figures.begin(ctx, z, h + 2 * py, map.scene, map.c, a.length / 2, w + 2 * px, walk, a);
      const marginX = figures.margin + px, marginY = figures.margin + py;
      const { bounds } = this.blocks;
      // At walking scale, resolve close passes in the visible part of
      // the interpolated frame. Minute samples already include avoidance.
      // Keep wearable figures at their actual live marker coordinates.
      const routed = map.c?.setMotion === 'festival' || (map.c?.venue2026 &&
        ['during', 'change', 'all'].includes(map.c.setMotion));
      const separate = (f > 0 || segment) && z >= 6 && (routed || this.segment);
      let space;
      if (separate) {
        const nodes = this.xy ? (this.frames?.[0] ?? map.scene.nodes) : [];
        space = this.walkSpace ??= new WalkSpace(a.length / 2, nodes);
        space.reset(this.visiblePeople ??= new Float32Array(a.length), map.site?.cars);
        space.moving.fill(0);
        this.waitingFigures ??= [];
        this.waitingFigures.length = 0;
        for (const [index, node] of nodes.entries()) {
          if (node.beacon || node.person == null || !space.radio[node.person] || space.moving[node.person]) continue;
          const i = node.person * 2;
          const ax = this.xy[index * 2], ay = this.xy[index * 2 + 1];
          const x = sx(ax), y = sy(ay);
          if (x < -marginX || x > w + marginX || y < -marginY || y > h + marginY) continue;
          space.people[i] = ax;
          space.people[i + 1] = ay;
          space.moving[node.person] = 1;
          space.insert(node.person);
          figures.add(node.person, x + px, y + py, ax, ay, b[i] - a[i], b[i + 1] - a[i + 1], f);
        }
      }
      const at = (i) => bounds[i] + (bounds[i + 4] - bounds[i]) * f;
      for (let start = 0, j = 0; start < a.length; start += block, j += 8) {
        if (sx(at(j)) > w + marginX || sx(at(j + 1)) < -marginX ||
            sy(at(j + 2)) > h + marginY || sy(at(j + 3)) < -marginY) continue;
        const last = Math.min(start + block, a.length);
        for (let i = start; i < last; i += 2) {
          const dx = b[i] - a[i], ax = a[i] + dx * f, x = sx(ax);
          if (x < -marginX || x > w + marginX) continue;
          const dy = b[i + 1] - a[i + 1], ay = a[i + 1] + dy * f, y = sy(ay);
          if (y < -marginY || y > h + marginY) continue;
          if (space) {
            if (space.radio[i / 2]) continue;
            space.people[i] = ax;
            space.people[i + 1] = ay;
            if (dx || dy) {
              this.waitingFigures.push(i);
              continue;
            }
            space.insert(i / 2);
          }
          figures.add(i / 2, x + px, y + py, ax, ay, dx, dy, f);
        }
      }
      if (space) for (const i of this.waitingFigures) {
        const dx = b[i] - a[i], dy = b[i + 1] - a[i + 1];
        const other = space.obstacle(space.people[i], space.people[i + 1]);
        if (other >= 0) {
          space.sidestep(i / 2, other, dx, dy);
          space.moving[i / 2] = 1;
        }
        space.insert(i / 2);
        const ax = space.people[i], ay = space.people[i + 1];
        figures.add(i / 2, sx(ax) + px, sy(ay) + py, ax, ay, dx, dy, f);
      }
      if (detail < 1) ctx.globalAlpha = detail;
      figures.finish();
      if (cache) {
        ctx.restore();
        if (figures.lastBatch) this.walkers = {
          batch: figures.lastBatch, blocks: this.blocks, space, f, z, cx: map.cx, cy: map.cy,
        };
      }
      if (detail < 1) ctx.globalAlpha = 1;
      return space;
    }
  }
  density(ctx, sx, sy, z, a, b, f, map, walk) {
    if (!this.grid) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      this.grid = canvas.getContext('2d');
      this.im = this.grid.createImageData(size, size);
    }
    const tick = Math.floor(walk * 4);
    // The density bitmap covers the entire map, including offscreen dots.
    // Defer its upload until some person could have moved half a CSS pixel.
    // Zooming in rechecks the same travel bound at the new camera scale.
    const dragging = map.mobile && map.gesturing;
    const tolerance = this.compactPulses ? 2 : 0.5;
    if (!this.rasterBounds || (!dragging && (this.rasterBounds !== this.blocks ||
        (tick !== this.tick && Math.abs(this.rasterFraction - f) * this.blocks.travel * z >= tolerance)))) {
      this.tick = tick;
      this.rasterBounds = this.blocks;
      this.rasterFraction = f;
      paintPopulation(this.grid, a, size, {
        next: b, fraction: f, buffer: this.im, colorAt: map.peopleColor, seed: map.c.crowdSeed,
      });
    }
    ctx.drawImage(this.grid.canvas, sx(LOW), sy(LOW), (HIGH - LOW) * z, (HIGH - LOW) * z);
  }
}

export class TrafficLayer extends WalkingLayer {
  constructor(data) {
    const { frames, load, people, heatmap = false, wearerAt } = data;
    super({ events: load.transmissions }, load.margins);
    this.data = data;
    this.slowFrames = 0;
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
    if (this.glow) this.glow.canvas.width = 0;
    if (this.markers) this.markers.canvas.width = 0;
    this.markers = null;
  }
  // The worker selects the walkers. Live appends one minute at a time,
  // including after a stationary start. Compare positions across worker
  // messages since structured cloning can change object identity.
  trackWearers() {
    if (!this.wearerAt) return;
    const latest = this.data.latestNodes ?? this.frames.at(-1);
    if (latest === this.lastNodes) return;
    const base = this.frames[0];
    this.lastNodes = latest;
    const newFrames = this.data.latestNodes ? [latest] : this.frames.slice(this.seenFrames);
    this.seenFrames = this.frames.length;
    for (const frame of newFrames) {
      for (let i = 0; i < base.length; i++) {
        const p = base[i];
        if (this.moving[i] || p.beacon || p.moved) continue;
        if (!frame[i].festivalTour && !frame[i].walkwayTrip && frame[i].x === p.x && frame[i].y === p.y) continue;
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
      const p = this.wearerAt(i, time, this.lastNodes[i]);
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
    const positions = (this.rfPositions ??= new WeakMap());
    const nodes = this.frames[snapshot];
    if (!positions.has(nodes)) positions.set(nodes, pulsePositions(nodes));
    return positions.get(nodes);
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
  // Signal fills animate faster than a walking marker can cross a pixel.
  // Reuse the dot layer only when every radio stays within 0.4 CSS pixels
  // of its painted pose. Queue changes, pauses and camera edits are exact.
  drawRadios(map, ctx, sx, sy, radius, sample, ratio) {
    const { w, h, cx, cy, zoom: z, layers: { users } } = map;
    const radios = this.frames[0], xy = this.xy;
    // Paint off-screen markers too so panning can translate the bitmap
    // without leaving an empty strip or re-stroking 500 circles.
    const padX = 88, padY = 48;
    const width = w + 2 * padX, height = h + 2 * padY;
    if (!map.mobile || !this.data?.playing || radios.length < 100 ||
        z > 2 || width * height * ratio * ratio > 917504 || !ctx.drawImage)
      return paintRadios(ctx, radios, xy, sx, sy, radius, w, h, users, sample);
    const layer = this.markers ??= { canvas: document.createElement('canvas'), xy: xy.slice() };
    const resize = layer.w !== w || layer.h !== h || layer.ratio !== ratio;
    let dx = (layer.cx - cx) * z, dy = (layer.cy - cy) * z;
    const outside = Math.abs(dx) > padX || Math.abs(dy) > padY;
    let dirty = resize || layer.z !== z || outside || (!map.gesturing && (dx || dy)) ||
      layer.users !== users || layer.sample !== sample;
    if (!dirty) {
      const max2 = (0.4 / z) ** 2;
      for (let i = 0; i < xy.length; i += 2)
        if ((xy[i] - layer.xy[i]) ** 2 + (xy[i + 1] - layer.xy[i + 1]) ** 2 >= max2) {
          dirty = true;
          break;
        }
    }
    if (dirty) {
      if (resize) {
        layer.canvas.width = Math.ceil(width * ratio);
        layer.canvas.height = Math.ceil(height * ratio);
      }
      const pen = layer.canvas.getContext('2d');
      if (!pen) {
        this.markers = null;
        return paintRadios(ctx, radios, xy, sx, sy, radius, w, h, users, sample);
      }
      Object.assign(layer, { w, h, cx, cy, z, users, sample, ratio });
      layer.xy.set(xy);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      paintRadios(pen, radios, xy, x => sx(x) + padX, y => sy(y) + padY, radius, width, height, users, sample);
      dx = dy = 0;
    }
    ctx.drawImage(layer.canvas, dx - padX, dy - padY, layer.canvas.width / ratio, layer.canvas.height / ratio);
  }
  draw(map, force = false) {
    const { effect: ctx, w, h, zoom: z, cx, cy, layers } = map;
    const ratio = map.effectRatio ?? map.ratio;
    if (this.load.stream && this.trial.events !== this.load.transmissions) {
      this.trial.events = this.load.transmissions;
      this.air = airtimeIndex(this.trial.events);
    }
    const t = this.time,
      active = this.air(t);
    // A silent, stationary map changes only at queue sample boundaries.
    // Erase the previous emitter and always honor map invalidation.
    const idle = this.frames.length === 1 && !this.data?.recentCrowds?.length && !active.length;
    const health = this.heatmap && this.load.health;
    const second = health ? (health.stream ? Math.floor(t) : clamp(Math.floor(t), 0, health.duration)) : -1;
    const started = performance.now();
    const canAdapt = map.mobile && this.data?.playing && this.frames.length > 1 && !map.gesturing;
    const gap = started - this.lastAirDraw;
    if (canAdapt && active.length && gap > 45 && gap < 240 && ++this.slowFrames >= 2)
      this.compactUntil = started + 1500;
    else if (!active.length || gap <= 45 || gap >= 240) this.slowFrames = 0;
    // Keep the legend stable during the gesture. Switching modes now
    // would resize the dock and schedule another map layout for no gain.
    const compact = map.mobile && map.gesturing ? !!this.compactPulses : !!(canAdapt && started < this.compactUntil);
    if (compact !== !!this.compactPulses) {
      this.compactPulses = compact;
      this.data?.onDetail?.(compact);
      force = true;
    }
    const walk = this.walk ?? t;
    // A walking pace below 1.6 m/s changes a radio marker by less than
    // half a CSS pixel over this interval. The next frame on air always
    // paints immediately, even if a previous quiet image could be reused.
    const quiet = !active.length;
    const elapsed = walk - this.paintedWalk;
    const still = idle && this.idle;
    const subpixel = map.mobile && this.data?.playing && this.wearerAt && this.wasQuiet && quiet &&
      elapsed >= 0 && elapsed < Math.min(0.25, 0.4 / z);
    if (!force && this.healthSecond === second && (still || subpixel)) return;
    this.lastAirDraw = active.length ? started : undefined;
    this.paintedWalk = walk;
    this.wasQuiet = quiet;
    this.idle = idle;
    this.healthSecond = second;
    if (health && this.sample?.second !== second) this.sample = queueSample(health, second);
    const sample = health && this.sample;
    const sx = (x) => (x - cx) * z + w / 2,
      sy = (y) => (y - cy) * z + h / 2;
    const xy = this.xy;
    this.trackWearers();
    if (this.frames.length > 1 && this.renderedWalk !== walk) {
      this.sampleRadios(walk, xy);
      this.renderedWalk = walk;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050b1a52';
    ctx.fillRect(0, 0, w, h);
    if (layers.people) {
      const segment = crowdAt(this.data?.recentCrowds, walk);
      if (segment || this.people?.length > 1) this.crowd(ctx, sx, sy, z, w, h, map, segment);
    }
    // On a phone drag the markers below still show the radios, queue
    // colors and every current emitter. Resume the expensive decorative
    // glow and expanding RF fills from the actual clock on release.
    if (!(map.mobile && map.gesturing) && !compact) {
      if (sample && z <= 2) this.queueField(ctx, sample, sx(LOW), sy(LOW), (HIGH - LOW) * z);
      this.paint(ctx, active, t, sx(LOW), sy(LOW), (HIGH - LOW) * z, w, h);
    }
    const radius = clamp(1.5 + z, 1.8, 6),
      radios = this.frames[0];
    this.drawRadios(map, ctx, sx, sy, radius, sample, ratio);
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
    if (canAdapt && performance.now() - started > 32) this.compactUntil = started + 1500;
  }
}

function paintRadios(ctx, radios, xy, sx, sy, radius, w, h, users, sample) {
  // Draw the busiest queues last, keeping them visible in dense crowds.
  for (let b = 0; users && b < (sample ? sample.bands.length : 1); b++) {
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
}
