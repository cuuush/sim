import { campStudy } from './beacons.mjs';
import { sensitivity, collectTerms } from './sensitivity.mjs';
import { probeSize } from './frames.mjs';
import { vehicles } from './vehicles.mjs';
import { movement } from './scene.mjs';
import { groupReach, pulseFields } from './pulse.mjs';
import { readSite, densityOf, field, modem, txPower, presets } from './rf.mjs';
import { simulate } from './network.mjs';
import { broadcastPreview } from './preview.mjs';

import { siteTag, unpackPaths, snapshot, rasterKey } from './paths.mjs';

let site, bundle, scans, geometryKey, result, resultKey, fieldKey, heat;
let painting,
  quiet,
  traffic,
  walk = [];

function sendPulse({ id, trial: index, frame, source, c, isolated }) {
  const trial = (isolated ? quiet : result).trials[index];
  const raster = scans[frame] && fieldKey === rasterKey(scans[frame], c, source) ? heat : null;
  const fields = pulseFields(c, scans, trial, raster, source, frame);
  self.postMessage({ id, fields, trial: index });
}

// A full 44,100-ray field can take seconds. Yield while computing it so the
// worker can replay measured links immediately and cancel outdated rasters.
function paint(job) {
  if (painting !== job) return;
  try {
    const until = performance.now() + 22;
    do {
      field(job.terrain, job.c, job.sender, 210, job.data, job.row, job.row + 1);
      job.row++;
    } while (job.row < 210 && performance.now() < until);
    if (job.row < 210) return setTimeout(() => paint(job), 0);
    painting = null;
    heat = job.data;
    fieldKey = job.key;
    self.postMessage({ id: job.id, heatReady: heat });
    if (job.pulse) sendPulse(job.pulse);
  } catch (e) {
    painting = null;
    self.postMessage({ id: job.id, error: e.message });
  }
}

// Yield between matched runs and while reconstructing cached path terms.
// Changing the model or closing the comparison cancels the remaining work.
let activeCheck;
function advance(job) {
  if (job !== activeCheck) return;
  try {
    const { value, done } = job.rows.next();
    self.postMessage({ id: job.id, check: job.check, row: value, done });
    if (!done) setTimeout(() => advance(job), 0);
    else activeCheck = null;
  } catch (e) {
    self.postMessage({ id: job.id, check: job.check, error: e.message });
    activeCheck = null;
  }
}

