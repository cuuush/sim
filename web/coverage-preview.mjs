// Shared by the temporary sweep and the final signal map. A missing
// sample has no color. There is no assumed signal between the sender and
// the most distant measurement.
import { clamp } from './scene.mjs';

export function colorSignal(a, k, margin) {
  if (!(margin >= -3)) return;
  const f = clamp(margin / 34, 0, 1);
  a[k] = 12 + f ** 3 * 114;
  a[k + 1] = 144 + 96 * f;
  a[k + 2] = 202 - 110 * f;
  a[k + 3] = (78 + 66 * f) * clamp(1 + margin / 3, 0, 1);
}

// Paint only batches already returned by the RF worker. Lighten the
// newest samples briefly so the outward direction is visible. Final
// coverage and its threshold outline always come from the completed field.
export class CoveragePreview {
  constructor(total, threshold, reduced) {
    this.threshold = threshold;
    this.reduced = reduced;
    this.completed = 0;
    this.total = total;
    this.shades = new Uint8ClampedArray(total * 4);
    this.recent = [];
  }
  append({ indices, values, completed }, time) {
    if (completed !== this.completed + indices.length) return;
    for (let i = 0; i < indices.length; i++)
      colorSignal(this.shades, indices[i] * 4, values[i] - this.threshold);
    this.completed = completed;
    if (!this.reduced) this.recent.push({ indices, time });
    this.dirty = true;
  }
  pixels(out, time) {
    out.set(this.shades);
    for (const batch of this.recent) {
      const { indices } = batch;
      const age = Math.max(0, time - batch.time);
      for (let i = 0; i < indices.length; i++) {
        const k = indices[i] * 4;
        if (!out[k + 3]) continue;
        // Smooth the display between successive batches without ever
        // coloring a ray before the worker has calculated its power.
        const elapsed = age - 40 * i / indices.length;
        if (elapsed < 0) {
          out[k + 3] = 0;
          continue;
        }
        const shine = Math.max(0, 1 - elapsed / 125);
        out[k] += (235 - out[k]) * shine * 0.75;
        out[k + 1] += (255 - out[k + 1]) * shine;
        out[k + 2] += (255 - out[k + 2]) * shine;
        out[k + 3] *= 1 + shine * 0.58;
      }
    }
    while (this.recent.length && time - this.recent[0].time >= 165) this.recent.shift();
    this.dirty = false;
  }
  image(time) {
    if (!this.canvas) {
      const canvas = this.canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.sqrt(this.total);
      this.ctx = canvas.getContext('2d');
      this.data = this.ctx.createImageData(canvas.width, canvas.height);
    }
    if (this.dirty || this.recent.length) {
      this.pixels(this.data.data, time);
      this.ctx.putImageData(this.data, 0, 0);
    }
    return this.canvas;
  }
}
