// Run from the repo root. Uses standard web settings unless overridden below.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const source = (f) => import(pathToFileURL(join(process.cwd(), f)));
const { webDefaults, festivalScenarios, generate, movement, random, M } = await source('web/scene.mjs');
const { wearerAt } = await source('web/set-motion.mjs');
const { modem, densityOf, crowdLoss, pathLoss, shadowNormal, shadowSlots } = await source('web/rf.mjs');
const { intervalScale } = await source('web/firmware.mjs');
const { receivers } = await source('web/receivers.mjs');
const { positionClock } = await source('web/position.mjs');
const { siteData } = await source('scripts/radio_audit.mjs');
const site = siteData();
const round = (n) => +n.toFixed(2);

// Running clocks. Freeze all NodeDB estimates at 120 to isolate geometry
// and position sampling from wireless feedback. Compare matched clock phases.
function gps(
  base,
  c,
  { seconds = 600, moving = true, drms = 0, busy = 0, cadence = 120, heard = 120, correlation = 0 } = {},
) {
  const phases = random(42),
    errors = random(2025);
  const totals = { scheduled: 0, fresh: 0, movement: 0, secondary: 0 };
  const bins = Array(seconds / 60).fill(0);
  for (let i = 0; i < c.users; i++) {
    const clock = positionClock(c, {
      squad: true,
      scale: intervalScale(c, modem(c), heard),
      initial: base.nodes[i],
      primaryPhase: phases(),
      copyPhase: phases(),
      send: () => true,
      gate: () => {},
      onPosition(t, kind, reason) {
        if (t < 0) return;
        totals[reason]++;
        bins[Math.floor(t / 60)]++;
      },
    });
    let dx = 0,
      dy = 0;
    let tick = -60 + phases() * 5,
      fix = phases() * cadence;
    while (Math.min(tick, fix) < seconds) {
      if (tick < fix) {
        clock.tick(tick, busy);
        tick += 5;
      } else {
        const { x, y } = moving ? wearerAt(base, c, i, fix) : base.nodes[i];
        // Isotropic Gaussian error with radial RMS equal to drms in metres.
        const theta = errors() * Math.PI * 2,
          r = (drms * Math.sqrt(-Math.log(1 - errors()))) / M;
        const innovation = r * Math.sqrt(1 - correlation * correlation);
        dx = dx * correlation + innovation * Math.cos(theta);
        dy = dy * correlation + innovation * Math.sin(theta);
        clock.fix(fix, { x: x + dx, y: y + dy });
        fix += cadence;
      }
    }
  }
  return { ...totals, total: bins.reduce((a, b) => a + b), peak: Math.max(...bins) };
}

function traffic(c, base) {
  const variants = {
    stationary: gps(base, c, { moving: false }),
    during: gps(base, { ...c, setMotion: 'during' }),
    court: gps(base, c),
    courtBusy: gps(base, c, { busy: 18 }),
    courtFastFix: gps(base, c, { cadence: 30 }),
    all: gps(base, { ...c, setMotion: 'all' }),
  };
  console.log(c.scene, '10-minute original GPS requests', variants);
  const hourly = {};
  for (const drms of [0, 5, 10]) hourly[drms] = gps(base, c, { seconds: 3600, drms, moving: false });
  hourly.correlated = gps(base, c, { seconds: 3600, moving: false, drms: 5, correlation: 0.9 });
  hourly.smallDb = gps(base, c, { seconds: 3600, moving: false, heard: 40 });
  hourly.coarseFirst = gps(base, { ...c, forestFirst: true }, { seconds: 3600, moving: false });
  console.log(c.scene, 'one hour stationary with sampled fix error', hourly);
}

