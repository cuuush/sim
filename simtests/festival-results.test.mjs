import test from 'node:test';
import assert from 'node:assert/strict';
import { cohort, summarizeAreas, scoreMessages, trafficHistory } from '../web/traffic-results.mjs';
import { marginCode } from '../web/pulse.mjs';

const nodes = ['Ranch', 'Ranch', 'GA', 'Honeycomb', 'Mast'].map((name) => ({ name }));

test('private recipients, unequal groups and unstarted requests are counted by intended copy', () => {
  const messages = [
    {
      kind: 'text',
      from: 0,
      recipientIds: [0, 2],
      decoded: [0, 1, 1, 1, 1],
      reached: 1,
      heard: 3,
      targets: 1,
      burst: true,
    },
    {
      kind: 'text',
      from: 2,
      recipientIds: [1, 2, 3],
      decoded: [0, 0, 0, 0, 0],
      reached: 0,
      heard: 0,
      targets: 2,
      burst: true,
      start: null,
    },
    { kind: 'text', from: 0, recipientIds: [0, 3], decoded: [0, 0, 1, 1, 0], reached: 1, targets: 1 },
    { kind: 'dm', from: 0, to: 2 },
  ];
  const selected = cohort(messages);
  assert.equal(selected.length, 2);
  assert.deepEqual(scoreMessages(selected, 4), {
    targets: 3,
    delivered: 1,
    allReceived: 1,
    reach: 100 / 3,
    rfReach: 50,
  });
  const load = { messages };
  assert.deepEqual(summarizeAreas(load, nodes, 4), [
    { name: 'Ranch', attempts: 1, received: 0 },
    { name: 'Honeycomb', attempts: 1, received: 0 },
    { name: 'GA', attempts: 1, received: 1 },
  ]);
  for (const m of messages) assert.ok(!('decoded' in m || 'recipientIds' in m));
});
test('public delivery excludes the sender and infrastructure and rejects inconsistent totals', () => {
  const msg = { kind: 'text', from: 0, decoded: [1, 1, 0, 1, 1], reached: 2, targets: 3 };
  assert.throws(() => summarizeAreas({ messages: [{ ...msg, reached: 3 }] }, nodes, 4), /Recipient totals/);
  assert.deepEqual(summarizeAreas({ messages: [msg] }, nodes, 4), [
    { name: 'GA', attempts: 1, received: 0 },
    { name: 'Ranch', attempts: 1, received: 1 },
    { name: 'Honeycomb', attempts: 1, received: 1 },
  ]);
  assert.deepEqual(summarizeAreas({ messages: [] }, nodes, 4), []);
  assert.deepEqual(scoreMessages([], 4), {
    targets: 0,
    delivered: 0,
    allReceived: 0,
    reach: null,
    rfReach: null,
  });
});
test('compact map and replay margins preserve the receiver threshold even below half a dB', () => {
  for (const margin of [-150, -3, -0.51, -0.5, -0.01, -Number.EPSILON, 0, 0.3, 1.51, 150]) {
    const code = marginCode(margin);
    assert.equal(code >= 0, margin >= 0);
    assert.ok(code >= -127 && code <= 127 && Number.isInteger(code));
  }
});

test('recent traffic is reused only for an exact layout, movement and configuration match', () => {
  const history = trafficHistory(),
    c = { users: 2, chatSize: 0, seed: 42, power: 20 };
  const base = {
    nodes: [
      { x: 1, y: 2 },
      { x: 2, y: 3 },
    ],
    people: new Float32Array([1, 2, 2, 3]),
  };
  const run = { traffic: { load: { transmissions: [], margins: [new Int8Array(4)] } } };
  const find = () => history.get(c, base, 0, 0);
  history.save(c, base, 0, 0, run);
  assert.equal(find(), run);
  c.chatSize = 2;
  assert.equal(find(), null);
  c.chatSize = 0;
  base.people[1] += 0.0001;
  assert.equal(find(), null);
  base.people[1] = 2;
  base.nodes[0].x = 3;
  assert.equal(find(), null);
  base.nodes[0].x = 1;
  assert.equal(find(), run);
  assert.equal(history.get(c, base, 1, 0), null);
  assert.equal(history.get(c, base, 0, 1), null);
  for (const power of [19, 18]) history.save({ ...c, power }, base, 0, 0, structuredClone(run));
  assert.equal(find(), null);
  history.clear();
  assert.equal(history.get({ ...c, power: 18 }, base, 0, 0), null);
});
