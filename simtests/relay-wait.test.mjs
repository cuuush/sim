import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryBottleneck, waitNote } from '../web/relay-wait.mjs';

test('a group queue explanation follows the delivered copy and ignores longer unrelated waits', () => {
  const events = [
    { wave: 0, waitMs: 20, parentTx: -1 },
    { wave: 1, waitMs: 54000, parentTx: 0 },
    { from: 27, wave: 1, waitMs: 21000, parentTx: 0, toHeadMs: 15500, overtaken: 3, rxRestarts: 2, busyChecks: 1 },
    { wave: 2, waitMs: 260, parentTx: 2 },
    { wave: 2, waitMs: 4000000, parentTx: 1 },
  ];
  const trial = {
    events,
    forward: [
      { receivedTx: 0, at: 0.22 }, { receivedTx: 3, at: 21.88 },
      { receivedTx: -1, at: null }, { receivedTx: 4, at: 4054 },
    ],
  };
  assert.equal(deliveryBottleneck(trial, [0, 1, 2]), events[2]);
  assert.equal(waitNote(trial, [0]), '');
  assert.equal(waitNote(trial, [2]), '');
  const note = waitNote(trial, [2, 1, 0], 40);
  for (const term of ['Node 028', '21.0 s', '15.5 s', '3 packets moved ahead', 'transmit timer 2 times', 'busy on 1 check'])
    assert.ok(note.includes(term));
});
