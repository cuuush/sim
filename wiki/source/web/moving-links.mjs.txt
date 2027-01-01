import { pathLoss, radioAtPose, shadowNormal, shadowSlots } from './rf.mjs';
import { wearerAt } from './set-motion.mjs';

// At 1.59 m/s the nearest five-second pose is within four metres of the
// routed walker. Ambient crowd density still comes from the minute scan.
export function linkTime(seconds) {
  return Math.max(0, Math.round(seconds / 5) * 5);
}

// A live walk can start late or pause independently of the radio clock.
// Use this clock for the map and the worker's replay positions alike.
export function trialWalk(trial, elapsed) {
  const state = trial.live;
  if (trial.walkCycle) {
    const seconds = state ? state.walk + (state.walking ? Math.max(0, elapsed) : 0) : trial.at + elapsed;
    return Math.max(0, seconds) % trial.walkCycle;
  }
  return state ? Math.min(state.routeEnd, state.walk + (state.walking ? Math.max(0, elapsed) : 0))
    : trial.at + elapsed;
}

// A packet needs one sender row. Keep only the rows actually used in this
// bucket, and leave previously returned rows intact for in-flight frames.
export function movingLinks(c, base) {
  const n = base.nodes.length;
  const slots = shadowSlots(base.nodes);
  const poses = new Array(n);
  const rows = new Array(n);
  const changed = new Uint8Array(n);
  const walkers = new Uint16Array(n);
  let count = 0, tick, current;

  function update(time, scan) {
    tick = time;
    current = scan;
    count = 0;
    rows.fill(null);
    for (let i = 0; i < n; i++) {
      const p = wearerAt(base, c, i, time);
      const q = scan.nodes[i];
      if (p.x === q.x && p.y === q.y && p.fx === q.fx && p.fy === q.fy) {
        changed[i] = 0;
        poses[i] = q;
      } else {
        changed[i] = 1;
        walkers[count++] = i;
        // wearerAt returns just a pose for walkers. Keep the physical
        // radio, carry position and owner used by the ordinary matrix.
        poses[i] = radioAtPose(q, p);
      }
    }
  }

  function link(a, b) {
    const cached = rows[b];
    if (cached) return cached.loss[a];
    // Match matrix()'s trace direction, pair shadow and Float32 rounding.
    const first = slots[a] > slots[b] ? a : b;
    const second = first === a ? b : a;
    return pathLoss(current.terrain, c, poses[first], poses[second]) +
      shadowNormal(c.seed, slots[a], slots[b]) * c.shadow;
  }

  return (sender, seconds, scan) => {
    const time = linkTime(seconds);
    const start = sender * n;
    const original = () => scan.row?.(sender) ?? scan.loss.subarray(start, start + n);
    // A deferred route has no full display matrix. Send this on-air row
    // with the event even when every radio is still at its minute position.
    if (!time || !scan.terrain) return { loss: original(), dynamic: !!scan.row };
    if (tick !== time || current !== scan) update(time, scan);
    if (rows[sender]) return rows[sender];
    if (!count) return { loss: original(), dynamic: !!scan.row };
    const loss = changed[sender] ? new Float32Array(n) : original().slice();
    loss[sender] = Infinity;
    if (changed[sender]) {
      for (let j = 0; j < n; j++) if (j !== sender) loss[j] = link(sender, j);
    } else {
      for (let k = 0; k < count; k++) {
        const j = walkers[k];
        loss[j] = link(sender, j);
      }
    }
    return rows[sender] = { loss, dynamic: true };
  };
}
