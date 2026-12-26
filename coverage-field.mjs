import { field } from './rf.mjs';
import { HIGH, LOW } from './scene.mjs';

// Keep the same receiver coordinates and path-loss calculation as field().
// Distance orders display samples only. Packet propagation has its own clock.
const size = 210;
const step = (HIGH - LOW) / size;
const center = (n) => LOW + (n + 0.5) * step;
const batch = 256;

function outward(source) {
  const order = new Uint16Array(size * size);
  const distance2 = new Float64Array(order.length);
  for (let row = 0, k = 0; row < size; row++) {
    const dy = center(row) - source.y;
    for (let col = 0; col < size; col++, k++) {
      const dx = center(col) - source.x;
      order[k] = k;
      distance2[k] = dx * dx + dy * dy;
    }
  }
  return order.sort((a, b) => distance2[a] - distance2[b]);
}

export class CoverageField {
  constructor(terrain, c, sender) {
    this.terrain = terrain;
    this.c = c;
    this.sender = sender;
    this.data = new Float32Array(size * size);
    this.traced = 0;
    this.completed = 0;
    this.sent = 0;
  }
  advance(until) {
    // Defer sorting until after the packet result and any pending cancel.
    if (!this.order) {
      this.order = outward(this.sender);
      // Adjacent rays reuse terrain, canopy and parking cache lines.
      // Compute a small band in scanline order and publish the completed
      // band in exact radial order. Never expose a partially sampled band.
      this.work = this.order.slice();
      for (let i = 0; i < this.work.length; i += batch)
        this.work.subarray(i, i + batch).sort();
    }
    // Give the UI a small first patch before tackling longer paths.
    const limit = this.completed ? this.work.length : batch;
    do {
      const end = Math.min(this.traced + 32, limit);
      for (; this.traced < end; this.traced++) {
        const k = this.work[this.traced];
        const row = Math.floor(k / size), col = k % size;
        field(this.terrain, this.c, this.sender, size, this.data, row, row + 1, col, col + 1);
      }
    } while (this.traced < limit && performance.now() < until);
    const finished = this.traced === this.work.length;
    this.completed = finished ? this.traced : this.traced - (this.traced % batch);
    return finished;
  }
  // Transfer only new samples. Never transfer the result matrix itself:
  // it remains available to subsequent selections and packet replay.
  patch() {
    const indices = this.order.slice(this.sent, this.completed);
    const values = new Float32Array(indices.length);
    for (let i = 0; i < indices.length; i++) values[i] = this.data[indices[i]];
    this.sent = this.completed;
    const last = indices[indices.length - 1];
    const dx = center(last % size) - this.sender.x;
    const dy = center(Math.floor(last / size)) - this.sender.y;
    const radius = Math.sqrt(dx * dx + dy * dy);
    return { indices, values, completed: this.completed, total: this.data.length, radius };
  }
}
