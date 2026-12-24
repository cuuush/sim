import { vehicles } from './vehicles.mjs';
import { movement, LOW, HIGH, M } from './scene.mjs';
import { readSite, densityOf, field, modem, txPower, presets, pathLoss } from './rf.mjs';
import { simulate } from './network.mjs';

import { siteTag, unpackPaths, snapshot, rasterKey } from './paths.mjs';

let site, bundle, scans, geometryKey, result, resultKey, fieldKey, heat;
self.onmessage = ({ data }) => {
  try {
    const { c, source, friend, dm, base, frame, id, key, compare } = data;
    if (data.pulse) {
      const trial = result.trials[data.trial];
      const m = modem(c),
        scan = scans[trial.snapshot];
      const fields = {};
      for (const { from } of trial.trace) {
        if (fields[from]) continue;
        const a = scan.nodes[from];
        // Reuse the median raster for the original sender. Bound the
        // decorative sampling work even during a large relay flood.
        const raster = from === source && trial.snapshot === frame;
        const width = Math.sqrt(heat.length);
        const sectors = raster ? 96 : trial.trace.length > 30 ? 18 : 32;
        const bins = raster ? 128 : sectors;
        fields[from] = Array.from({ length: sectors }, (_, j) => {
          const angle = (2 * Math.PI * (j + 0.5)) / sectors,
            dx = Math.cos(angle) / M,
            dy = Math.sin(angle) / M;
          const row = new Float32Array(bins).fill(-200);
          for (let k = 0; k < bins; k++) {
            const d = ((k + 0.5) * 2000) / bins,
              b = { x: a.x + dx * d, y: a.y + dy * d };
            if (b.x < LOW || b.x >= HIGH || b.y < LOW || b.y >= HIGH) break;
            const cell = (x) => Math.floor(((x - LOW) * width) / (HIGH - LOW));
            const dbm = raster
              ? heat[cell(b.y) * width + cell(b.x)]
              : txPower(c, a) - pathLoss(scan.terrain, c, a, b);
            row[k] = dbm - m.threshold;
          }
          return row;
        });
      }
      self.postMessage({ id, fields, trial: data.trial });
      return;
    }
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
    if (key !== geometryKey) {
      const frames = [];
      for (let i = 0; i <= (c.move ? 4 : 0); i++) {
        const { nodes, people } = movement(base, c, i * 60);
        const terrain = { ...site, density: densityOf(people) };
        frames.push(snapshot(terrain, c, nodes, scans?.[i], bundle));
        if (c.move) self.postMessage({ id, step: i + 1 });
      }
      scans = frames;
      geometryKey = key;
    }
    const current = scans[frame],
      n = current.nodes.length;
    const k = JSON.stringify([key, c, source, friend, dm]);
    if (resultKey !== k) {
      result = simulate(c, scans, source, friend, dm, true);
      resultKey = k;
    }
    const power = txPower(c, current.nodes[source]);
    const fk = rasterKey(current, c, source);
    if (source === 0 && bundle?.tag === current.tag && bundle.power === power) {
      fieldKey = fk;
      heat = bundle.heat;
    }
    // The median display raster is independent of packet delivery. Return
    // usable results as soon as the actual link and traffic models finish.
    const direct = Float32Array.from(current.loss.subarray(source * n, (source + 1) * n), (l) => power - l);
    self.postMessage({ id, heat: fieldKey === fk ? heat : null, direct, result });
    if (fieldKey !== fk) {
      heat = field(current.terrain, c, current.nodes[source]);
      fieldKey = fk;
      self.postMessage({ id, heatReady: heat });
    }
    if (compare) {
      for (const preset of Object.keys(presets)) {
        const options = { ...c, preset };
        const r = preset === c.preset ? result : simulate(options, scans, source, friend, dm);
        const m = modem(options);
        self.postMessage({
          id,
          comparison: {
            preset,
            mesh: r.mesh,
            text: r.text,
            busy: r.busy,
            life: r.life10,
            gate: r.gated,
            sent: r.sentPos,
            air: m.air(c.packetSize + (dm ? 12 : 0)),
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
