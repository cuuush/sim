import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadVerdict,
  meanQueue,
  queueReport,
  recentDrops,
  queueScale,
  queueStatus,
  queueSummary,
  queueTrace,
  queueValue,
  waiting,
} from '../web/queue-view.mjs';

const sample = (radios, pending, extra = {}) => ({ radios, pending, drops: 0, full: 0, ...extra });

test('local averages include idle radios and preserve missing observations', () => {
  assert.equal(meanQueue(sample(3, 1)), 1 / 3);
  assert.equal(queueValue(meanQueue(sample(3, 1))), '0.33');
  assert.equal(queueValue(meanQueue(sample(2, 0))), '0.00');
  assert.equal(meanQueue(sample(0, 0)), null);
  assert.equal(queueValue(meanQueue(null)), '—');
  assert.equal(waiting(0.14), '140 ms');
  assert.equal(waiting(1.25), '1.3 s');
  assert.equal(waiting(null), '—');
});

test('chart lines share a scale that ignores future traffic and break across empty areas', () => {
  const local = [sample(2, 1), sample(0, 0), sample(3, 6), sample(1, 16)];
  const fleet = [sample(10, 2), sample(10, 25), sample(10, 10), sample(10, 16)];
  assert.equal(queueScale(local, fleet, 0), 1);
  assert.equal(queueScale(local, fleet, 1), 4);
  assert.equal(queueScale(local, fleet, 2), 4);
  assert.equal(queueScale(local, fleet, 3), 16);
  assert.equal(queueTrace(local, 1, true, 4), 'M0 87.500H1');
  assert.equal(queueTrace(local, 2, true, 4), 'M0 87.500H1M2 50.000h1');
  assert.equal(queueTrace(local, 3), 'M0 96.875H1M2 87.500H3V0.000');
  assert.equal(queueTrace([sample(0, 0)], 0, true), '');
});

test('queue diagnosis distinguishes recent drops from historical losses or current backlog', () => {
  const previous = sample(10, 0, { drops: 3 });
  assert.equal(queueStatus(previous, previous).text, 'Queues clear');
  assert.equal(queueStatus({ ...previous, drops: 4 }, previous).text, 'Queue drops');
  assert.equal(queueStatus(sample(2, 16, { full: 1 })).text, '1 full');
  assert.equal(queueStatus(sample(3, 10)).text, '10 queued');
  assert.equal(queueStatus(sample(0, 0)).text, 'No radios');
});

test('Results retains final fleet counts and seeks the largest area mean, breaking ties by population then first observation', () => {
  const empty = sample(0, 0);
  const end = sample(20, 25, {
    originDrops: 3,
    relayDrops: 12,
    textsDropped: 1,
    textsOffered: 25,
    textsPending: 4,
  });
  const health = {
    duration: 2,
    radius: 150,
    areas: [
      [sample(1, 2), empty, sample(9, 15)],
      [empty, sample(8, 16, { full: 1 }), sample(8, 16)],
    ],
    network: [sample(20, 12), sample(20, 18), end],
  };
  assert.deepEqual(queueSummary(health), {
    peak: { index: 1, time: 1, mean: 2, radios: 8, full: 1 },
    radius: 150,
    pending: 25,
    originDrops: 3,
    relayDrops: 12,
    textsDropped: 1,
    textsOffered: 25,
    textsPending: 4,
  });
  assert.equal(queueSummary({ ...health, areas: [[empty, empty, empty]] }).peak, null);
  assert.equal(queueSummary(null), null);
});

test('Results separates the one-minute access target from delivery to intended recipients', () => {
  const result = { attempted: 20, within: 20, delivered: 1000, targets: 1000, burst: 20 };
  assert.match(loadVerdict(result), /Every surge text started within a minute. All intended copies arrived/);
  assert.match(loadVerdict({ ...result, delivered: 999 }), /1 of 1,000 intended copies/);
  assert.match(
    loadVerdict({ ...result, within: 15 }),
    /5 of 20 surge texts missed the one-minute start target/,
  );
  assert.match(loadVerdict({ ...result, burst: 0, targets: 0, delivered: 0 }), /No other recipients/);
  assert.match(loadVerdict({ attempted: 0 }), /No channel texts/);
});

test('listener explanation uses only the selected time and distinguishes airtime from queue data', () => {
  const sampleHere = sample(4, 3, {
    queuedRadios: 2,
    maxDepth: 2,
    oldest: 2.2,
    originDrops: 1,
    relayDrops: 0,
    rejected: 1,
    evicted: 0,
    drops: 1,
    textsStarted: 2,
    textsOffered: 3,
    textsPending: 1,
    textsDropped: 0,
    textsWaitMax: 0.2,
  });
  const health = { areas: [[sample(2, 1), sampleHere]], radius: 150 };
  const queue = queueReport(health, 0, 1, true);
  assert.match(queue, /average number of packets/);
  assert.match(queue, /At 0:01, 4 radios are within 150 m/);
  assert.match(queue, /0.75/);
  assert.match(queue, /200 ms/);
  assert.doesNotMatch(queue, /undefined|NaN/);
  assert.match(queueReport(health, 0, 1), /past 60 seconds/);
  const live = queueReport({ ...health, stream: true }, 0, 1, 'drops');
  assert.match(live, /Awaiting first send/);
  assert.match(live, /waiting to retry/);
  assert.doesNotMatch(live, /Open Results/);
});

test('local drops count the trailing minute at event time, even after the crowd moves on', () => {
  const rows = Array.from({ length: 63 }, (_, i) => {
    const originDrops = Number(i >= 1) + Number(i >= 61);
    const relayDrops = Number(i >= 2) * 3;
    return { radios: i < 62 ? 5 : 0, originDrops, relayDrops, drops: originDrops + relayDrops };
  });
  assert.deepEqual(recentDrops(rows, 0), { total: 0, origin: 0, relay: 0 });
  assert.deepEqual(recentDrops(rows, 60), { total: 4, origin: 1, relay: 3 });
  assert.deepEqual(recentDrops(rows, 61), { total: 4, origin: 1, relay: 3 });
  assert.deepEqual(recentDrops(rows, 62), { total: 1, origin: 1, relay: 0 });
  assert.equal(recentDrops(rows, 1).total, 1);
});
