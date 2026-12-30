import { wearerAt, isSetMotion, routeMinutes } from './set-motion.mjs';
import { linkTime, trialWalk } from './moving-links.mjs';
import { trialEnd } from './forwarding.mjs';
import { receivers } from './receivers.mjs';
import { summarizeAreas } from './traffic-results.mjs';
import { measureLoad, loadMinutes, setPattern } from './load-controls.mjs';
import { campStudy } from './beacons.mjs';
import { sensitivity } from './sensitivity.mjs';
import { planStudy } from './planning.mjs';
import { optimizePlacement } from './optimization.mjs';
import { inboundStudy } from './inbound.mjs';
import { vehicles } from './vehicles.mjs';
import { movement } from './scene.mjs';
import { pulseFields, pulsePositions, marginCode } from './pulse.mjs';
import { readSite, densityOf, txPower } from './rf.mjs';
import { CoverageField } from './coverage-field.mjs';
import { simulate, openNetwork, forecastNetwork } from './network.mjs';
import { sampler } from './field-sampler.mjs';
import { controlledStudy, quietTrial } from './benchmark.mjs';

import { siteTag, unpackPaths, snapshot, rasterKey } from './paths.mjs';

let site, bundle, extraBundle, scans, geometryKey, result, resultKey, fieldKey, heat;
let displayOnly, forecastRoute;
const sampleFields = sampler((message) => self.postMessage(message, [message.grid.buffer]), true);
let painting,
  quiet,
  traffic,
  motion,
  walk = [];

function sendPulse({ id, trial: index, frame, source, c, isolated }) {
  const run = isolated ? quiet : result;
  const trial = run.trials[index];
  const route = trial.live ? forecastRoute : scans;
  if (trial.live && !c.move) c = { ...c, move: true };
  const raster = route[frame] && fieldKey === rasterKey(route[frame], c, source) ? heat : null;
  // Other traffic competes for the channel but only this message, its
  // relays and its replies need signal fields for playback.
  const fields = pulseFields(c, route, trial, trial.events.length ? raster : null, source, frame);
  if (route.length > 1) {
    // Walking continues through silent intervals and a queue timeout.
    const indexAt = (t) => Math.min(route.length - 1, Math.round(Math.max(0, trialWalk(trial, t)) / 60));
    const last = indexAt(trialEnd(trial));
    for (let i = indexAt(0); i <= last; i++) fields.positions[i] ??= pulsePositions(route[i].nodes);
    const base = route[0].movementBase;
    if (base && isSetMotion(base, c)) {
      const stop = (route.length - 1) * 60;
      const end = Math.min(stop, linkTime(trialWalk(trial, trialEnd(trial))));
      fields.walking = {};
      for (let t = Math.min(stop, linkTime(trialWalk(trial, 0))); t <= end; t += 5)
        fields.walking[t] = pulsePositions(base.nodes.map((_, i) => wearerAt(base, c, i, t)));
    }
  }
  self.postMessage({ id, fields, trial: index });
}

