// Optional accelerators for the two default set movements. Each file is
// useful only for the exact starting and destination geometry in its tags.
// node scripts/build_set_paths.mjs [day|night]
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { grid, siteData } from './radio_audit.mjs';
import { webDefaults, festivalScenarios, generate, movement } from '../web/scene.mjs';
import { siteTag, snapshot, packMotion, unpackPaths } from '../web/paths.mjs';
import { densityOf } from '../web/rf.mjs';

const site = siteData();
site.tag = siteTag(site);
for (const scene of process.argv[2] ? [process.argv[2]] : ['day', 'night']) {
  assert.ok(scene === 'day' || scene === 'night');
  const settings = { ...webDefaults, ...festivalScenarios[scene], scene, move: true };
  const base = generate(settings, site);
  const packed = unpackPaths(grid('2026/' + (scene === 'day' ? 'afternoon' : 'paths')));
  const start = snapshot({ ...site, density: densityOf(base.people) }, settings, base.nodes, null, packed);
  assert.equal(start.tag, packed.tag);
  for (const setMotion of ['during', 'change']) {
    const c = { ...settings, setMotion };
    for (let minute = 1; minute <= 10; minute++) {
      const { nodes, people } = movement(base, c, minute * 60);
      const terrain = { ...site, density: densityOf(people) };
      const scan = snapshot(terrain, c, nodes);
      const bytes = gzipSync(packMotion(scan, start), { level: 9 });
      const restored = gunzipSync(bytes);
      const cache = unpackPaths(restored.buffer.slice(restored.byteOffset, restored.byteOffset + restored.length), start);
      assert.equal(cache.tag, scan.tag);
      assert.deepEqual(snapshot(terrain, c, nodes, null, cache).loss, scan.loss);
      const name = [scene, setMotion, minute].join('-');
      writeFileSync(new URL('../web/data/2026/' + name + '.bin.gz', import.meta.url), bytes);
      console.log(name, bytes.length);
    }
  }
}
