import { fieldId } from './wave-window.mjs';
import { sensitivities } from './receivers.mjs';
import { field, radioAtPose } from './rf.mjs';
import { marginCode } from './pulse.mjs';
import { LOW, HIGH } from './scene.mjs';

// Each coarse sample is at the centre of a 7 × 7 block of the usual
// 210 × 210 handheld field. This is a display layer only.
const side = 30;
const history = 64;

// The player repeatedly replaces the list of upcoming transmitters. Keep
// partial rows for jobs still in view, including a preempted low priority
// job. Discard anything no longer wanted on the next seek or version change.
export function sampler(send, progressive = false) {
  const sent = new Set();
  const local = new Set();
  const scratch = new Float32Array(side * side);
  let pending = new Map(),
    next = new Map(),
    version,
    timer,
    spare;

  function schedule() {
    if (pending.size && timer == null) timer = setTimeout(step, 0);
  }
  // Prioritize a local patch for *each* upcoming radio. In a dense flood
  // the whole-site pass for one sender can take longer than the interval
  // between successive packets. These short paths use the identical RF
  // model and sample coordinates as the corresponding full-grid pixels.
  function nearby(key, job) {
    const { scan, c } = job;
    const p = job.point;
    const center = (v) => Math.floor(((v - LOW) * side) / (HIGH - LOW));
    const x = center(p.x),
      y = center(p.y);
    const top = Math.max(0, y - 5),
      bottom = Math.min(side, y + 6);
    const left = Math.max(0, x - 5),
      right = Math.min(side, x + 6);
    field(scan.terrain, c, p, side, scratch, top, bottom, left, right);
    const grid = new Int8Array(side * side).fill(-127);
    const threshold = sensitivities(c, undefined, scan.nodes).reference;
    for (let j = top; j < bottom; j++)
      for (let i = j * side + left; i < j * side + right; i++) {
        if (Number.isFinite(scratch[i])) grid[i] = marginCode(scratch[i] - threshold);
      }
    if (local.size === history) local.delete(local.values().next().value);
    local.add(key);
    send({ id: version, ...job.request, grid, local: true });
  }
  function step() {
    timer = undefined;
    if (!pending.size) return;
    const until = performance.now() + 14;
    if (progressive)
      for (const [key, job] of pending) {
        if (local.has(key)) continue;
        nearby(key, job);
        if (performance.now() >= until) return schedule();
      }
    const [key, job] = pending.entries().next().value;
    const { scan, c } = job;
    if (!job.samples) {
      job.samples = spare ?? new Float32Array(side * side);
      spare = undefined;
    }
    do {
      field(scan.terrain, c, job.point, side, job.samples, job.row, job.row + 1);
      job.row++;
    } while (job.row < side && performance.now() < until);

    if (job.row === side) {
      const threshold = sensitivities(c, undefined, scan.nodes).reference;
      const grid = new Int8Array(side * side);
      for (let i = 0; i < grid.length; i++) {
        const value = job.samples[i];
        grid[i] = Number.isFinite(value) ? marginCode(value - threshold) : -127;
      }
      spare = job.samples;
      pending.delete(key);
      // Match the player's FIFO, including when it requests a recent hit.
      if (sent.size === history) sent.delete(sent.values().next().value);
      sent.add(key);
      send({ id: version, ...job.request, grid });
    }
    schedule();
  }

  return function request(scans, c, id, requests) {
    if (version !== id) {
      version = id;
      sent.clear();
      local.clear();
      pending.clear();
    }
    for (const request of requests) {
      const { from, snapshot, senderPose } = request;
      const scan = scans[snapshot];
      if (!scan?.nodes[from]) continue;
      const key = fieldId(request);
      if (sent.has(key) || next.has(key)) continue;
      const point = senderPose ? radioAtPose(scan.nodes[from], senderPose) : scan.nodes[from];
      next.set(key, pending.get(key) ?? { scan, c, request, point, row: 0 });
    }
    pending.clear();
    [pending, next] = [next, pending];
    if (!pending.size && timer != null) {
      clearTimeout(timer);
      timer = undefined;
    }
    schedule();
  };
}
