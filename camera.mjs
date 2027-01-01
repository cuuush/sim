// Reuse a padded picture of the geography during a gesture. Heat, cars,
// people, node hit tests and transmissions still use the actual camera.
export function backdropRect(tile, { cx, cy, zoom, w, h }) {
  if (!tile) return;
  const k = zoom / tile.z;
  const width = tile.width * k, height = tile.height * k;
  const left = (w - width) / 2 + (tile.cx - cx) * zoom;
  const top = (h - height) / 2 + (tile.cy - cy) * zoom;
  if (k > 1.65 || left > 0 || top > 0 || left + width < w || top + height < h) return;
  return [left, top, width, height];
}

export class Backdrop {
  release() {
    if (this.canvas) this.canvas.width = 0;
    this.canvas = this.tile = null;
  }
  paint(map, view, draw, { native = false, landOnly = false } = {}) {
    const { ctx, cx, cy, zoom: z, w, h, layers, festival, canopy, lines } = map;
    // The stationary land cache sits below both parking and people.
    // A new crowd or beacon layout should neither discard this artwork
    // nor keep a reference to the previous population.
    const parts = [view, w, h, layers.camps, layers.trees, layers.structures,
      map.c.structures, layers.lines, layers.cars, map.c.venue2026, map.c.scene];
    if (!landOnly) parts.push(layers.labels, layers.people, map.c.occupancy, map.c.crowdSeed, map.signalVisible);
    const key = parts.join();
    const t = this.tile;
    const scene = landOnly ? null : map.scene, parking = landOnly ? null : map.site?.parking;
    // At rest, use only native-resolution pixels at this zoom. On a
    // gesture, either backing can be projected until its edges are exposed.
    let box = t && t.key === key && t.festival === festival && t.canopy === canopy && t.lines === lines &&
        t.scene === scene && t.parking === parking && (!native || (t.z === z && t.ratio === map.ratio))
      ? backdropRect(t, map) : null;
    if (!box) {
      // Keep up to 96 × 64 CSS px of extra room on each side for a pan.
      // Trim only off-screen margins on larger phones to stay under
      // 9 MiB. A viewport larger than the budget draws directly.
      let pad = 8;
      if (native) {
        while ((w + 24 * pad) * (h + 16 * pad) * map.ratio ** 2 > 2359296) {
          if (!pad) return false;
          pad--;
        }
      }
      const width = native ? w + 24 * pad : Math.ceil(w * 1.8);
      const height = native ? h + 16 * pad : Math.ceil(h * 1.55);
      const scale = native ? map.ratio : Math.min(0.82, Math.sqrt(786432 / (width * height)));
      const image = this.canvas ??= document.createElement('canvas');
      const px = Math.floor(width * scale), py = Math.floor(height * scale);
      if (image.width !== px) image.width = px;
      if (image.height !== py) image.height = py;
      const g = image.getContext('2d', { alpha: false });
      if (!g) return false;
      g.setTransform(px / width, 0, 0, py / height, 0, 0);
      draw(g, { sx: x => (x - cx) * z + width / 2, sy: y => (y - cy) * z + height / 2,
        w: width, h: height, z, layers, gesturing: true });
      this.tile = { width, height, cx, cy, z, key, festival, canopy, lines, scene, parking,
        ratio: native ? map.ratio : 0 };
      box = backdropRect(this.tile, map);
    }
    ctx.drawImage(this.canvas, ...box);
    return true;
  }
}