self.onmessage = ({ data }) => {
  try {
    const { c, source, friend, dm, base, frame, id, key, compare } = data;
    if (data.pulse) {
      if (painting?.id === id) painting.pulse = data;
      sendPulse(data);
      return;
    }
    activeCheck = null;
    if (data.cancelCheck) return;
    if (data.check) {
      activeCheck = {
        id,
        check: data.check,
        rows:
          data.beacon != null
            ? campStudy(data, scans)
            : sensitivity(data, scans, data.isolated ? quiet : result),
      };
      advance(activeCheck);
      return;
    }
    if (data.walkCache) walk = data.walkCache.map(unpackPaths);
    if (data.buffer) {
      site = readSite(data.buffer, data.fine);
      bundle = unpackPaths(data.paths);
    }
    if (site.occupancy !== c.occupancy || site.crowdSeed !== c.crowdSeed) {
      site.crowdSeed = c.crowdSeed;
      site.occupancy = c.occupancy;
      site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
      site.tag = siteTag(site);
    }
    const starting = c.users === 800 && walk[4] ? walk[4] : bundle;
    if (key !== geometryKey) {
      const frames = [];
      for (let i = 0; i <= (c.move ? 4 : 0); i++) {
        const { nodes, people } = movement(base, c, i * 60);
        const terrain = { ...site, density: densityOf(people) };
        frames.push(snapshot(terrain, c, nodes, scans?.[i], i ? walk[i - 1] : starting, collectTerms));
        if (c.move) self.postMessage({ id, step: i + 1 });
      }
      scans = frames;
      geometryKey = key;
    }
    const current = scans[frame],
      n = current.nodes.length;
    const k = JSON.stringify([key, c, source, friend, dm]);
    if (resultKey !== k) {
      result = null;
      resultKey = k;
      quiet = traffic = null;
    }
    // Background probes are useful for link reports, but should not inject
    // synthetic test traffic into the passive monitoring run.
    if (!data.live) result ??= simulate(c, scans, source, friend, dm, true);
    if (!data.live && data.isolated) quiet ??= simulate(c, scans, source, friend, dm, false, true);
    const liveOptions = data.live ? { ...c, omitProbes: true } : null;
    if (data.live && !traffic) {
      traffic = simulate(liveOptions, scans, source, -1, false, true);
      // Compact dB display samples, separate from the full-precision receiver tests.
      const threshold = modem(c).threshold;
      traffic.load.margins = scans.map(({ nodes, loss }) => {
        const levels = new Int8Array(loss.length);
        for (let i = 0; i < n; i++) {
          const budget = txPower(c, nodes[i]) - threshold;
          for (let k = i * n; k < (i + 1) * n; k++)
            levels[k] = Math.min(127, Math.max(-127, Math.round(budget - loss[k])));
        }
        return levels;
      });
      // Airborne warm-up frames remain visible until their actual end.
      traffic.load.transmissions.unshift(...traffic.load.entering);
      for (const event of traffic.load.transmissions)
        event.snapshot = Math.max(0, Math.min(scans.length - 1, Math.round(event.t / 60)));
    }
    const power = txPower(c, current.nodes[source]);
    const fk = rasterKey(current, c, source);
    const cached = frame ? walk[frame - 1] : starting;
    if (source === 0 && cached?.tag === current.tag && cached.power === power) {
      fieldKey = fk;
      heat = cached.heat;
    }
    // The pin colors describe a single quiet channel broadcast using the
    // selected snapshot, even when the last test was an addressed DM.
    let preview = null;
    if (!data.live) {
      const broadcast = !dm && quiet ? quiet : simulate(c, scans, source, -1, false, false, true);
      const testIndex = Math.max(
        0,
        broadcast.trials.findIndex((t) => t.snapshot === frame),
      );
      preview = { ...broadcastPreview(broadcast.trials[testIndex], source, c.users), testIndex };
    }
    // The median display raster is independent of packet delivery. Return
    // usable results as soon as the actual link and traffic models finish.
    const direct = Float32Array.from(current.loss.subarray(source * n, (source + 1) * n), (l) => power - l);
    self.postMessage({
      id,
      preview,
      heat: fieldKey === fk ? heat : null,
      direct,
      result: data.live ? null : result,
      quiet: !data.live && data.isolated ? quiet : null,
      traffic: data.live ? traffic : null,
    });
    if (data.live || fieldKey === fk) painting = null;
    else if (painting?.key !== fk) {
      const job = {
        id,
        key: fk,
        terrain: current.terrain,
        c,
        sender: current.nodes[source],
        row: 0,
        data: new Float32Array(210 * 210),
      };
      painting = job;
      setTimeout(() => paint(job), 0);
    } else if (id !== painting.id) {
      painting.id = id;
      painting.pulse = null;
    }
    if (compare) {
      for (const preset of Object.keys(presets)) {
        const options = { ...(liveOptions || c), preset };
        const r =
          preset === c.preset
            ? liveOptions
              ? traffic
              : result
            : simulate(
                options,
                scans,
                source,
                liveOptions ? -1 : friend,
                liveOptions ? false : dm,
                !!liveOptions,
              );
        const m = modem(options);
        self.postMessage({
          id,
          comparison: {
            preset,
            mesh: r.mesh,
            localPeak: liveOptions ? Math.max(...r.load.monitors[data.station].busy) : null,
            groupReach: groupReach(r, data.audience, friend),
            text: r.text,
            busy: r.busy,
            life: r.life10,
            gate: r.gated,
            sent: r.sentPos,
            air: m.air(liveOptions ? c.packetSize : probeSize(c, dm)),
            delivered: r.delivered,
            confirmed: r.confirmed,
            trials: r.probes,
          },
        });
      }
    }
  } catch (e) {
    self.postMessage({ id, error: e.message });
  }
};
