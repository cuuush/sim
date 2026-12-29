// Reproduce the equal-power overlaps and body-orientation checks in SITE-AUDIT.md.
import { webDefaults as config, W } from '../web/scene.mjs';
import { streamMeter } from '../web/stream-meter.mjs';
import { modem, pathLoss } from '../web/rf.mjs';

const radio = modem(config);
const duration = radio.air(60);
const listener = { points: [{}], heard: () => [true], levels: () => [-90] };
console.log(config.preset, { noiseDbm: radio.noise, frameMs: duration * 1000 });

for (const [event, delay] of [
  ['one frame', null], ['simultaneous', 0], ['header', 0.01], ['payload', 0.04], ['sequential', duration],
]) {
  const meter = streamMeter(listener, radio, config.captureDb, config.rxInterrupts, 42);
  const send = (at, from) => meter.start(at, at + duration, 0, at, from, 'text', 0, false, 'text');
  for (let i = 0; i < 100; i++) {
    const t = 1 + 0.4 * i;
    const first = send(t, 0);
    // Complete events in time order. A back-to-back frame starts after release.
    const overlap = delay !== null && delay < duration;
    if (!overlap) meter.complete(first);
    if (delay === null) continue;
    const second = send(t + delay, 1);
    if (overlap) meter.complete(first);
    meter.complete(second);
  }
  const { busy, meter: readings, mix } = meter.read(42);
  console.log(event, {
    busyPct: busy[0], meterPct: readings[0], badMs: mix[0].badMs,
    creditedMs: mix[0].credits.reduce((total, ms) => total + ms, 0),
  });
}

// Isolate body loss with a level, empty path and identical endpoint positions.
const flat = new Float32Array(W * W);
const site = { ground: flat, trees: flat, density: flat };
for (const carry of [0, 1]) for (const fx of [-1, 1]) {
  const a = { carry, fx, fy: 0, x: 600, y: 600 };
  const b = { beacon: true, x: 700, y: 600 };
  const p = pathLoss(site, { ...config, structures: false }, a, b, []);
  console.log(carry ? 'pack' : 'clip', fx > 0 ? 'toward' : 'away', {
    bodyDb: p.body, distanceM: p.d, rssiDbm: p.rssi,
  });
}
