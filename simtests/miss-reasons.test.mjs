import assert from 'node:assert/strict';
import test from 'node:test';
import { missedRadios, copyEvidence } from '../web/miss-reasons.mjs';

test('area reasons count each missed radio once and exclude unfinished floods', () => {
  const trial = { forward: [
    {reason: 'weak', misses: { weak: 9 }}, {reason: 'locked', misses: {locked: 1, weak: 8}},
    {reason: 'collision'}, {reason: 'weak'}, {reason: 'halfDuplex'}, {at: 0, reason: 'suppressed'}
  ]};
  assert.equal(missedRadios(trial, [0,1,2,3,4,5]), '2 too weak · 1 already receiving · 1 overlap · 1 transmitting');
  assert.equal(missedRadios(trial, [5]), '');
  trial.truncated = true;
  assert.equal(missedRadios(trial, [1]), '');
});

test('pre-request traffic, distinguishing relays from unrelated traffic', () => {
  const state = { bestTx: 0, reason: 'locked', conflict: {blocker: 4, start: -.02, end: .14, lockedAt: -.01, kind: 'dm'},
    misses: {locked: 1, weak: 5} };
  const show = () => copyEvidence(state, [{t: .02, end: .27}], id => 'Radio ' + id);
  assert.match(show(), /0.020 s after the request.*Radio 4 began sending a DM 0.020 s before.*locked on 0.010 s before/);
  assert.match(show(), /5 too weak · 1 already receiving/);
  assert.match(show(), /overlapped for 120.0 ms/);
  state.conflict.sameMessage = true;
  assert.match(show(), /another copy of this message/);
  state.at = .9;
  assert.equal(show(), '');
});
