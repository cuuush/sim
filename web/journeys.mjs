import { campAt } from './camping.mjs';
import { scenarios, festivalScenarios, generate } from './scene.mjs';

// Scripts always start with the current fleet, mast layout seed and radio settings.
export const journeys = [
  [
    'group',
    'people',
    'Find your group',
    'Broadcast from Ranch Arena to four friends picked from the night crowd. See who can reply.',
  ],
  [
    'lone',
    'tent',
    'Lone camper',
    'Broadcast from Ranch Arena to a friend at Camp AC. Everyone else is at the stage.',
  ],
  [
    'back',
    'radio',
    'Can camp reply?',
    'Send a direct message from that camper back to the stage. Wait for an acknowledgment.',
  ],
  [
    'across',
    'route',
    'Opposite corners',
    'Try a direct message from the far side of GA camping to Good Life across the grounds.',
  ],
  [
    'stages',
    'moon',
    'Sherwood to Tripolee',
    'Send a DM between stages while the three headliners draw most of the night crowd.',
  ],
  [
    'turnover',
    'walk',
    'Stage change',
    'Follow two friends as the stage crowds leave together. Check for missed messages during the position burst.',
  ],
  ['lane', 'route', 'Down a camp lane', 'Try a 108 m broadcast along a clear aisle in Camp Kilowatt.'],
  [
    'rows',
    'route',
    'Across parked rows',
    'Turn 90° and check roof obstruction over the same 108 m distance.',
  ],
  [
    'day',
    'sun',
    'Afternoon broadcast',
    'Test a message to everyone from the entrance with people spread across seven stages, paths and camps.',
  ],
];

export function relocate(base, id, point, name) {
  const p = base.nodes[id];
  if (p.beacon) {
    name = campAt(point.x, point.y);
    if (!name) throw Error('Camp beacons must stay inside a campground');
  }
  Object.assign(p, point, { name, moved: true });
  if (!p.beacon) {
    base.people[2 * p.person] = point.x;
    base.people[2 * p.person + 1] = point.y;
  }
}

export function setup(c, id, site) {
  const scene = id === 'day' ? 'day' : id === 'lone' || id === 'back' ? 'solo' : 'night';
  const { stage, camp, split } = (c.festivalLayout ? festivalScenarios : scenarios)[scene];
  const config = { ...c, scene, stage, camp, split: [...split], focus: 0, move: id === 'turnover' };
  const base = generate(config, site);
  const find = (g) => base.nodes.findIndex((p) => p.group === g);
  let source = 0,
    friend = -1,
    dm = false;
  switch (id) {
    case 'group':
      break;
    case 'lone':
      friend = c.users - 1;
      break;
    case 'back':
      source = c.users - 1;
      friend = 0;
      dm = true;
      break;
    case 'across':
      source = c.users - 1;
      friend = c.users - 2;
      dm = true;
      relocate(base, source, { x: 175, y: 796 }, 'Camp AC');
      relocate(base, friend, { x: 1586, y: 585 }, 'Good Life');
      break;
    case 'stages':
    case 'turnover':
      source = find(1);
      friend = find(2);
      dm = id === 'stages';
      break;
    case 'lane':
    case 'rows':
      source = c.users - 1;
      friend = c.users - 2;
      relocate(base, source, { x: 765, y: 1074 }, 'Kilowatt');
      relocate(base, friend, id === 'lane' ? { x: 837, y: 1074 } : { x: 765, y: 1146 }, 'Kilowatt');
      // Match headings to isolate the change in obstruction in the link budget.
      for (const i of [source, friend]) {
        delete base.nodes[i].fx;
        delete base.nodes[i].fy;
      }
      break;
    case 'day':
      relocate(base, source, { x: 894, y: 984 }, 'Main entrance');
      break;
    default:
      throw Error('Unknown journey');
  }
  return { config, base, source, friend, dm };
}
