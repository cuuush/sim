import { meterEntries } from './local-observer.mjs';
import { trafficLegend } from './message-type.mjs';
import { meanQueue, recentDrops } from './queue-view.mjs';

export const channelGate = value => value >= 40 ? 40 : value >= 25 ? 25 : 0;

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

// Stack actual frame starts by their original type, or the time credited
// to that type in the listener's meter at each one-second sample. Do not
// difference consecutive meter readings: a whole bucket can expire at once.
export function mixHistory(series, local) {
  const rows = local ? local.map(channelMix) : series;
  const peak = Math.max(0, ...rows.map(row => local ? row.total / 600 : row.tx));
  const ceiling = Math.max(local ? 100 : 1, Math.ceil(peak));
  const scale = 100 / (ceiling * (local ? 600 : 1));
  const stacks = Object.fromEntries(Object.keys(trafficLegend).map(k => [k, '']));
  rows.forEach((row, i) => {
    const values = local ? row.entries : row.byType;
    const x = 60 - rows.length + i + 0.5;
    let y = 100;
    for (const key in stacks) {
      if (!values[key]) continue;
      const top = y - values[key] * scale;
      stacks[key] += 'M' + x + ' ' + y.toFixed(2) + 'V' + top.toFixed(2);
      y = top;
    }
  });
  return { stacks, ceiling };
}

// One simulated second per column. The line and request bars have separate
// axes. A silent second has no bar and missing local queue samples are gaps.
export function history(load, area, mode, mesh) {
  const { series, health } = load;
  const start = 60 - series.length;
  let changes = '';
  series.forEach((row, i) => {
    if (row.edits) changes += 'M' + (start + i) + ' 0V100';
  });
  if (mode === 'mix') return { changes, ...mixHistory(series, mesh ? null : load.monitors[area].mix) };
  const local = health.areas[area];
  const values = mode === 'queues' ? local.map(meanQueue)
    : mode === 'loss' ? local.map((_, i) => recentDrops(local, i).total)
    : [load.initial.meter[area], ...load.monitors[area].meter];
  const rolling = mode === 'airtime' && load.initial.rf
    ? [load.initial.rf[area], ...load.monitors[area].rf].map(row => row.trailing)
    : [];
  const counts = series.map(textCount);
  const peak = Math.max(0, ...counts);
  const ceiling = mode === 'queues' ? Math.max(1, Math.ceil(Math.max(...values)))
    : mode === 'loss' ? Math.max(1, ...values) : Math.max(100, Math.ceil(Math.max(...values, ...rolling)));
  let bars = '';
  const y = v => (100 - 100 * v / ceiling).toFixed(2);
  function steps(samples) {
    let line = '', pen = false;
    samples.forEach((v, i) => {
      const x = start + i;
      if (pen) line += 'H' + x;
      if (v != null) line += (pen ? 'V' : 'M' + x + ' ') + y(v);
      pen = v != null;
    });
    return line;
  }
  series.forEach((row, i) => {
    const x = start + i;
    if (counts[i]) bars += 'M' + (x + 0.5) + ' 100V' + (100 - counts[i] / peak * 100).toFixed(2);
  });
  const last = values.at(-1);
  return { line: steps(values), trailing: steps(rolling), bars, changes, ceiling, peak, last, point: last == null ? null : y(last) };
}

export function dmActivity(series, seconds = 5) {
  let texts = 0, first = 0, retries = 0, relays = 0, age = 0;
  for (const row of series.slice(-seconds)) {
    texts += textCount(row);
    first += row.byType.dm - (row.dmRelays ?? 0) - (row.dmRetries ?? 0);
    retries += row.dmRetries ?? 0;
    relays += row.dmRelays ?? 0;
    age = Math.max(age, row.oldestDmRelay ?? 0);
  }
  return { texts, first, retries, relays, age };
}

export function mixReport(series) {
  const mesh = meshMix(series);
  if (!mesh.seconds) return '';
  const dm = dmActivity(series);
  const answers = series.slice(-mesh.seconds).reduce((sum, row) => sum + (row.humanReplies ?? 0), 0);
  const replies = answers ? `, including ${answers} human ${answers === 1 ? 'reply' : 'replies'}` : '';
  const age = Math.floor(dm.age / 60) + 'm ' + Math.floor(dm.age % 60) + 's';
  return `<h3>Across the mesh · last ${mesh.seconds} s</h3>
    <p>${dm.texts} new text requests${replies}. ${mesh.total} transmissions started, including ${mesh.relays} relays. ${mesh.opaque} relays lacked the key.</p>
    <p>${Object.entries(mesh.entries).map(([k, count]) => trafficLegend[k][1] + ' ' + count).join(' · ')}</p>
    ${mesh.entries.dm ? `<p>DM transmissions included ${dm.first} first sends, ${dm.retries} sender retries and ${dm.relays} relays.${dm.relays ? ' The oldest DM was ' + age + ' old when relayed.' : ''}</p>` : ''}`;
}
