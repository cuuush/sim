import { receptionPath } from './forwarding.mjs';

// A preview describes the first decode of one simulated broadcast. The
// coordinate of a receiver alone cannot tell us which relay arrived first.
export function broadcastPreview(trial, source, users) {
  const depth = new Int16Array(trial.forward.length).fill(-1);
  const total = users - Number(source < users);
  let reached = 0;
  depth[source] = 0;
  for (let id = 0; id < depth.length; id++) {
    const tx = trial.forward[id].receivedTx;
    if (tx < 0) continue;
    depth[id] = trial.events[tx].wave + 1;
    if (id < users) reached++;
  }
  return { depth, trial, source, total, reached, focus: -1 };
}

// The first copy a relay heard may have had no hops left. The copy it
// actually forwarded can have a different path and depth.
export function firstPath(trial, id, reply = false) {
  const legs = receptionPath(trial, id, reply);
  return legs.length ? [legs[0].from, ...legs.map((leg) => leg.to)] : [];
}

export function chain(preview, id) {
  if (id === preview.source) return [id];
  return firstPath(preview.trial, id);
}
export function label(depth) {
  if (depth < 0) return 'Missed';
  if (depth === 0) return 'Sender';
  if (depth === 1) return 'Direct · 1 link';
  return depth + ' links · ' + (depth - 1) + (depth === 2 ? ' relay' : ' relays');
}
