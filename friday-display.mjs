import { recordingBytes, referenceKey, referenceMatches } from './reference-run.mjs';

// Bundled with the UI only. A plain source server computes the ordinary
// movement frame, as does a release whose recordings have gone stale.
const published = typeof __FOREST_DISPLAYS__ === 'undefined' ? {} : __FOREST_DISPLAYS__;

// The packet signature includes the full settings, cast, starting people,
// radio placements, floor masks and named rendezvous. Compact its canonical
// text so the map does not ship another 500-radio manifest for every story.
export function displayKey(c, base, source, friend, dm, seconds) {
  const text = referenceKey(c, base, source, friend, dm, seconds);
  let forward = 2166136261, reverse = 2166136261;
  for (let i = 0; i < text.length; i++) {
    forward = Math.imul(forward ^ text.charCodeAt(i), 16777619);
    reverse = Math.imul(reverse ^ text.charCodeAt(text.length - 1 - i), 16777619);
  }
  return [text.length, forward >>> 0, reverse >>> 0].join(',');
}

export function fridayDisplay(id, c, base, source, friend, dm, seconds) {
  const entry = published[id];
  // Both versions have the same walk before the message is sent. Review
  // can recreate this view after returning from Live with the phone away.
  if (id === 'friday-meet' && c.phoneAway && seconds < c.probeAt) c = { ...c, phoneAway: undefined };
  if (!entry || entry.seconds !== seconds || !referenceMatches(entry, id) ||
      entry.key !== displayKey(c, base, source, friend, dm, seconds)) return;
  const people = base.people.slice(), nodes = base.nodes.slice();
  const bytes = recordingBytes(entry.people);
  const data = new DataView(bytes.buffer);
  for (let i = 0; i < data.byteLength; i += 12) {
    const index = 2 * data.getUint32(i, true);
    people[index] = data.getFloat32(i + 4, true);
    people[index + 1] = data.getFloat32(i + 8, true);
  }
  for (const [index, change] of entry.radios) nodes[index] = { ...nodes[index], ...change };
  return { ...base, nodes, people };
}
