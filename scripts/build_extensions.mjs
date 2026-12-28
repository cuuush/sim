// Add only the new rows for the two standard 1,000-radio growth paths.
// Run after scripts/build_paths.mjs. The first argument can select 500
// or 800 and subsequent arguments select individual minutes for rebuilding.
// Use the same EF_STRUCTURES=1 setting as the base paths for 2026.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { grid, siteData } from './radio_audit.mjs';
import { festivalDefaults, webDefaults, generate, movement } from '../web/scene.mjs';
import { densityOf } from '../web/rf.mjs';
import { grow } from '../web/growth.mjs';
import { vehicles } from '../web/vehicles.mjs';
import { siteTag, snapshot, unpackPaths } from '../web/paths.mjs';

const defaults = process.env.EF_STRUCTURES === '1' ? { ...webDefaults, move: true, setMotion: 'all' } : festivalDefaults;
const folder = defaults.structures ? '2026/' : '';
const site = siteData();
site.cars = vehicles(defaults.occupancy, defaults.crowdSeed, false).heights;
site.tag = siteTag(site);
const selected = process.argv.slice(2).map(Number);
for (const from of [500, 800]) {
  if (selected.length && selected[0] !== from) continue;
  const start = generate(defaults, site);
  const prior = from === 500 ? start : grow(start, defaults, site, 800);
  const config = { ...defaults, users: from };
  const base = grow(prior, config, site, 1000);
  const c = { ...defaults, users: 1000 };
  for (let minute = 0; minute <= 4; minute++) {
    if (selected.length > 1 && !selected.slice(1).includes(minute)) continue;
    const name = from === 800 ? 'growth-' + minute : minute ? 'walk-' + minute : 'paths';
    const cache = unpackPaths(grid(folder + name));
    const { people, nodes } = movement(base, c, 60 * minute);
    const terrain = { ...site, density: densityOf(people) };
    const previous = snapshot(terrain, config, movement(prior, config, 60 * minute).nodes, null, cache);
    assert.equal(cache.tag, previous.tag);
    const scan = snapshot(terrain, c, nodes, previous);
    const header = new TextEncoder().encode(JSON.stringify({ tag: scan.tag, from, users: c.users }));
    const offset = 4 + 4 * Math.ceil(header.length / 4);
    const bytes = new Uint8Array(offset + 2 * (c.users * (c.users - 1) - from * (from - 1)));
    new DataView(bytes.buffer).setUint32(0, header.length, true);
    bytes.set(header, 4);
    const data = new Float32Array(bytes.buffer, offset);
    for (let i = from, at = 0; i < c.users; i++) {
      const start = i * nodes.length;
      data.set(scan.loss.subarray(start, start + i), at);
      at += i;
    }
    const path = '../web/data/' + folder + 'extend-' + from + '-' + minute + '.bin.gz';
    writeFileSync(new URL(path, import.meta.url), gzipSync(bytes, { level: 9 }));
    console.log(path);
  }
}
