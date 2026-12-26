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
  if (!e || e.waitMs < 10000 || e.toHeadMs == null) return '';
  const place = e.from >= users
    ? 'Beacon ' + (e.from - users + 1)
    : 'Node ' + String(e.from + 1).padStart(3, '0');
  const name = e.wave ? place : 'The sender';
  const details = [];
  if (e.toHeadMs >= 1000)
    details.push('It took ' + (e.toHeadMs / 1000).toFixed(1) + ' s to reach the front of the queue.');
  if (e.overtaken)
    details.push(e.overtaken + (e.overtaken === 1 ? ' packet moved' : ' packets moved') + ' ahead.');
  if (e.rxRestarts)
    details.push('Incoming signals restarted its transmit timer ' + e.rxRestarts +
      (e.rxRestarts === 1 ? ' time.' : ' times.'));
  if (e.busyChecks)
    details.push('The channel was busy on ' + e.busyChecks + (e.busyChecks === 1 ? ' check.' : ' checks.'));
  return '<details class="queue-wait"><summary>' + name + ' waited ' +
    (e.waitMs / 1000).toFixed(1) + ' s to transmit</summary><p class="sub">' +
    'This was the longest wait along the last delivery path. ' + details.join(' ') +
    ' The delay depends on the assumed traffic.</p></details>';
}
