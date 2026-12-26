// Synthetic input for check_ef27_queue.py --gate. No payload or field IDs.
import { writeSync } from 'node:fs';
import assert from 'node:assert/strict';
import { scenario, source, scan } from './gate_fixture.mjs';
import { auditLoad } from '../web/network.mjs';
import { firmwareConfig } from '../web/firmware.mjs';

const packets = new WeakMap(), copies = new WeakMap();
let id = 0, tag = 0, output = '';
function flush() {
  const data = Buffer.from(output);
  for (let i = 0; i < data.length;) i += writeSync(1, data, i);
  output = '';
}
function record(row) {
  output += row.join(' ') + '\n';
  if (output.length > 65536) flush();
}
const audit = {
  onOffer(radio, entry, accepted, evicted) {
    const { p, wave, priority, opaque } = entry;
    if (!packets.has(p)) packets.set(p, ++id);
    copies.set(entry, ++tag);
    // Preserve packet identity across radios and retry attempts. A unique
    // tag for each copy catches reordering even inside a run of duplicates.
    const result = !accepted ? -1 : evicted ? copies.get(evicted) : 0;
    assert(Number.isInteger(result));
    record([1, radio, tag, packets.get(p), wave, p.limit, priority, opaque ? (p.pki ? 2 : 1) : 0, result]);
  },
  onRemoval(radio, entry) {
    record([2, radio, copies.get(entry), packets.get(entry.p), entry.wave]);
  },
  onService(radio, entry) {
    record([3, radio, copies.get(entry)]);
  },
};
record([scan.nodes.length]);
const profile = process.argv[2] ?? 'ef27';
const config = firmwareConfig(scenario, profile);
const { trials: [t] } = auditLoad(config, [scan], audit, source);
assert.equal(t.truncated, false);
assert.equal(t.queueStats.waiting, 0);
assert(t.events.length > 1 && t.end > 0);
console.error(profile, t.events.length, 'selected transmissions, final TX end', t.end.toFixed(4), 's');
if (profile === 'ef27') {
  assert.equal(t.events.length, 811);
  assert.equal(+t.end.toFixed(4), 2830.276);
}
record([0, tag]);
flush();
