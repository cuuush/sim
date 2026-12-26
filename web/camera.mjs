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
  paint(map, view, draw) {
    const { ctx, cx, cy, zoom: z, w, h, layers, festival, canopy, lines } = map;
    const key = [view, w, h, layers.camps, layers.trees, layers.labels, layers.structures,
      map.c.structures, layers.lines].join();
    const t = this.tile;
    let box = t && t.key === key && t.festival === festival && t.canopy === canopy && t.lines === lines
      ? backdropRect(t, map) : null;
    if (!box) {
      const width = Math.ceil(w * 1.8), height = Math.ceil(h * 1.55);
      // Bound the temporary backing to 3 MiB, including tall phones.
      const scale = Math.min(0.82, Math.sqrt(786432 / (width * height)));
      const image = this.canvas ??= document.createElement('canvas');
      const px = Math.floor(width * scale), py = Math.floor(height * scale);
      if (image.width !== px) image.width = px;
      if (image.height !== py) image.height = py;
      const g = image.getContext('2d', { alpha: false });
      if (!g) return false;
      g.setTransform(px / width, 0, 0, py / height, 0, 0);
      draw(g, { sx: x => (x - cx) * z + width / 2, sy: y => (y - cy) * z + height / 2,
        w: width, h: height, z, layers, gesturing: true });
      this.tile = { width, height, cx, cy, z, key, festival, canopy, lines };
      box = backdropRect(this.tile, map);
    }
    ctx.drawImage(this.canvas, ...box);
    return true;
  }
}
