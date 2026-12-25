// Diagnostic only. Isolate the forwarding rules of opaque unicast frames
// at EF firmware 5741a58. Keep the existing no-retry simulator and airtime.
// See Router.cpp:1981, NextHopRouter.cpp:30-81,412-428. The decoded ACK
// is assumed to be on a shared channel with the correct request ID.
// Usage: node scripts/radio_holdout.mjs --opaque > out/radio-opaque.csv
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const web = new URL('../web/', import.meta.url);
let code = readFileSync(new URL('network.mjs', web), 'utf8');
function patch(marker, replacement) {
  assert.equal(code.split(marker).length, 2, 'Changed engine hook ' + marker);
  code = code.replace(marker, () => replacement);
}
// Background ACKs need a request pointer too. Do not convert them into
// traced probe replies. Only probe replies participate in the UI timeline.
patch('requestTime = t, replyTo = null)', 'requestTime = t, replyTo = null, backgroundRequest = null)');
patch('      requestTime,', '      requestTime, answered: replyTo ?? backgroundRequest,');
patch(
  "send(now, i, 'ack', ackFrame(), p.from, Math.min(c.hops, wave + 2), p.born);",
  "send(now, i, 'ack', ackFrame(), p.from, Math.min(c.hops, wave + 2), p.born, null, p);",
);
// Zero remaining hops do not enter the opaque relay seen set. Keep the
// destination's ability to decode the last hop. Once an eligible relay has
// the packet, discard additional copies without cancelling its queued TX.
// Unique per-packet flags approximate no eviction from the 32-entry ring.
const marker = '          if (p.seen[i]) {';
patch(
  marker,
  `
          if (p.answered && !p.seen[i] && i !== p.to) cancel(p.answered, i, now);
          const opaque = p.to >= 0 && i !== p.to && (p.kind === 'probe' || p.kind === 'dm');
          if (opaque && (wave >= p.limit || p.seen[i])) continue;
` + marker,
);
code = code.replaceAll("from './", "from '" + web.href);
const module = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
export const simulateOpaque = module.simulate;
