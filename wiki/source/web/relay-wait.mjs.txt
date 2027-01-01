// Follow the actual copy decoded by the last group recipient. Following
// each radio's *first* received packet can give a different route.
export function deliveryBottleneck(trial, recipients) {
  let last;
  for (const id of recipients) {
    const rx = trial.forward[id];
    if (Number.isFinite(rx?.at) && (!last || rx.at > last.at)) last = rx;
  }
  let slow;
  for (let i = last?.receivedTx; i >= 0; ) {
    const e = trial.events[i];
    if (!e || e.reply) break;
    if (e.waitMs > (slow?.waitMs ?? 0)) slow = e;
    if (e.parentTx >= i) break;
    i = e.parentTx;
  }
  return slow;
}

export function waitNote(trial, recipients, users) {
  const e = deliveryBottleneck(trial, recipients);
  if (!e || e.toHeadMs == null) return '';
  const place = e.from >= users
    ? 'Beacon ' + (e.from - users + 1)
    : 'Node ' + String(e.from + 1).padStart(3, '0');
  const name = e.wave ? place : 'The sender';
  const details = [];
  if (e.toHeadMs > 0)
    details.push('It took ' + (e.toHeadMs < 1000 ? Math.round(e.toHeadMs) + ' ms' : (e.toHeadMs / 1000).toFixed(1) + ' s') + ' to reach the front of the queue.');
  if (e.overtaken)
    details.push(e.overtaken + (e.overtaken === 1 ? ' packet moved' : ' packets moved') + ' ahead.');
  if (e.rxRestarts)
    details.push('Incoming signals restarted its transmit timer ' + e.rxRestarts +
      (e.rxRestarts === 1 ? ' time.' : ' times.'));
  if (e.busyChecks)
    details.push('The channel was busy on ' + e.busyChecks + (e.busyChecks === 1 ? ' check.' : ' checks.'));
  return '<details class="queue-wait"><summary>' + name + ' waited ' +
    (e.waitMs < 1000 ? Math.round(e.waitMs) + ' ms' : (e.waitMs / 1000).toFixed(1) + ' s') + ' to transmit</summary><p class="sub">' +
    'This was the longest wait along the last delivery path. ' + details.join(' ') +
    ' The delay depends on the assumed traffic.</p></details>';
}

const time = s => s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2) + ' s';
const reasons = {
  rejected: 'Rejected · queue full',
  evicted: 'Evicted by higher priority',
  suppressed: 'Cancelled after duplicate',
  replaced: 'Replaced by shorter route',
  answered: 'Cancelled after reply',
  source: 'Retry cancelled',
};

export function removalRow(e, name) {
  return `<button data-removal="${e.t}"><b>${time(e.t)} · ${name}</b>
    <span>${e.reply ? 'Reply · ' : ''}${e.wave ? 'Hop ' + e.wave : 'Direct'} · ${reasons[e.reason]}${e.queuedAt == null ? '' : ' after ' + time(e.wait)}</span></button>`;
}

// Classify by the forwarding radio's ability to read this copy. The
// request itself and a readable ACK belong to different populations.
export function encryptedQueue(trial) {
  const gone = (trial.removals ?? []).filter(e => e.opaque);
  const sent = trial.events.filter(e => e.opaque);
  const waiting = trial.openOpaque ?? 0;
  const count = reason => gone.filter(e => e.reason === reason).length;
  const rejected = count('rejected'), evicted = count('evicted');
  const waits = sent.filter(e => Number.isFinite(e.waitMs)).sort((a, b) => a.waitMs - b.waitMs);
  const slow = waits.at(-1);
  return {
    offered: gone.length + sent.length + waiting, sent: sent.length,
    waiting, rejected, evicted, cancelled: gone.length - rejected - evicted,
    radios: new Set(sent.map(e => e.from)).size,
    median: waits[Math.floor((waits.length - 1) / 2)]?.waitMs,
    max: slow?.waitMs, toHead: slow?.toHeadMs, overtaken: slow?.overtaken,
  };
}

function encryptedNote(trial) {
  const q = encryptedQueue(trial);
  if (!q.offered) return '';
  const seconds = ms => time(ms / 1000);
  const delay = q.max == null ? '' : `<p class="sub">For copies that went on air, the median wait was ${seconds(q.median)} and the longest was ${seconds(q.max)}.${q.toHead == null ? '' :
    ` The slowest spent ${seconds(q.toHead)} getting to the front. ${q.overtaken ?? 0} other packets moved ahead of it.`} These are relay waits, independent of when friends got the text.</p>`;
  return `<details class="queue-keys"><summary>Relays without the key · ${q.sent} sends</summary>
    <p class="sub">${q.radios} radios forwarded a copy they couldn’t read. A repeated packet can occupy more than one slot. Hearing a neighbor repeat it usually leaves the queued copy in place.</p>
    <p class="sub">Of ${q.offered} queue attempts, ${q.sent} started transmitting, ${q.rejected} were rejected, ${q.evicted} evicted, ${q.cancelled} cancelled and ${q.waiting} still waiting.</p>${delay}</details>`;
}

// The full event arrays stay in Delivery, outside the Review history.
export function queueNote(trial) {
  const q = trial.queueStats;
  if (!q?.offered) return '';
  const opaque = trial.events.filter(e => e.opaque);
  const last = trial.removals?.at(-1);
  const end = last && last.t > trial.end && !trial.truncated
    ? '<p class="sub">Queue cleared at ' + time(last.t) + '. ' + reasons[last.reason] +
      (last.wait ? ' after waiting ' + time(last.wait) : '') + '.</p>' : '';
  const counts = q.rejected + ' rejected · ' + q.evicted + ' evicted · ' + q.cancelled + ' cancelled';
  const info = '<p class="sub">Across ' + q.offered + ' queue attempts for this request, including retries and replies, ' +
    trial.events.length + ' began transmitting and ' + q.waiting + ' remained queued. A full queue can reject a new copy or evict an older one. Cancellations include replacements.</p>';
  let opaqueInfo = '';
  if (opaque.length) {
    const count = key => opaque.filter(e => e.opaqueCause === key).length;
    const repeated = opaque.filter(e => e.duplicateTx != null).length;
    const queued = opaque.filter(e => e.alreadyQueued).length;
    opaqueInfo = '<p class="sub">Of ' + opaque.length + ' sends by relays without the key, ' +
      count('first') + ' followed the first eligible copy, ' + count('retry') +
      ' followed a sender retry while the ID was in memory and ' + count('expired') +
      ' followed the ID leaving the 32-entry history.</p><p class="sub">' +
      queued + ' joined a queue that already held a copy. ' + repeated +
      ' went on air despite hearing a repeat while waiting. These two counts can overlap.</p>';
  }
  return end + encryptedNote(trial) + '<details class="queue-counts"><summary>' + counts + '</summary>' + info + opaqueInfo + '</details>';
}
