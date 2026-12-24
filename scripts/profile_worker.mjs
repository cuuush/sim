// node --single-threaded scripts/profile_worker.mjs [reference/web]
// Run the same worker requests in process. No browser, network or new cache.
// CPU measurements exclude gzip, download and main-thread scene generation.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

function measure(run, label, task) {
  const start = process.threadCpuUsage();
  const answer = task();
  const delta = process.threadCpuUsage(start);
  console.log([run, label, Math.round((delta.system + delta.user) / 1000)].join(','));
  return answer;
}
function equal(label, result, reference) {
  assert.ok(isDeepStrictEqual(result, reference), label + ' differs from the reference');
}

async function profile(root, run, previous) {
  const asset = (name) => pathToFileURL(resolve(root, name));
  const grid = (name) => {
    const bytes = gunzipSync(readFileSync(asset('data/' + name + '.bin.gz')));
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
  };
  const { festivalDefaults, generate } = await import(asset('scene.mjs'));
  const { readSite, densityOf } = await import(asset('rf.mjs'));
  const { snapshot, unpackPaths, siteTag } = await import(asset('paths.mjs'));
  const { grow } = await import(asset('growth.mjs'));
  const { vehicles } = await import(asset('vehicles.mjs'));
  const { relocate } = await import(asset('journeys.mjs'));
  const c = { ...festivalDefaults };
  const buffer = grid('site'),
    fine = grid('canopy'),
    paths = grid('paths');
  const site = readSite(buffer, fine);
  site.cars = vehicles(c.occupancy, c.crowdSeed, false).heights;
  site.tag = siteTag(site);
  const base = generate(c, site);
  const outputs = {};
  let response;
  globalThis.self = {
    postMessage(payload, transfer = []) {
      if (payload.error) throw Error(payload.error);
      if (!payload.step) response = structuredClone(payload, { transfer });
    },
  };
  await import(asset('engine.mjs'));
  function request(id, info) {
    const data = structuredClone({ id, c, frame: 0, source: 0, friend: -1, dm: false, ...info });
    response = undefined;
    measure(run, id, () => self.onmessage({ data }));
    assert.equal(response.id, id);
    assert.ok(response.heat || response.traffic);
    if (previous) equal(id, response, previous[id]);
    else outputs[id] = response;
  }
  request('preview', { key: 1, base, buffer, fine, paths, isolated: true });
  Object.assign(c, { move: true, chatSize: 5, burst: 25, burstWindow: 60 });
  request('chat500', { key: 2, base, live: true, walkCache: [1, 2, 3, 4].map((i) => grid('walk-' + i)) });
  const large = grow(base, c, site, 800);
  c.users = 800;
  request('chat800', {
    key: 3,
    base: large,
    live: true,
    walkCache: [1, 2, 3, 4, 0].map((i) => grid('growth-' + i)),
  });
  Object.assign(c, { burst: 100, burstWindow: 0 });
  request('all800', { key: 3, live: true });
  Object.assign(c, { burst: 25, burstWindow: 60, preset: 'MediumTurbo' });
  request('turbo800', { key: 3, live: true });

  // A deliberately difficult edit at peak crowd density. The next trace
  // must also update unrelated paths through the wearer's old and new cells.
  const cfg = { ...festivalDefaults };
  const terrain = () => ({ ...site, density: densityOf(base.people) });
  const initial = snapshot(terrain(), cfg, base.nodes, null, unpackPaths(paths));
  relocate(base, 23, { x: 1181, y: 451 }, 'Sherwood Court');
  const moved = measure(run, 'drag500', () => snapshot(terrain(), cfg, base.nodes, initial));
  const smaller = grow(base, cfg, site, 400);
  const resized = measure(run, 'shrink400', () =>
    snapshot(terrain(), { ...cfg, users: 400 }, smaller.nodes, moved),
  );
  for (const [label, scan] of [
    ['drag500', moved],
    ['shrink400', resized],
  ]) {
    if (previous) equal(label, scan.loss, previous[label]);
    else outputs[label] = scan.loss;
  }
  return outputs;
}

console.log('build,operation,thread_cpu_ms');
const old = process.argv[2] ? await profile(process.argv[2], 'reference') : undefined;
await profile('web', 'updated', old);
if (old) console.error('All five complete worker responses and both edited loss matrices match.');
