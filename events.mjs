// EF27 AirTime::Windows::syncNow ages the counter before a read or write.
// A synchronized burst can land exactly on a ten-second bucket boundary.
// Preserve request order for simultaneous sends. An unrelated event changing
// the heap shape must not shuffle which sender receives each backoff draw.
const earlier = (a, b) =>
  a.t < b.t || (a.t === b.t && (a.rollover !== b.rollover ? a.rollover : a.order < b.order));

export class Events {
  items = [];
  order = 0;
  add(t, f, rollover = false, order = this.order++) {
    const a = this.items,
      event = { t, f, rollover, order };
    let i = a.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!earlier(event, a[parent])) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = event;
  }
  run(end, exclusive = false) {
    const a = this.items;
    while (a.length && (exclusive ? a[0].t < end : a[0].t <= end)) {
      const current = a[0],
        last = a.pop();
      if (a.length) {
        let i = 0;
        while (2 * i + 1 < a.length) {
          let k = i * 2 + 1;
          if (k + 1 < a.length && earlier(a[k + 1], a[k])) k++;
          if (!earlier(a[k], last)) break;
          a[i] = a[k];
          i = k;
        }
        a[i] = last;
      }
      this.now = current.t;
      current.f(current.t);
    }
  }
}
