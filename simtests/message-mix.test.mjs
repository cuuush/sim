import test from 'node:test';
import assert from 'node:assert/strict';
import { cadence, changeShare } from '../web/message-controls.mjs';
import { checkIns, kinds, messageRate, splitTotals, textShares } from '../web/traffic-mix.mjs';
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

const baseline = { users: 500, mixedTraffic: true, squadShare: 65, traffic: 1 };

test('baseline scales with handhelds, an entered rate stays fixed and omits camp radios', () => {
  const rate = messageRate(baseline);
  assert.equal(rate, 330);
  assert.deepEqual(splitTotals(rate, textShares(baseline)), { public: 125, group: 130, dm: 75 });
  assert.match(cadence(rate, baseline.users), /91 min/);
  assert.equal(messageRate({ ...baseline, users: 80, traffic: 0.25 }).toFixed(1), '13.2');
  assert.equal(messageRate({ ...baseline, ...checkIns, users: 900, beacons: 12 }), 150);
  assert.equal(messageRate({ ...baseline, messagesPerHour: 0 }), 0);
  assert.match(cadence(0, baseline.users), /off/);
  assert.deepEqual(splitTotals(150, textShares({ ...baseline, ...checkIns })), { public: 15, group: 90, dm: 45 });
});

test('editing shares holds the previous share if possible and always balances to 100%', () => {
  const first = changeShare(checkIns.textMix, 'public', 20);
  assert.deepEqual(first, { public: 20, group: 53, dm: 27 });
  assert.deepEqual(changeShare(first, 'dm', 55, 'public'), { public: 20, group: 25, dm: 55 });
  assert.deepEqual(changeShare(first, 'dm', 99, 'public'), { public: 1, group: 0, dm: 99 });
  for (const key of kinds) {
    const pure = changeShare(first, key, 100);
    for (let value = 0; value <= 100; value++) {
      const mix = changeShare(pure, key, value);
      assert.equal(mix[key], value);
      assert.equal(mix.public + mix.group + mix.dm, 100);
      assert.ok(kinds.every(k => mix[k] >= 0 && Number.isInteger(mix[k])));
      const counts = splitTotals(17, textShares({ ...baseline, textMix: mix }));
      assert.equal(counts.public + counts.group + counts.dm, 17);
    }
  }
});

test('direct-only reports count recipient delivery independently from ACKs and from surges', () => {
  const textMix = { public: 0, group: 0, dm: 100 };
  const config = { ...baseline, textMix, messagesPerHour: 200 };
  const score = messages => measureLoad(config, { load: { messages, monitors: [] } });
  const direct = score([dm, { ...dm, delivered: false, start: null, reached: 0 }]);
  assert.equal(direct.reach, 50);
  assert.equal(direct.mix.dm.confirmed, 0);
  assert.equal(direct.dmOnly, true);
  const burst = score([dm, { ...groupText, burst: true }]);
  assert.equal(burst.dmOnly, false);
  assert.equal(burst.reach, 25);
  const fixed = textShares({ ...config, ...audiencePatch('0') });
  assert.ok(fixed.public > 0 && fixed.dm > 0 && fixed.group === 0);
  assert.equal(textShares({ ...config, ...audiencePatch('mixed') }).dm, 1);
});
