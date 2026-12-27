import { meterEntries } from './local-observer.mjs';
import { trafficLegend } from './message-type.mjs';
import { meanQueue, recentDrops } from './queue-view.mjs';

// Keep the two denominators explicit. A packet can take very different
// amounts of time, go unheard here or have several copies on air at once.
export function channelMix(mix) {
  const entries = Object.fromEntries(Object.keys(trafficLegend).map(k => [k, 0]));
  let total = 0, opaque = 0;
  for (const e of meterEntries(mix)) {
    entries[e.category] += e.ms;
    total += e.ms;
    opaque += e.opaque ?? 0;
  }
  return { entries, total, relays: mix.relayMs, opaque };
}

export function meshMix(series, seconds = 5) {
  const entries = Object.fromEntries(Object.keys(trafficLegend).map(k => [k, 0]));
  let total = 0, relays = 0, opaque = 0;
  const recent = series.slice(-seconds);
  for (const row of recent) {
    for (const k in entries) entries[k] += row.byType[k];
    total += row.tx;
    relays += row.relays;
    opaque += row.opaque;
  }
  return { entries, total, relays, opaque, seconds: recent.length };
}

export const share = (value, total) => !total ? '—'
  : value && value * 100 < total ? '<1%' : Math.round(100 * value / total) + '%';

export function textCount(row) {
  const counts = row.requests;
  return counts.text + counts.group + counts.dm;
}

// One real second per column. The line and request bars have separate
// axes. A silent second has no bar and missing local queue samples are gaps.
export function history(load, area, mode) {
  const { series, health } = load;
  const local = health.areas[area];
  const values = mode === 'queues' ? local.map(meanQueue)
    : mode === 'loss' ? local.map((_, i) => recentDrops(local, i).total)
    : [load.initial.meter[area], ...load.monitors[area].meter];
  const counts = series.map(textCount);
  const peak = Math.max(0, ...counts);
  const ceiling = mode === 'queues' ? Math.max(1, Math.ceil(Math.max(...values)))
    : mode === 'loss' ? Math.max(1, ...values) : Math.max(100, Math.ceil(Math.max(...values)));
  const start = 60 - series.length;
  let line = '', bars = '', changes = '', pen = false;
  const y = v => (100 - 100 * v / ceiling).toFixed(2);
  values.forEach((v, i) => {
    const x = start + i;
    if (pen) line += 'H' + x;
    if (v != null) line += (pen ? 'V' : 'M' + x + ' ') + y(v);
    pen = v != null;
  });
  series.forEach((row, i) => {
    const x = start + i;
    if (counts[i]) bars += 'M' + (x + 0.5) + ' 100V' + (100 - counts[i] / peak * 100).toFixed(2);
    if (row.edits) changes += 'M' + x + ' 0V100';
  });
  const last = values.at(-1);
  return { line, bars, changes, ceiling, peak, last, point: last == null ? null : y(last) };
}

export function mixReport(mix, series) {
  const mesh = meshMix(series);
  const ms = n => (n / 1000).toFixed(2) + ' s';
  const cells = (e) => '<tr><th scope="row">' + e.label + '</th><td>' + ms(e.ms) +
    '</td><td>' + ms(e.relay) + '</td><td>' + ms(e.opaque) + '</td></tr>';
  const rows = meterEntries(mix);
  const sum = channelMix(mix);
  return `<h3>What used the channel here?</h3>
    <table class="live-table"><thead><tr><th>Type</th><th>All</th><th>Relayed</th><th>No key</th></tr></thead>
    <tbody>${rows.map(cells).join('')}</tbody><tfoot>${cells({ label: 'Total', ms: sum.total, relay: sum.relays, opaque: sum.opaque })}</tfoot></table>
    <p class="sub">Relayed time is part of the total. No key is the part relayed by radios that couldn’t read the payload. A radio can forward an encrypted frame using its header. The simulator knows the original type even if reception failed after the header.</p>
    <h3>Across the mesh · last ${mesh.seconds} s</h3>
    <p>${series.slice(-5).reduce((n, row) => n + textCount(row), 0)} new text requests. ${mesh.total} transmissions started, including ${mesh.relays} relays. ${mesh.opaque} relays lacked the key.</p>
    <p>${Object.entries(mesh.entries).map(([k, count]) => trafficLegend[k][1] + ' ' + count).join(' · ')}</p>`;
}
