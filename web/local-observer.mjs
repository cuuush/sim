// Virtual serial log on the selected handheld or beacon. Read counters before
// duplicate filtering. No packet objects are retained in the graph history.
const counters = () => ({
  good: 0, bad: 0, repeats: 0, opaqueRepeats: 0, texts: 0,
  sent: 0, forwarded: 0, cancelled: 0, drops: 0,
});

export function localObserver() {
  let current = counters();
  return {
    receive(failed, repeat, opaque, text) {
      if (failed) current.bad++;
      else {
        current.good++;
        if (repeat) {
          current.repeats++;
          if (opaque) current.opaqueRepeats++;
        } else if (text) current.texts++;
      }
    },
    transmit(relay) {
      current.sent++;
      if (relay) current.forwarded++;
    },
    cancel() { current.cancelled++; },
    drop() { current.drops++; },
    read(meter, queue) {
      const row = { ...current, meter: meter * 100 / 60, queue };
      current = counters();
      return row;
    },
  };
}

export function observerReport(name, series) {
  const samples = series.map((s) => s.observer).filter(Boolean);
  if (!samples.length) return '';
  const sum = (key) => samples.reduce((count, row) => count + row[key], 0);
  const cell = (label, value) => '<div class="data"><span>' + label + '</span><b>' + value + '</b></div>';
  const last = samples.at(-1);
  const forwarded = sum('forwarded'), cancelled = sum('cancelled');
  const ratio = forwarded + cancelled === 0 ? '—' : Math.round(100 * cancelled / (forwarded + cancelled)) + '%';
  return '<details><summary>Sender radio · ' + name + ' · ' + last.meter.toFixed(1) + '%</summary>' +
    '<p class="sub">Simulated radio counters for the last ' + samples.length +
    ' s. The meter uses its own six 10-second buckets, including warm-up.</p>' +
    cell('Radio meter now', last.meter.toFixed(1) + '%') +
    cell('Good frames', sum('good')) +
    cell('First copies', sum('good') - sum('repeats')) +
    cell('Repeat copies', sum('repeats')) +
    cell('Repeats without a key', sum('opaqueRepeats')) +
    cell('Estimated CRC errors', sum('bad')) +
    cell('New readable channel texts', sum('texts')) +
    cell('Transmissions completed', sum('sent')) +
    cell('Relays sent', forwarded) +
    cell('Relays canceled on duplicate', cancelled) +
    cell('Canceled / (sent relays + canceled)', ratio) +
    cell('Waiting now', last.queue) +
    cell('Queue drops', sum('drops')) +
    '<p class="sub">Repeats include echoes and unreadable packets. Firmware duplicate counters can exclude some of these. A canceled relay frees a queue slot. A full queue can discard a different packet.</p></details>';
}
