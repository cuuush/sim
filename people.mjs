// Visual detail only. One drawing per visible attendee, including the
// people carrying radios. No placement or simulator randomness is consumed.
import { compactZoom, CrowdRaster } from './crowd-raster.mjs';
import { looks, portraitRows } from './attendee-art.mjs';
import { clamp, distribution, stages, LOW, HIGH } from './scene.mjs';
import { index } from './rf.mjs';
import { audienceTarget, clearingAt, mainFloorAt } from './venue-crowd.mjs';
import { onWalkway } from './walkway-membership.mjs';
import { fridayPrograms, programRequestAt } from './festival-program.mjs';

// Geometry in CSS pixels. A dense dance floor needs smaller figures than
// an open path for the same scale. Draw forwards in y to occlude feet,
// never offset a person from the calculated RF coordinates.
export function figureSize(z, density) {
  return 5 + z * (1.13 - 0.52 * clamp(density / 2, 0, 1));
}

function mix(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

// Use the floor under a person's feet, not their original ticket group.
// A former audience member can now be waiting at a vendor or a gate.
function stageAt(x, y) {
  const point = { x, y };
  const main = mainFloorAt(point);
  let i = main ? stages.findIndex(s => s.name === main) : -1;
  if (i < 0) for (let j = 3; j < stages.length; j++)
    if (clearingAt(j, point)) { i = j; break; }
  return i >= 0 && !onWalkway(x, y) ? i : -1;
}

const stride = [2, 4, 3, 5];

// Friday's two published snapshots include an early opening and a long
// break. Keep those floors still until the listed starts. No start time
// is supplied for a generic changeover, so leave those viewers watching.
function playing(stage, program, seconds) {
  if (!stage) return false;
  if (!program) return true;
  const status = program.status[stage.name];
  const minute = program.requestMinute + (seconds - programRequestAt) / 60;
  if (status === 'beforeFirst') return minute >= 16 * 60 + 30;
  if (status === 'longBreak') return minute >= 26 * 60 + 15;
  return status === 'playing';
}

// At venue scale a pixel covers 1.5–3 m. Preserve the texture of the
// wardrobe instead of filling an audience with one color like a path.
// Three variations of the eight outfits, including hair and sunlit hats.
const colors = [
  0xf68650, 0x58c5c8, 0xa486dc, 0xf9d053, 0xf4789e, 0x6a99df, 0xf4ede1, 0x437272,
  0xffc84e, 0x245266, 0xf3b0d2, 0xfff8d6, 0xffd873, 0x91ead1, 0xe75e4f, 0xe6de8a,
  0x433046, 0xf5c977, 0x6a4c80, 0xffdb97, 0xd05d89, 0x354664, 0xfdecd4, 0x74bbae,
];

// One raster per static scene, or reuse the walking layer's ImageData on
// each quarter-second update. No per-attendee canvas calls or allocations.
export function paintPopulation(g, people, size, {
  next = people, fraction = 0, colorAt, seed = 0, buffer = g.createImageData(size, size),
} = {}) {
  const data = buffer.data, scale = size / (HIGH - LOW);
  // Scale each attendee's ink by pixel area so mobile and desktop show
  // comparable population densities. Coincident people build opacity.
  const ink = Math.round(220 * scale * scale);
  data.fill(0);
  for (let i = 0; i < people.length; i += 2) {
    const x = Math.floor((people[i] + (next[i] - people[i]) * fraction - LOW) * scale);
    const y = Math.floor((people[i + 1] + (next[i + 1] - people[i + 1]) * fraction - LOW) * scale);
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const k = 4 * (x + y * size);
    const rgb = colorAt?.(i) ?? colors[mix((i / 2 + 1) ^ seed) % colors.length];
    data[k] = rgb >>> 16;
    data[k + 1] = (rgb >>> 8) & 255;
    data[k + 2] = rgb & 255;
    data[k + 3] = Math.min(250, data[k + 3] + ink);
  }
  g.putImageData(buffer, 0, 0);
}

// Front, profile, back, with a left and right view of each.
export function facing(x, y) {
  const threshold = Math.abs(x) * 0.55;
  return (y > threshold ? 0 : y < -threshold ? 4 : 2) + Number(x < 0);
}

// Blend between the whole-crowd raster and the depth-sorted symbols.
// Both use the same coordinates. No step replaces thousands of dots at once.
export function figureOpacity(z) {
  // At a zoom of 5 a 400 px phone spans about 120 m. The overview
  // alone would stretch one density pixel across 7–10 screen pixels.
  const t = clamp((z - 1.25) / 3.75, 0, 1);
  return t * t * (3 - 2 * t);
}

// scripts/build_people.py bakes the artwork offline. Decode once, off the
// draw path. Keep the same immutable images across zooms, walks and scenes.
async function sheet(name, cell, rows) {
  const img = new Image();
  img.decoding = 'async';
  img.fetchPriority = 'low';
  try {
    const loaded = new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
    });
    img.src = new URL('./data/' + name + '.webp', import.meta.url).href;
    await loaded;
    if (img.decode) await img.decode();
    if (img.naturalWidth === cell * looks && img.naturalHeight === cell * rows) return img;
  } catch {
    // Optional artwork. Retain a usable map if a download or decode fails.
  }
  return null;
}

