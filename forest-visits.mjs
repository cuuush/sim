// These are illustrative public-side visits, not claims about scheduled
// activity or access to a building. The Memorial Trees area is approximate,
// between the two forest trails on the registered guide (footways.mjs).
import { givingTree } from './entrance.mjs';
import { M } from './map-scale.mjs';
import { insideVenue } from './perimeter.mjs';
import { random } from './random.mjs';
import { silentFloorAt } from './side-stages.mjs';
import { structures } from './structures.mjs';
import { walkable } from './venue-crowd.mjs';
import { onWalkway } from './walkway-membership.mjs';

function target(name) {
  const roof = structures.find(s => s.name === name);
  return [roof.x, roof.y];
}

// Each approach is a junction on a public path. Plan a short walk from
// there to a shared clearing, never a straight cut across the forest.
const chapel = target('The Chapel');
const stops = [
  { name: 'The Chapel', lookAt: chapel, near: [1157, 617], via: [1154, 602], minutes: [3, 10] },
  { name: 'The Chapel', lookAt: chapel, near: [1173, 621], via: [1180, 613], minutes: [3, 10] },
  { name: 'Silent Disco', lookAt: target('Silent Disco · equipment'), near: [1162, 550],
    via: [1153, 533], minutes: [8, 22], floor: silentFloorAt },
  { name: 'Sherwood Forest · Memorial Trees', lookAt: [1202, 655], near: [1205, 655],
    via: [1187, 650], minutes: [2, 8] },
  { name: 'Giving Tree', lookAt: [givingTree.x, givingTree.y], near: [1035, 897],
    via: [1027, 893], minutes: [2, 6] },
];

export function forestVisit(group, geo) {
  // Sensitivity assumption for parties heading to a show from inside the
  // venue. An independent draw preserves everyone's other trip choices.
  const rng = random(geo.config.crowdSeed ^ Math.imul(group.seed, 0x617739));
  const { x, y, area } = group.members[0];
  const exploring = area === 8 && x > 1115 && x < 1330 && y > 484 && y < 701;
  if (rng() >= (exploring ? 0.4 : 0.12) || group.members.some(p => p.line || !insideVenue(p.x, p.y))) return;
  // Prefer a nearby attraction for someone already exploring the woods.
  const nearby = exploring && stops.filter(({ near }) => {
    const d = M * Math.hypot(x - near[0], y - near[1]);
    return d >= 23 && d < 165;
  });
  const choices = nearby?.length ? nearby : stops;
  const { name, lookAt, near, via, minutes, floor } = choices[Math.floor(rng() * choices.length)];
  const id = geo.graph.points.findIndex(p => p.x === via[0] && p.y === via[1]);
  if (id < 0) return;
  const gate = { id, bends: [] };
  const ax = near[0] + 4 * rng() - 2, ay = near[1] + 4 * rng() - 2;
  const points = [];
  for (const home of group.members) {
    if (M * Math.hypot(home.x - ax, home.y - ay) < 20) return;
    for (let attempt = 0; ; attempt++) {
      // If there isn't space for the party, retain its original stage plan.
      if (attempt === 48) return;
      const a = 2 * Math.PI * rng(), r = Math.sqrt(rng()) * (attempt < 24 ? 3 : 6) / M;
      const x = Math.fround(ax + r * Math.cos(a)), y = Math.fround(ay + r * Math.sin(a));
      if (M * Math.hypot(x - lookAt[0], y - lookAt[1]) < 2.4 ||
          !geo.room.available(x, y) || onWalkway(x, y, 0.3) || !insideVenue(x, y) ||
          (floor && !floor({ x, y })) || !walkable(via[0], via[1], x, y) ||
          points.some(p => M * Math.hypot(x - p.x, y - p.y) < 0.4)) continue;
      points.push({ x, y, area: 8, name, gate });
      break;
    }
  }
  return { points, lookAt, seconds: 60 * (minutes[0] + (minutes[1] - minutes[0]) * rng()) };
}
