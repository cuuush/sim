// Visual detail only. One drawing per visible attendee, including the
// people carrying radios. No placement or simulator randomness is consumed.
import { illustrate, looks } from './attendee-art.mjs';
import { clamp, distribution, stages } from './scene.mjs';
import { index } from './rf.mjs';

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

// Front, profile, back, with a left and right view of each.
export function facing(x, y) {
  const threshold = Math.abs(x) * 0.55;
  return (y > threshold ? 0 : y < -threshold ? 4 : 2) + Number(x < 0);
}

// A single lazy sheet, <=9 MiB, including two walking poses and a
// festival pose. At the deepest zoom draw vector shapes directly so
// that outlines and accessories stay sharp even on a retina display.
class Wardrobe {
  prepare(z) {
    const cell = z < 12 ? 24 : z < 78 ? 64 : 0;
    if (cell === this.cell) return;
    this.cell = cell;
    this.sheet ??= document.createElement('canvas');
    this.sheet.width = looks * cell;
    this.sheet.height = 24 * cell;
    if (!cell) return;
    this.ready = new Uint8Array(looks * 24);
    this.ctx = this.sheet.getContext('2d');
  }
  paint(ctx, code, x, y, size) {
    const cell = this.cell;
    const look = code % looks, view = (code / looks) | 0;
    if (!cell) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size / 112, size / 112);
      illustrate(ctx, look, view % 6, (view / 6) | 0, true);
      ctx.restore();
      return;
    }
    const left = look * cell, top = view * cell;
    if (!this.ready[code]) {
      const g = this.ctx;
      g.setTransform(cell / 112, 0, 0, cell / 112, left + cell / 2, top + cell / 2);
      illustrate(g, look, view % 6, (view / 6) | 0, cell > 24);
      this.ready[code] = 1;
    }
    ctx.drawImage(this.sheet, left, top, cell, cell, x - size / 2, y - size / 2, size, size);
  }
}

// Fixed and interpolated layers feed the same depth buckets. Reuse their
// buffers between frames, including when the live clock is scrubbed.
export class People {
  constructor() {
    this.wardrobe = new Wardrobe();
  }
  dropTile() {
    if (this.tile) this.tile.image.width = 0;
    this.tile = null;
  }
  release() {
    // Return backing pixels when an overview raster takes over. Avoid
    // retaining a previous layout when the user changes scenes zoomed out.
    if (this.wardrobe.sheet) {
      this.wardrobe.sheet.width = 0;
      this.wardrobe = new Wardrobe();
    }
    this.dropTile();
    this.scene = this.ctx = this.owners = null;
  }
  // At stage scale thousands of tiny people may share the viewport. Keep
  // one padded image (at most 6 MiB) underneath the interactive radio
  // layers. Translate or scale it while the same crowd covers the viewport.
  // Live walking uses the current interpolated positions directly.
  stationary(map) {
    const { ctx, scene, c, cx, cy, zoom: z, w, h, ratio, peopleTiles } = map;
    const cacheable = z < 26, tile = this.tile;
    if (cacheable && tile && this.scene === scene && this.seed === c.crowdSeed &&
        tile.ratio === ratio && tile.w === w && tile.h === h) {
      const k = z / tile.z;
      const dx = (tile.cx - cx) * z, dy = (tile.cy - cy) * z;
      if (k >= 0.9 && k <= 1.1 &&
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
        const scale = Math.min(ratio, Math.sqrt(1572864 / (width * height)));
        const px = Math.floor(width * scale), py = Math.floor(height * scale);
        if (image.width !== px) image.width = px;
        if (image.height !== py) image.height = py;
        g.setTransform(px / width, 0, 0, py / height, 0, 0);
        g.clearRect(0, 0, width, height);
        target = g;
        this.tile = { image, width, height, cx, cy, z, w, h, ratio };
      } else this.dropTile();
    } else this.dropTile();
    this.begin(target, z, height, scene, c);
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
  begin(ctx, z, h, scene, c, n = scene.people.length / 2) {
    if (this.scene !== scene || this.seed !== c.crowdSeed || this.next?.length !== n) {
      this.scene = scene;
      this.seed = c.crowdSeed;
      this.owners = new Map();
      for (const p of scene.nodes) if (!p.beacon) this.owners.set(p.person, p);
      this.audiences = distribution(c, false);
      if (this.next?.length !== n) {
        this.next = new Int32Array(n);
        this.codes = new Uint16Array(n);
        this.x = new Float32Array(n);
        this.y = new Float32Array(n);
        this.size = new Float32Array(n);
      }
    }
    this.ctx = ctx;
    this.z = z;
    this.margin = Math.ceil(figureSize(z, 0) * 0.6);
    const rows = Math.ceil(h) + this.margin * 2 + 1;
    if (!this.head || this.head.length < rows) this.head = new Int32Array(rows + 256);
    this.rows = rows;
    this.head.fill(-1, 0, rows);
    this.wardrobe.prepare(z);
  }
  add(id, x, y, ax, ay, dx = 0, dy = 0, step = 0) {
    if (id < 0 || id >= this.next.length) return;
    const hash = mix((id + 1) ^ this.seed);
    let look = hash % looks;
    const owner = this.owners.get(id);
    // Keep bag silhouettes consistent with the modeled wearer.
    if (owner?.carry != null) {
      if (owner.carry < 2 && look % 4 === 1) look--;
      if (owner.carry >= 2) look = look - (look % 4) + 1;
    }
    let direction, pose = 0;
    if (dx || dy) {
      direction = facing(dx, dy);
      // Alternate feet by distance traveled. At accelerated playback or on
      // rewind the same simulation instant gives the very same step.
      const strides = Math.hypot(dx, dy) * step + (hash >>> 16) / 65536;
      pose = 2 + (Math.floor(strides * 2) & 1);
      y -= (1 - Math.cos(4 * Math.PI * strides)) * this.z * 0.012;
    } else {
      let k = id, group = 0;
      while (group < stages.length && k >= this.audiences[group]) k -= this.audiences[group++];
      const stage = stages[group];
      if (owner) direction = facing(owner.fx, owner.fy);
      else if (stage) {
        const angle = Math.atan2(stage.front[1] - ay, stage.front[0] - ax) + (hash / 4294967296 - 0.5) * 1.8;
        direction = facing(Math.cos(angle), Math.sin(angle));
      } else direction = (hash >>> 8) % 6;
      pose = Number(!!stage && (hash & 256) !== 0);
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
    ctx.save();
    ctx.globalAlpha *= clamp(0.54 + this.z / 42, 0.61, 1);
    for (let j = 0; j < this.rows; j++)
      for (let k = this.head[j]; k >= 0; k = this.next[k]) {
        if (k === selected) focused = true;
        else this.wardrobe.paint(ctx, this.codes[k], this.x[k], this.y[k], this.size[k]);
      }
    // Keep the selected wearer legible in a packed crowd, once, at their
    // actual location. Never resurrect a stale sprite outside this frame.
    if (focused)
      this.wardrobe.paint(ctx, this.codes[selected], this.x[selected], this.y[selected], this.size[selected]);
    ctx.restore();
  }
}
