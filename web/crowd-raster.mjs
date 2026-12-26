// Thousands of tiny drawImage calls during a pinch cost more than copying
// their pixels. Scale the compact, static sheet once at decode time. One
// buffer is shared by stationary crowds and interpolated walking frames.
import { looks } from './attendee-art.mjs';

// Denser floors use the simpler artwork for longer. Wider size steps
// above 22 px keep the pre-scaled copies under 3 MiB in total.
export const compactZoom = 32;
const sizes = [8, 10, 12, 14, 16, 18, 20, 22, 26, 32, 40];
const nearest = Array.from({ length: 45 }, (_, n) =>
  sizes.reduce((a, b) => Math.abs(n - a) < Math.abs(n - b) ? a : b));
export class CrowdRaster {
  constructor(image) {
    this.levels = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    for (const size of sizes) {
      const w = looks * size, h = 6 * size;
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(image, 0, 0, w, h);
      const bytes = ctx.getImageData(0, 0, w, h).data;
      const pixels = new Uint32Array(bytes.buffer);
      // Do not cut holes in the people behind a mostly transparent edge.
      for (let i = 0; i < pixels.length; i++) if (bytes[4 * i + 3] < 80) pixels[i] = 0;
      this.levels[size] = pixels;
    }
    canvas.width = 0;
  }
  release() {
    if (this.layer) this.layer.canvas.width = 0;
    this.layer = this.data = this.buffer = null;
  }
  start(w, h) {
    if (!w || !h || w * h > 1024 * 1024) {
      this.release();
      return false;
    }
    if (!this.layer) this.layer = document.createElement('canvas').getContext('2d');
    if (!this.layer) return false;
    if (this.data?.width !== w || this.data.height !== h) {
      this.layer.canvas.width = w;
      this.layer.canvas.height = h;
      this.data = this.layer.createImageData(w, h);
      this.buffer = new Uint32Array(this.data.data.buffer);
    } else this.buffer.fill(0);
    return true;
  }
  paint(ctx, code, x, y, size) {
    const cell = nearest[Math.round(size)] ?? sizes.at(-1);
    const left = Math.round(x) - cell / 2, top = Math.round(y) - cell / 2;
    const { width, height } = this.data;
    const x0 = Math.max(0, -left), x1 = Math.min(cell, width - left);
    const y0 = Math.max(0, -top), y1 = Math.min(cell, height - top);
    const atlas = this.levels[cell], stride = cell * looks;
    const view = Math.floor(code / looks) % 6;
    let src = (view * cell + y0) * stride + (code % looks) * cell;
    let dst = (top + y0) * width + left;
    for (let row = y0; row < y1; row++, src += stride, dst += width) {
      for (let col = x0; col < x1; col++) {
        const pixel = atlas[src + col];
        if (pixel) this.buffer[dst + col] = pixel;
      }
    }
  }
  composite(ctx) {
    this.layer.putImageData(this.data, 0, 0);
    ctx.drawImage(this.layer.canvas, 0, 0);
  }
}
