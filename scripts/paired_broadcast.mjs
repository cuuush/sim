// Compare one public broadcast per stage with and without background demand.
// Each pair has the same sender, crowd, geometry, link powers and packet.
// Competing events consume random slots, so relay draws can change.
import { siteData, grid } from './radio_audit.mjs';
import { interactiveDefaults, festivalScenarios, stages, generate } from '../web/scene.mjs';
import { snapshot, siteTag, unpackPaths } from '../web/paths.mjs';
import { densityOf, txPower } from '../web/rf.mjs';
import { receivers } from '../web/receivers.mjs';
import { simulate } from '../web/network.mjs';
import { broadcastPreview } from '../web/preview.mjs';

const site = siteData();
site.tag = siteTag(site);
const seeds = process.argv.slice(2).map(Number);
console.log(
  'seed,stage,node,aboveSensitivity,quietDirect,busyDirect,quietTotal,busyTotal,senderBusy,waitSeconds,relays,truncated',
);
for (const seed of seeds.length ? seeds : [42]) {
  const c = {
    ...interactiveDefaults,
    ...festivalScenarios.day,
    scene: 'day',
    seed,
    mixedTraffic: true,
    broadcastAck: true,
    probeAt: 130,
  };
  const { nodes, people } = generate(c, site);
  const cache = seed === 42 ? unpackPaths(grid('2026/afternoon')) : null;
  const scan = snapshot({ ...site, density: densityOf(people) }, c, nodes, null, cache);
  const { levels } = receivers(c);
  for (const [group, stage] of stages.entries()) {
    // The first handheld assigned to this stage, chosen before simulating.
    const source = nodes.findIndex((p) => p.group === group && !p.beacon);
    if (source < 0) continue;
    const power = txPower(c, nodes[source]);
    const potential = nodes
      .slice(0, c.users)
      .filter((_, i) => i !== source && power - scan.loss[source * nodes.length + i] >= levels[i]).length;
    function run(isolated) {
      const trial = simulate(c, [scan], source, -1, false, true, isolated).trials[0];
      const { depth, reached } = broadcastPreview(trial, source, c.users);
      return { direct: depth.slice(0, c.users).filter((x) => x === 1).length, reached, trial };
    }
    const quiet = run(true);
    const busy = run(false);
    const { trial } = busy;
    console.log(
      [
        seed,
        group === 3 ? "Center Stage" : stage.name,
        source + 1,
        potential,
        quiet.direct,
        busy.direct,
        quiet.reached,
        busy.reached,
        trial.senderBusy.toFixed(2),
        trial.events[0]?.t.toFixed(3),
        trial.events.filter((e) => e.wave).length,
        trial.truncated,
      ].join(','),
    );
  }
}
