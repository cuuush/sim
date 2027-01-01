// Area totals count *people*. For each person who did not receive the
// message we show one reason, from the strongest completed copy. Individual
// receivers can also inspect outcomes of the weaker attempts.
const labels = {
  weak: 'too weak',
  locked: 'already receiving',
  collision: 'overlap',
  halfDuplex: 'transmitting',
  unsent: 'never sent',
  phoneLimited: 'phone rate limit',
  other: 'unknown',
};

function breakdown(counts) {
  return Object.keys(labels)
    .filter(key => counts[key])
    .sort((a, b) => counts[b] - counts[a])
    .map(key => counts[key] + ' ' + labels[key] + (key === 'collision' && counts[key] > 1 ? 's' : ''))
    .join(' · ');
}

export function missedRadios(trial, ids) {
  if (trial.truncated || !ids.length) return '';
  const counts = {};
  for (const id of ids) {
    const state = trial.forward[id];
    if (Number.isFinite(state?.at)) continue;
    const key = Object.hasOwn(labels, state?.reason) ? state.reason : 'other';
    counts[key] = (counts[key] || 0) + 1;
  }
  return breakdown(counts);
}

const messages = {
  text: 'a public message', group: 'a group message', dm: 'a DM',
  position: 'a position update', ack: 'an acknowledgment', other: 'another packet',
};

// Both times are relative to the request. A frame can already be on air
// when the user presses Send. Do not clamp the evidence to time zero.
function time(at) {
  return Math.abs(at).toFixed(3) + ' s ' + (at < 0 ? 'before' : 'after') + ' the request';
}

export function copyEvidence(state, events, name) {
  if (Number.isFinite(state.at)) return '';
  const sentences = [];
  const best = events?.[state.bestTx];
  if (best) sentences.push('The strongest copy started ' + time(best.t) + '.');
  const other = state.conflict;
  if (other && Number.isFinite(other.start) && other.blocker >= 0) {
    const what = other.sameMessage ? 'another copy of this message' : messages[other.kind] ?? 'another packet';
    sentences.push(name(other.blocker) + ' began sending ' + what + ' ' + time(other.start) + '.');
    if (state.reason === 'locked' && Number.isFinite(other.lockedAt))
      sentences.push('This receiver locked on ' + time(other.lockedAt) + '.');
    if (best && Number.isFinite(other.end)) {
      const overlap = Math.min(best.end, other.end) - Math.max(best.t, other.start);
      if (overlap > 0)
        sentences.push('The signals overlapped for ' + (overlap * 1000).toFixed(1) + ' ms.');
    }
  }
  const copies = state.misses && breakdown(state.misses);
  if (copies) sentences.push('All completed copies · ' + copies + '.');
  return sentences.join(' ');
}