// A full 44,100-ray field can take seconds. Yield while computing it so the
// worker can replay measured links immediately and cancel outdated rasters.
function paint(job) {
  if (painting !== job) return;
  try {
    const finished = job.field.advance(performance.now() + 22);
    const now = performance.now();
    // Keep the map responsive even when long paths take several seconds.
    if (job.field.completed > job.field.sent && (finished || !job.field.sent || now - job.lastPatch >= 40)) {
      const patch = job.field.patch();
      self.postMessage({ id: job.id, heatProgress: patch }, [patch.indices.buffer, patch.values.buffer]);
      job.lastPatch = now;
    }
    if (!finished) return setTimeout(() => paint(job), 0);
    painting = null;
    heat = job.field.data;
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

function displayMargins(c, { nodes, loss }, thresholds) {
  const n = nodes.length;
  const levels = new Int8Array(loss.length);
  for (let i = 0; i < n; i++) {
    const power = txPower(c, nodes[i]);
    for (let j = 0; j < n; j++) levels[i * n + j] = marginCode(power - loss[i * n + j] - thresholds[j]);
  }
  return levels;
}

// A stationary session may start walking at any time. Defer each minute's
// crowd, link matrix and display payload until it is actually needed. Keep
// the stationary geometry cache intact for subsequent map probes.
function liveRoute(c, base, start, caches = []) {
  const route = [{ ...start, movementBase: base }];
  const config = { ...c, move: true };
  const last = isSetMotion(base, config) ? routeMinutes(base, config) : loadMinutes(config);
  for (let i = 1; i <= last; i++) {
    let pose, terrain, scan;
    const at = () => (pose ??= movement(base, config, i * 60));
    const frame = {
      get nodes() { return at().nodes; },
      get people() { return at().people; },
      get terrain() { return terrain ??= { ...site, density: densityOf(at().people) }; },
      release() {
        pose = terrain = scan = null;
      },
      prefetch(bytes) {
        if (!scan) frame.bundle = unpackPaths(bytes, start);
      },
      get loss() {
        if (!scan) {
          const cache = frame.bundle ?? (!setPattern(c) ? walk[i - 1] : null);
          scan = snapshot(frame.terrain, config, frame.nodes, null, cache);
          frame.bundle = null;
        }
        return scan.loss;
      },
      get tag() {
        return scan?.tag;
      },
    };
    if (caches[i - 1]) frame.prefetch(caches[i - 1]);
    route.push(frame);
  }
  return route;
}

let stream;
self.onmessage = ({ data }) => {
  try {
    const { c, source, friend, dm, base, id, key } = data;
    if (data.resetFields) {
      sampleFields(null, null, null, []);
      return;
    }
    if (data.livePath) {
      if (stream?.id === id) stream.route[data.index]?.prefetch?.(data.livePath);
      return;
    }
    if (data.pull) {
      if (stream?.id === id) {
        const samples = stream.session.advance(data.pull, data.inject, data.edits);
        const transfer = [];
        for (const sample of samples) {
          const next = Math.ceil(sample.walk / 60);
          if (next > stream.sent) {
            const { nodes, people } = stream.route[next];
            sample.waypoint = { nodes, people, index: next };
            stream.sent = next;
          }
          // Fetch the next crowd waypoint before its density is used.
          // Set walkers get their own corrected margins between minutes.
          const rf = Math.round(sample.walk / 60);
          if (rf > stream.rf) {
            sample.margins = displayMargins(stream.c, stream.route[rf], stream.levels);
            transfer.push(sample.margins.buffer);
            // Live cannot seek to an earlier minute. Retain adjacent
            // snapshots and release heavy RF grids as walkers arrive.
            if (rf > 2) stream.route[rf - 2].release?.();
            stream.rf = rf;
          }
        }
        self.postMessage({ id, samples }, transfer);
      }
      return;
    }
    if (data.waveRequests) {
      if (displayOnly?.id === id && displayOnly.key === key) {
        // Retain density only for the requested waypoints, usually one
        // of the walk. A cached timed result can have more waypoints than
        // the active RF job even if the starting geometry is unchanged.
        const { frames, terrain } = displayOnly;
        const wanted = new Set(data.waveRequests.map((e) => e.snapshot));
        for (const [i, frame] of frames.entries()) {
          if (!wanted.has(i)) frame.terrain = null;
          else frame.terrain ??= { ...terrain, density: densityOf(frame.people) };
        }
        sampleFields(frames, c, id, data.waveRequests);
      } else if (key === geometryKey && scans) {
        const route = stream?.id === id ? stream.route : result?.trials[0]?.live ? forecastRoute : scans;
        sampleFields(route, c, id, data.waveRequests);
      }
      return;
    }
    if (data.quietComparison) {
      // Same radio paths and requested time. Do not replace the loaded
      // trace, the selected packet or the worker's ongoing network.
      const trial = quietTrial(data, scans, result, forecastRoute);
      const quietComparison = data.quietComparison.map((i) => trial.forward[i].receivedTx);
      const difference = { quietOnly: 0, loadedOnly: 0 };
      for (const i of data.quietComparison) {
        const loaded = result.trials[0].forward[i].receivedTx >= 0;
        const quiet = trial.forward[i].receivedTx >= 0;
        if (loaded !== quiet) difference[quiet ? 'quietOnly' : 'loadedOnly']++;
      }
      self.postMessage({ id, quietComparison, difference });
      return;
    }
    // A quiet map can request a separate report with traffic.
    if (data.metrics) {
      // The four-minute report is a separate experiment. Do not replace
      // a live forecast that the user can still replay on the map.
      const networkReport = result && !result.trials[0]?.live ? result : simulate(c, scans, source, friend, dm, true);
      self.postMessage({ id, networkReport });
      return;
    }
    if (data.pulse) {
      if (painting?.id === id) painting.pulse = data;
      sendPulse(data);
      return;
    }
    activeCheck = null;
    if (data.cancelCheck) return;
    if (data.check) {
      const { data: request, scans: paths, baseline } = controlledStudy(
        data, scans, data.isolated ? quiet : result, forecastRoute,
      );
      activeCheck = {
        id,
        check: data.check,
        rows: data.inbound
          ? inboundStudy(request, paths)
          : data.optimize
            ? optimizePlacement(request, paths, baseline)
            : data.plan
              ? planStudy(request, paths, baseline)
              : data.beacon != null
                ? campStudy(request, paths)
                : sensitivity(request, paths, baseline),
      };
      advance(activeCheck);
      return;
    }
    sampleFields(null, null, id, []);
    displayOnly = null;
    if (data.displayFrames) {
      painting = null;
      stream = null;
      const terrain =
        site.occupancy === c.occupancy && site.crowdSeed === c.crowdSeed
          ? site
          : { ...site, cars: vehicles(c.occupancy, c.crowdSeed, false).heights };
      displayOnly = { id, key, frames: data.displayFrames, terrain };
      return;
    }
    if (data.extraCache !== undefined) extraBundle = unpackPaths(data.extraCache);
    if (data.walkCache) walk = data.walkCache.map(bytes => unpackPaths(bytes));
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
    if (data.prepare) return;
    if (!data.timing) stream = null;
    const starting = data.extraKey ? extraBundle : c.users === 800 && walk[4] ? walk[4] : bundle;
    // The report still measures the usual first four minutes. A queued
    // map message can outlive that window. Give its retries, GPS traffic
    // and relays the same moving RF paths as both Network load modes.
    const minutes = loadMinutes(c);
    const steps = c.move ? minutes : 0;
    // If a previous moving run already supplied a full route, keep its
    // matching margins and waypoints. A new stream (even one that starts
    // stationary) can otherwise prepare walking paths lazily.
    const readyRoute = key === geometryKey && steps && motion?.length === steps && scans?.length === steps + 1;
    const staged = (data.continuous && !readyRoute) || isSetMotion(base ?? scans?.[0]?.movementBase ?? {}, c);
    const changed = key !== geometryKey || !scans ||
      (staged ? !scans[1]?.release : scans.length !== steps + 1 || !!scans[1]?.release);
    // A single send does not normally need ten RF matrices. Trace each
    // changed set only as far as the radio events actually advance.
    if (changed) forecastRoute = null;
    if (staged && changed) {
      const crowd = base ?? scans[0].movementBase;
      const start = snapshot({ ...site, density: densityOf(crowd.people) }, c, crowd.nodes, scans?.[0], starting);
      scans = liveRoute(c, crowd, start, data.setCache);
      geometryKey = key;
      motion = [];
    } else if (changed) {
      const crowd = base ?? scans[0].movementBase;
      // A burst-only edit can shorten or extend the same walk. Reuse the
      // matching prefix and never expose its extra frames to a short run.
      const reuse = key === geometryKey && scans && !scans[1]?.release;
      const frames = reuse ? scans.slice(0, steps + 1) : [];
      motion = reuse ? motion.slice(0, steps) : [];
      for (let i = frames.length; i <= steps; i++) {
        const { nodes, people } = movement(crowd, c, i * 60);
        // Reuse the RF model's exact waypoints for the live display.
        // A second 50,000-person simulation would block the UI thread.
        if (c.move && i) motion.push({ nodes, people });
        const terrain = { ...site, density: densityOf(people) };
        frames.push(
          snapshot(terrain, c, nodes, scans?.[i], i ? walk[i - 1] : starting, null, data.extensions?.[i]),
        );
        if (c.move) self.postMessage({ id, step: i + 1, total: steps + 1 });
      }
      frames[0].movementBase = crowd;
      scans = frames;
      geometryKey = key;
    }
    if (data.timing) {
      // A matched run of the same offered messages, independent of the
      // current playback. No new display matrices, timeline or probe traffic.
      const alt = simulate(
        { ...c, loadMinutes: minutes, omitProbes: true, rxRearm: !c.rxInterrupts },
        scans,
        source,
        -1,
        false,
        true,
      );
      const timing = measureLoad(c, alt);
      timing.rxRearms = alt.rxRearms ?? traffic?.rxRearms ?? 0;
      self.postMessage({ id, timing });
      return;
    }
    const k = JSON.stringify([key, c, source, friend, dm, data.forecast]);
    if (resultKey !== k) {
      result = null;
      resultKey = k;
      quiet = traffic = null;
    }
    // Background probes are useful for link reports, but should not inject
    // synthetic test traffic into the passive monitoring run.
    if (!data.live && !data.isolated && !result) {
      const report = (seconds, groupProgress, requestAt) =>
        self.postMessage({ id, following: seconds, groupProgress, requestAt });
      if (data.forecast) {
        forecastRoute ??= c.move ? scans : liveRoute(c, scans[0].movementBase, scans[0]);
        result = forecastNetwork(c, forecastRoute, source, friend, dm, data.forecast, report);
      } else result = simulate(c, scans, source, friend, dm, true, false, report);
    }
    if (!data.live && data.isolated) quiet ??= simulate(c, scans, source, friend, dm, false, true);
    const liveOptions = data.live
      ? { ...c, loadMinutes: minutes, omitProbes: true, collectText: true }
      : null;
    if (data.live && !traffic) {
      if (data.continuous) {
        const route = scans;
        const session = openNetwork({ ...liveOptions, campListeners: true }, route, source, friend, dm);
        stream = { id, session, c, route, sent: motion.length, rf: motion.length, levels: receivers(c, scans[0].nodes).levels };
        traffic = {
          load: {
            stream: true,
            routeEnd: (route.length - 1) * 60,
            initialSample: session.initial,
            radius: session.radius,
            monitors: session.points.map(({ name, x, y }) => ({ name, x, y, busy: [] })),
            burst: Math.round((c.users * c.burst) / 100),
            transmissions: [],
          },
        };
      } else {
        traffic = simulate(liveOptions, scans, source, -1, false, true);
        summarizeAreas(traffic.load, scans[0].nodes, c.users);
      }
      // Compact dB display samples, separate from the full-precision receiver tests.
      const { levels: thresholds } = receivers(c, scans[0].nodes);
      const initial = staged && data.continuous ? [scans[0]] : scans;
      traffic.load.margins = initial.map(frame => displayMargins(c, frame, thresholds));
      // Airborne warm-up frames remain visible until their actual end.
      if (!data.continuous) traffic.load.transmissions.unshift(...traffic.load.entering);
      for (const event of traffic.load.transmissions)
        event.snapshot = Math.max(0, Math.min(scans.length - 1, Math.round(event.t / 60)));
    }
    const liveTrial = result?.trials[0]?.live && result.trials[0];
    const frame = liveTrial ? liveTrial.snapshot : staged && data.live ? 0 : Math.min(data.frame, steps);
    const current = (liveTrial ? forecastRoute : scans)[frame];
    const n = current.nodes.length;
    const power = txPower(c, current.nodes[source]);
    const fk = rasterKey(current, c, source);
    const cached = frame ? walk[frame - 1] : starting;
    if (source === cached?.heatSource && cached.tag === current.tag && cached.power === power) {
      fieldKey = fk;
      heat = cached.heat;
    }
    // The median display raster is independent of packet delivery. Return
    // usable results as soon as the actual link and traffic models finish.
    const direct = Float32Array.from(current.loss.subarray(source * n, (source + 1) * n), (l) => power - l);
    // A cached heat map shares storage with the complete path triangle.
    // A structured clone of that subarray would copy the entire file.
    const display = !data.live && fieldKey === fk ? heat.slice() : null;
    self.postMessage(
      {
        id,
        heat: display,
        gradual: !!(c.move && c.turnover && scans[0].movementBase?.departingStage == null),
        direct,
        result: data.live ? null : result,
        quiet: !data.live && data.isolated ? quiet : null,
        traffic: data.live ? traffic : null,
        motion: data.live ? motion : null,
      },
      [
        direct.buffer,
        ...(data.live ? traffic.load.margins.map((m) => m.buffer) : display ? [display.buffer] : []),
        ...(data.live && traffic.load.health
          ? [traffic.load.health.depth.buffer, traffic.load.health.drops.buffer]
          : []),
      ],
    );
    // Ownership moved to the UI's bounded comparison history.
    if (data.live) traffic = null;
    if (data.live || fieldKey === fk) painting = null;
    else if (painting?.key !== fk) {
      const job = {
        id,
        key: fk,
        field: new CoverageField(current.terrain, c, current.nodes[source]),
      };
      painting = job;
      setTimeout(() => paint(job), 0);
    } else if (id !== painting.id) {
      painting.id = id;
      painting.pulse = null;
      // The new request may have cleared its canvas. Replay the computed
      // prefix without recalculating any rays or retaining a message log.
      painting.field.sent = 0;
    }
  } catch (e) {
    self.postMessage({
      id: data.id,
      error: e.message,
      ...(data.pull && { streamError: true }),
      ...(data.quietComparison && { comparisonError: true }),
    });
  }
};
