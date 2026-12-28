import assert from 'node:assert/strict';
import test from 'node:test';
import { intervalScale } from '../web/firmware.mjs';
import { positionClock } from '../web/position.mjs';
import { random } from '../web/random.mjs';

const ranch = { x: 1194, y: 786 };
const tripolee = { x: 983, y: 985 };

function client(config = {}, phase = 0) {
  const sent = [], gates = [];
  const clock = positionClock({ firmware: 'ef27', ...config }, {
    squad: true, scale: 1, initial: ranch,
    primaryPhase: phase, copyPhase: phase,
    send(t, kind) {
      sent.push([t, kind]);
      return true;
    },
    gate(delta) { gates.push(delta); },
  });
  return { clock, sent, gates };
}

test('a fresh GPS callback at the exact millisecond of the 300 s threshold can send', () => {
  for (const firmware of ['ef27', 'stock']) {
    const { clock, sent } = client({ firmware, forestPositions: false }, 0.5);
    clock.fix(212.002, tripolee);
    clock.fix(512.001, ranch);
    assert.deepEqual(sent, [[212.002, 'privateFix']]);
    // 512.002 - 212.002 is 299.99999999999994 in floating-point seconds.
    // Missing this callback on a busy channel can cost a whole fix interval.
    clock.fix(512.002, ranch);
    clock.tick(512.01, 15);
    assert.deepEqual(sent, [[212.002, 'privateFix'], [512.002, 'privateFix']]);
  }
});

test('primary and cell-change clocks both allow the exact 900-second boundary', () => {
  const { clock, sent } = client({}, 0.99);
  clock.tick(124.003, 0);
  clock.fix(524.003, { x: 1194, y: 840 }); // 81 m, one forest-chat cell
  clock.tick(1024.002, 0);
  assert.deepEqual(sent, [[124.003, 'position'], [124.003, 'privateFix']]);
  clock.tick(1024.003, 0);
  assert.deepEqual(sent.slice(2), [[1024.003, 'position'], [1024.003, 'privateFix']]);
});

test('an out-and-back walk is judged by displacement from the sent fix, not path length', () => {
  const { clock, sent } = client();
  clock.fix(120, { x: 1194, y: 886 });
  clock.fix(240, ranch); // 300 m walked, 0 m displacement
  clock.tick(245, 0);
  assert.deepEqual(sent, []);
  clock.fix(360, { x: 1194, y: 886 });
  clock.fix(480, { x: 1194, y: 986 });
  assert.deepEqual(sent, [[480, 'privateFix']]);
});

test('a reported loss of GPS lock clears a held request without advancing either cadence', () => {
  const { clock, sent, gates } = client();
  clock.tick(840, 15);
  clock.fix(842, null);
  clock.tick(1740, 0);
  assert.deepEqual(gates, [1, -1]);
  assert.deepEqual(sent, []);
  assert.equal(clock.point, null);
  clock.fix(1741, ranch);
  clock.tick(1745, 0);
  assert.deepEqual(sent, [[1745, 'position'], [1745, 'privateFix']]);
});

test('the audit distinguishes admission attempts from held timers, retries and coarse copies', () => {
  const events = [];
  const clock = positionClock({ firmware: 'ef27' }, {
    squad: true, scale: 1, initial: ranch, primaryPhase: 0, copyPhase: 0,
    gate() {},
    onPosition(t, kind, reason) { events.push([t, kind, reason]); },
    send(t, kind) {
      // The event must precede admission, even on the rejected attempt.
      assert.deepEqual(events.at(-1).slice(0, 2), [t, kind]);
      return t !== 245;
    },
  });
  clock.fix(220, tripolee); // movement sufficient, time not yet sufficient
  clock.tick(240, 15); // busy, do not count as a queue offer
  clock.tick(245, 0); // admission refused
  clock.tick(250, 0); // now accepted
  clock.fix(550, ranch); // exactly 300 s since admission
  clock.fix(820, tripolee);
  clock.tick(840, 0); // only the secondary is due
  clock.tick(1450, 0); // both scheduled and smart → scheduled
  assert.deepEqual(events, [
    [245, 'privateFix', 'movement'],
    [250, 'privateFix', 'movement'],
    [550, 'privateFix', 'fresh'],
    [840, 'position', 'secondary'],
    [1450, 'privateFix', 'scheduled'],
  ]);
});

// Controlled GPS policy diagnostic, independent of the path planner and RF
// channel. Every moving test point travels the same straight 434 m in 360 s.
// Each radio has independent phases. Only the number moving and the value
// fed to the local utilization gate vary between runs.
function gpsOnly(walkers, busySeconds) {
  const rng = random(42);
  const config = { firmware: 'ef27', eventMode: true };
  const scale = intervalScale(config, { sf: 9, khz: 500 }, 120);
  const counts = { scheduled: 0, fresh: 0, movement: 0, secondary: 0 };
  for (let i = 0; i < 500; i++) {
    const clock = positionClock(config, {
      squad: true, scale, initial: ranch, primaryPhase: rng(), copyPhase: rng(),
      send: () => true,
      gate() {},
      onPosition(t, kind, reason) {
        if (t >= 0) counts[reason]++;
      },
    });
    let tick = -60 + 5 * rng(), fix = 120 * rng();
    while (Math.min(tick, fix) < 600) {
      if (tick < fix) {
        clock.tick(tick, busySeconds);
        tick += 5;
      } else {
        const f = i < walkers ? Math.min(1, fix / 360) : 0;
        clock.fix(fix, {
          x: ranch.x + (tripolee.x - ranch.x) * f,
          y: ranch.y + (tripolee.y - ranch.y) * f,
        });
        fix += 120;
      }
    }
  }
  return counts;
}

test('500 EF27 clocks separate movement, scheduled and secondary offers over ten minutes', () => {
  for (const [walkers, busy, scheduled, fresh, movement, secondary] of [
    [0, 0, 75, 0, 0, 166],
    [25, 0, 73, 23, 3, 176],
    [250, 0, 55, 228, 33, 292],
    [500, 0, 37, 459, 61, 423],
    [0, 15, 0, 0, 0, 0],
    [25, 15, 0, 30, 0, 17],
    [250, 15, 0, 296, 0, 178],
    [500, 15, 0, 584, 0, 333],
  ]) {
    assert.deepEqual(gpsOnly(walkers, busy), { scheduled, fresh, movement, secondary });
  }
});
