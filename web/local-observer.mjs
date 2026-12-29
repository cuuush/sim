import { deviceMeters } from './radio-time.mjs';
import { trafficLegend, trafficKind } from './message-type.mjs';

// The simulator can identify an unreadable packet using its transmitter.
// Keep aggregate buckets for the selected radio and each passive listener.
const detailed = {
  privateFix: 'Private GPS', telemetry: 'Telemetry', nodeinfo: 'Node info',
  beacon: 'Camp ID', trace: 'Trace', traceReply: 'Trace reply',
};
const kinds = [...Object.keys(trafficLegend), ...Object.keys(detailed)];
export function meterEntries(row) {
  return kinds.map((kind, i) => {
    const category = trafficKind({ kind });
    const [color, name] = trafficLegend[category];
    const label = kind === 'position' ? 'Coarse GPS' : detailed[kind] ?? name;
    return { kind, category, color, label, ms: row.credits[i] ?? 0, relay: row.forwardedMs?.[i], opaque: row.opaqueMs?.[i] };
  });
}
export function breakdown(row) {
  if (!row.credits) return '';
  const total = row.credits.reduce((a, b) => a + b, 0);
  if (!total) return '<p class="sub">No airtime credited in the current meter window.</p>';
  const entries = meterEntries(row)
    .filter((entry) => entry.ms)
    .sort((a, b) => b.ms - a.ms);
  // A relay without the channel key is already in the relay column.
  // Never infer a per-type split from the aggregate in an older sample.
  const seconds = ms => ms == null ? '—' : (ms / 1000).toFixed(2);
  const cells = ({ label, ms, relay, opaque, color }) =>
    `<tr><th scope="row"${color ? ' style="color:' + color + '"' : ''}>${label}</th>` +
    `<td>${seconds(ms)}</td><td>${seconds(relay == null ? null : ms - relay)}</td>` +
    `<td>${seconds(relay)}</td><td>${seconds(opaque)}</td></tr>`;
  const opaque = row.opaqueMs?.reduce((a, b) => a + b, 0);
  return (
    '<div class="meter-mix"><div class="meter-stack" aria-hidden="true">' +
    entries.map(({ color, ms }) => '<i style="background:' + color + ';flex:' + ms + '"></i>').join('') +
    '</div>' +
    '<table class="live-table" aria-label="Local radio time in seconds"><thead><tr>' +
    '<th scope="col">Seconds</th><th scope="col">All</th><th scope="col">Source</th>' +
    '<th scope="col">Relayed</th><th scope="col">No key</th></tr></thead>' +
    '<tbody>' + entries.map(cells).join('') + '</tbody><tfoot>' +
    cells({ label: 'Total', ms: total, relay: row.relayMs, opaque }) + '</tfoot></table>' +
    '<p class="sub">' +
    ((100 * row.relayMs) / total).toFixed(1) +
    '% of this meter came from relay copies. ' +
    (opaque && row.relayMs ? ((100 * opaque) / row.relayMs).toFixed(1) +
      '% of relay time came from radios without the key.' : '') +
    '</p><p class="sub">Source includes retries. “No key” counts the part of “Relayed” that the forwarding radio couldn’t read. ' +
    'The simulator knows the type even when the listener can’t read it.' +
    (row.badMs == null ? '' : ' This meter includes ' + seconds(row.badMs) + ' s from failed payload checks.') +
    '</p></div>'
  );
}
// Virtual serial log on the selected handheld or beacon. Read counters before
// duplicate filtering. No packet objects are retained in the graph history.
const counters = () => ({
  good: 0,
  bad: 0,
  repeats: 0,
  opaqueRepeats: 0,
  texts: 0,
  sent: 0,
  forwarded: 0,
  cancelled: 0,
  drops: 0,
});

export function meterMix(offset) {
  const ledger = deviceMeters(new Uint32Array(kinds.length * 3 + 2).fill(offset), false);
  return {
    credit(kind, audience, relay, t, ms, bad, opaque = false) {
      const key = detailed[kind] ? kind : trafficKind({ kind, audience });
      const i = kinds.indexOf(key);
      ledger.credit(i, t, ms);
      if (relay) {
        ledger.credit(kinds.length, t, ms);
        ledger.credit(kinds.length + 2 + i, t, ms);
        if (opaque) ledger.credit(kinds.length * 2 + 2 + i, t, ms);
      }
      if (bad) ledger.credit(kinds.length + 1, t, ms);
    },
    read(t) {
      return {
        credits: kinds.map((_, i) => ledger.milliseconds(i, t)),
        forwardedMs: kinds.map((_, i) => ledger.milliseconds(kinds.length + 2 + i, t)),
        opaqueMs: kinds.map((_, i) => ledger.milliseconds(kinds.length * 2 + 2 + i, t)),
        relayMs: ledger.milliseconds(kinds.length, t),
        badMs: ledger.milliseconds(kinds.length + 1, t),
      };
    },
  };
}

export function localObserver(offset) {
  const mix = meterMix(offset);
  let current = counters();
  return {
    credit(packet, relay, t, ms, bad, opaque) {
      const { kind, group, pki } = packet;
      mix.credit(kind, pki ? 'dm' : group ? 'group' : null, relay, t, ms, bad, opaque);
    },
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
    cancel() {
      current.cancelled++;
    },
    drop() {
      current.drops++;
    },
    read(meter, queue, t) {
      const row = { ...current, meter: (meter * 100) / 60, queue };
      Object.assign(row, mix.read(t));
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
  const forwarded = sum('forwarded'),
    cancelled = sum('cancelled');
  const ratio =
    forwarded + cancelled === 0 ? '—' : Math.round((100 * cancelled) / (forwarded + cancelled)) + '%';
  return (
    '<details><summary>Sender radio · ' +
    name +
    ' · ' +
    last.meter.toFixed(1) +
    '%</summary>' +
    '<p class="sub">Simulated radio counters for the last ' +
    samples.length +
    ' s. The meter uses its own six 10-second buckets, including warm-up.</p>' +
    cell('Radio meter now', last.meter.toFixed(1) + '%') +
    breakdown(last) +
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
    (last.routineHops == null ? '' : cell('Routine hop limit', last.routineHops)) +
    '<p class="sub">Repeats include echoes and unreadable packets. Firmware duplicate counters can exclude some of these. A canceled relay frees a queue slot. A full queue can discard a different packet.</p></details>'
  );
}
