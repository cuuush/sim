import test from 'node:test';
import assert from 'node:assert/strict';
import { audiencePatch, audienceValue, measureLoad } from '../web/load-controls.mjs';
import { messageMix } from '../web/traffic-results.mjs';

const publicText = { kind: 'text', born: 2, start: 2.5, private: false, reached: 99, targets: 99 };
const groupText = { kind: 'text', born: 30, start: 31, private: true, reached: 1, heard: 95, targets: 4 };
const dm = {
  kind: 'dm',
  born: 4,
  start: 4.1,
  private: true,
  reached: 1,
  targets: 1,
  delivered: true,
  confirmed: false,
};
const report = (messages) =>
  measureLoad(
    { mixedTraffic: true, chatSize: 0, users: 100 },
    { load: { messages, monitors: [{ name: 'Ranch', busy: [18, 22] }] } },
  );

test('Mixed is distinct from public on the selector and the reset clock', () => {
  const mixed = audiencePatch('mixed');
  assert.deepEqual(mixed, { chatSize: 0, mixedTraffic: true });
  for (const value of ['mixed', '0', '5', '25', '100']) {
    const patch = audiencePatch(value);
    assert.equal(audienceValue({ ...mixed, ...patch }), value);
    assert.equal(patch.mixedTraffic, value === 'mixed');
  }
});

test('message breakdown separates intended copies, unsent requests, observed DMs and confirmations', () => {
  const score = report([
    publicText,
    groupText,
    { ...groupText, start: null, reached: 0, dropped: true },
    dm,
    { ...dm, confirmed: true },
    { ...dm, start: null, reached: 0, delivered: false },
  ]);
  assert.deepEqual(score.mix, {
    public: { requests: 1, delivered: 99, targets: 99 },
    group: { requests: 2, delivered: 1, targets: 8 },
    dm: { requests: 3, delivered: 2, targets: 3, confirmed: 1 },
  });
  assert.equal(score.attempted, 3);
  assert.equal(score.started, 2);
  assert.equal(score.targets, 107);
  assert.equal(score.delivered, 100);
  assert.equal(score.reach, 10000 / 107);
  assert.equal(score.mixedTraffic, true);
  assert.equal(score.chatSize, 0);
  assert.match(score.channel, /Mixed/);
});

test('surge metrics stay restricted to the group spike and the breakdown covers the entire run', () => {
  const score = report([publicText, groupText, { ...groupText, burst: true, reached: 3 }, dm]);
  assert.equal(score.reach, 75);
  assert.equal(score.targets, 4);
  assert.equal(score.burst, 1);
  assert.equal(score.chatSize, 5);
  assert.match(score.channel, /surge in groups of 5/);
  assert.equal(score.mix.group.requests, 2);
  assert.equal(score.mix.dm.requests, 1);
  assert.equal(score.mix.public.requests, 1);
  assert.equal(messageMix([]).dm.confirmed, 0);
  assert.equal(report([dm]).reach, null);
  assert.equal(report([dm]).mix.dm.delivered, 1);
});
