// A preview describes the first decode of one simulated broadcast. The
// coordinate of a receiver alone cannot tell us which relay arrived first.
export function broadcastPreview(trial, source, users) {
  const depth = new Int16Array(trial.forward.length).fill(-1);
  const parent = new Int32Array(depth.length).fill(-1);
  const total = users - Number(source < users);
  let reached = 0;
  depth[source] = 0;
  for (const e of trial.events) {
    if (e.reply) continue;
    for (const id of e.received) {
      if (depth[id] !== -1) continue;
      depth[id] = e.wave + 1;
      parent[id] = e.from;
      if (id < users) reached++;
    }
  }
  return { depth, parent, source, total, reached, focus: -1 };
}
export function chain(preview, id) {
  const result = [];
  while (id >= 0 && preview.depth[id] >= 0 && result.length < preview.depth.length) {
    result.unshift(id);
    id = preview.parent[id];
  }
  return result[0] === preview.source ? result : [];
}
export function label(depth) {
  if (depth < 0) return 'Missed';
  if (depth === 0) return 'Sender';
  if (depth === 1) return 'Direct · 1 link';
  return depth + ' links · ' + (depth - 1) + (depth === 2 ? ' relay' : ' relays');
}