class Wardrobe {
  async load(redraw) {
    // The first request may already be a close-up. Start both downloads
    // on zoom, while still using the small sheet as soon as it's decoded.
    const small = sheet('crowd', 20, 6);
    const full = sheet('attendees', 64, portraitRows);
    this.small = await small;
    if (this.small) {
      try {
        this.raster = new CrowdRaster(this.small);
      } catch {
        // Pixel access may be restricted. drawImage also works on its own.
      }
      redraw();
    }
    this.full = await full;
    if (this.full) redraw();
  }
  paint(ctx, code, x, y, size) {
    // Vary detail with the actual footprint of each figure. Crowded
    // sections stay simple for longer than the people on open paths.
    const full = this.full && (size >= 22 + code % 8 || !this.small || this.animate);
    const image = full ? this.full : this.small;
    if (!image) {
      ctx.fillStyle = '#ffbd90';
      ctx.fillRect(x - size * 0.18, y - size * 0.32, size * 0.36, size * 0.64);
      return;
    }
    const cell = full ? 64 : 20;
    const view = (code / looks) | 0;
    ctx.drawImage(image, (code % looks) * cell, (full ? view : view % 6) * cell, cell, cell,
      x - size / 2, y - size / 2, size, size);
  }
}

// Fixed and interpolated layers feed the same depth buckets. Reuse their
// buffers between frames, including when the live clock is scrubbed.
export class People {
  constructor() {
    this.wardrobe = new Wardrobe();
  }
  load(redraw) {
    return this.ready ??= this.wardrobe.load(() => {
      this.dropTile();
      redraw();
    });
  }
  dropTile() {
    if (this.tile) this.tile.image.width = 0;
    this.tile = null;
  }
  release() {
    this.dropTile();
    this.wardrobe.raster?.release();
    this.lastBatch = null;
    this.scene = this.ctx = this.owners = this.poseFrame = null;
  }
  // At stage scale thousands of tiny people may share the viewport. Keep
  // one padded image (at most 6 MiB) underneath the interactive radio
  // layers. Translate or scale it while the same crowd covers the viewport.
  // Live walking uses the current interpolated positions directly.
  stationary(map, ctx = map.ctx) {
    const { scene, c, cx, cy, zoom: z, w, h, ratio, peopleTiles } = map;
    const cacheable = z <= compactZoom, tile = this.tile;
    if (cacheable && tile && this.scene === scene && this.seed === c.crowdSeed &&
        tile.ratio === ratio && tile.w === w && tile.h === h) {
      const k = z / tile.z;
      const dx = (tile.cx - cx) * z, dy = (tile.cy - cy) * z;
      if (k >= 0.78 && k <= 1.3 &&
          2 * Math.abs(dx) + w <= tile.width * k && 2 * Math.abs(dy) + h <= tile.height * k) {
        ctx.drawImage(tile.image, (w - tile.width * k) / 2 + dx, (h - tile.height * k) / 2 + dy,
          tile.width * k, tile.height * k);
        return;
      }
    }
    let width = w, height = h, target = ctx;
    if (cacheable) {
      const image = tile?.image ?? document.createElement('canvas');
      const g = image.getContext('2d');
      if (g) {
        width += 2 * Math.ceil(w * 0.2);
        height += 2 * Math.ceil(h * 0.2);
        const scale = Math.min(ratio, 1, Math.sqrt(1572864 / (width * height)));
        const px = Math.floor(width * scale), py = Math.floor(height * scale);
        if (image.width !== px) image.width = px;
        if (image.height !== py) image.height = py;
        g.setTransform(px / width, 0, 0, py / height, 0, 0);
        g.clearRect(0, 0, width, height);
        target = g;
        this.tile = { image, width, height, cx, cy, z, w, h, ratio };
      } else this.dropTile();
    } else this.dropTile();
    this.begin(target, z, height, scene, c, scene.people.length / 2, width);
    const pad = this.margin, p = scene.people;
    const sx = (x) => (x - cx) * z + width / 2, sy = (y) => (y - cy) * z + height / 2;
    for (const [key, indices] of peopleTiles) {
      const left = sx((key % 32) * 64), top = sy(Math.floor(key / 32) * 64);
      if (left > width + pad || top > height + pad || left + 64 * z < -pad || top + 64 * z < -pad) continue;
      for (const i of indices) {
        const x = sx(p[i]), y = sy(p[i + 1]);
        if (x >= -pad && x <= width + pad && y >= -pad && y <= height + pad)
          this.add(i / 2, x, y, p[i], p[i + 1]);
      }
    }
    this.finish(map.signalVisible && z >= 36 ? scene.nodes[map.selected]?.person : undefined);
    if (this.tile) ctx.drawImage(this.tile.image, (w - width) / 2, (h - height) / 2, width, height);
  }
  begin(ctx, z, h, scene, c, n = scene.people.length / 2, w = 0, seconds, frame) {
    this.lastBatch = null;
    if (this.scene !== scene || this.seed !== c.crowdSeed || this.next?.length !== n) {
      this.scene = scene;
      this.seed = c.crowdSeed;
      this.owners = new Map();
      for (const p of scene.nodes) if (!p.beacon) this.owners.set(p.person, p);
      this.audiences = distribution(c, false);
      this.targets = stages.map((s, i) => c.venue2026 ? audienceTarget(i, s.front) : s.front);
      this.program = fridayPrograms[scene.festivalProgram];
      this.poseFrame = null;
      if (this.next?.length !== n) {
        this.next = new Int32Array(n);
        this.codes = new Uint16Array(n);
        this.x = new Float32Array(n);
        this.y = new Float32Array(n);
        this.size = new Float32Array(n);
        this.standing = new Uint8Array(n);
      }
    }
    this.ctx = ctx;
    this.seconds = seconds;
    this.venue2026 = c.venue2026;
    this.animate = this.wardrobe.animate = z >= 12 && Number.isFinite(seconds);
    if (this.animate && this.poseFrame !== (frame ?? scene.people)) {
      this.standing.fill(0);
      this.poseFrame = frame ?? scene.people;
    }
    this.z = z;
    this.width = w;
    this.height = h;
    this.count = 0;
    if (z > compactZoom * 1.3) this.wardrobe.raster?.release();
    this.margin = Math.ceil(figureSize(z, 0) * 0.6);
    const rows = Math.ceil(h) + this.margin * 2 + 1;
    if (!this.head || this.head.length < rows) this.head = new Int32Array(rows + 256);
    this.rows = rows;
    this.head.fill(-1, 0, rows);
  }
  add(id, x, y, ax, ay, dx = 0, dy = 0, step = 0) {
    if (id < 0 || id >= this.next.length) return;
    this.count++;
    const hash = mix((id + 1) ^ this.seed);
    let look = hash % looks;
    const owner = this.owners.get(id);
    // Keep bag silhouettes consistent with the modeled wearer.
    if (owner?.carry != null) {
      if (owner.carry < 2 && look % 4 === 1) look--;
      if (owner.carry >= 2) look = look - (look % 4) + 1;
    }
    let direction, pose = 0;
    const phase = (hash >>> 16) / 65536;
    if (dx || dy) {
      direction = facing(dx, dy);
      // A map unit is 1.5 m, close to one full stride. Round the number
      // of cycles per segment so adjacent samples join on the same foot.
      const strides = Math.max(1, Math.round(Math.hypot(dx, dy))) * step + phase;
      pose = stride[Math.floor(strides * 4) & 3];
      const pass = strides * 2 % 1;
      y -= pass * (1 - pass) * this.z * 0.15;
    } else {
      // Cache audience membership and facing for visible people only.
      // A new pair of waypoints invalidates it, including backward seeks.
      let resting = this.animate && this.standing[id];
      if (!resting) {
        let group = 0, k = id;
        if (this.animate && this.venue2026) group = stageAt(ax, ay);
        else while (group < stages.length && k >= this.audiences[group]) k -= this.audiences[group++];
        const stage = stages[group];
        if (owner) direction = facing(owner.fx, owner.fy);
        else if (stage) {
          const front = this.targets[group];
          const angle = Math.atan2(front[1] - ay, front[0] - ax) + (phase - 0.5) * 1.8;
          direction = facing(Math.cos(angle), Math.sin(angle));
        } else direction = (hash >>> 8) % 6;
        resting = 1 + direction + (playing(stage, this.program, this.seconds) && (hash & 256) ? 6 : 0);
        if (this.animate) this.standing[id] = resting;
      }
      direction = (resting - 1) % 6;
      if (resting > 6) {
        pose = 1;
        if (this.animate) {
          // A visual two-beat rhythm. Some follow half time. A fixed
          // phase and amplitude per person preserve their style on seek.
          const beat = this.seconds * ((hash & 512) ? 2 : 1) + phase * 0.45;
          const f = beat % 1;
          y -= 4 * f * (1 - f) * this.z * (0.055 + (hash & 7) * 0.007);
          if (beat % 2 < 1) pose = 6;
        }
      }
    }
    const density = this.scene.density?.[index(ax, ay)] || 0;
    this.size[id] = figureSize(this.z, density) * (0.95 + (hash >>> 28) / 150);
    this.codes[id] = look + looks * (pose * 6 + direction);
    this.x[id] = x;
    this.y[id] = y;
    const slot = clamp(Math.floor(y) + this.margin, 0, this.rows - 1);
    this.next[id] = this.head[slot];
    this.head[slot] = id;
  }
  finish(selected) {
    const ctx = this.ctx;
    let focused = false;
    const raster = this.wardrobe.raster;
    const batch = this.z <= compactZoom && this.count >= 128 &&
      raster?.start(this.width, this.height, this.animate && this.wardrobe.full);
    const painter = batch ? raster : this.wardrobe;
    ctx.save();
    const opacity = clamp(0.54 + this.z / 42, 0.84, 1);
    ctx.globalAlpha *= opacity;
    for (let j = 0; j < this.rows; j++)
      for (let k = this.head[j]; k >= 0; k = this.next[k]) {
        if (k === selected) focused = true;
        else painter.paint(ctx, this.codes[k], this.x[k], this.y[k], this.size[k]);
      }
    // Keep the selected wearer legible in a packed crowd, once, at their
    // actual location. Never resurrect a stale sprite outside this frame.
    if (focused)
      painter.paint(ctx, this.codes[selected], this.x[selected], this.y[selected], this.size[selected]);
    if (batch) {
      raster.composite(ctx);
      // The traffic renderer can reproject this same compact sheet until
      // the next begin() call. No second canvas or pixel copy is needed.
      this.lastBatch = { canvas: raster.layer.canvas, opacity };
    }
    ctx.restore();
  }
}
