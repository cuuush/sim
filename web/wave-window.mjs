// A small, cancellable look-ahead for display fields. Never wait on the
// worker before advancing the packet clock. The real link samples are
// available immediately, including after a seek or a jump to Results.
// A moving transmitter needs a distinct field for each corrected pose.
// A stationary sender can reuse the field while other receivers walk.
export const fieldId = e => {
  const key = e.from * 1024 + e.snapshot;
  return e.senderPose ? key + '@' + e.walk : key;
};
const sample = ({ from, snapshot, walk, senderPose }) =>
  senderPose ? { from, snapshot, walk, senderPose } : { from, snapshot };

function collect(events, time, wanted, count, limit, skip) {
  // Events are sorted by start, not end. A long on-air packet can span
  // many shorter ones. Start at the earliest possible overlapping event.
  if (!events?.length) return;
  let low = 0,
    high = events.length;
  while (low < high) {
    const i = (low + high) >>> 1;
    if (events[i].t < time - limit) low = i + 1;
    else high = i;
  }
  for (let i = low; i < events.length && wanted.size < count; i++) {
    const e = events[i];
    if (e.t > time + 2.25) break;
    const key = fieldId(e);
    if (e.end > time && key !== skip && !wanted.has(key))
      wanted.set(key, sample(e));
  }
}

export class WaveWindow {
  constructor(request) {
    this.request = request;
    this.grids = new Map();
    this.nearby = new Map();
    this.durations = new WeakMap();
  }
  reset() {
    this.stop();
    this.grids.clear();
    this.nearby.clear();
  }
  stop() {
    if (this.signature) this.request([]);
    this.signature = '';
    this.events = null;
    this.last = -Infinity;
  }
  save(event) {
    // FIFO matches the worker. Repeated visits don't pin old snapshots.
    const cache = event.local ? this.nearby : this.grids;
    if (cache.size === 64) cache.delete(cache.keys().next().value);
    cache.set(fieldId(event), event.grid);
  }
  get(event) {
    return this.grids.get(fieldId(event)) ?? this.nearby.get(fieldId(event));
  }
  limit(events) {
    if (!events?.length) return 0;
    if (!this.durations.has(events)) {
      let longest = 0;
      for (const e of events) longest = Math.max(longest, e.end - e.t);
      this.durations.set(events, longest + 0.001);
    }
    return this.durations.get(events);
  }
  seek(time, events, hasInitial = false, inspect = -1) {
    // Limit message traffic even when scrubbing with a high-refresh phone.
    // Two sends can share a timestamp. A new selection always takes priority.
    if (events === this.events && time >= this.last && time - this.last < 0.1 &&
        hasInitial === this.initial && inspect === this.inspect)
      return;
    this.last = time;
    this.events = events;
    this.initial = hasInitial;
    this.inspect = inspect;
    const wanted = new Map();
    const skip = hasInitial && events[0] ? fieldId(events[0]) : -1;
    const selected = events[inspect];
    if (selected && selected.t <= time && time < selected.end && fieldId(selected) !== skip)
      wanted.set(fieldId(selected), sample(selected));
    collect(events, time, wanted, 24, this.limit(events), skip);
    const signature = [...wanted.keys()].join(',');
    if (signature === this.signature) return;
    this.request([...wanted.values()]);
    this.signature = signature;
  }
}