// Links are sampled deterministically, in the same direction for all changes.
// Test whether the receiving radio clears its own sensitivity in quiet air.
function links(c, base) {
  const { people, nodes } = base;
  const terrain = { ...site, density: densityOf(people) };
  const { levels } = receivers(c, nodes),
    slots = shadowSlots(nodes),
    rng = random(2026);
  const total = 5000;
  const counts = { base: 0, reversed: 0, lower: 0, lowerCrowd: 0, pack: 0 };
  const flips = { reversed: 0, lower: 0, lowerCrowd: 0, pack: 0 };
  const crowd = [];
  for (let k = 0; k < total; k++) {
    const i = Math.floor(rng() * c.users);
    const j = (i + 1 + Math.floor(rng() * (c.users - 1))) % c.users;
    const a = nodes[i],
      b = nodes[j];
    const profile = [];
    const d = pathLoss(terrain, c, a, b, profile);
    const limit = c.power - levels[j] - c.shadow * shadowNormal(c.seed, slots[i], slots[j]);
    const reference = d.loss <= limit;
    counts.base += +reference;
    crowd.push(d.crowd);
    // Change the ambient crowd's full/taper levels, leaving radios upright.
    let integral = 0,
      referenceIntegral = 0;
    for (const p of profile) {
      const relative = p.path - p.earth;
      referenceIntegral +=
        ((p.density * d.d) / profile.length) * Math.max(0, Math.min(1, (2.05 - relative) / 0.6));
      integral += ((p.density * d.d) / profile.length) * Math.max(0, Math.min(1, (1.65 - relative) / 0.6));
    }
    assert.ok(Math.abs(crowdLoss(c, referenceIntegral) - d.crowd) < 1e-6);
    const variant = {
      reversed: pathLoss(terrain, c, { ...a, fx: -a.fx, fy: -a.fy }, b),
      lower: pathLoss(terrain, { ...c, handheld: c.handheld - 0.3 }, a, b),
      lowerCrowd: d.loss - d.crowd + crowdLoss(c, integral),
      pack: pathLoss(terrain, c, { ...a, carry: 1 }, { ...b, carry: 1 }),
    };
    for (const [key, loss] of Object.entries(variant)) {
      assert.ok(Number.isFinite(loss));
      const heard = loss <= limit;
      counts[key] += +heard;
      flips[key] += +(heard !== reference);
    }
  }
  crowd.sort((a, b) => a - b);
  console.log(c.scene, 'direct links', {
    total,
    counts,
    flips,
    medianDb: round(crowd[total / 2]),
    nearCap: crowd.filter((x) => x > 23).length,
  });
}

// Find the highest density in a fixed 3 m grid and the number
// above the nominal jam density. Apply identical checks to still snapshots.
function crowdFlow(c, base) {
  for (const test of ['change', 'all']) {
    const cfg = { ...c, setMotion: test };
    let peak = 0,
      peakCell,
      at = 0,
      over = 0,
      peopleInDense = 0;
    for (let t = 0; t <= 600; t += 10) {
      const { people } = movement(base, cfg, t);
      const cells = new Map();
      for (let i = 0; i < people.length; i += 2) {
        const key = (people[i] >> 1) + 1024 * (people[i + 1] >> 1);
        cells.set(key, (cells.get(key) ?? 0) + 1);
      }
      const counts = [...cells.values()];
      const max = Math.max(...counts);
      if (!t && test === 'change') console.log(c.scene, 'initial max people per 3m square', max);
      if (max > peak) {
        peak = max;
        at = t;
        const key = [...cells].find(([, n]) => n === peak)[0];
        peakCell = [2 * (key % 1024) + 1, 2 * Math.floor(key / 1024) + 1];
      }
      const dense = counts.filter((x) => x > 5.4 * 9);
      over = Math.max(over, dense.length);
      peopleInDense = Math.max(
        peopleInDense,
        dense.reduce((s, n) => s + n, 0),
      );
    }
    console.log(c.scene, test, 'peak people per 3m square', { peak, peakCell, at, over, peopleInDense });
  }
}
for (const scene of ['day', 'night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move: true, setMotion: 'change' };
  const base = generate(c, site);
  traffic(c, base);
  crowdFlow(c, base);
  links(c, base);
}
