// node scripts/gate_timeline.mjs > charts/gate-timeline.svg
// All times are simulation seconds. Coalesce changes at the very same instant.
import assert from 'node:assert/strict';
import { scenario, scan, source, group } from './gate_fixture.mjs';
import { simulate } from '../web/network.mjs';
import { trialEnd } from '../web/forwarding.mjs';

const t = simulate(scenario, [scan], source, -1, false, true).trials[0];
const hits = group.map(id => t.forward[id].at);
const heard = t.forward.flatMap((r, id) => id !== source && Number.isFinite(r.at) ? [r.at] : []);
const waits = [...t.events, ...t.removals].filter(e => e.queuedAt != null);
const end = trialEnd(t);
assert(!t.truncated && hits.every(Number.isFinite) && t.removals.at(-1).reason === 'evicted');
assert.equal(waits.length, t.queueStats.offered - t.queueStats.rejected);

const width = 940, left = 72, base = 436;
const minutes = Math.ceil(end / 600) * 10;
const x = time => +(left + time / (minutes * 60) * (width - left)).toFixed(3);
const y = n => +(base - 0.328 * n).toFixed(3);
const clock = seconds => Math.floor(seconds / 60) + 'm ' + Math.floor(seconds % 60) + 's';
const ink = '#132f44', blue = '#3659be', green = '#006d56', amber = '#ad4607';
const lines = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="986" height="554" viewBox="0 0 986 554" role="img" aria-labelledby="title desc">',
  '<title id="title">One private message at the main gate</title>',
  `<desc id="desc">All friends reached by ${clock(Math.max(...hits))}. Last transmission at ${clock(t.end)}. Final eviction at ${clock(end)}.</desc>`,
  '<rect width="100%" height="100%" fill="#fbfcfe"/>',
  '<g font-family="DejaVu Sans, sans-serif" fill="#132f44">',
];
function label(a, b, text, color = ink, size = 16, bold = false, anchor = 'start') {
  lines.push(`<text x="${a}" y="${b}" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color}" text-anchor="${anchor}">${text}</text>`);
}
function steps(changes, color, final) {
  const delta = new Map();
  for (const [at, change] of changes) delta.set(at, (delta.get(at) ?? 0) + change);
  let n = 0, d = 'M' + left + ' ' + base;
  for (const [at, change] of [...delta].sort(([a], [b]) => a - b)) {
    n += change;
    assert(n >= 0);
    if (change) d += 'H' + x(at) + 'V' + y(n);
  }
  assert.equal(n, final);
  lines.push(`<path d="${d}H${x(end)}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`);
}
label(40, 41, 'One private message at the main gate', ink, 26, true);
label(40, 72, 'MediumFast   /   500 handhelds + 5 camp radios   /   Afternoon   /   Seed 42', '#4d6574', 17);
const series = [[40, blue, 'Transmissions completed'], [360, green, 'Radios reached over RF'], [665, amber, 'Copies still queued']];
for (const [a, color, title] of series) {
  lines.push(`<path d="M${a} 108h23" stroke-width="4" stroke="${color}"/>`);
  label(a + 32, 114, title, color, 17, true);
}
for (let n = 0; n <= 800; n += 200) {
  lines.push(`<path d="M${left} ${y(n)}H${width}" stroke="#ccd9e3"/>`);
  label(left - 14, y(n) + 5, n, ink, 15, false, 'end');
}
for (let m = 0; m <= minutes; m += 10)
  label(x(m * 60), base + 28, m, ink, 16, false, 'middle');
steps(waits.flatMap(e => [[e.queuedAt, 1], [e.t, -1]]), amber, 0);
steps(heard.map(at => [at, 1]), green, heard.length);
steps(t.events.map(e => [e.end, 1]), blue, t.events.length);
const last = Math.max(...hits);
const marker = (at, n, color) => lines.push(`<circle cx="${x(at)}" cy="${y(n)}" r="5" fill="${color}" stroke="white" stroke-width="1.5"/>`);
lines.push(`<path d="M${x(last)} 147V${base}" stroke="${ink}" stroke-dasharray="4 4"/>`);
label(x(last) + 10, 150, `${clock(last)}  All four friends received the text`, ink, 16, true);
marker(Math.max(...heard), heard.length, green);
label(263, y(heard.length) + 25, `${clock(Math.max(...heard))}  All ${heard.length} other radios have heard a copy`, green, 16, true);
marker(t.end, t.events.length, blue);
label(x(t.end), 150, `${clock(t.end)}  Last of ${t.events.length} transmissions`, blue, 16, true, 'middle');
marker(end, 0, amber);
label(x(end), base - 22, `${clock(end)}  Final waiting copy evicted`, amber, 16, true, 'end');
label(491, 498, 'Simulated minutes since Send', ink, 17, true, 'middle');
label(491, 533, 'Only the four friends can read the text. Other radios can still forward it.', '#4d6574', 17, false, 'middle');
console.log([...lines, '</g></svg>'].join('\n'));
